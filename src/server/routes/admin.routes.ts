import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { and, desc, eq, ilike, or, sql } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import {
  auditLogs,
  driveConnections,
  driveSyncQueue,
  forms,
  organizations,
  projects,
  submissions,
  systemSettings,
  users,
} from '../../db/schema.ts';
import { requireRole, type AuthRequest } from '../middleware/auth.ts';
import { logAudit } from '../middleware/audit.ts';
import { computeDynamicFormImpact } from '../services/impact.service.ts';

const router = Router();

// All routes in this module require SUPER_ADMIN
router.use(requireRole('SUPER_ADMIN'));

/**
 * GET /api/admin/overview
 * Aggregated global KPIs, 30-day activity trend, and submissions per NGO.
 */
router.get('/overview', async (req: AuthRequest, res) => {
  try {
    const orgIdFilter = typeof req.query.organizationId === 'string' && req.query.organizationId !== 'all' ? req.query.organizationId : null;
    const projectIdFilter = typeof req.query.projectId === 'string' && req.query.projectId !== 'all' ? req.query.projectId : null;
    const formIdFilter = typeof req.query.formId === 'string' && req.query.formId !== 'all' ? req.query.formId : null;

    const [orgList, projectList, formList, userList, submissionList, driveConns] = await Promise.all([
      db.select().from(organizations),
      db.select().from(projects),
      db.select().from(forms),
      db.select().from(users),
      db.select().from(submissions).orderBy(desc(submissions.createdAt)),
      db.select().from(driveConnections),
    ]);

    const activeOrgs = orgList.filter((o) => o.status === 'active').length;
    const connectedDriveOrgs = driveConns.filter((d) => d.status === 'connected').length;

    // 30-day activity trend
    const trendMap = new Map<string, number>();
    for (let i = 29; i >= 0; i--) {
      const d = new Date(Date.now() - i * 86_400_000).toISOString().slice(0, 10);
      trendMap.set(d, 0);
    }
    for (const s of submissionList) {
      const day = new Date(s.createdAt).toISOString().slice(0, 10);
      if (trendMap.has(day)) {
        trendMap.set(day, (trendMap.get(day) || 0) + 1);
      }
    }
    const activityTrend = Array.from(trendMap.entries()).map(([date, count]) => ({
      date: date.slice(5),
      fullDate: date,
      submissions: count,
    }));

    // Submissions per NGO bar chart
    const submissionsPerNgo = orgList.map((org) => {
      const orgSubs = submissionList.filter((s) => s.organizationId === org.id);
      const orgUsers = userList.filter((u) => u.organizationId === org.id);
      const orgProjs = projectList.filter((p) => p.organizationId === org.id);
      const drive = driveConns.find((d) => d.organizationId === org.id);
      return {
        id: org.id,
        name: org.name,
        shortName: org.name.split(' ').slice(0, 2).join(' '),
        submissions: orgSubs.length,
        verified: orgSubs.filter((s) => s.status === 'verified').length,
        projects: orgProjs.length,
        users: orgUsers.length,
        driveConnected: drive?.status === 'connected',
      };
    });

    // Scoped dynamic form/project impact
    const filteredProjects = orgIdFilter
      ? projectList.filter((p) => p.organizationId === orgIdFilter)
      : projectList;
    const filteredForms = formList.filter((f) => {
      if (orgIdFilter && f.organizationId !== orgIdFilter) return false;
      if (projectIdFilter && f.projectId !== projectIdFilter) return false;
      return true;
    });
    const activeForm = formIdFilter ? filteredForms.find((f) => f.id === formIdFilter) || null : null;

    const filteredSubs = submissionList.filter((s) => {
      if (orgIdFilter && s.organizationId !== orgIdFilter) return false;
      if (projectIdFilter && s.projectId !== projectIdFilter) return false;
      if (activeForm && s.formId !== activeForm.id) return false;
      return true;
    });

    const projectMap = new Map(projectList.map((p) => [p.id, p.name]));
    const orgMap = new Map(orgList.map((o) => [o.id, o.name]));
    const scopeLabel = activeForm
      ? `${activeForm.name} · ${projectMap.get(activeForm.projectId) || ''}`
      : projectIdFilter
        ? `${projectMap.get(projectIdFilter) || 'Project'} · All Forms`
        : orgIdFilter
          ? `${orgMap.get(orgIdFilter) || 'Organization'} · All Projects`
          : 'All NGOs · All Projects & Forms';

    const dynamicImpact = computeDynamicFormImpact({
      rows: filteredSubs,
      forms: activeForm ? [activeForm] : filteredForms,
      projectMap,
      scopeLabel,
    });

    res.json({
      dynamicImpact,
      filters: {
        organizations: orgList.map((o) => ({ id: o.id, name: o.name })),
        projects: filteredProjects.map((p) => ({
          id: p.id,
          name: p.name,
          organizationId: p.organizationId,
          organizationName: orgMap.get(p.organizationId) || '',
        })),
        forms: filteredForms.map((f) => ({
          id: f.id,
          name: f.name,
          projectId: f.projectId,
          projectName: projectMap.get(f.projectId) || '',
        })),
      },
      kpis: {
        totalNgos: orgList.length,
        activeNgos: activeOrgs,
        totalProjects: projectList.length,
        totalUsers: userList.length,
        fieldUsers: userList.filter((u) => u.role === 'FIELD_USER').length,
        totalSubmissions: submissionList.length,
        verifiedRate: submissionList.length
          ? Math.round(
              (submissionList.filter((s) => s.status === 'verified').length / submissionList.length) * 100
            )
          : 0,
        connectedDriveOrgs,
      },
      activityTrend,
      submissionsPerNgo,
    });
  } catch (error) {
    console.error('Admin overview failed:', error);
    res.status(500).json({ error: 'Failed to load platform overview.' });
  }
});

