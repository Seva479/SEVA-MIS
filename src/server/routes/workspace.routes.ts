import { Router } from 'express';
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import {
  auditLogs,
  driveConnections,
  formAssignments,
  formImportErrors,
  formImportJobs,
  forms,
  loginAuditLogs,
  organizations,
  projectMembers,
  projects,
  reports,
  rolePermissions,
  submissionFiles,
  submissions,
  users,
  type FormSchemaJson,
} from '../../db/schema.ts';
import {
  requirePermission,
  revokeAllSessionsForUser,
  type AuthRequest,
} from '../middleware/auth.ts';
import { logAudit } from '../middleware/audit.ts';
import { buildSubmissionsWorkbookBuffer, validateAttachmentUpload } from '../services/export.service.ts';
import { enqueueFormBackupIfEnabled } from '../services/drive.service.ts';
import { computeDynamicFormImpact } from '../services/impact.service.ts';
import {
  ALL_PERMISSIONS,
  CANONICAL_ROLES,
  ORG_ASSIGNABLE_ROLES,
  getPermissionMatrix,
  isFieldRole,
  normalizePhoneNumber,
  validatePasswordStrength,
  type AppRole,
} from '../services/rbac.service.ts';
import {
  buildExcelFormTemplateBuffer,
  buildValidationErrorReportBuffer,
  parseAndValidateExcelForm,
} from '../services/excel-form.service.ts';
import {
  buildUniversalIssuesExcelBuffer,
  getStoredWorkbook,
  inspectWorkbook,
  profileWorksheet,
  purgeStoredWorkbook,
  storeUploadedWorkbook,
} from '../services/universal-excel.service.ts';
import {
  analyzeWorksheetWithAi,
  assembleFormFieldsFromMappings,
  buildMappedResponsesFromWorkbook,
  type ColumnMappingItem,
} from '../services/universal-excel-ai.service.ts';

const router = Router();

function getOrgIdOrFail(req: AuthRequest): string | null {
  if (req.effectiveUser?.organizationId) return req.effectiveUser.organizationId;
  return null;
}

/**
 * Helper: gets allowed project IDs for field / project-scoped roles, or null if org-wide access.
 */
async function getAssignedProjectIds(req: AuthRequest): Promise<string[] | null> {
  const role = req.effectiveUser?.role;
  if (
    !role ||
    role === 'NGO_ADMIN' ||
    role === 'SUPER_ADMIN' ||
    role === 'ME_OFFICER' ||
    role === 'REPORT_VIEWER' ||
    role === 'REPORT_REVIEWER' ||
    role === 'DONOR_VIEWER'
  ) {
    return null;
  }
  const rows = await db
    .select({ projectId: projectMembers.projectId })
    .from(projectMembers)
    .where(eq(projectMembers.userId, req.effectiveUser!.id));

  // For NGO_STAFF / PROJECT_MANAGER / FIELD_COORDINATOR with no explicit project restrictions yet, allow org projects
  if (!isFieldRole(role) && rows.length === 0) {
    return null;
  }
  return rows.map((r) => r.projectId);
}

/**
 * Evaluates whether a form is assigned to a Field Staff user based on explicit form_assignments
 * (user match OR role/geo match) or project membership fallback when no explicit assignment rules exist.
 */
function matchFormAssignmentsForUser(
  formId: string,
  projectId: string,
  allFormAssignments: Array<typeof formAssignments.$inferSelect>,
  user: NonNullable<AuthRequest['effectiveUser']>,
  assignedProjectIds: string[] | null
): { allowed: boolean; assignment: typeof formAssignments.$inferSelect | null } {
  const activeForForm = allFormAssignments.filter((a) => a.formId === formId && a.isActive);
  if (activeForForm.length === 0) {
    // Legacy compatibility: if no explicit assignments configured on this form, fall back to project membership
    const allowed = assignedProjectIds === null || assignedProjectIds.includes(projectId);
    return { allowed, assignment: null };
  }

  // 1. Direct user assignment wins
  const direct = activeForForm.find((a) => a.assignedUserId === user.id);
  if (direct) return { allowed: true, assignment: direct };

  // 2. Group / geographic assignment (assignedUserId is null)
  const userDistrict = (user.assignedDistrict || '').trim().toLowerCase();
  const userTaluka = (user.assignedTaluka || '').trim().toLowerCase();
  const userVillages = new Set((user.assignedVillages || []).map((v) => v.trim().toLowerCase()));

  for (const rule of activeForForm) {
    if (rule.assignedUserId) continue; // Rule targets a specific other user
    if (rule.targetRole && rule.targetRole !== user.role) continue;
    if (assignedProjectIds !== null && !assignedProjectIds.includes(rule.projectId)) continue;
    if (rule.district && userDistrict && rule.district.trim().toLowerCase() !== userDistrict) continue;
    if (rule.taluka && userTaluka && rule.taluka.trim().toLowerCase() !== userTaluka) continue;
    if (rule.village && userVillages.size > 0 && !userVillages.has(rule.village.trim().toLowerCase())) continue;
    return { allowed: true, assignment: rule };
  }

  return { allowed: false, assignment: null };
}

/**
 * GET /api/dashboard?projectId=...&days=30
 */
router.get('/dashboard', requirePermission('view_projects', 'view_reports', 'fill_forms'), async (req: AuthRequest, res) => {
  try {
    const orgId = getOrgIdOrFail(req);
    if (!orgId) return res.status(400).json({ error: 'No organization assigned to this account.' });

    const projectId = typeof req.query.projectId === 'string' && req.query.projectId !== 'all' ? req.query.projectId : null;
    const formId = typeof req.query.formId === 'string' && req.query.formId !== 'all' ? req.query.formId : null;
    const days = Math.min(90, Math.max(7, Number(req.query.days) || 30));

    const assignedIds = await getAssignedProjectIds(req);

    const [orgRow] = await db.select().from(organizations).where(eq(organizations.id, orgId)).limit(1);
    const orgProjects = await db
      .select()
      .from(projects)
      .where(eq(projects.organizationId, orgId))
      .orderBy(desc(projects.createdAt));

    const visibleProjects =
      assignedIds !== null ? orgProjects.filter((p) => assignedIds.includes(p.id)) : orgProjects;

    const orgForms = await db.select().from(forms).where(eq(forms.organizationId, orgId));
    const orgUsers = await db.select().from(users).where(eq(users.organizationId, orgId));
    const [driveConn] = await db
      .select()
      .from(driveConnections)
      .where(eq(driveConnections.organizationId, orgId))
      .limit(1);

    let subRows = await db
      .select()
      .from(submissions)
      .where(eq(submissions.organizationId, orgId))
      .orderBy(desc(submissions.createdAt));

    if (isFieldRole(req.effectiveUser?.role)) {
      subRows = subRows.filter((s) => s.createdBy === req.effectiveUser!.id);
    }

    const projectMap = new Map(orgProjects.map((p) => [p.id, p.name]));
    const userMap = new Map(orgUsers.map((u) => [u.id, u.name]));
    const formMap = new Map(orgForms.map((f) => [f.id, f.name]));

    const scopedForms = orgForms.filter((f) => {
      if (assignedIds !== null && !assignedIds.includes(f.projectId)) return false;
      if (projectId && f.projectId !== projectId) return false;
      return true;
    });

    if (projectId) {
      subRows = subRows.filter((s) => s.projectId === projectId);
    }

    const cutoff = Date.now() - days * 86_400_000;
    const projectRangedSubs = subRows.filter((s) => new Date(s.createdAt).getTime() >= cutoff);

    const activeForm = formId ? scopedForms.find((f) => f.id === formId) || null : null;
    const rangedSubs = activeForm
      ? projectRangedSubs.filter((s) => s.formId === activeForm.id)
      : projectRangedSubs;

    const availableForms = scopedForms.map((f) => ({
      id: f.id,
      name: f.name,
      projectId: f.projectId,
      projectName: projectMap.get(f.projectId) || 'Project',
      status: f.status,
      fieldCount: f.schemaJson?.fields?.length || 0,
      submissionCount: projectRangedSubs.filter((s) => s.formId === f.id).length,
    }));

    const trendMap = new Map<string, number>();
    for (let i = days - 1; i >= 0; i--) {
      const d = new Date(Date.now() - i * 86_400_000).toISOString().slice(0, 10);
      trendMap.set(d, 0);
    }
    for (const s of rangedSubs) {
      const key = new Date(s.createdAt).toISOString().slice(0, 10);
      if (trendMap.has(key)) trendMap.set(key, (trendMap.get(key) || 0) + 1);
    }
    const entriesOverTime = Array.from(trendMap.entries()).map(([fullDate, count]) => ({
      date: fullDate.slice(5),
      fullDate,
      entries: count,
    }));

    const distCounts = new Map<string, number>();
    const statusCounts = new Map<string, number>();
    for (const s of rangedSubs) {
      const payload = s.payloadJson || {};
      const regionKey = String(
        payload.village || payload.block || payload.creek_zone || payload.district || payload.species || 'General'
      );
      distCounts.set(regionKey, (distCounts.get(regionKey) || 0) + 1);
      statusCounts.set(s.status, (statusCounts.get(s.status) || 0) + 1);
    }

    const regionDistribution = Array.from(distCounts.entries())
      .map(([name, value]) => ({ name, value }))
      .sort((a, b) => b.value - a.value);

    const statusDistribution = Array.from(statusCounts.entries()).map(([name, value]) => ({
      name: name.charAt(0).toUpperCase() + name.slice(1),
      key: name,
      value,
    }));

    const gpsPoints = rangedSubs
      .filter((s) => s.gpsLat !== null && s.gpsLng !== null)
      .slice(0, 120)
      .map((s) => ({
        id: s.id,
        lat: s.gpsLat!,
        lng: s.gpsLng!,
        status: s.status,
        label: String(
          s.payloadJson?.village ||
            s.payloadJson?.block ||
            s.payloadJson?.creek_zone ||
            projectMap.get(s.projectId) ||
            'Field Point'
        ),
        collector: userMap.get(s.createdBy) || 'Field Staff',
        formName: formMap.get(s.formId) || 'Form',
        createdAt: s.createdAt,
      }));

    const selectedProjectName = projectId ? projectMap.get(projectId) || 'Selected Project' : 'All Projects';
    const selectedFormName = activeForm ? activeForm.name : 'All Forms';
    const scopeLabel = activeForm
      ? `${activeForm.name} · ${projectMap.get(activeForm.projectId) || ''}`
      : projectId
        ? `${selectedProjectName} · All Forms`
        : `${orgRow?.name || 'Organization'} · All Projects & Forms`;

    const dynamicImpact = computeDynamicFormImpact({
      rows: rangedSubs,
      forms: activeForm ? [activeForm] : scopedForms,
      projectMap,
      scopeLabel,
    });

    res.json({
      organization: orgRow,
      scope: {
        projectId: projectId || 'all',
        projectName: selectedProjectName,
        formId: activeForm?.id || 'all',
        formName: selectedFormName,
      },
      availableForms,
      dynamicImpact,
      kpis: {
        totalSubmissions: rangedSubs.length,
        verifiedCount: rangedSubs.filter((s) => s.status === 'verified').length,
        flaggedCount: rangedSubs.filter((s) => s.status === 'flagged' || s.status === 'needs_correction').length,
        activeProjects: visibleProjects.filter((p) => p.status === 'active').length,
        publishedForms: scopedForms.filter((f) => f.status === 'published').length,
        fieldCollectors: orgUsers.filter((u) => isFieldRole(u.role) && u.status === 'active').length,
        gpsCoveragePct: rangedSubs.length ? Math.round((gpsPoints.length / rangedSubs.length) * 100) : 0,
      },
      driveSummary: {
        enabledForOrg: Boolean(orgRow?.driveBackupEnabled),
        status: driveConn?.status || 'disconnected',
        googleAccountEmail: driveConn?.googleAccountEmail || null,
        rootFolderName: driveConn?.rootFolderName || null,
        lastSyncAt: driveConn?.lastSyncAt || null,
      },
      entriesOverTime,
      regionDistribution,
      statusDistribution,
      gpsPoints,
      recentSubmissions: rangedSubs.slice(0, 8).map((s) => ({
        id: s.id,
        projectName: projectMap.get(s.projectId) || '',
        formName: formMap.get(s.formId) || '',
        collectorName: userMap.get(s.createdBy) || 'Field Staff',
        status: s.status,
        reviewNotes: s.reviewNotes,
        gpsLat: s.gpsLat,
        gpsLng: s.gpsLng,
        payloadJson: s.payloadJson,
        createdAt: s.createdAt,
      })),
    });
  } catch (error) {
    console.error('Dashboard load failed:', error);
    res.status(500).json({ error: 'Failed to load dashboard metrics.' });
  }
});

