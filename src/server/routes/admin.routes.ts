import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { and, desc, eq, ilike, isNull, or, sql } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import {
  auditLogs,
  driveConnections,
  driveSyncQueue,
  forms,
  loginAuditLogs,
  organizations,
  projects,
  rolePermissions,
  submissions,
  systemSettings,
  userSessions,
  users,
} from '../../db/schema.ts';
import {
  requireRole,
  revokeAllSessionsForUser,
  type AuthRequest,
} from '../middleware/auth.ts';
import { logAudit } from '../middleware/audit.ts';
import { computeDynamicFormImpact } from '../services/impact.service.ts';
import {
  ALL_PERMISSIONS,
  CANONICAL_ROLES,
  getPermissionMatrix,
  normalizePhoneNumber,
  validatePasswordStrength,
  type AppRole,
} from '../services/rbac.service.ts';

const router = Router();

// All routes in this module require SUPER_ADMIN
router.use(requireRole('SUPER_ADMIN'));

/**
 * GET /api/admin/overview
 * Aggregated global KPIs, 30-day activity trend, and submissions per NGO.
 */
router.get('/overview', async (req: AuthRequest, res) => {
  try {
    const orgIdFilter =
      typeof req.query.organizationId === 'string' && req.query.organizationId !== 'all'
        ? req.query.organizationId
        : null;
    const projectIdFilter =
      typeof req.query.projectId === 'string' && req.query.projectId !== 'all'
        ? req.query.projectId
        : null;
    const formIdFilter =
      typeof req.query.formId === 'string' && req.query.formId !== 'all' ? req.query.formId : null;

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
 * Searchable, paginated NGO list with counts, primary admin info, last login, and Drive status.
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
          ilike(organizations.type, `%${search}%`),
          ilike(organizations.district, `%${search}%`),
          ilike(organizations.state, `%${search}%`)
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
      db
        .select({
          id: users.id,
          organizationId: users.organizationId,
          role: users.role,
          email: users.email,
          name: users.name,
          lastLoginAt: users.lastLoginAt,
        })
        .from(users),
      db.select({ id: submissions.id, organizationId: submissions.organizationId }).from(submissions),
      db.select().from(driveConnections),
    ]);

    const enriched = allOrgs.map((org) => {
      const drive = allDrives.find((d) => d.organizationId === org.id);
      const orgUsers = allUsers.filter((u) => u.organizationId === org.id);
      const primaryAdmin = orgUsers.find((u) => u.role === 'NGO_ADMIN') || orgUsers[0] || null;
      const latestLogin = orgUsers
        .map((u) => (u.lastLoginAt ? new Date(u.lastLoginAt).getTime() : 0))
        .reduce((a, b) => Math.max(a, b), 0);

      return {
        ...org,
        projectCount: allProjects.filter((p) => p.organizationId === org.id).length,
        userCount: orgUsers.length,
        submissionCount: allSubs.filter((s) => s.organizationId === org.id).length,
        primaryAdminId: primaryAdmin?.id || null,
        primaryAdminEmail: primaryAdmin?.email || org.email || null,
        primaryAdminName: primaryAdmin?.name || org.contactPerson || null,
        lastLoginAt: latestLogin > 0 ? new Date(latestLogin).toISOString() : null,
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
 * Exclusively Super Admin: Creates a new NGO and its initial NGO Admin account with hashed initial password and mustChangePassword = true.
 */
router.post('/orgs', async (req: AuthRequest, res) => {
  try {
    const {
      name,
      regNo,
      type = 'Multi-Sector Social Development',
      email,
      phone,
      contactPerson,
      address,
      state,
      district,
      username,
      initialPassword,
      confirmPassword,
      status = 'active',
      plan = 'starter',
      subscriptionStatus = 'active',
      driveBackupEnabled = true,
      // backwards-compatible field aliases
      adminName,
      adminEmail,
      adminPhone,
    } = req.body || {};

    const resolvedOrgEmail = String(email || adminEmail || '').toLowerCase().trim();
    const resolvedContactName = String(contactPerson || adminName || '').trim();
    const resolvedPhone = String(phone || adminPhone || '').trim();
    const normalizedPhone = normalizePhoneNumber(resolvedPhone);
    const resolvedUsername = username ? String(username).toLowerCase().trim() : null;

    if (!name || !regNo || !resolvedOrgEmail || !resolvedContactName) {
      return res.status(400).json({
        error: 'NGO Name, Registration Number, Organization Email ID, and Contact Person Name are required.',
      });
    }

    if (!initialPassword || String(initialPassword) !== String(confirmPassword || initialPassword)) {
      return res.status(400).json({ error: 'Initial password and confirm password must match.' });
    }
    const pwdErr = validatePasswordStrength(String(initialPassword));
    if (pwdErr) {
      return res.status(400).json({ error: pwdErr });
    }

    if (resolvedPhone && !normalizedPhone) {
      return res.status(400).json({
        error: 'Please enter a valid mobile number (10 digits or international E.164 format e.g. +919876543210).',
      });
    }

    // Check uniqueness for email, normalized mobile, username, and regNo
    const [existingReg] = await db
      .select({ id: organizations.id })
      .from(organizations)
      .where(eq(organizations.regNo, String(regNo).trim()))
      .limit(1);
    if (existingReg) {
      return res.status(409).json({ error: 'An NGO with this registration number already exists.' });
    }

    const [existingEmail] = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, resolvedOrgEmail))
      .limit(1);
    if (existingEmail) {
      return res.status(409).json({ error: 'A user account with this Organization Email ID already exists.' });
    }

    if (normalizedPhone) {
      const [existingPhone] = await db
        .select({ id: users.id })
        .from(users)
        .where(eq(users.phoneNormalized, normalizedPhone))
        .limit(1);
      if (existingPhone) {
        return res.status(409).json({ error: 'A user account with this mobile number already exists.' });
      }
    }

    if (resolvedUsername) {
      const [existingUser] = await db
        .select({ id: users.id })
        .from(users)
        .where(eq(users.username, resolvedUsername))
        .limit(1);
      if (existingUser) {
        return res.status(409).json({ error: 'This username is already taken.' });
      }
    }

    const quotaMap: Record<string, number> = {
      starter: 2048,
      growth: 10240,
      enterprise: 51200,
    };

    const passwordHash = await bcrypt.hash(String(initialPassword), 12);
    const validStatus = ['active', 'inactive', 'suspended', 'blocked'].includes(String(status))
      ? String(status)
      : 'active';

    const created = await db.transaction(async (tx) => {
      const [newOrg] = await tx
        .insert(organizations)
        .values({
          name: String(name).trim(),
          regNo: String(regNo).trim(),
          type: String(type).trim(),
          email: resolvedOrgEmail,
          phone: normalizedPhone || resolvedPhone || null,
          contactPerson: resolvedContactName,
          address: address ? String(address).trim() : null,
          state: state ? String(state).trim() : null,
          district: district ? String(district).trim() : null,
          plan: String(plan),
          status: validStatus,
          subscriptionStatus: String(subscriptionStatus),
          driveBackupEnabled: Boolean(driveBackupEnabled),
          storageQuotaMb: quotaMap[String(plan)] || 5120,
        })
        .returning();

      const [newAdmin] = await tx
        .insert(users)
        .values({
          organizationId: newOrg.id,
          name: resolvedContactName,
          username: resolvedUsername,
          email: resolvedOrgEmail,
          phone: resolvedPhone || null,
          phoneNormalized: normalizedPhone,
          passwordHash,
          role: 'NGO_ADMIN',
          designation: 'NGO Administrator',
          department: 'Administration',
          assignedDistrict: district ? String(district).trim() : null,
          status: validStatus === 'active' ? 'active' : 'inactive',
          mustChangePassword: true,
        })
        .returning({
          id: users.id,
          organizationId: users.organizationId,
          name: users.name,
          username: users.username,
          email: users.email,
          phone: users.phone,
          phoneNormalized: users.phoneNormalized,
          role: users.role,
          status: users.status,
          mustChangePassword: users.mustChangePassword,
        });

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
        mustChangePassword: true,
      },
    });

    res.status(201).json(created);
  } catch (error: unknown) {
    console.error('Create NGO failed:', error);
    const msg =
      error instanceof Error && error.message.includes('unique')
        ? 'An organization with this registration number or an admin with this email already exists.'
        : 'Failed to create organization.';
    res.status(400).json({ error: msg });
  }
});

/**
 * GET /api/admin/orgs/:id
 * Full NGO detail view (Info | Users | Projects | Usage | Drive | Login History).
 */
router.get('/orgs/:id', async (req: AuthRequest, res) => {
  try {
    const orgId = req.params.id;
    const [org] = await db.select().from(organizations).where(eq(organizations.id, orgId)).limit(1);
    if (!org) {
      return res.status(404).json({ error: 'Organization not found.' });
    }

    const [orgUsers, orgProjects, orgForms, orgSubs, driveConn, queueItems, orgLogins] = await Promise.all([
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
      db
        .select()
        .from(loginAuditLogs)
        .where(eq(loginAuditLogs.organizationId, orgId))
        .orderBy(desc(loginAuditLogs.createdAt))
        .limit(40),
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
        username: u.username,
        email: u.email,
        phone: u.phone,
        phoneNormalized: u.phoneNormalized,
        role: u.role,
        designation: u.designation,
        status: u.status,
        mustChangePassword: u.mustChangePassword,
        failedLoginAttempts: u.failedLoginAttempts,
        lockedUntil: u.lockedUntil,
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
      loginHistory: orgLogins,
    });
  } catch (error) {
    console.error('Get org detail failed:', error);
    res.status(500).json({ error: 'Failed to load NGO detail.' });
  }
});

/**
 * PATCH /api/admin/orgs/:id
 * Edit NGO info, suspend/block/deactivate/activate, manage subscription, or toggle Drive backup feature flag.
 */
router.patch('/orgs/:id', async (req: AuthRequest, res) => {
  try {
    const orgId = req.params.id;
    const {
      name,
      regNo,
      type,
      email,
      phone,
      contactPerson,
      address,
      state,
      district,
      plan,
      status,
      subscriptionStatus,
      driveBackupEnabled,
      storageQuotaMb,
    } = req.body || {};

    const updatePayload: Partial<typeof organizations.$inferInsert> = {
      updatedAt: new Date(),
    };
    if (name !== undefined) updatePayload.name = String(name).trim();
    if (regNo !== undefined) updatePayload.regNo = String(regNo).trim();
    if (type !== undefined) updatePayload.type = String(type).trim();
    if (email !== undefined) updatePayload.email = String(email).toLowerCase().trim() || null;
    if (phone !== undefined) updatePayload.phone = normalizePhoneNumber(phone) || String(phone).trim() || null;
    if (contactPerson !== undefined) updatePayload.contactPerson = String(contactPerson).trim() || null;
    if (address !== undefined) updatePayload.address = String(address).trim() || null;
    if (state !== undefined) updatePayload.state = String(state).trim() || null;
    if (district !== undefined) updatePayload.district = String(district).trim() || null;
    if (plan !== undefined) updatePayload.plan = String(plan);
    if (status !== undefined && ['active', 'inactive', 'suspended', 'blocked'].includes(String(status))) {
      updatePayload.status = String(status);
    }
    if (
      subscriptionStatus !== undefined &&
      ['active', 'trial', 'expired', 'suspended'].includes(String(subscriptionStatus))
    ) {
      updatePayload.subscriptionStatus = String(subscriptionStatus);
    }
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

    // Revoke all active password sessions for org users if the NGO is suspended/blocked/deactivated
    if (updated.status !== 'active') {
      await db
        .update(userSessions)
        .set({ revokedAt: new Date() })
        .where(and(eq(userSessions.organizationId, orgId), isNull(userSessions.revokedAt)));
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
        subscriptionStatus: updated.subscriptionStatus,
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
 * POST /api/admin/orgs/:id/reset-password
 * Super Admin resets the NGO Admin (or specified org user) password and enforces first-login password change.
 */
router.post('/orgs/:id/reset-password', async (req: AuthRequest, res) => {
  try {
    const orgId = req.params.id;
    const { userId, newPassword, confirmPassword, requireChangeOnLogin = true } = req.body || {};

    if (!newPassword || String(newPassword) !== String(confirmPassword || newPassword)) {
      return res.status(400).json({ error: 'New password and confirm password must match.' });
    }
    const pwdErr = validatePasswordStrength(String(newPassword));
    if (pwdErr) return res.status(400).json({ error: pwdErr });

    let targetUser: typeof users.$inferSelect | undefined;
    if (userId) {
      const rows = await db
        .select()
        .from(users)
        .where(and(eq(users.id, String(userId)), eq(users.organizationId, orgId)))
        .limit(1);
      targetUser = rows[0];
    } else {
      const rows = await db
        .select()
        .from(users)
        .where(and(eq(users.organizationId, orgId), eq(users.role, 'NGO_ADMIN')))
        .limit(1);
      targetUser = rows[0];
    }

    if (!targetUser) {
      return res.status(404).json({ error: 'Target NGO Admin account not found.' });
    }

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
      .where(eq(users.id, targetUser.id));

    await revokeAllSessionsForUser(targetUser.id);

    await logAudit({
      organizationId: orgId,
      userId: req.authUser?.id ?? null,
      action: 'org.admin_password_reset',
      entity: 'user',
      entityId: targetUser.id,
      ip: req.ip,
      meta: { targetEmail: targetUser.email, requireChangeOnLogin: Boolean(requireChangeOnLogin) },
    });

    res.json({
      reset: true,
      userId: targetUser.id,
      email: targetUser.email,
      mustChangePassword: Boolean(requireChangeOnLogin),
    });
  } catch (error) {
    console.error('Super Admin password reset failed:', error);
    res.status(500).json({ error: 'Failed to reset NGO password.' });
  }
});

/**
 * PATCH /api/admin/orgs/:id/change-email
 * Super Admin changes the NGO Admin's registered login email.
 */
router.patch('/orgs/:id/change-email', async (req: AuthRequest, res) => {
  try {
    const orgId = req.params.id;
    const { userId, newEmail } = req.body || {};
    const cleanEmail = String(newEmail || '').toLowerCase().trim();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return res.status(400).json({ error: 'Please provide a valid new email address.' });
    }

    const [conflict] = await db.select({ id: users.id }).from(users).where(eq(users.email, cleanEmail)).limit(1);
    if (conflict) {
      return res.status(409).json({ error: 'This email address is already registered to another account.' });
    }

    let targetUser: typeof users.$inferSelect | undefined;
    if (userId) {
      const rows = await db
        .select()
        .from(users)
        .where(and(eq(users.id, String(userId)), eq(users.organizationId, orgId)))
        .limit(1);
      targetUser = rows[0];
    } else {
      const rows = await db
        .select()
        .from(users)
        .where(and(eq(users.organizationId, orgId), eq(users.role, 'NGO_ADMIN')))
        .limit(1);
      targetUser = rows[0];
    }

    if (!targetUser) {
      return res.status(404).json({ error: 'NGO Admin account not found.' });
    }

    const oldEmail = targetUser.email;
    await db.transaction(async (tx) => {
      await tx
        .update(users)
        .set({ email: cleanEmail, firebaseUid: null, updatedAt: new Date() })
        .where(eq(users.id, targetUser!.id));
      if (targetUser!.role === 'NGO_ADMIN') {
        await tx
          .update(organizations)
          .set({ email: cleanEmail, updatedAt: new Date() })
          .where(eq(organizations.id, orgId));
      }
    });

    await revokeAllSessionsForUser(targetUser.id);

    await logAudit({
      organizationId: orgId,
      userId: req.authUser?.id ?? null,
      action: 'org.admin_email_changed',
      entity: 'user',
      entityId: targetUser.id,
      ip: req.ip,
      meta: { previousEmail: oldEmail, newEmail: cleanEmail },
    });

    res.json({ updated: true, userId: targetUser.id, email: cleanEmail });
  } catch (error) {
    console.error('Change NGO login email failed:', error);
    res.status(500).json({ error: 'Failed to update NGO login email.' });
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
 * GET /api/admin/login-history
 * View platform-wide or organization-filtered login history & failed attempts.
 */
router.get('/login-history', async (req: AuthRequest, res) => {
  try {
    const orgId = typeof req.query.organizationId === 'string' && req.query.organizationId !== 'all'
      ? req.query.organizationId
      : null;
    const limit = Math.min(200, Math.max(10, Number(req.query.limit) || 80));

    const logs = orgId
      ? await db
          .select()
          .from(loginAuditLogs)
          .where(eq(loginAuditLogs.organizationId, orgId))
          .orderBy(desc(loginAuditLogs.createdAt))
          .limit(limit)
      : await db.select().from(loginAuditLogs).orderBy(desc(loginAuditLogs.createdAt)).limit(limit);

    const [allOrgs, allUsers] = await Promise.all([
      db.select({ id: organizations.id, name: organizations.name }).from(organizations),
      db.select({ id: users.id, name: users.name, role: users.role }).from(users),
    ]);
    const orgMap = new Map(allOrgs.map((o) => [o.id, o.name]));
    const userMap = new Map(allUsers.map((u) => [u.id, u]));

    res.json(
      logs.map((l) => ({
        ...l,
        organizationName: l.organizationId ? orgMap.get(l.organizationId) || 'Unknown NGO' : 'Platform Global',
        userName: l.userId ? userMap.get(l.userId)?.name || 'Unknown' : 'Unmatched Attempt',
        userRole: l.userId ? userMap.get(l.userId)?.role || '' : '',
      }))
    );
  } catch (error) {
    console.error('Load login history failed:', error);
    res.status(500).json({ error: 'Failed to load login history.' });
  }
});

/**
 * GET /api/admin/permissions & PUT /api/admin/permissions
 * System-level Role Permission Matrix managed by Super Admin.
 */
router.get('/permissions', async (_req: AuthRequest, res) => {
  try {
    const matrix = await getPermissionMatrix(null);
    res.json(matrix);
  } catch (error) {
    console.error('Load system permission matrix failed:', error);
    res.status(500).json({ error: 'Failed to load role permissions.' });
  }
});

router.put('/permissions', async (req: AuthRequest, res) => {
  try {
    const { role, permissions } = req.body || {};
    const validRole = CANONICAL_ROLES.find((r) => r.role === role);
    if (!validRole || validRole.role === 'SUPER_ADMIN') {
      return res.status(400).json({ error: 'Select a valid configurable role (Super Admin always retains full access).' });
    }
    if (!Array.isArray(permissions)) {
      return res.status(400).json({ error: 'Permissions array is required.' });
    }
    const validPermKeys = new Set<string>(ALL_PERMISSIONS.map((p) => p.key));
    const sanitized = permissions.filter((p): p is string => typeof p === 'string' && validPermKeys.has(p));

    const existing = await db
      .select()
      .from(rolePermissions)
      .where(and(isNull(rolePermissions.organizationId), eq(rolePermissions.role, role as AppRole)))
      .limit(1);

    if (existing[0]) {
      await db
        .update(rolePermissions)
        .set({
          permissionsJson: sanitized,
          updatedBy: req.authUser?.id ?? null,
          updatedAt: new Date(),
        })
        .where(eq(rolePermissions.id, existing[0].id));
    } else {
      await db.insert(rolePermissions).values({
        organizationId: null,
        role: role as AppRole,
        permissionsJson: sanitized,
        updatedBy: req.authUser?.id ?? null,
      });
    }

    await logAudit({
      organizationId: null,
      userId: req.authUser?.id ?? null,
      action: 'rbac.system_permissions_update',
      entity: 'role_permissions',
      entityId: String(role),
      ip: req.ip,
      meta: { role, permissionCount: sanitized.length },
    });

    const matrix = await getPermissionMatrix(null);
    res.json(matrix);
  } catch (error) {
    console.error('Update system permissions failed:', error);
    res.status(500).json({ error: 'Failed to update system permissions.' });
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

void sql;

export default router;