/**
 * GET /api/admin/orgs
 * Searchable, paginated NGO list with counts and Drive connection status.
 */
router.get('/orgs', async (req: AuthRequest, res) => {
  try {
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
    const statusFilter = typeof req.query.status === 'string' ? req.query.status.trim() : 'all';
    const page = Math.max(1, Number(req.query.page) || 1);
    const pageSize = Math.min(50, Math.max(5, Number(req.query.pageSize) || 10));

    const whereConditions = [];
    if (search) {
      whereConditions.push(
        or(
          ilike(organizations.name, `%${search}%`),
          ilike(organizations.regNo, `%${search}%`),
          ilike(organizations.type, `%${search}%`)
        )
      );
    }
    if (statusFilter && statusFilter !== 'all') {
      whereConditions.push(eq(organizations.status, statusFilter));
    }

    const allOrgs =
      whereConditions.length > 0
        ? await db
            .select()
            .from(organizations)
            .where(and(...whereConditions))
            .orderBy(desc(organizations.createdAt))
        : await db.select().from(organizations).orderBy(desc(organizations.createdAt));

    const [allProjects, allUsers, allSubs, allDrives] = await Promise.all([
      db.select({ id: projects.id, organizationId: projects.organizationId }).from(projects),
      db.select({ id: users.id, organizationId: users.organizationId, role: users.role }).from(users),
      db.select({ id: submissions.id, organizationId: submissions.organizationId }).from(submissions),
      db.select().from(driveConnections),
    ]);

    const enriched = allOrgs.map((org) => {
      const drive = allDrives.find((d) => d.organizationId === org.id);
      return {
        ...org,
        projectCount: allProjects.filter((p) => p.organizationId === org.id).length,
        userCount: allUsers.filter((u) => u.organizationId === org.id).length,
        submissionCount: allSubs.filter((s) => s.organizationId === org.id).length,
        driveStatus: drive?.status || 'disconnected',
        driveAccountEmail: drive?.googleAccountEmail || null,
        lastDriveSyncAt: drive?.lastSyncAt || null,
      };
    });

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
    console.error('List orgs failed:', error);
    res.status(500).json({ error: 'Failed to list NGOs.' });
  }
});

/**
 * POST /api/admin/orgs
 * Creates a new NGO and its initial NGO Admin in a single database transaction.
 */
router.post('/orgs', async (req: AuthRequest, res) => {
  try {
    const {
      name,
      regNo,
      type,
      address,
      plan = 'starter',
      driveBackupEnabled = true,
      adminName,
      adminEmail,
      adminPhone,
    } = req.body || {};

    if (!name || !regNo || !type || !adminName || !adminEmail) {
      return res
        .status(400)
        .json({ error: 'NGO name, registration number, sector type, and initial admin name/email are required.' });
    }

    const quotaMap: Record<string, number> = {
      starter: 2048,
      growth: 10240,
      enterprise: 51200,
    };

    const tempPasswordHash = await bcrypt.hash(`invite_${Date.now()}_${Math.random()}`, 12);

    const created = await db.transaction(async (tx) => {
      const [newOrg] = await tx
        .insert(organizations)
        .values({
          name: String(name).trim(),
          regNo: String(regNo).trim(),
          type: String(type).trim(),
          address: address ? String(address).trim() : null,
          plan: String(plan),
          status: 'active',
          driveBackupEnabled: Boolean(driveBackupEnabled),
          storageQuotaMb: quotaMap[String(plan)] || 5120,
        })
        .returning();

      const [newAdmin] = await tx
        .insert(users)
        .values({
          organizationId: newOrg.id,
          name: String(adminName).trim(),
          email: String(adminEmail).toLowerCase().trim(),
          phone: adminPhone ? String(adminPhone).trim() : null,
          passwordHash: tempPasswordHash,
          role: 'NGO_ADMIN',
          status: 'invited',
        })
        .returning();

      return { organization: newOrg, admin: newAdmin };
    });

    await logAudit({
      organizationId: created.organization.id,
      userId: req.authUser?.id ?? null,
      action: 'org.create',
      entity: 'organization',
      entityId: created.organization.id,
      ip: req.ip,
      meta: {
        orgName: created.organization.name,
        plan: created.organization.plan,
        adminEmail: created.admin.email,
      },
    });

    res.status(201).json(created);
  } catch (error: unknown) {
    console.error('Create NGO failed:', error);
    const msg = error instanceof Error && error.message.includes('unique')
      ? 'An organization with this registration number or an admin with this email already exists.'
      : 'Failed to create organization.';
    res.status(400).json({ error: msg });
  }
});