/**
 * GET /api/field/dashboard
 * Dedicated Field Staff Dashboard summary: Assigned, Pending, Completed, Submitted, Rejected, Needs Correction & Deadlines.
 */
router.get('/field/dashboard', requirePermission('fill_forms', 'view_projects'), async (req: AuthRequest, res) => {
  try {
    const orgId = getOrgIdOrFail(req);
    if (!orgId) return res.status(400).json({ error: 'Organization scope missing.' });

    const user = req.effectiveUser!;
    const assignedIds = await getAssignedProjectIds(req);

    const [orgProjects, orgForms, orgAssignments, mySubs] = await Promise.all([
      db.select().from(projects).where(eq(projects.organizationId, orgId)),
      db.select().from(forms).where(and(eq(forms.organizationId, orgId), eq(forms.status, 'published'))),
      db.select().from(formAssignments).where(eq(formAssignments.organizationId, orgId)),
      db
        .select()
        .from(submissions)
        .where(and(eq(submissions.organizationId, orgId), eq(submissions.createdBy, user.id)))
        .orderBy(desc(submissions.createdAt)),
    ]);

    const projMap = new Map(orgProjects.map((p) => [p.id, p.name]));
    const formMap = new Map(orgForms.map((f) => [f.id, f.name]));

    const assignedFormCards = orgForms
      .map((f) => {
        const match = matchFormAssignmentsForUser(f.id, f.projectId, orgAssignments, user, assignedIds);
        if (!match.allowed) return null;

        const formSubs = mySubs.filter((s) => s.formId === f.id);
        const now = Date.now();
        const deadline = match.assignment?.submissionDeadline || null;
        const availFrom = match.assignment?.availableFrom || null;
        const availUntil = match.assignment?.availableUntil || null;
        const maxSubs = match.assignment?.maxSubmissions ?? null;

        const isUpcoming = availFrom ? new Date(availFrom).getTime() > now : false;
        const isExpired =
          (availUntil ? new Date(availUntil).getTime() < now : false) ||
          (deadline ? new Date(deadline).getTime() < now : false);
        const limitReached = maxSubs !== null ? formSubs.length >= maxSubs : false;

        return {
          formId: f.id,
          formName: f.name,
          projectId: f.projectId,
          projectName: projMap.get(f.projectId) || 'Project',
          fieldCount: f.schemaJson?.fields?.length || 0,
          submittedCount: formSubs.length,
          verifiedCount: formSubs.filter((s) => s.status === 'verified').length,
          rejectedCount: formSubs.filter((s) => s.status === 'rejected').length,
          correctionCount: formSubs.filter((s) => s.status === 'needs_correction' || s.status === 'flagged').length,
          submissionDeadline: deadline,
          availableFrom: availFrom,
          availableUntil: availUntil,
          maxSubmissions: maxSubs,
          district: match.assignment?.district || user.assignedDistrict || null,
          taluka: match.assignment?.taluka || user.assignedTaluka || null,
          village: match.assignment?.village || (user.assignedVillages[0] ?? null),
          isUpcoming,
          isExpired,
          limitReached,
          isCompleted: maxSubs !== null ? formSubs.length >= maxSubs : formSubs.some((s) => s.status === 'verified'),
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    const submittedCount = mySubs.length;
    const completedCount = mySubs.filter((s) => s.status === 'verified').length;
    const rejectedCount = mySubs.filter((s) => s.status === 'rejected').length;
    const correctionCount = mySubs.filter(
      (s) => s.status === 'needs_correction' || s.status === 'flagged'
    ).length;
    const pendingAssignedFormsCount = assignedFormCards.filter((c) => !c.isCompleted && !c.isExpired).length;

    res.json({
      counts: {
        assignedForms: assignedFormCards.length,
        pendingForms: pendingAssignedFormsCount,
        completedForms: completedCount,
        submittedForms: submittedCount,
        rejectedForms: rejectedCount,
        correctionForms: correctionCount,
      },
      assignedForms: assignedFormCards,
      actionItems: mySubs
        .filter((s) => s.status === 'rejected' || s.status === 'needs_correction' || s.status === 'flagged')
        .slice(0, 20)
        .map((s) => ({
          id: s.id,
          formId: s.formId,
          formName: formMap.get(s.formId) || 'Form',
          projectName: projMap.get(s.projectId) || 'Project',
          status: s.status,
          reviewNotes: s.reviewNotes,
          createdAt: s.createdAt,
        })),
    });
  } catch (error) {
    console.error('Field dashboard load failed:', error);
    res.status(500).json({ error: 'Failed to load field staff dashboard.' });
  }
});

/**
 * PROJECTS CRUD + MEMBER ASSIGNMENTS
 */
router.get('/projects', requirePermission('view_projects', 'manage_projects'), async (req: AuthRequest, res) => {
  try {
    const orgId = getOrgIdOrFail(req);
    if (!orgId) return res.status(400).json({ error: 'Organization scope missing.' });

    const assignedIds = await getAssignedProjectIds(req);
    const [orgProjects, members, orgForms, orgSubs, orgUsers] = await Promise.all([
      db.select().from(projects).where(eq(projects.organizationId, orgId)).orderBy(desc(projects.createdAt)),
      db.select().from(projectMembers).where(eq(projectMembers.organizationId, orgId)),
      db.select().from(forms).where(eq(forms.organizationId, orgId)),
      db.select({ id: submissions.id, projectId: submissions.projectId }).from(submissions).where(eq(submissions.organizationId, orgId)),
      db.select({ id: users.id, name: users.name, email: users.email, role: users.role }).from(users).where(eq(users.organizationId, orgId)),
    ]);

    const userMap = new Map(orgUsers.map((u) => [u.id, u]));
    const filtered = assignedIds !== null ? orgProjects.filter((p) => assignedIds.includes(p.id)) : orgProjects;

    res.json(
      filtered.map((p) => ({
        ...p,
        formCount: orgForms.filter((f) => f.projectId === p.id).length,
        submissionCount: orgSubs.filter((s) => s.projectId === p.id).length,
        members: members
          .filter((m) => m.projectId === p.id)
          .map((m) => ({
            userId: m.userId,
            roleInProject: m.roleInProject,
            name: userMap.get(m.userId)?.name || 'Unknown',
            email: userMap.get(m.userId)?.email || '',
          })),
      }))
    );
  } catch (error) {
    console.error('List projects failed:', error);
    res.status(500).json({ error: 'Failed to load projects.' });
  }
});

router.post('/projects', requirePermission('manage_projects'), async (req: AuthRequest, res) => {
  try {
    const orgId = getOrgIdOrFail(req);
    if (!orgId) return res.status(400).json({ error: 'Organization scope missing.' });

    const { name, description, region, startDate, endDate, status = 'active', memberIds = [] } = req.body || {};
    if (!name || !startDate) {
      return res.status(400).json({ error: 'Project name and start date are required.' });
    }

    const [created] = await db
      .insert(projects)
      .values({
        organizationId: orgId,
        name: String(name).trim(),
        description: description ? String(description).trim() : null,
        region: region ? String(region).trim() : null,
        startDate: String(startDate),
        endDate: endDate ? String(endDate) : null,
        status: String(status),
      })
      .returning();

    if (Array.isArray(memberIds) && memberIds.length > 0) {
      for (const uid of memberIds) {
        await db
          .insert(projectMembers)
          .values({
            projectId: created.id,
            userId: String(uid),
            organizationId: orgId,
            roleInProject: 'collector',
          })
          .onConflictDoNothing();
      }
    }

    await logAudit({
      organizationId: orgId,
      userId: req.effectiveUser?.id ?? null,
      action: 'project.create',
      entity: 'project',
      entityId: created.id,
      ip: req.ip,
      meta: { name: created.name },
    });

    res.status(201).json(created);
  } catch (error) {
    console.error('Create project failed:', error);
    res.status(500).json({ error: 'Failed to create project.' });
  }
});

router.patch('/projects/:id', requirePermission('manage_projects'), async (req: AuthRequest, res) => {
  try {
    const orgId = getOrgIdOrFail(req);
    if (!orgId) return res.status(400).json({ error: 'Organization scope missing.' });

    const { name, description, region, startDate, endDate, status, memberIds } = req.body || {};
    const updatePayload: Partial<typeof projects.$inferInsert> = { updatedAt: new Date() };
    if (name !== undefined) updatePayload.name = String(name).trim();
    if (description !== undefined) updatePayload.description = String(description).trim();
    if (region !== undefined) updatePayload.region = String(region).trim();
    if (startDate !== undefined) updatePayload.startDate = String(startDate);
    if (endDate !== undefined) updatePayload.endDate = endDate ? String(endDate) : null;
    if (status !== undefined) updatePayload.status = String(status);

    const [updated] = await db
      .update(projects)
      .set(updatePayload)
      .where(and(eq(projects.id, req.params.id), eq(projects.organizationId, orgId)))
      .returning();

    if (!updated) return res.status(404).json({ error: 'Project not found.' });

    if (Array.isArray(memberIds)) {
      await db
        .delete(projectMembers)
        .where(and(eq(projectMembers.projectId, updated.id), eq(projectMembers.organizationId, orgId)));
      for (const uid of memberIds) {
        await db
          .insert(projectMembers)
          .values({
            projectId: updated.id,
            userId: String(uid),
            organizationId: orgId,
            roleInProject: 'collector',
          })
          .onConflictDoNothing();
      }
    }

    await logAudit({
      organizationId: orgId,
      userId: req.effectiveUser?.id ?? null,
      action: 'project.update',
      entity: 'project',
      entityId: updated.id,
      ip: req.ip,
      meta: { name: updated.name, status: updated.status },
    });

    res.json(updated);
  } catch (error) {
    console.error('Update project failed:', error);
    res.status(500).json({ error: 'Failed to update project.' });
  }
});

router.delete('/projects/:id', requirePermission('manage_projects'), async (req: AuthRequest, res) => {
  try {
    const orgId = getOrgIdOrFail(req);
    if (!orgId) return res.status(400).json({ error: 'Organization scope missing.' });

    const [deleted] = await db
      .delete(projects)
      .where(and(eq(projects.id, req.params.id), eq(projects.organizationId, orgId)))
      .returning();
    if (!deleted) return res.status(404).json({ error: 'Project not found.' });

    await logAudit({
      organizationId: orgId,
      userId: req.effectiveUser?.id ?? null,
      action: 'project.delete',
      entity: 'project',
      entityId: deleted.id,
      ip: req.ip,
      meta: { name: deleted.name },
    });

    res.json({ deleted: true });
  } catch (error) {
    console.error('Delete project failed:', error);
    res.status(500).json({ error: 'Failed to delete project.' });
  }
});

/**
 * EXCEL FORM TEMPLATE DOWNLOAD & EXCEL UPLOAD-BASED AUTOMATIC FORM GENERATION
 */
router.get('/forms/excel-template', requirePermission('create_forms', 'view_projects'), async (_req: AuthRequest, res) => {
  try {
    const buf = await buildExcelFormTemplateBuffer();
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="SEVA_MIS_Form_Template.xlsx"');
    res.send(buf);
  } catch (error) {
    console.error('Generate Excel template failed:', error);
    res.status(500).json({ error: 'Failed to generate Excel Form Template.' });
  }
});

router.post('/forms/import-excel', requirePermission('create_forms'), async (req: AuthRequest, res) => {
  try {
    const orgId = getOrgIdOrFail(req);
    if (!orgId) return res.status(400).json({ error: 'Organization scope missing.' });

    const { fileName, base64Content, projectId } = req.body || {};
    if (!fileName || !base64Content) {
      return res.status(400).json({ error: 'Please select an .xlsx Excel file to upload.' });
    }

    const buffer = Buffer.from(String(base64Content), 'base64');
    if (buffer.byteLength > 5 * 1024 * 1024) {
      return res.status(400).json({ error: 'Excel file exceeds the 5 MB maximum upload size.' });
    }

    const result = await parseAndValidateExcelForm(buffer, String(fileName));

    const [job] = await db
      .insert(formImportJobs)
      .values({
        organizationId: orgId,
        projectId: projectId && projectId !== 'all' ? String(projectId) : null,
        fileName: String(fileName).slice(0, 180),
        totalRows: result.totalRows,
        validRows: result.validRows,
        errorCount: result.errors.length,
        status: result.valid ? 'validated' : 'failed',
        createdBy: req.effectiveUser?.id ?? null,
      })
      .returning();

    if (result.errors.length > 0) {
      await db.insert(formImportErrors).values(
        result.errors.map((err) => ({
          jobId: job.id,
          organizationId: orgId,
          rowNumber: err.rowNumber,
          columnName: err.columnName,
          errorDescription: err.errorDescription,
          suggestedCorrection: err.suggestedCorrection,
        }))
      );
    }

    await logAudit({
      organizationId: orgId,
      userId: req.effectiveUser?.id ?? null,
      action: 'form.excel_import_validate',
      entity: 'form_import_job',
      entityId: job.id,
      ip: req.ip,
      meta: {
        fileName: job.fileName,
        totalRows: result.totalRows,
        validRows: result.validRows,
        errorCount: result.errors.length,
        valid: result.valid,
      },
    });

    res.json({
      jobId: job.id,
      fileName: job.fileName,
      valid: result.valid,
      totalRows: result.totalRows,
      validRows: result.validRows,
      errorCount: result.errors.length,
      errors: result.errors,
      sections: result.sections,
      schemaJson: result.valid ? result.schemaJson : { fields: [] },
    });
  } catch (error) {
    console.error('Excel form import failed:', error);
    res.status(500).json({ error: 'Failed to process uploaded Excel form template.' });
  }
});

router.get('/forms/import-jobs/:id/errors-excel', requirePermission('create_forms'), async (req: AuthRequest, res) => {
  try {
    const orgId = getOrgIdOrFail(req);
    if (!orgId) return res.status(400).json({ error: 'Organization scope missing.' });

    const [job] = await db
      .select()
      .from(formImportJobs)
      .where(and(eq(formImportJobs.id, req.params.id), eq(formImportJobs.organizationId, orgId)))
      .limit(1);
    if (!job) return res.status(404).json({ error: 'Import job not found.' });

    const errs = await db
      .select()
      .from(formImportErrors)
      .where(and(eq(formImportErrors.jobId, job.id), eq(formImportErrors.organizationId, orgId)));

    const buf = await buildValidationErrorReportBuffer(
      job.fileName,
      errs.map((e) => ({
        rowNumber: e.rowNumber,
        columnName: e.columnName,
        errorDescription: e.errorDescription,
        suggestedCorrection: e.suggestedCorrection,
      }))
    );

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="validation_errors_${job.id.slice(0, 8)}.xlsx"`
    );
    res.send(buf);
  } catch (error) {
    console.error('Download validation error report failed:', error);
    res.status(500).json({ error: 'Failed to download Excel validation report.' });
  }
});

router.get('/forms/import-jobs', requirePermission('create_forms'), async (req: AuthRequest, res) => {
  try {
    const orgId = getOrgIdOrFail(req);
    if (!orgId) return res.status(400).json({ error: 'Organization scope missing.' });

    const jobs = await db
      .select()
      .from(formImportJobs)
      .where(eq(formImportJobs.organizationId, orgId))
      .orderBy(desc(formImportJobs.createdAt))
      .limit(20);
    res.json(jobs);
  } catch (error) {
    console.error('List import jobs failed:', error);
    res.status(500).json({ error: 'Failed to load Excel import history.' });
  }
});

/**
 * UNIVERSAL AI-POWERED EXCEL-TO-DYNAMIC-FORM GENERATOR ROUTES
 * Supports any ordinary NGO .xlsx, .xls, or .csv workbook with multi-sheet selection,
 * PII-safe Gemini classification, hierarchical detection, column mapping & optional data import.
 */
router.post('/forms/universal/inspect', requirePermission('create_forms'), async (req: AuthRequest, res) => {
  try {
    const orgId = getOrgIdOrFail(req);
    if (!orgId) return res.status(400).json({ error: 'Organization scope missing.' });

    const { fileName, base64Content, projectId } = req.body || {};
    if (!fileName || !base64Content) {
      return res.status(400).json({ error: 'Please select an .xlsx, .xls, or .csv file to upload.' });
    }

    const buffer = Buffer.from(String(base64Content), 'base64');
    const inspected = inspectWorkbook(buffer, String(fileName));

    if (!inspected.ok) {
      return res.status(400).json({
        error: inspected.issues[0]?.errorDescription || 'Failed to inspect uploaded spreadsheet.',
        issues: inspected.issues,
      });
    }

    const { result } = inspected;
    const [job] = await db
      .insert(formImportJobs)
      .values({
        organizationId: orgId,
        projectId: projectId && projectId !== 'all' ? String(projectId) : null,
        fileName: result.fileName.slice(0, 180),
        importMode: 'universal',
        fileFormat: result.fileFormat,
        selectedSheetName: result.recommendedSheetName,
        workbookMetaJson: {
          fileSizeBytes: result.fileSizeBytes,
          worksheetCount: result.worksheets.length,
          recommendedSheetName: result.recommendedSheetName,
          worksheets: result.worksheets.map((w) => ({
            sheetName: w.sheetName,
            totalRows: w.totalRows,
            totalCols: w.totalCols,
            dataRowCount: w.dataRowCount,
            headerRowNumber: w.headerRowNumber,
            classification: w.classification,
            isRecommended: w.isRecommended,
          })),
        },
        totalRows: result.worksheets.find((w) => w.isRecommended)?.dataRowCount ?? 0,
        validRows: 0,
        errorCount: result.issues.filter((i) => i.severity === 'error').length,
        status: 'inspected',
        createdBy: req.effectiveUser?.id ?? null,
      })
      .returning();

    storeUploadedWorkbook({
      jobId: job.id,
      organizationId: orgId,
      fileName: result.fileName,
      fileFormat: result.fileFormat,
      buffer,
    });

    if (result.issues.length > 0) {
      await db.insert(formImportErrors).values(
        result.issues.map((iss) => ({
          jobId: job.id,
          organizationId: orgId,
          worksheetName: iss.worksheetName,
          severity: iss.severity,
          rowNumber: iss.rowNumber,
          columnName: iss.columnName,
          errorDescription: iss.errorDescription,
          suggestedCorrection: iss.suggestedCorrection,
        }))
      );
    }

    await logAudit({
      organizationId: orgId,
      userId: req.effectiveUser?.id ?? null,
      action: 'form.universal_excel_inspect',
      entity: 'form_import_job',
      entityId: job.id,
      ip: req.ip,
      meta: {
        fileName: result.fileName,
        fileFormat: result.fileFormat,
        worksheetCount: result.worksheets.length,
        recommendedSheetName: result.recommendedSheetName,
      },
    });

    res.json({
      jobId: job.id,
      hasTempFile: true,
      ...result,
    });
  } catch (error) {
    console.error('Universal Excel inspect failed:', error);
    res.status(500).json({ error: 'Failed to inspect uploaded Excel/CSV workbook.' });
  }
});

router.post('/forms/universal/analyze', requirePermission('create_forms'), async (req: AuthRequest, res) => {
  try {
    const orgId = getOrgIdOrFail(req);
    if (!orgId) return res.status(400).json({ error: 'Organization scope missing.' });

    const { jobId, sheetName, useAi = true } = req.body || {};
    if (!jobId) {
      return res.status(400).json({ error: 'Missing import jobId. Please re-upload your Excel file.' });
    }

    const stored = getStoredWorkbook(String(jobId), orgId);
    if (!stored) {
      return res.status(410).json({
        error: 'The temporary uploaded spreadsheet has expired or was deleted. Please upload the file again.',
      });
    }

    const profiled = profileWorksheet(stored.buffer, stored.fileName, sheetName ? String(sheetName) : undefined);
    if (!profiled.ok) {
      return res.status(400).json({
        error: profiled.issues[0]?.errorDescription || 'Unable to profile selected worksheet.',
        issues: profiled.issues,
      });
    }

    const analysis = await analyzeWorksheetWithAi({
      fileName: stored.fileName,
      profile: profiled.result,
      useAi: Boolean(useAi),
    });

    await db
      .update(formImportJobs)
      .set({
        selectedSheetName: analysis.sheetName,
        totalRows: analysis.totalDataRows,
        validRows: analysis.fields.length,
        errorCount: analysis.stats.criticalErrors,
        columnMappingJson: analysis.columnMappings as unknown as Array<Record<string, unknown>>,
        aiAnalysisJson: {
          aiUsed: analysis.aiUsed,
          aiModel: analysis.aiModel,
          suggestedFormTitle: analysis.suggestedFormTitle,
          suggestedFormDescription: analysis.suggestedFormDescription,
          sections: analysis.sections,
          stats: analysis.stats,
          hierarchyGroups: profiled.result.hierarchyGroups,
        },
        status: 'analyzed',
      })
      .where(and(eq(formImportJobs.id, String(jobId)), eq(formImportJobs.organizationId, orgId)));

    // Refresh logged issues for this job
    await db
      .delete(formImportErrors)
      .where(and(eq(formImportErrors.jobId, String(jobId)), eq(formImportErrors.organizationId, orgId)));

    if (analysis.issues.length > 0) {
      await db.insert(formImportErrors).values(
        analysis.issues.map((iss) => ({
          jobId: String(jobId),
          organizationId: orgId,
          worksheetName: iss.worksheetName,
          severity: iss.severity,
          rowNumber: iss.rowNumber,
          columnName: iss.columnName,
          errorDescription: iss.errorDescription,
          suggestedCorrection: iss.suggestedCorrection,
        }))
      );
    }

    await logAudit({
      organizationId: orgId,
      userId: req.effectiveUser?.id ?? null,
      action: 'form.universal_excel_analyze',
      entity: 'form_import_job',
      entityId: String(jobId),
      ip: req.ip,
      meta: {
        sheetName: analysis.sheetName,
        aiUsed: analysis.aiUsed,
        aiModel: analysis.aiModel,
        totalColumns: analysis.totalColumns,
        generatedFields: analysis.fields.length,
        piiProtectedColumns: analysis.stats.piiProtectedColumns,
      },
    });

    res.json({
      jobId: String(jobId),
      hierarchyGroups: profiled.result.hierarchyGroups,
      ...analysis,
    });
  } catch (error) {
    console.error('Universal Excel AI analysis failed:', error);
    const msg = error instanceof Error ? error.message : 'Failed to analyze selected worksheet.';
    try {
      const orgId = getOrgIdOrFail(req);
      const { jobId } = req.body || {};
      if (orgId && jobId) {
        await db
          .update(formImportJobs)
          .set({
            status: 'failed',
            aiAnalysisJson: { lastError: msg.slice(0, 500), failedAt: new Date().toISOString() },
          })
          .where(and(eq(formImportJobs.id, String(jobId)), eq(formImportJobs.organizationId, orgId)));
      }
    } catch {
      // ignore secondary log failure
    }
    res.status(502).json({ error: msg });
  }
});

router.post('/forms/universal/rebuild-from-mappings', requirePermission('create_forms'), async (req: AuthRequest, res) => {
  try {
    const orgId = getOrgIdOrFail(req);
    if (!orgId) return res.status(400).json({ error: 'Organization scope missing.' });

    const { jobId, sheetName, columnMappings } = req.body || {};
    if (!Array.isArray(columnMappings)) {
      return res.status(400).json({ error: 'columnMappings array is required.' });
    }

    const assembled = assembleFormFieldsFromMappings(
      columnMappings as ColumnMappingItem[],
      String(sheetName || 'Worksheet')
    );

    if (jobId) {
      await db
        .update(formImportJobs)
        .set({
          columnMappingJson: columnMappings as Array<Record<string, unknown>>,
          validRows: assembled.fields.length,
        })
        .where(and(eq(formImportJobs.id, String(jobId)), eq(formImportJobs.organizationId, orgId)));
    }

    res.json({
      fields: assembled.fields,
      sections: assembled.sections,
      extraIssues: assembled.extraIssues,
    });
  } catch (error) {
    console.error('Rebuild form from mappings failed:', error);
    res.status(500).json({ error: 'Failed to rebuild form fields from updated column mappings.' });
  }
});

router.get('/forms/universal/jobs/:id/issues-excel', requirePermission('create_forms'), async (req: AuthRequest, res) => {
  try {
    const orgId = getOrgIdOrFail(req);
    if (!orgId) return res.status(400).json({ error: 'Organization scope missing.' });

    const [job] = await db
      .select()
      .from(formImportJobs)
      .where(and(eq(formImportJobs.id, req.params.id), eq(formImportJobs.organizationId, orgId)))
      .limit(1);
    if (!job) return res.status(404).json({ error: 'Import job not found.' });

    const rows = await db
      .select()
      .from(formImportErrors)
      .where(and(eq(formImportErrors.jobId, job.id), eq(formImportErrors.organizationId, orgId)));

    const buf = await buildUniversalIssuesExcelBuffer(
      job.fileName,
      rows.map((r) => ({
        worksheetName: r.worksheetName || job.selectedSheetName || 'Worksheet',
        severity: r.severity === 'error' || r.severity === 'suggestion' ? r.severity : 'warning',
        rowNumber: r.rowNumber,
        columnName: r.columnName,
        errorDescription: r.errorDescription,
        suggestedCorrection: r.suggestedCorrection,
      }))
    );

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="SEVA_MIS_Excel_Issues_${job.id.slice(0, 8)}.xlsx"`
    );
    res.send(buf);
  } catch (error) {
    console.error('Download universal issues report failed:', error);
    res.status(500).json({ error: 'Failed to download issues report.' });
  }
});

router.post('/forms/universal/import-data/preview', requirePermission('import_data', 'create_forms'), async (req: AuthRequest, res) => {
  try {
    const orgId = getOrgIdOrFail(req);
    if (!orgId) return res.status(400).json({ error: 'Organization scope missing.' });

    const { jobId, formId, sheetName } = req.body || {};
    if (!jobId || !formId) {
      return res.status(400).json({ error: 'jobId and formId are required to preview response import.' });
    }

    const stored = getStoredWorkbook(String(jobId), orgId);
    if (!stored) {
      return res.status(410).json({
        error: 'The temporary uploaded spreadsheet has expired or been deleted. Re-upload to import responses.',
      });
    }

    const [formRow] = await db
      .select()
      .from(forms)
      .where(and(eq(forms.id, String(formId)), eq(forms.organizationId, orgId)))
      .limit(1);
    if (!formRow) return res.status(404).json({ error: 'Target form not found in your organization.' });

    const [jobRow] = await db
      .select()
      .from(formImportJobs)
      .where(and(eq(formImportJobs.id, String(jobId)), eq(formImportJobs.organizationId, orgId)))
      .limit(1);

    const targetSheet = String(sheetName || jobRow?.selectedSheetName || '');
    const mapped = buildMappedResponsesFromWorkbook({
      buffer: stored.buffer,
      sheetName: targetSheet,
      fields: formRow.schemaJson?.fields || [],
    });

    res.json({
      formId: formRow.id,
      formName: formRow.name,
      sheetName: targetSheet,
      ...mapped.preview,
    });
  } catch (error) {
    console.error('Preview existing Excel responses failed:', error);
    res.status(500).json({ error: 'Failed to preview existing Excel responses for import.' });
  }
});

router.post('/forms/universal/import-data/confirm', requirePermission('import_data', 'create_forms'), async (req: AuthRequest, res) => {
  try {
    const orgId = getOrgIdOrFail(req);
    if (!orgId) return res.status(400).json({ error: 'Organization scope missing.' });

    const { jobId, formId, sheetName, confirmed } = req.body || {};
    if (confirmed !== true) {
      return res.status(400).json({ error: 'Explicit user confirmation is required before importing beneficiary records.' });
    }
    if (!jobId || !formId) {
      return res.status(400).json({ error: 'jobId and formId are required.' });
    }

    const stored = getStoredWorkbook(String(jobId), orgId);
    if (!stored) {
      return res.status(410).json({
        error: 'The temporary uploaded spreadsheet has expired or been deleted. Re-upload to import responses.',
      });
    }

    const [formRow] = await db
      .select()
      .from(forms)
      .where(and(eq(forms.id, String(formId)), eq(forms.organizationId, orgId)))
      .limit(1);
    if (!formRow) return res.status(404).json({ error: 'Target form not found in your organization.' });

    const [jobRow] = await db
      .select()
      .from(formImportJobs)
      .where(and(eq(formImportJobs.id, String(jobId)), eq(formImportJobs.organizationId, orgId)))
      .limit(1);

    const targetSheet = String(sheetName || jobRow?.selectedSheetName || '');
    const mapped = buildMappedResponsesFromWorkbook({
      buffer: stored.buffer,
      sheetName: targetSheet,
      fields: formRow.schemaJson?.fields || [],
    });

    if (mapped.records.length === 0) {
      return res.status(400).json({ error: 'No mappable respondent rows were found in this worksheet.' });
    }

    const now = new Date();
    const userId = req.effectiveUser!.id;
    let importedCount = 0;
    let flaggedCount = 0;

    // Batch insert into existing submissions table (100 rows per batch)
    const batchSize = 100;
    for (let i = 0; i < mapped.records.length; i += batchSize) {
      const slice = mapped.records.slice(i, i + batchSize);
      const values = slice.map((rec) => {
        const hasWarn = rec.warnings.length > 0;
        if (hasWarn) flaggedCount++;
        return {
          organizationId: orgId,
          projectId: formRow.projectId,
          formId: formRow.id,
          createdBy: userId,
          payloadJson: {
            ...rec.payloadJson,
            _imported_from_excel: stored.fileName,
            _source_sheet: targetSheet,
            _source_row: rec.rowNumber,
          },
          gpsLat: rec.gpsLat,
          gpsLng: rec.gpsLng,
          status: hasWarn ? 'flagged' : 'submitted',
          reviewNotes: hasWarn ? rec.warnings.slice(0, 3).join('; ') : null,
          clientUuid: rec.clientUuid,
          syncedAt: now,
        };
      });
      await db.insert(submissions).values(values);
      importedCount += values.length;
    }

    await db
      .update(formImportJobs)
      .set({
        formId: formRow.id,
        importedResponseCount: importedCount,
      })
      .where(and(eq(formImportJobs.id, String(jobId)), eq(formImportJobs.organizationId, orgId)));

    await logAudit({
      organizationId: orgId,
      userId,
      action: 'form.universal_excel_import_responses',
      entity: 'form',
      entityId: formRow.id,
      ip: req.ip,
      meta: {
        jobId,
        fileName: stored.fileName,
        sheetName: targetSheet,
        importedCount,
        flaggedCount,
      },
    });

    res.status(201).json({
      importedCount,
      flaggedCount,
      formId: formRow.id,
      formName: formRow.name,
    });
  } catch (error) {
    console.error('Commit existing Excel responses failed:', error);
    res.status(500).json({ error: 'Failed to import Excel rows as form submissions.' });
  }
});

router.delete('/forms/universal/jobs/:id/file', requirePermission('create_forms'), async (req: AuthRequest, res) => {
  try {
    const orgId = getOrgIdOrFail(req);
    if (!orgId) return res.status(400).json({ error: 'Organization scope missing.' });

    const jobId = req.params.id;
    const purged = purgeStoredWorkbook(jobId, orgId);

    await db
      .update(formImportJobs)
      .set({ tempFileDeletedAt: new Date() })
      .where(and(eq(formImportJobs.id, jobId), eq(formImportJobs.organizationId, orgId)));

    await logAudit({
      organizationId: orgId,
      userId: req.effectiveUser?.id ?? null,
      action: 'form.universal_excel_delete_temp_file',
      entity: 'form_import_job',
      entityId: jobId,
      ip: req.ip,
      meta: { purgedFromMemory: purged },
    });

    res.json({ deleted: true, purgedFromMemory: purged });
  } catch (error) {
    console.error('Delete temporary Excel file failed:', error);
    res.status(500).json({ error: 'Failed to delete temporary uploaded file.' });
  }
});

/**
 * FORMS CRUD + ASSIGNMENTS + DRIVE AUTO-SYNC ON PUBLISH
 */
router.get('/forms', requirePermission('view_projects', 'create_forms', 'fill_forms'), async (req: AuthRequest, res) => {
  try {
    const orgId = getOrgIdOrFail(req);
    if (!orgId) return res.status(400).json({ error: 'Organization scope missing.' });

    const projectId = typeof req.query.projectId === 'string' && req.query.projectId !== 'all' ? req.query.projectId : null;
    const assignedIds = await getAssignedProjectIds(req);

    const [orgForms, orgProjects, orgAssignments] = await Promise.all([
      db.select().from(forms).where(eq(forms.organizationId, orgId)).orderBy(desc(forms.updatedAt)),
      db.select().from(projects).where(eq(projects.organizationId, orgId)),
      db.select().from(formAssignments).where(eq(formAssignments.organizationId, orgId)),
    ]);

    const projMap = new Map(orgProjects.map((p) => [p.id, p.name]));

    let visible = orgForms;
    const isField = isFieldRole(req.effectiveUser?.role);

    if (isField) {
      visible = visible.filter((f) => {
        if (f.status !== 'published') return false;
        const match = matchFormAssignmentsForUser(f.id, f.projectId, orgAssignments, req.effectiveUser!, assignedIds);
        return match.allowed;
      });
    } else if (assignedIds !== null) {
      visible = visible.filter((f) => assignedIds.includes(f.projectId));
    }

    if (projectId) {
      visible = visible.filter((f) => f.projectId === projectId);
    }

    res.json(
      visible.map((f) => {
        const fAssignments = orgAssignments.filter((a) => a.formId === f.id && a.isActive);
        const userMatch = isField
          ? matchFormAssignmentsForUser(f.id, f.projectId, orgAssignments, req.effectiveUser!, assignedIds).assignment
          : null;
        return {
          ...f,
          projectName: projMap.get(f.projectId) || 'Project',
          assignmentCount: fAssignments.length,
          activeAssignment: userMatch
            ? {
                submissionDeadline: userMatch.submissionDeadline,
                availableFrom: userMatch.availableFrom,
                availableUntil: userMatch.availableUntil,
                maxSubmissions: userMatch.maxSubmissions,
                district: userMatch.district,
                taluka: userMatch.taluka,
                village: userMatch.village,
              }
            : null,
        };
      })
    );
  } catch (error) {
    console.error('List forms failed:', error);
    res.status(500).json({ error: 'Failed to load forms.' });
  }
});

router.post('/forms', requirePermission('create_forms'), async (req: AuthRequest, res) => {
  try {
    const orgId = getOrgIdOrFail(req);
    if (!orgId) return res.status(400).json({ error: 'Organization scope missing.' });

    const { projectId, name, description, schemaJson, status = 'draft', importJobId, sourceType } = req.body || {};
    if (!projectId || !name || !schemaJson?.fields) {
      return res.status(400).json({ error: 'Project, form name, and field schema are required.' });
    }

    const [proj] = await db
      .select()
      .from(projects)
      .where(and(eq(projects.id, projectId), eq(projects.organizationId, orgId)))
      .limit(1);
    if (!proj) return res.status(404).json({ error: 'Project not found in your organization.' });

    const validStatus = status === 'draft' || status === 'archived' ? status : 'published';
    const resolvedSourceType =
      sourceType === 'universal_excel' || sourceType === 'excel_template'
        ? sourceType
        : importJobId
          ? 'excel_template'
          : 'manual';

    const [created] = await db
      .insert(forms)
      .values({
        organizationId: orgId,
        projectId,
        name: String(name).trim(),
        description: description ? String(description).trim() : null,
        schemaJson: schemaJson as FormSchemaJson,
        version: 1,
        status: validStatus,
        sourceType: resolvedSourceType,
        sourceImportJobId: importJobId ? String(importJobId) : null,
        createdBy: req.effectiveUser?.id ?? null,
      })
      .returning();

    if (importJobId) {
      await db
        .update(formImportJobs)
        .set({
          formId: created.id,
          status: validStatus === 'published' ? 'published' : 'saved_draft',
        })
        .where(and(eq(formImportJobs.id, String(importJobId)), eq(formImportJobs.organizationId, orgId)));
    }

    await logAudit({
      organizationId: orgId,
      userId: req.effectiveUser?.id ?? null,
      action: 'form.create',
      entity: 'form',
      entityId: created.id,
      ip: req.ip,
      meta: { name: created.name, status: created.status, fieldCount: created.schemaJson.fields.length },
    });

    if (created.status === 'published') {
      void enqueueFormBackupIfEnabled({
        organizationId: orgId,
        projectId: proj.id,
        projectName: proj.name,
        form: created,
        liveAccessToken: req.googleAccessToken,
      });
    }

    res.status(201).json({ ...created, projectName: proj.name, assignmentCount: 0 });
  } catch (error) {
    console.error('Create form failed:', error);
    res.status(500).json({ error: 'Failed to create form.' });
  }
});

router.patch('/forms/:id', requirePermission('create_forms'), async (req: AuthRequest, res) => {
  try {
    const orgId = getOrgIdOrFail(req);
    if (!orgId) return res.status(400).json({ error: 'Organization scope missing.' });

    const [existing] = await db
      .select()
      .from(forms)
      .where(and(eq(forms.id, req.params.id), eq(forms.organizationId, orgId)))
      .limit(1);
    if (!existing) return res.status(404).json({ error: 'Form not found.' });

    const { name, description, schemaJson, status } = req.body || {};
    const nextVersion = schemaJson ? existing.version + 1 : existing.version;

    const [updated] = await db
      .update(forms)
      .set({
        name: name !== undefined ? String(name).trim() : existing.name,
        description: description !== undefined ? String(description).trim() : existing.description,
        schemaJson: schemaJson !== undefined ? (schemaJson as FormSchemaJson) : existing.schemaJson,
        status: status !== undefined ? String(status) : existing.status,
        version: nextVersion,
        updatedAt: new Date(),
      })
      .where(and(eq(forms.id, existing.id), eq(forms.organizationId, orgId)))
      .returning();

    const [proj] = await db.select().from(projects).where(eq(projects.id, updated.projectId)).limit(1);

    await logAudit({
      organizationId: orgId,
      userId: req.effectiveUser?.id ?? null,
      action: 'form.update',
      entity: 'form',
      entityId: updated.id,
      ip: req.ip,
      meta: { name: updated.name, version: updated.version, status: updated.status },
    });

    if (updated.status === 'published' && proj) {
      void enqueueFormBackupIfEnabled({
        organizationId: orgId,
        projectId: proj.id,
        projectName: proj.name,
        form: updated,
        liveAccessToken: req.googleAccessToken,
      });
    }

    res.json({ ...updated, projectName: proj?.name || 'Project' });
  } catch (error) {
    console.error('Update form failed:', error);
    res.status(500).json({ error: 'Failed to update form.' });
  }
});

router.delete('/forms/:id', requirePermission('create_forms'), async (req: AuthRequest, res) => {
  try {
    const orgId = getOrgIdOrFail(req);
    if (!orgId) return res.status(400).json({ error: 'Organization scope missing.' });

    const [deleted] = await db
      .delete(forms)
      .where(and(eq(forms.id, req.params.id), eq(forms.organizationId, orgId)))
      .returning();
    if (!deleted) return res.status(404).json({ error: 'Form not found.' });

    res.json({ deleted: true });
  } catch (error) {
    console.error('Delete form failed:', error);
    res.status(500).json({ error: 'Failed to delete form.' });
  }
});

/**
 * FORM ASSIGNMENTS (Project, District, Taluka, Village, Specific Staff / Field Staff, Deadline, Availability, Limits)
 */
router.get('/forms/:id/assignments', requirePermission('assign_forms', 'create_forms'), async (req: AuthRequest, res) => {
  try {
    const orgId = getOrgIdOrFail(req);
    if (!orgId) return res.status(400).json({ error: 'Organization scope missing.' });

    const [rows, orgUsers, orgProjects] = await Promise.all([
      db
        .select()
        .from(formAssignments)
        .where(and(eq(formAssignments.formId, req.params.id), eq(formAssignments.organizationId, orgId)))
        .orderBy(desc(formAssignments.createdAt)),
      db.select({ id: users.id, name: users.name, email: users.email, role: users.role }).from(users).where(eq(users.organizationId, orgId)),
      db.select({ id: projects.id, name: projects.name }).from(projects).where(eq(projects.organizationId, orgId)),
    ]);

    const uMap = new Map(orgUsers.map((u) => [u.id, u]));
    const pMap = new Map(orgProjects.map((p) => [p.id, p.name]));

    res.json(
      rows.map((r) => ({
        ...r,
        projectName: pMap.get(r.projectId) || 'Project',
        assignedUserName: r.assignedUserId ? uMap.get(r.assignedUserId)?.name || 'Staff' : null,
        assignedUserRole: r.assignedUserId ? uMap.get(r.assignedUserId)?.role || null : null,
      }))
    );
  } catch (error) {
    console.error('Load form assignments failed:', error);
    res.status(500).json({ error: 'Failed to load form assignments.' });
  }
});

router.post('/forms/:id/assignments', requirePermission('assign_forms', 'create_forms'), async (req: AuthRequest, res) => {
  try {
    const orgId = getOrgIdOrFail(req);
    if (!orgId) return res.status(400).json({ error: 'Organization scope missing.' });

    const [formRow] = await db
      .select()
      .from(forms)
      .where(and(eq(forms.id, req.params.id), eq(forms.organizationId, orgId)))
      .limit(1);
    if (!formRow) return res.status(404).json({ error: 'Form not found.' });

    const {
      projectId,
      assignedUserIds = [],
      assignedUserId,
      targetRole,
      district,
      taluka,
      village,
      submissionDeadline,
      availableFrom,
      availableUntil,
      maxSubmissions,
    } = req.body || {};

    const resolvedProjectId = projectId || formRow.projectId;
    const userIdsToAssign: Array<string | null> =
      Array.isArray(assignedUserIds) && assignedUserIds.length > 0
        ? assignedUserIds.map(String)
        : assignedUserId
          ? [String(assignedUserId)]
          : [null];

    const createdRows = [];
    for (const uid of userIdsToAssign) {
      const [created] = await db
        .insert(formAssignments)
        .values({
          organizationId: orgId,
          formId: formRow.id,
          projectId: resolvedProjectId,
          assignedUserId: uid,
          targetRole: targetRole ? String(targetRole) : null,
          district: district ? String(district).trim() : null,
          taluka: taluka ? String(taluka).trim() : null,
          village: village ? String(village).trim() : null,
          submissionDeadline: submissionDeadline ? new Date(String(submissionDeadline)) : null,
          availableFrom: availableFrom ? new Date(String(availableFrom)) : null,
          availableUntil: availableUntil ? new Date(String(availableUntil)) : null,
          maxSubmissions: maxSubmissions !== undefined && maxSubmissions !== '' && maxSubmissions !== null
            ? Math.max(1, Number(maxSubmissions))
            : null,
          isActive: true,
          assignedBy: req.effectiveUser?.id ?? null,
        })
        .returning();
      createdRows.push(created);
    }

    await logAudit({
      organizationId: orgId,
      userId: req.effectiveUser?.id ?? null,
      action: 'form.assign',
      entity: 'form_assignment',
      entityId: formRow.id,
      ip: req.ip,
      meta: { count: createdRows.length, district, taluka, village, submissionDeadline },
    });

    res.status(201).json(createdRows);
  } catch (error) {
    console.error('Create form assignment failed:', error);
    res.status(500).json({ error: 'Failed to assign form.' });
  }
});

router.delete('/forms/:id/assignments/:assignmentId', requirePermission('assign_forms', 'create_forms'), async (req: AuthRequest, res) => {
  try {
    const orgId = getOrgIdOrFail(req);
    if (!orgId) return res.status(400).json({ error: 'Organization scope missing.' });

    const [deleted] = await db
      .delete(formAssignments)
      .where(
        and(
          eq(formAssignments.id, req.params.assignmentId),
          eq(formAssignments.formId, req.params.id),
          eq(formAssignments.organizationId, orgId)
        )
      )
      .returning();
    if (!deleted) return res.status(404).json({ error: 'Assignment not found.' });

    res.json({ deleted: true });
  } catch (error) {
    console.error('Delete assignment failed:', error);
    res.status(500).json({ error: 'Failed to remove form assignment.' });
  }
});

/**
 * SUBMISSIONS: LIST, STATUS UPDATE (WITH REVIEW NOTES), BULK IMPORT, EXCEL EXPORT
 */
router.get('/submissions', requirePermission('view_all_submissions', 'fill_forms'), async (req: AuthRequest, res) => {
  try {
    const orgId = getOrgIdOrFail(req);
    if (!orgId) return res.status(400).json({ error: 'Organization scope missing.' });

    const projectId = typeof req.query.projectId === 'string' && req.query.projectId !== 'all' ? req.query.projectId : null;
    const formId = typeof req.query.formId === 'string' && req.query.formId !== 'all' ? req.query.formId : null;
    const statusFilter = typeof req.query.status === 'string' && req.query.status !== 'all' ? req.query.status : null;
    const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
    const page = Math.max(1, Number(req.query.page) || 1);
    const pageSize = Math.min(100, Math.max(5, Number(req.query.pageSize) || 15));

    const [orgSubs, orgProjects, orgForms, orgUsers] = await Promise.all([
      db.select().from(submissions).where(eq(submissions.organizationId, orgId)).orderBy(desc(submissions.createdAt)),
      db.select().from(projects).where(eq(projects.organizationId, orgId)),
      db.select().from(forms).where(eq(forms.organizationId, orgId)),
      db.select({ id: users.id, name: users.name, email: users.email }).from(users).where(eq(users.organizationId, orgId)),
    ]);

    const projMap = new Map(orgProjects.map((p) => [p.id, p.name]));
    const formMap = new Map(orgForms.map((f) => [f.id, f.name]));
    const userMap = new Map(orgUsers.map((u) => [u.id, u.name]));

    let rows = orgSubs;
    const canViewAll = req.effectiveUser?.permissions?.includes('view_all_submissions');
    if (isFieldRole(req.effectiveUser?.role) || !canViewAll) {
      rows = rows.filter((s) => s.createdBy === req.effectiveUser!.id);
    }
    if (projectId) rows = rows.filter((s) => s.projectId === projectId);
    if (formId) rows = rows.filter((s) => s.formId === formId);
    if (statusFilter) rows = rows.filter((s) => s.status === statusFilter);

    let enriched = rows.map((s) => ({
      ...s,
      projectName: projMap.get(s.projectId) || 'Project',
      formName: formMap.get(s.formId) || 'Form',
      collectorName: userMap.get(s.createdBy) || 'Field Staff',
    }));

    if (search) {
      enriched = enriched.filter((r) => {
        const hay = `${r.projectName} ${r.formName} ${r.collectorName} ${r.status} ${JSON.stringify(r.payloadJson)}`.toLowerCase();
        return hay.includes(search);
      });
    }

    const total = enriched.length;
    const paged = enriched.slice((page - 1) * pageSize, page * pageSize);

    res.json({
      items: paged,
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    });
  } catch (error) {
    console.error('List submissions failed:', error);
    res.status(500).json({ error: 'Failed to load submissions.' });
  }
});

router.patch('/submissions/:id', requirePermission('verify_submissions'), async (req: AuthRequest, res) => {
  try {
    const orgId = getOrgIdOrFail(req);
    if (!orgId) return res.status(400).json({ error: 'Organization scope missing.' });

    const { status, reviewNotes } = req.body || {};
    if (!['submitted', 'verified', 'flagged', 'rejected', 'needs_correction'].includes(String(status))) {
      return res.status(400).json({ error: 'Invalid submission status.' });
    }

    const [updated] = await db
      .update(submissions)
      .set({
        status: String(status),
        reviewNotes: reviewNotes !== undefined ? String(reviewNotes).trim() || null : undefined,
        updatedAt: new Date(),
      })
      .where(and(eq(submissions.id, req.params.id), eq(submissions.organizationId, orgId)))
      .returning();

    if (!updated) return res.status(404).json({ error: 'Submission not found.' });

    await logAudit({
      organizationId: orgId,
      userId: req.effectiveUser?.id ?? null,
      action: 'submission.status_change',
      entity: 'submission',
      entityId: updated.id,
      ip: req.ip,
      meta: { status: updated.status, hasNotes: Boolean(updated.reviewNotes) },
    });

    res.json(updated);
  } catch (error) {
    console.error('Update submission failed:', error);
    res.status(500).json({ error: 'Failed to update submission.' });
  }
});

router.delete('/submissions/:id', requirePermission('verify_submissions'), async (req: AuthRequest, res) => {
  try {
    const orgId = getOrgIdOrFail(req);
    if (!orgId) return res.status(400).json({ error: 'Organization scope missing.' });

    const [deleted] = await db
      .delete(submissions)
      .where(and(eq(submissions.id, req.params.id), eq(submissions.organizationId, orgId)))
      .returning();
    if (!deleted) return res.status(404).json({ error: 'Submission not found.' });

    await logAudit({
      organizationId: orgId,
      userId: req.effectiveUser?.id ?? null,
      action: 'submission.delete',
      entity: 'submission',
      entityId: deleted.id,
      ip: req.ip,
    });

    res.json({ deleted: true });
  } catch (error) {
    console.error('Delete submission failed:', error);
    res.status(500).json({ error: 'Failed to delete submission.' });
  }
});

router.post('/submissions/import', requirePermission('import_data'), async (req: AuthRequest, res) => {
  try {
    const orgId = getOrgIdOrFail(req);
    if (!orgId) return res.status(400).json({ error: 'Organization scope missing.' });

    const { projectId, formId, rows } = req.body || {};
    if (!projectId || !formId || !Array.isArray(rows) || rows.length === 0) {
      return res.status(400).json({ error: 'Project, form, and at least one row are required.' });
    }
    if (rows.length > 500) {
      return res.status(400).json({ error: 'Maximum 500 rows per batch import.' });
    }

    const [form] = await db
      .select()
      .from(forms)
      .where(and(eq(forms.id, formId), eq(forms.organizationId, orgId), eq(forms.projectId, projectId)))
      .limit(1);
    if (!form) return res.status(404).json({ error: 'Form not found for this project.' });

    const now = new Date();
    const insertValues = rows.map((row: Record<string, unknown>) => ({
      organizationId: orgId,
      projectId,
      formId,
      createdBy: req.effectiveUser!.id,
      payloadJson: row.payload && typeof row.payload === 'object' ? (row.payload as Record<string, unknown>) : row,
      gpsLat: typeof row.gps_lat === 'number' ? row.gps_lat : null,
      gpsLng: typeof row.gps_lng === 'number' ? row.gps_lng : null,
      status: 'verified',
      clientUuid: crypto.randomUUID(),
      syncedAt: now,
    }));

    const inserted = await db.insert(submissions).values(insertValues).returning({ id: submissions.id });

    await logAudit({
      organizationId: orgId,
      userId: req.effectiveUser?.id ?? null,
      action: 'submission.bulk_import',
      entity: 'submission',
      entityId: formId,
      ip: req.ip,
      meta: { importedCount: inserted.length, projectId },
    });

    res.status(201).json({ importedCount: inserted.length });
  } catch (error) {
    console.error('Bulk import failed:', error);
    res.status(500).json({ error: 'Failed to import records.' });
  }
});

router.get('/submissions/export', requirePermission('view_all_submissions', 'view_reports'), async (req: AuthRequest, res) => {
  try {
    const orgId = getOrgIdOrFail(req);
    if (!orgId) return res.status(400).json({ error: 'Organization scope missing.' });

    const projectId = typeof req.query.projectId === 'string' && req.query.projectId !== 'all' ? req.query.projectId : null;

    const [[org], orgProjects, orgForms, orgUsers, orgSubs] = await Promise.all([
      db.select().from(organizations).where(eq(organizations.id, orgId)).limit(1),
      db.select().from(projects).where(eq(projects.organizationId, orgId)),
      db.select().from(forms).where(eq(forms.organizationId, orgId)),
      db.select().from(users).where(eq(users.organizationId, orgId)),
      db.select().from(submissions).where(eq(submissions.organizationId, orgId)).orderBy(desc(submissions.createdAt)),
    ]);

    const projMap = new Map(orgProjects.map((p) => [p.id, p.name]));
    const formMap = new Map(orgForms.map((f) => [f.id, f.name]));
    const userMap = new Map(orgUsers.map((u) => [u.id, u.name]));

    const filtered = projectId ? orgSubs.filter((s) => s.projectId === projectId) : orgSubs;
    const projectLabel = projectId ? projMap.get(projectId) || 'Project' : 'All Projects';

    const buffer = await buildSubmissionsWorkbookBuffer(
      org?.name || 'NGO',
      projectLabel,
      filtered.map((s) => ({
        id: s.id,
        clientUuid: s.clientUuid,
        projectName: projMap.get(s.projectId) || 'Project',
        formName: formMap.get(s.formId) || 'Form',
        submittedBy: userMap.get(s.createdBy) || 'Field Staff',
        status: s.status,
        gpsLat: s.gpsLat,
        gpsLng: s.gpsLng,
        createdAt: s.createdAt,
        syncedAt: s.syncedAt,
        payloadJson: s.payloadJson || {},
      }))
    );

    const filename = `submissions_${new Date().toISOString().slice(0, 10)}.xlsx`;
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(buffer);
  } catch (error) {
    console.error('Export submissions failed:', error);
    res.status(500).json({ error: 'Failed to export Excel workbook.' });
  }
});

/**
 * POST /api/sync
 * Offline-first batch sync endpoint with strict client_uuid idempotency & form assignment enforcement.
 */
router.post('/sync', requirePermission('fill_forms'), async (req: AuthRequest, res) => {
  try {
    const orgId = getOrgIdOrFail(req);
    if (!orgId) return res.status(400).json({ error: 'Organization scope missing.' });

    const items = Array.isArray(req.body?.submissions) ? req.body.submissions : [];
    if (items.length === 0) {
      return res.json({ acked: [], failed: [], syncedAt: new Date().toISOString() });
    }

    const assignedIds = await getAssignedProjectIds(req);
    const orgAssignments = await db
      .select()
      .from(formAssignments)
      .where(eq(formAssignments.organizationId, orgId));

    const acked: Array<{ clientUuid: string; serverId: string; deduplicated: boolean }> = [];
    const failed: Array<{ clientUuid: string; error: string }> = [];

    for (const item of items) {
      const clientUuid = String(item.clientUuid || '').trim();
      const projectId = String(item.projectId || '').trim();
      const formId = String(item.formId || '').trim();

      if (!clientUuid || !projectId || !formId) {
        failed.push({ clientUuid: clientUuid || 'unknown', error: 'Missing clientUuid, projectId, or formId.' });
        continue;
      }

      if (isFieldRole(req.effectiveUser?.role)) {
        const match = matchFormAssignmentsForUser(
          formId,
          projectId,
          orgAssignments,
          req.effectiveUser!,
          assignedIds
        );
        if (!match.allowed) {
          failed.push({ clientUuid, error: 'Form is not assigned to your field account.' });
          continue;
        }
      }

      try {
        const existing = await db
          .select({ id: submissions.id })
          .from(submissions)
          .where(and(eq(submissions.organizationId, orgId), eq(submissions.clientUuid, clientUuid)))
          .limit(1);

        if (existing[0]) {
          acked.push({ clientUuid, serverId: existing[0].id, deduplicated: true });
          continue;
        }

        const [created] = await db
          .insert(submissions)
          .values({
            organizationId: orgId,
            projectId,
            formId,
            createdBy: req.effectiveUser!.id,
            payloadJson: item.payloadJson && typeof item.payloadJson === 'object' ? item.payloadJson : {},
            gpsLat: typeof item.gpsLat === 'number' ? item.gpsLat : null,
            gpsLng: typeof item.gpsLng === 'number' ? item.gpsLng : null,
            status: 'submitted',
            clientUuid,
            syncedAt: new Date(),
            createdAt: item.createdAt ? new Date(item.createdAt) : new Date(),
          })
          .returning();

        if (Array.isArray(item.attachments)) {
          for (const att of item.attachments) {
            try {
              validateAttachmentUpload(
                String(att.fileName || 'photo.jpg'),
                String(att.fileType || 'image/jpeg'),
                Number(att.sizeBytes || 1024)
              );
              await db.insert(submissionFiles).values({
                organizationId: orgId,
                submissionId: created.id,
                fileName: String(att.fileName || 'photo.jpg'),
                fileUrl: String(att.fileUrl || 'inline://captured'),
                fileType: String(att.fileType || 'image/jpeg'),
                sizeBytes: Number(att.sizeBytes || 1024),
              });
            } catch (attErr) {
              console.warn('Skipped invalid attachment:', attErr);
            }
          }
        }

        acked.push({ clientUuid, serverId: created.id, deduplicated: false });
      } catch (rowErr) {
        console.error('Sync item error:', rowErr);
        failed.push({ clientUuid, error: 'Failed to persist submission.' });
      }
    }

    if (acked.length > 0) {
      await logAudit({
        organizationId: orgId,
        userId: req.effectiveUser?.id ?? null,
        action: 'submission.sync',
        entity: 'submission',
        entityId: acked[0].serverId,
        ip: req.ip,
        meta: { batchSize: items.length, ackedCount: acked.length, failedCount: failed.length },
      });
    }

    res.json({
      acked,
      failed,
      syncedAt: new Date().toISOString(),
    });
  } catch (error) {
    console.error('Batch sync failed:', error);
    res.status(500).json({ error: 'Offline batch sync failed.' });
  }
});

/**
 * REPORTS: LIST, GENERATE, SCHEDULE
 */
router.get('/reports', requirePermission('view_reports', 'generate_reports'), async (req: AuthRequest, res) => {
  try {
    const orgId = getOrgIdOrFail(req);
    if (!orgId) return res.status(400).json({ error: 'Organization scope missing.' });

    const [orgReports, orgProjects] = await Promise.all([
      db.select().from(reports).where(eq(reports.organizationId, orgId)).orderBy(desc(reports.createdAt)),
      db.select().from(projects).where(eq(projects.organizationId, orgId)),
    ]);

    const projMap = new Map(orgProjects.map((p) => [p.id, p.name]));

    res.json(
      orgReports.map((r) => ({
        ...r,
        projectName: r.projectId ? projMap.get(r.projectId) || 'Project' : 'All Organization Projects',
      }))
    );
  } catch (error) {
    console.error('List reports failed:', error);
    res.status(500).json({ error: 'Failed to load reports.' });
  }
});

router.post('/reports', requirePermission('generate_reports'), async (req: AuthRequest, res) => {
  try {
    const orgId = getOrgIdOrFail(req);
    if (!orgId) return res.status(400).json({ error: 'Organization scope missing.' });

    const { name, projectId, type = 'pdf', scheduledCron = null, paramsJson = {} } = req.body || {};
    if (!name) return res.status(400).json({ error: 'Report name is required.' });

    const [created] = await db
      .insert(reports)
      .values({
        organizationId: orgId,
        projectId: projectId && projectId !== 'all' ? String(projectId) : null,
        name: String(name).trim(),
        type: String(type),
        scheduledCron: scheduledCron ? String(scheduledCron) : null,
        paramsJson,
        createdBy: req.effectiveUser?.id ?? null,
      })
      .returning();

    await logAudit({
      organizationId: orgId,
      userId: req.effectiveUser?.id ?? null,
      action: 'report.generate',
      entity: 'report',
      entityId: created.id,
      ip: req.ip,
      meta: { name: created.name, type: created.type, scheduledCron: created.scheduledCron },
    });

    res.status(201).json(created);
  } catch (error) {
    console.error('Create report failed:', error);
    res.status(500).json({ error: 'Failed to create report.' });
  }
});

/**
 * STAFF & FIELD STAFF MANAGEMENT (Strictly scoped to NGO Admin's own organization)
 */
router.get('/users', requirePermission('manage_staff', 'assign_forms', 'manage_projects'), async (req: AuthRequest, res) => {
  try {
    const orgId = getOrgIdOrFail(req);
    if (!orgId) return res.status(400).json({ error: 'Organization scope missing.' });

    const [orgUsers, members, orgProjects] = await Promise.all([
      db.select().from(users).where(eq(users.organizationId, orgId)).orderBy(desc(users.createdAt)),
      db.select().from(projectMembers).where(eq(projectMembers.organizationId, orgId)),
      db.select().from(projects).where(eq(projects.organizationId, orgId)),
    ]);

    const projMap = new Map(orgProjects.map((p) => [p.id, p.name]));

    res.json(
      orgUsers.map((u) => ({
        id: u.id,
        name: u.name,
        username: u.username,
        email: u.email.endsWith('@field.sevamis.local') ? '' : u.email,
        loginEmail: u.email,
        phone: u.phone,
        phoneNormalized: u.phoneNormalized,
        role: u.role,
        designation: u.designation,
        department: u.department,
        assignedDistrict: u.assignedDistrict,
        assignedTaluka: u.assignedTaluka,
        assignedVillages: Array.isArray(u.assignedVillages) ? u.assignedVillages : [],
        status: u.status,
        mustChangePassword: u.mustChangePassword,
        failedLoginAttempts: u.failedLoginAttempts,
        lockedUntil: u.lockedUntil,
        lastLoginAt: u.lastLoginAt,
        createdAt: u.createdAt,
        assignedProjects: members
          .filter((m) => m.userId === u.id)
          .map((m) => ({ projectId: m.projectId, projectName: projMap.get(m.projectId) || 'Project' })),
      }))
    );
  } catch (error) {
    console.error('List org users failed:', error);
    res.status(500).json({ error: 'Failed to load staff members.' });
  }
});

router.post('/users', requirePermission('manage_staff'), async (req: AuthRequest, res) => {
  try {
    const orgId = getOrgIdOrFail(req);
    if (!orgId) return res.status(400).json({ error: 'Organization scope missing.' });

    const {
      name,
      email,
      phone,
      role = 'FIELD_USER',
      designation,
      department,
      assignedDistrict,
      assignedTaluka,
      assignedVillages = [],
      projectIds = [],
      initialPassword,
      status = 'active',
    } = req.body || {};

    if (!name || !String(name).trim()) {
      return res.status(400).json({ error: 'Full Name is required.' });
    }

    const roleStr = String(role) as AppRole;
    if (!ORG_ASSIGNABLE_ROLES.includes(roleStr)) {
      return res.status(400).json({ error: 'Invalid role for organization staff.' });
    }

    const cleanEmailInput = email ? String(email).toLowerCase().trim() : '';
    const cleanPhoneInput = phone ? String(phone).trim() : '';
    const normalizedPhone = normalizePhoneNumber(cleanPhoneInput);

    // Email is optional for Field Staff when a valid unique mobile number is supplied
    if (!cleanEmailInput && !normalizedPhone) {
      return res.status(400).json({
        error: 'Provide either a valid Email ID or a valid Mobile Number (required for mobile login).',
      });
    }
    if (!isFieldRole(roleStr) && !cleanEmailInput) {
      return res.status(400).json({
        error: 'Email ID is required for non-field staff roles.',
      });
    }
    if (cleanPhoneInput && !normalizedPhone) {
      return res.status(400).json({
        error: 'Invalid mobile number. Enter 10 digits (defaults to +91) or full international format (e.g., +919876543210).',
      });
    }

    // Password handling: NGO Admin sets initial password (hashed with bcrypt 12, mustChangePassword = true)
    let passwordHash: string;
    let mustChangePassword = false;
    if (initialPassword && String(initialPassword).trim().length > 0) {
      const pwdErr = validatePasswordStrength(String(initialPassword));
      if (pwdErr) return res.status(400).json({ error: pwdErr });
      passwordHash = await bcrypt.hash(String(initialPassword), 12);
      mustChangePassword = true;
    } else {
      // Fallback for Google-only invited staff (unusable random password hash)
      passwordHash = await bcrypt.hash(crypto.randomBytes(24).toString('hex'), 12);
    }

    // Synthesize unique non-routable internal email if Field Staff uses mobile-only login
    const effectiveEmail =
      cleanEmailInput || `mobile.${normalizedPhone!.replace(/\D/g, '')}@field.sevamis.local`;

    // Enforce uniqueness across identity system (no duplicate accounts)
    const [existingEmail] = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, effectiveEmail))
      .limit(1);
    if (existingEmail) {
      return res.status(409).json({ error: 'An account with this Email ID already exists.' });
    }

    if (normalizedPhone) {
      const [existingPhone] = await db
        .select({ id: users.id })
        .from(users)
        .where(eq(users.phoneNormalized, normalizedPhone))
        .limit(1);
      if (existingPhone) {
        return res.status(409).json({
          error: `An account with mobile number ${normalizedPhone} already exists.`,
        });
      }
    }

    const villagesArray = Array.isArray(assignedVillages)
      ? assignedVillages.map((v) => String(v).trim()).filter(Boolean)
      : typeof assignedVillages === 'string'
        ? assignedVillages
            .split(',')
            .map((v) => v.trim())
            .filter(Boolean)
        : [];

    const validStatus = ['active', 'inactive', 'suspended', 'invited'].includes(String(status))
      ? String(status)
      : 'active';

    const [created] = await db
      .insert(users)
      .values({
        organizationId: orgId,
        name: String(name).trim(),
        email: effectiveEmail,
        phone: cleanPhoneInput || normalizedPhone || null,
        phoneNormalized: normalizedPhone,
        passwordHash,
        role: roleStr,
        designation: designation ? String(designation).trim() : null,
        department: department ? String(department).trim() : null,
        assignedDistrict: assignedDistrict ? String(assignedDistrict).trim() : null,
        assignedTaluka: assignedTaluka ? String(assignedTaluka).trim() : null,
        assignedVillages: villagesArray,
        status: validStatus,
        mustChangePassword,
      })
      .returning();

    if (Array.isArray(projectIds) && projectIds.length > 0) {
      const validProjects = await db
        .select({ id: projects.id })
        .from(projects)
        .where(and(eq(projects.organizationId, orgId), inArray(projects.id, projectIds)));
      for (const p of validProjects) {
        await db
          .insert(projectMembers)
          .values({
            projectId: p.id,
            userId: created.id,
            organizationId: orgId,
            roleInProject: isFieldRole(roleStr) ? 'collector' : 'staff',
          })
          .onConflictDoNothing();
      }
    }

    await logAudit({
      organizationId: orgId,
      userId: req.effectiveUser?.id ?? null,
      action: 'user.create',
      entity: 'user',
      entityId: created.id,
      ip: req.ip,
      meta: {
        role: created.role,
        hasEmail: Boolean(cleanEmailInput),
        hasMobile: Boolean(normalizedPhone),
        assignedProjectCount: Array.isArray(projectIds) ? projectIds.length : 0,
      },
    });

    res.status(201).json({
      id: created.id,
      name: created.name,
      email: created.email.endsWith('@field.sevamis.local') ? '' : created.email,
      phone: created.phone,
      phoneNormalized: created.phoneNormalized,
      role: created.role,
      designation: created.designation,
      department: created.department,
      assignedDistrict: created.assignedDistrict,
      assignedTaluka: created.assignedTaluka,
      assignedVillages: created.assignedVillages,
      status: created.status,
      mustChangePassword: created.mustChangePassword,
    });
  } catch (error: unknown) {
    console.error('Create staff member failed:', error);
    const msg =
      error instanceof Error && error.message.includes('unique')
        ? 'A staff account with this email or mobile number already exists.'
        : 'Failed to create staff account.';
    res.status(400).json({ error: msg });
  }
});

