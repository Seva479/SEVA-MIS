import { Router } from 'express';
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import {
  auditLogs,
  driveConnections,
  forms,
  organizations,
  projectMembers,
  projects,
  reports,
  submissionFiles,
  submissions,
  users,
  type FormSchemaJson,
} from '../../db/schema.ts';
import { requireRole, type AuthRequest } from '../middleware/auth.ts';
import { logAudit } from '../middleware/audit.ts';
import { buildSubmissionsWorkbookBuffer, validateAttachmentUpload } from '../services/export.service.ts';
import { enqueueFormBackupIfEnabled } from '../services/drive.service.ts';
import { computeDynamicFormImpact } from '../services/impact.service.ts';

const router = Router();

function getOrgIdOrFail(req: AuthRequest): string | null {
  if (req.effectiveUser?.organizationId) return req.effectiveUser.organizationId;
  return null;
}

/**
 * Helper: gets allowed project IDs for FIELD_USER, or null if NGO_ADMIN / SUPER_ADMIN (all org projects)
 */
async function getAssignedProjectIds(req: AuthRequest): Promise<string[] | null> {
  if (req.effectiveUser?.role !== 'FIELD_USER') return null;
  const rows = await db
    .select({ projectId: projectMembers.projectId })
    .from(projectMembers)
    .where(eq(projectMembers.userId, req.effectiveUser.id));
  return rows.map((r) => r.projectId);
}

/**
 * GET /api/dashboard?projectId=...&days=30
 * Project-scoped NGO Admin dashboard with KPIs, entries over time, category distributions,
 * GPS coordinates, and Last Drive Backup indicator.
 */