/**
 * GET /api/admin/orgs/:id
 * Full NGO detail view (Info | Users | Projects | Usage | Drive).
 */
router.get('/orgs/:id', async (req: AuthRequest, res) => {
  try {
    const orgId = req.params.id;
    const [org] = await db.select().from(organizations).where(eq(organizations.id, orgId)).limit(1);
    if (!org) {
      return res.status(404).json({ error: 'Organization not found.' });
    }

    const [orgUsers, orgProjects, orgForms, orgSubs, driveConn, queueItems] = await Promise.all([
      db.select().from(users).where(eq(users.organizationId, orgId)).orderBy(desc(users.createdAt)),
      db.select().from(projects).where(eq(projects.organizationId, orgId)).orderBy(desc(projects.createdAt)),
      db.select().from(forms).where(eq(forms.organizationId, orgId)),
      db.select().from(submissions).where(eq(submissions.organizationId, orgId)),
      db.select().from(driveConnections).where(eq(driveConnections.organizationId, orgId)).limit(1),
      db
        .select()
        .from(driveSyncQueue)
        .where(eq(driveSyncQueue.organizationId, orgId))
        .orderBy(desc(driveSyncQueue.createdAt))
        .limit(20),
    ]);

    const drive = driveConn[0]
      ? {
          id: driveConn[0].id,
          googleAccountEmail: driveConn[0].googleAccountEmail,
          rootFolderId: driveConn[0].rootFolderId,
          rootFolderName: driveConn[0].rootFolderName,
          status: driveConn[0].status,
          syncPreferences: driveConn[0].syncPreferences,
          lastSyncAt: driveConn[0].lastSyncAt,
          storageWarning80pct: driveConn[0].storageWarning80pct,
          lastError: driveConn[0].lastError,
        }
      : null;

    res.json({
      organization: org,
      users: orgUsers.map((u) => ({
        id: u.id,
        name: u.name,
        email: u.email,
        phone: u.phone,
        role: u.role,
        status: u.status,
        lastLoginAt: u.lastLoginAt,
        createdAt: u.createdAt,
      })),
      projects: orgProjects.map((p) => ({
        ...p,
        formCount: orgForms.filter((f) => f.projectId === p.id).length,
        submissionCount: orgSubs.filter((s) => s.projectId === p.id).length,
      })),
      usage: {
        totalUsers: orgUsers.length,
        totalProjects: orgProjects.length,
        totalForms: orgForms.length,
        totalSubmissions: orgSubs.length,
        estimatedStorageMb: Math.max(12, Math.round(orgSubs.length * 1.4 + orgForms.length * 0.5)),
        storageQuotaMb: org.storageQuotaMb,
      },
      drive: {
        connection: drive,
        recentQueue: queueItems,
      },
    });
  } catch (error) {
    console.error('Get org detail failed:', error);
    res.status(500).json({ error: 'Failed to load NGO detail.' });
  }
});

/**
 * PATCH /api/admin/orgs/:id
 * Edit NGO info, suspend/activate, or toggle Drive backup feature flag.
 */
router.patch('/orgs/:id', async (req: AuthRequest, res) => {
  try {
    const orgId = req.params.id;
    const { name, type, address, plan, status, driveBackupEnabled, storageQuotaMb } = req.body || {};

    const updatePayload: Partial<typeof organizations.$inferInsert> = {
      updatedAt: new Date(),
    };
    if (name !== undefined) updatePayload.name = String(name).trim();
    if (type !== undefined) updatePayload.type = String(type).trim();
    if (address !== undefined) updatePayload.address = String(address).trim();
    if (plan !== undefined) updatePayload.plan = String(plan);
    if (status !== undefined) updatePayload.status = String(status);
    if (driveBackupEnabled !== undefined) updatePayload.driveBackupEnabled = Boolean(driveBackupEnabled);
    if (storageQuotaMb !== undefined) updatePayload.storageQuotaMb = Number(storageQuotaMb);

    const [updated] = await db
      .update(organizations)
      .set(updatePayload)
      .where(eq(organizations.id, orgId))
      .returning();

    if (!updated) {
      return res.status(404).json({ error: 'Organization not found.' });
    }

    await logAudit({
      organizationId: updated.id,
      userId: req.authUser?.id ?? null,
      action: 'org.update',
      entity: 'organization',
      entityId: updated.id,
      ip: req.ip,
      meta: {
        status: updated.status,
        plan: updated.plan,
        driveBackupEnabled: updated.driveBackupEnabled,
      },
    });

    res.json(updated);
  } catch (error) {
    console.error('Update org failed:', error);
    res.status(500).json({ error: 'Failed to update organization.' });
  }
});