router.patch('/users/:id', requirePermission('manage_staff'), async (req: AuthRequest, res) => {
  try {
    const orgId = getOrgIdOrFail(req);
    if (!orgId) return res.status(400).json({ error: 'Organization scope missing.' });

    const [existing] = await db
      .select()
      .from(users)
      .where(and(eq(users.id, req.params.id), eq(users.organizationId, orgId)))
      .limit(1);
    if (!existing) return res.status(404).json({ error: 'Staff member not found.' });

    const {
      name,
      phone,
      status,
      role,
      designation,
      department,
      assignedDistrict,
      assignedTaluka,
      assignedVillages,
      projectIds,
      unlockAccount,
    } = req.body || {};

    const updates: Partial<typeof users.$inferInsert> = { updatedAt: new Date() };
    if (name !== undefined && String(name).trim()) updates.name = String(name).trim();
    if (designation !== undefined) updates.designation = String(designation).trim() || null;
    if (department !== undefined) updates.department = String(department).trim() || null;
    if (assignedDistrict !== undefined) updates.assignedDistrict = String(assignedDistrict).trim() || null;
    if (assignedTaluka !== undefined) updates.assignedTaluka = String(assignedTaluka).trim() || null;
    if (assignedVillages !== undefined) {
      updates.assignedVillages = Array.isArray(assignedVillages)
        ? assignedVillages.map((v) => String(v).trim()).filter(Boolean)
        : String(assignedVillages)
            .split(',')
            .map((v) => v.trim())
            .filter(Boolean);
    }
    if (phone !== undefined) {
      const cleanPhone = String(phone).trim();
      const norm = normalizePhoneNumber(cleanPhone);
      if (cleanPhone && !norm) {
        return res.status(400).json({ error: 'Invalid mobile number format.' });
      }
      if (norm && norm !== existing.phoneNormalized) {
        const [conflict] = await db
          .select({ id: users.id })
          .from(users)
          .where(eq(users.phoneNormalized, norm))
          .limit(1);
        if (conflict) {
          return res.status(409).json({ error: `Mobile number ${norm} is already assigned to another user.` });
        }
      }
      updates.phone = cleanPhone || null;
      updates.phoneNormalized = norm;
    }
    if (status && ['active', 'inactive', 'suspended', 'invited'].includes(String(status))) {
      updates.status = String(status);
    }
    if (role && ORG_ASSIGNABLE_ROLES.includes(String(role) as AppRole)) {
      updates.role = String(role);
    }
    if (unlockAccount) {
      updates.failedLoginAttempts = 0;
      updates.lockedUntil = null;
    }

    const [updated] = await db
      .update(users)
      .set(updates)
      .where(and(eq(users.id, req.params.id), eq(users.organizationId, orgId)))
      .returning();

    if (updated.status === 'inactive' || updated.status === 'suspended') {
      await revokeAllSessionsForUser(updated.id);
    }

    if (Array.isArray(projectIds)) {
      await db
        .delete(projectMembers)
        .where(and(eq(projectMembers.userId, updated.id), eq(projectMembers.organizationId, orgId)));
      if (projectIds.length > 0) {
        const validProjs = await db
          .select({ id: projects.id })
          .from(projects)
          .where(and(eq(projects.organizationId, orgId), inArray(projects.id, projectIds)));
        for (const p of validProjs) {
          await db
            .insert(projectMembers)
            .values({
              projectId: p.id,
              userId: updated.id,
              organizationId: orgId,
              roleInProject: isFieldRole(updated.role) ? 'collector' : 'staff',
            })
            .onConflictDoNothing();
        }
      }
    }

    await logAudit({
      organizationId: orgId,
      userId: req.effectiveUser?.id ?? null,
      action: 'user.update',
      entity: 'user',
      entityId: updated.id,
      ip: req.ip,
      meta: { status: updated.status, role: updated.role },
    });

    res.json({
      id: updated.id,
      name: updated.name,
      email: updated.email.endsWith('@field.sevamis.local') ? '' : updated.email,
      phone: updated.phone,
      phoneNormalized: updated.phoneNormalized,
      role: updated.role,
      status: updated.status,
    });
  } catch (error) {
    console.error('Update user failed:', error);
    res.status(500).json({ error: 'Failed to update staff member.' });
  }
});