router.get('/dashboard', requireRole('NGO_ADMIN', 'FIELD_USER'), async (req: AuthRequest, res) => {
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

    if (req.effectiveUser?.role === 'FIELD_USER') {
      subRows = subRows.filter((s) => s.createdBy === req.effectiveUser!.id);
    }

    const projectMap = new Map(orgProjects.map((p) => [p.id, p.name]));
    const userMap = new Map(orgUsers.map((u) => [u.id, u.name]));
    const formMap = new Map(orgForms.map((f) => [f.id, f.name]));

    // Forms scoped to selected project (and field user's assigned projects if applicable)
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

    // Ensure selected formId belongs to the active project scope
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

    // Trend chart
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

    // Distribution chart (group by village / block / creek_zone / first categorical key)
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

    // GPS map points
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
        collector: userMap.get(s.createdBy) || 'Field User',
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

    // Strictly form- and project-driven dynamic impact calculation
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
        flaggedCount: rangedSubs.filter((s) => s.status === 'flagged').length,
        activeProjects: visibleProjects.filter((p) => p.status === 'active').length,
        publishedForms: scopedForms.filter((f) => f.status === 'published').length,
        fieldCollectors: orgUsers.filter((u) => u.role === 'FIELD_USER' && u.status === 'active').length,
        gpsCoveragePct: rangedSubs.length
          ? Math.round((gpsPoints.length / rangedSubs.length) * 100)
          : 0,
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
        collectorName: userMap.get(s.createdBy) || 'Field User',
        status: s.status,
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
 * PROJECTS CRUD + MEMBER ASSIGNMENTS
 */
router.get('/projects', requireRole('NGO_ADMIN', 'FIELD_USER'), async (req: AuthRequest, res) => {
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

router.post('/projects', requireRole('NGO_ADMIN'), async (req: AuthRequest, res) => {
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

router.patch('/projects/:id', requireRole('NGO_ADMIN'), async (req: AuthRequest, res) => {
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

router.delete('/projects/:id', requireRole('NGO_ADMIN'), async (req: AuthRequest, res) => {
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
 * FORMS CRUD + DRIVE AUTO-SYNC ON PUBLISH
 */
router.get('/forms', requireRole('NGO_ADMIN', 'FIELD_USER'), async (req: AuthRequest, res) => {
  try {
    const orgId = getOrgIdOrFail(req);
    if (!orgId) return res.status(400).json({ error: 'Organization scope missing.' });

    const projectId = typeof req.query.projectId === 'string' && req.query.projectId !== 'all' ? req.query.projectId : null;
    const assignedIds = await getAssignedProjectIds(req);

    const [orgForms, orgProjects] = await Promise.all([
      db.select().from(forms).where(eq(forms.organizationId, orgId)).orderBy(desc(forms.updatedAt)),
      db.select().from(projects).where(eq(projects.organizationId, orgId)),
    ]);

    const projMap = new Map(orgProjects.map((p) => [p.id, p.name]));

    let visible = orgForms;
    if (assignedIds !== null) {
      visible = visible.filter((f) => assignedIds.includes(f.projectId) && f.status === 'published');
    }
    if (projectId) {
      visible = visible.filter((f) => f.projectId === projectId);
    }

    res.json(
      visible.map((f) => ({
        ...f,
        projectName: projMap.get(f.projectId) || 'Project',
      }))
    );
  } catch (error) {
    console.error('List forms failed:', error);
    res.status(500).json({ error: 'Failed to load forms.' });
  }
});

router.post('/forms', requireRole('NGO_ADMIN'), async (req: AuthRequest, res) => {
  try {
    const orgId = getOrgIdOrFail(req);
    if (!orgId) return res.status(400).json({ error: 'Organization scope missing.' });

    const { projectId, name, description, schemaJson, status = 'published' } = req.body || {};
    if (!projectId || !name || !schemaJson?.fields) {
      return res.status(400).json({ error: 'Project, form name, and field schema are required.' });
    }

    // Verify project belongs to tenant
    const [proj] = await db
      .select()
      .from(projects)
      .where(and(eq(projects.id, projectId), eq(projects.organizationId, orgId)))
      .limit(1);
    if (!proj) return res.status(404).json({ error: 'Project not found in your organization.' });

    const [created] = await db
      .insert(forms)
      .values({
        organizationId: orgId,
        projectId,
        name: String(name).trim(),
        description: description ? String(description).trim() : null,
        schemaJson: schemaJson as FormSchemaJson,
        version: 1,
        status: String(status),
        createdBy: req.effectiveUser?.id ?? null,
      })
      .returning();

    await logAudit({
      organizationId: orgId,
      userId: req.effectiveUser?.id ?? null,
      action: 'form.create',
      entity: 'form',
      entityId: created.id,
      ip: req.ip,
      meta: { name: created.name, fieldCount: created.schemaJson.fields.length },
    });

    // Non-blocking auto-backup to NGO's Google Drive if connected
    void enqueueFormBackupIfEnabled({
      organizationId: orgId,
      projectId: proj.id,
      projectName: proj.name,
      form: created,
      liveAccessToken: req.googleAccessToken,
    });

    res.status(201).json({ ...created, projectName: proj.name });
  } catch (error) {
    console.error('Create form failed:', error);
    res.status(500).json({ error: 'Failed to create form.' });
  }
});

router.patch('/forms/:id', requireRole('NGO_ADMIN'), async (req: AuthRequest, res) => {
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

router.delete('/forms/:id', requireRole('NGO_ADMIN'), async (req: AuthRequest, res) => {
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
 * SUBMISSIONS: LIST, CREATE, STATUS UPDATE, BULK IMPORT, EXCEL EXPORT
 */
router.get('/submissions', requireRole('NGO_ADMIN', 'FIELD_USER'), async (req: AuthRequest, res) => {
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
    if (req.effectiveUser?.role === 'FIELD_USER') {
      rows = rows.filter((s) => s.createdBy === req.effectiveUser!.id);
    }
    if (projectId) rows = rows.filter((s) => s.projectId === projectId);
    if (formId) rows = rows.filter((s) => s.formId === formId);
    if (statusFilter) rows = rows.filter((s) => s.status === statusFilter);

    let enriched = rows.map((s) => ({
      ...s,
      projectName: projMap.get(s.projectId) || 'Project',
      formName: formMap.get(s.formId) || 'Form',
      collectorName: userMap.get(s.createdBy) || 'Field User',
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

router.patch('/submissions/:id', requireRole('NGO_ADMIN'), async (req: AuthRequest, res) => {
  try {
    const orgId = getOrgIdOrFail(req);
    if (!orgId) return res.status(400).json({ error: 'Organization scope missing.' });

    const { status } = req.body || {};
    if (!['submitted', 'verified', 'flagged', 'rejected'].includes(String(status))) {
      return res.status(400).json({ error: 'Invalid submission status.' });
    }

    const [updated] = await db
      .update(submissions)
      .set({ status: String(status), updatedAt: new Date() })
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
      meta: { status: updated.status },
    });

    res.json(updated);
  } catch (error) {
    console.error('Update submission failed:', error);
    res.status(500).json({ error: 'Failed to update submission.' });
  }
});

router.delete('/submissions/:id', requireRole('NGO_ADMIN'), async (req: AuthRequest, res) => {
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

/**
 * POST /api/submissions/import
 * Bulk CSV/Excel import wizard endpoint.
 */
router.post('/submissions/import', requireRole('NGO_ADMIN'), async (req: AuthRequest, res) => {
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

/**
 * GET /api/submissions/export
 * Downloads real ExcelJS (.xlsx) workbook of filtered submissions.
 */
router.get('/submissions/export', requireRole('NGO_ADMIN'), async (req: AuthRequest, res) => {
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
        submittedBy: userMap.get(s.createdBy) || 'Field User',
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
 * Offline-first batch sync endpoint with strict client_uuid idempotency!
 * Accepts array of offline submissions from Dexie IndexedDB and ACKs each client_uuid.
 */
router.post('/sync', requireRole('FIELD_USER', 'NGO_ADMIN'), async (req: AuthRequest, res) => {
  try {
    const orgId = getOrgIdOrFail(req);
    if (!orgId) return res.status(400).json({ error: 'Organization scope missing.' });

    const items = Array.isArray(req.body?.submissions) ? req.body.submissions : [];
    if (items.length === 0) {
      return res.json({ acked: [], failed: [], syncedAt: new Date().toISOString() });
    }

    const assignedIds = await getAssignedProjectIds(req);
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

      if (assignedIds !== null && !assignedIds.includes(projectId)) {
        failed.push({ clientUuid, error: 'Project not assigned to this field user.' });
        continue;
      }

      try {
        // Check idempotency first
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

        // Validate & record attachments metadata if included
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
 * REPORTS: LIST, GENERATE, SCHEDULE, DOWNLOAD
 */
router.get('/reports', requireRole('NGO_ADMIN'), async (req: AuthRequest, res) => {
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

router.post('/reports', requireRole('NGO_ADMIN'), async (req: AuthRequest, res) => {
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
 * USER MANAGEMENT (NGO_ADMIN scoped to own org)
 */
router.get('/users', requireRole('NGO_ADMIN'), async (req: AuthRequest, res) => {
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
        email: u.email,
        phone: u.phone,
        role: u.role,
        status: u.status,
        lastLoginAt: u.lastLoginAt,
        createdAt: u.createdAt,
        assignedProjects: members
          .filter((m) => m.userId === u.id)
          .map((m) => ({ projectId: m.projectId, projectName: projMap.get(m.projectId) || 'Project' })),
      }))
    );
  } catch (error) {
    console.error('List org users failed:', error);
    res.status(500).json({ error: 'Failed to load team members.' });
  }
});

router.post('/users', requireRole('NGO_ADMIN'), async (req: AuthRequest, res) => {
  try {
    const orgId = getOrgIdOrFail(req);
    if (!orgId) return res.status(400).json({ error: 'Organization scope missing.' });

    const { name, email, phone, role = 'FIELD_USER', projectIds = [] } = req.body || {};
    if (!name || !email) return res.status(400).json({ error: 'Name and email are required.' });
    if (!['NGO_ADMIN', 'FIELD_USER'].includes(String(role))) {
      return res.status(400).json({ error: 'Invalid role for organization member.' });
    }

    const passwordHash = await bcrypt.hash(`invite_${Date.now()}_${Math.random()}`, 12);

    const [created] = await db
      .insert(users)
      .values({
        organizationId: orgId,
        name: String(name).trim(),
        email: String(email).toLowerCase().trim(),
        phone: phone ? String(phone).trim() : null,
        passwordHash,
        role: String(role),
        status: 'invited',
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
            roleInProject: 'collector',
          })
          .onConflictDoNothing();
      }
    }

    await logAudit({
      organizationId: orgId,
      userId: req.effectiveUser?.id ?? null,
      action: 'user.invite',
      entity: 'user',
      entityId: created.id,
      ip: req.ip,
      meta: { email: created.email, role: created.role },
    });

    res.status(201).json({
      id: created.id,
      name: created.name,
      email: created.email,
      phone: created.phone,
      role: created.role,
      status: created.status,
    });
  } catch (error: unknown) {
    console.error('Invite user failed:', error);
    const msg = error instanceof Error && error.message.includes('unique')
      ? 'A user with this email already exists.'
      : 'Failed to invite team member.';
    res.status(400).json({ error: msg });
  }
});

router.patch('/users/:id', requireRole('NGO_ADMIN'), async (req: AuthRequest, res) => {
  try {
    const orgId = getOrgIdOrFail(req);
    if (!orgId) return res.status(400).json({ error: 'Organization scope missing.' });

    const { status, role, projectIds } = req.body || {};
    const updates: Partial<typeof users.$inferInsert> = { updatedAt: new Date() };
    if (status && ['active', 'inactive', 'suspended', 'invited'].includes(String(status))) {
      updates.status = String(status);
    }
    if (role && ['NGO_ADMIN', 'FIELD_USER'].includes(String(role))) {
      updates.role = String(role);
    }

    const [updated] = await db
      .update(users)
      .set(updates)
      .where(and(eq(users.id, req.params.id), eq(users.organizationId, orgId)))
      .returning();

    if (!updated) return res.status(404).json({ error: 'Team member not found.' });

    if (Array.isArray(projectIds)) {
      await db
        .delete(projectMembers)
        .where(and(eq(projectMembers.userId, updated.id), eq(projectMembers.organizationId, orgId)));
      for (const pid of projectIds) {
        await db
          .insert(projectMembers)
          .values({
            projectId: String(pid),
            userId: updated.id,
            organizationId: orgId,
            roleInProject: 'collector',
          })
          .onConflictDoNothing();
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
      email: updated.email,
      role: updated.role,
      status: updated.status,
    });
  } catch (error) {
    console.error('Update user failed:', error);
    res.status(500).json({ error: 'Failed to update team member.' });
  }
});

/**
 * GET /api/audit-logs (NGO_ADMIN org-scoped)
 */
router.get('/audit-logs', requireRole('NGO_ADMIN'), async (req: AuthRequest, res) => {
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