/**
 * DELETE /api/admin/orgs/:id
 */
router.delete('/orgs/:id', async (req: AuthRequest, res) => {
  try {
    const orgId = req.params.id;
    const [deleted] = await db.delete(organizations).where(eq(organizations.id, orgId)).returning();
    if (!deleted) {
      return res.status(404).json({ error: 'Organization not found.' });
    }

    await logAudit({
      organizationId: null,
      userId: req.authUser?.id ?? null,
      action: 'org.delete',
      entity: 'organization',
      entityId: orgId,
      ip: req.ip,
      meta: { deletedOrgName: deleted.name },
    });

    res.json({ deleted: true, id: orgId });
  } catch (error) {
    console.error('Delete org failed:', error);
    res.status(500).json({ error: 'Failed to delete organization.' });
  }
});

/**
 * GET /api/admin/settings & PATCH /api/admin/settings
 */
router.get('/settings', async (_req: AuthRequest, res) => {
  try {
    const rows = await db.select().from(systemSettings);
    const settings: Record<string, unknown> = {};
    for (const r of rows) {
      settings[r.key] = r.valueJson;
    }
    res.json(settings);
  } catch (error) {
    console.error('Load settings failed:', error);
    res.status(500).json({ error: 'Failed to load system settings.' });
  }
});

router.patch('/settings', async (req: AuthRequest, res) => {
  try {
    const entries = Object.entries(req.body || {});
    for (const [key, val] of entries) {
      await db
        .insert(systemSettings)
        .values({
          key,
          valueJson: (typeof val === 'object' && val !== null ? val : { value: val }) as Record<string, unknown>,
          updatedBy: req.authUser?.id ?? null,
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: systemSettings.key,
          set: {
            valueJson: (typeof val === 'object' && val !== null ? val : { value: val }) as Record<string, unknown>,
            updatedBy: req.authUser?.id ?? null,
            updatedAt: new Date(),
          },
        });
    }

    await logAudit({
      organizationId: null,
      userId: req.authUser?.id ?? null,
      action: 'system.settings_update',
      entity: 'system_settings',
      entityId: entries.map(([k]) => k).join(','),
      ip: req.ip,
      meta: { keysUpdated: entries.map(([k]) => k) },
    });

    const rows = await db.select().from(systemSettings);
    const settings: Record<string, unknown> = {};
    for (const r of rows) settings[r.key] = r.valueJson;
    res.json(settings);
  } catch (error) {
    console.error('Update settings failed:', error);
    res.status(500).json({ error: 'Failed to update system settings.' });
  }
});

/**
 * GET /api/admin/audit-logs
 */
router.get('/audit-logs', async (req: AuthRequest, res) => {
  try {
    const limit = Math.min(200, Number(req.query.limit) || 100);
    const actionFilter = typeof req.query.action === 'string' ? req.query.action.trim() : '';

    const logs = actionFilter
      ? await db
          .select()
          .from(auditLogs)
          .where(ilike(auditLogs.action, `%${actionFilter}%`))
          .orderBy(desc(auditLogs.createdAt))
          .limit(limit)
      : await db.select().from(auditLogs).orderBy(desc(auditLogs.createdAt)).limit(limit);

    const [allOrgs, allUsers] = await Promise.all([
      db.select({ id: organizations.id, name: organizations.name }).from(organizations),
      db.select({ id: users.id, name: users.name, email: users.email }).from(users),
    ]);

    const orgMap = new Map(allOrgs.map((o) => [o.id, o.name]));
    const userMap = new Map(allUsers.map((u) => [u.id, u]));

    res.json(
      logs.map((l) => ({
        ...l,
        organizationName: l.organizationId ? orgMap.get(l.organizationId) || 'Unknown NGO' : 'Platform Global',
        userName: l.userId ? userMap.get(l.userId)?.name || 'System' : 'System',
        userEmail: l.userId ? userMap.get(l.userId)?.email || '' : '',
      }))
    );
  } catch (error) {
    console.error('Admin audit logs failed:', error);
    res.status(500).json({ error: 'Failed to load audit logs.' });
  }
});

// Keep sql import used cleanly for future query extensions
void sql;

export default router;