router.post('/users/:id/reset-password', requirePermission('manage_staff'), async (req: AuthRequest, res) => {
  try {
    const orgId = getOrgIdOrFail(req);
    if (!orgId) return res.status(400).json({ error: 'Organization scope missing.' });

    const { newPassword, confirmPassword, requireChangeOnLogin = true } = req.body || {};
    if (!newPassword || String(newPassword) !== String(confirmPassword || newPassword)) {
      return res.status(400).json({ error: 'Password and confirmation must match.' });
    }
    const pwdErr = validatePasswordStrength(String(newPassword));
    if (pwdErr) return res.status(400).json({ error: pwdErr });

    const [target] = await db
      .select()
      .from(users)
      .where(and(eq(users.id, req.params.id), eq(users.organizationId, orgId)))
      .limit(1);
    if (!target) return res.status(404).json({ error: 'Staff member not found.' });

    const passwordHash = await bcrypt.hash(String(newPassword), 12);
    await db
      .update(users)
      .set({
        passwordHash,
        mustChangePassword: Boolean(requireChangeOnLogin),
        failedLoginAttempts: 0,
        lockedUntil: null,
        passwordChangedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(users.id, target.id));

    await revokeAllSessionsForUser(target.id);

    await logAudit({
      organizationId: orgId,
      userId: req.effectiveUser?.id ?? null,
      action: 'user.password_reset',
      entity: 'user',
      entityId: target.id,
      ip: req.ip,
      meta: { targetName: target.name, requireChangeOnLogin: Boolean(requireChangeOnLogin) },
    });

    res.json({ reset: true, userId: target.id });
  } catch (error) {
    console.error('Staff password reset failed:', error);
    res.status(500).json({ error: 'Failed to reset staff password.' });
  }
});

/**
 * ORGANIZATION-SCOPED ROLE PERMISSION MATRIX (bounded by Super Admin ceilings)
 */
router.get('/permissions', requirePermission('manage_permissions', 'manage_staff'), async (req: AuthRequest, res) => {
  try {
    const orgId = getOrgIdOrFail(req);
    if (!orgId) return res.status(400).json({ error: 'Organization scope missing.' });
    const matrix = await getPermissionMatrix(orgId);
    res.json(matrix);
  } catch (error) {
    console.error('Load org permissions failed:', error);
    res.status(500).json({ error: 'Failed to load role permissions.' });
  }
});

router.put('/permissions', requirePermission('manage_permissions'), async (req: AuthRequest, res) => {
  try {
    const orgId = getOrgIdOrFail(req);
    if (!orgId) return res.status(400).json({ error: 'Organization scope missing.' });

    const { role, permissions } = req.body || {};
    const validRole = CANONICAL_ROLES.find((r) => r.role === role && !r.isSystemOnly);
    if (!validRole || validRole.role === 'NGO_ADMIN') {
      return res.status(400).json({ error: 'Select a configurable staff role within your organization.' });
    }
    if (!Array.isArray(permissions)) {
      return res.status(400).json({ error: 'Permissions array is required.' });
    }

    // Intersect strictly with Super Admin's system-level ceiling for this role
    const currentMatrix = await getPermissionMatrix(orgId);
    const roleEntry = currentMatrix.roles.find((r) => r.role === role);
    const ceilingSet = new Set<string>(roleEntry?.ceiling || []);
    const allPermKeys = new Set<string>(ALL_PERMISSIONS.map((p) => p.key));
    const sanitized = permissions.filter(
      (p): p is string => typeof p === 'string' && allPermKeys.has(p) && ceilingSet.has(p)
    );

    const existing = await db
      .select()
      .from(rolePermissions)
      .where(and(eq(rolePermissions.organizationId, orgId), eq(rolePermissions.role, role as AppRole)))
      .limit(1);

    if (existing[0]) {
      await db
        .update(rolePermissions)
        .set({
          permissionsJson: sanitized,
          updatedBy: req.effectiveUser?.id ?? null,
          updatedAt: new Date(),
        })
        .where(eq(rolePermissions.id, existing[0].id));
    } else {
      await db.insert(rolePermissions).values({
        organizationId: orgId,
        role: role as AppRole,
        permissionsJson: sanitized,
        updatedBy: req.effectiveUser?.id ?? null,
      });
    }

    await logAudit({
      organizationId: orgId,
      userId: req.effectiveUser?.id ?? null,
      action: 'rbac.org_permissions_update',
      entity: 'role_permissions',
      entityId: String(role),
      ip: req.ip,
      meta: { role, permissionCount: sanitized.length },
    });

    const updated = await getPermissionMatrix(orgId);
    res.json(updated);
  } catch (error) {
    console.error('Update org permissions failed:', error);
    res.status(500).json({ error: 'Failed to update organization role permissions.' });
  }
});

/**
 * GET /api/login-history & GET /api/audit-logs (NGO Admin org-scoped)
 */
router.get('/login-history', requirePermission('view_org_audit', 'manage_staff'), async (req: AuthRequest, res) => {
  try {
    const orgId = getOrgIdOrFail(req);
    if (!orgId) return res.status(400).json({ error: 'Organization scope missing.' });

    const [logs, orgUsers] = await Promise.all([
      db
        .select()
        .from(loginAuditLogs)
        .where(eq(loginAuditLogs.organizationId, orgId))
        .orderBy(desc(loginAuditLogs.createdAt))
        .limit(60),
      db.select({ id: users.id, name: users.name, role: users.role }).from(users).where(eq(users.organizationId, orgId)),
    ]);

    const uMap = new Map(orgUsers.map((u) => [u.id, u]));
    res.json(
      logs.map((l) => ({
        ...l,
        userName: l.userId ? uMap.get(l.userId)?.name || 'Staff' : 'Unknown',
        userRole: l.userId ? uMap.get(l.userId)?.role || '' : '',
      }))
    );
  } catch (error) {
    console.error('Org login history failed:', error);
    res.status(500).json({ error: 'Failed to load login history.' });
  }
});

router.get('/audit-logs', requirePermission('view_org_audit'), async (req: AuthRequest, res) => {
  try {
    const orgId = getOrgIdOrFail(req);
    if (!orgId) return res.status(400).json({ error: 'Organization scope missing.' });

    const logs = await db
      .select()
      .from(auditLogs)
      .where(eq(auditLogs.organizationId, orgId))
      .orderBy(desc(auditLogs.createdAt))
      .limit(80);
    res.json(logs);
  } catch (error) {
    console.error('Org audit logs failed:', error);
    res.status(500).json({ error: 'Failed to load organization audit logs.' });
  }
});

export default router;
