import { Router } from 'express';
import { and, desc, eq } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import {
  driveConnections,
  driveFolders,
  driveSyncQueue,
  organizations,
  systemSettings,
  type DriveSyncPreferences,
} from '../../db/schema.ts';
import { requireRole, type AuthRequest } from '../middleware/auth.ts';
import { logAudit } from '../middleware/audit.ts';
import {
  connectTenantGoogleDrive,
  disconnectTenantGoogleDrive,
  retryDriveQueueItem,
  runTenantBackupNow,
} from '../services/drive.service.ts';

const router = Router();

// Strictly block FIELD_USER from all Drive settings and backup routes
router.use(requireRole('NGO_ADMIN', 'SUPER_ADMIN'));

async function checkDriveFeatureEnabled(organizationId: string): Promise<{ enabled: boolean; reason?: string }> {
  const [globalFlag] = await db
    .select()
    .from(systemSettings)
    .where(eq(systemSettings.key, 'global_drive_backup_enabled'))
    .limit(1);

  if (globalFlag && (globalFlag.valueJson as { enabled?: boolean })?.enabled === false) {
    return { enabled: false, reason: 'Google Drive backup is globally disabled by the Platform Super Admin.' };
  }

  const [org] = await db.select().from(organizations).where(eq(organizations.id, organizationId)).limit(1);
  if (!org) {
    return { enabled: false, reason: 'Organization not found.' };
  }
  if (!org.driveBackupEnabled) {
    return { enabled: false, reason: 'Google Drive backup is disabled for your organization plan.' };
  }
  return { enabled: true };
}

/**
 * GET /api/drive/status
 * Returns connection summary, folder deep link, preferences, and queue KPIs.
 */
router.get('/status', async (req: AuthRequest, res) => {
  try {
    const orgId = req.effectiveUser?.organizationId;
    if (!orgId) return res.status(400).json({ error: 'Select an NGO workspace to view Drive backup status.' });

    const feature = await checkDriveFeatureEnabled(orgId);
    const [conn] = await db
      .select()
      .from(driveConnections)
      .where(eq(driveConnections.organizationId, orgId))
      .limit(1);
    const folders = await db.select().from(driveFolders).where(eq(driveFolders.organizationId, orgId));
    const queue = await db
      .select()
      .from(driveSyncQueue)
      .where(eq(driveSyncQueue.organizationId, orgId))
      .orderBy(desc(driveSyncQueue.createdAt))
      .limit(100);

    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);

    res.json({
      featureEnabled: feature.enabled,
      disabledReason: feature.reason || null,
      connection: conn
        ? {
            id: conn.id,
            googleAccountEmail: conn.googleAccountEmail,
            rootFolderId: conn.rootFolderId,
            rootFolderName: conn.rootFolderName,
            driveFolderUrl: conn.rootFolderId
              ? `https://drive.google.com/drive/folders/${conn.rootFolderId}`
              : null,
            status: conn.status,
            scopes: conn.scopes,
            syncPreferences: conn.syncPreferences,
            storageWarning80pct: conn.storageWarning80pct,
            lastSyncAt: conn.lastSyncAt,
            lastError: conn.lastError,
            connectedAt: conn.createdAt,
          }
        : null,
      folders,
      summary: {
        pending: queue.filter((q) => q.status === 'pending' || q.status === 'uploading').length,
        uploadedToday: queue.filter(
          (q) => q.status === 'uploaded' && new Date(q.updatedAt).getTime() >= startOfToday.getTime()
        ).length,
        totalUploaded: queue.filter((q) => q.status === 'uploaded').length,
        failed: queue.filter((q) => q.status === 'failed').length,
      },
    });
  } catch (error) {
    console.error('Drive status failed:', error);
    res.status(500).json({ error: 'Failed to load Google Drive backup status.' });
  }
});

/**
 * POST /api/drive/connect
 * Connects the NGO Admin's Google Drive using the client-obtained Google OAuth access token,
 * encrypts it with AES-256-GCM at rest, and auto-provisions the /NGO MIS - <Org>/ folder tree.
 */
router.post('/connect', async (req: AuthRequest, res) => {
  try {
    const orgId = req.effectiveUser?.organizationId;
    if (!orgId) return res.status(400).json({ error: 'Organization scope required.' });

    const feature = await checkDriveFeatureEnabled(orgId);
    if (!feature.enabled) {
      return res.status(403).json({ error: feature.reason });
    }

    const accessToken = req.googleAccessToken;
    if (!accessToken) {
      return res.status(400).json({
        error: 'Google Drive access token missing. Please authorize Google Drive via the Sign in with Google popup.',
      });
    }

    const googleAccountEmail =
      (typeof req.body?.googleAccountEmail === 'string' && req.body.googleAccountEmail.trim()) ||
      req.firebaseUser?.email ||
      req.effectiveUser?.email ||
      'admin@ngo.org';

    const result = await connectTenantGoogleDrive({
      organizationId: orgId,
      userId: req.effectiveUser!.id,
      googleAccountEmail,
      accessToken,
      ip: req.ip,
    });

    res.json({
      connected: true,
      rootFolderId: result.connection.rootFolderId,
      rootFolderName: result.connection.rootFolderName,
      driveFolderUrl: result.connection.rootFolderId
        ? `https://drive.google.com/drive/folders/${result.connection.rootFolderId}`
        : null,
      googleAccountEmail: result.connection.googleAccountEmail,
      folderIds: result.folderIds,
    });
  } catch (error: unknown) {
    console.error('Drive connect failed:', error);
    const message = error instanceof Error ? error.message : 'Failed to connect Google Drive.';
    res.status(400).json({ error: message });
  }
});

/**
 * POST /api/drive/preferences
 * Toggles per-entity sync preferences (forms, submissions, reports, attachments, nightly_backup).
 */
router.post('/preferences', async (req: AuthRequest, res) => {
  try {
    const orgId = req.effectiveUser?.organizationId;
    if (!orgId) return res.status(400).json({ error: 'Organization scope required.' });

    const prefs: DriveSyncPreferences = {
      forms: Boolean(req.body?.forms),
      submissions: Boolean(req.body?.submissions),
      reports: Boolean(req.body?.reports),
      attachments: Boolean(req.body?.attachments),
      nightly_backup: Boolean(req.body?.nightly_backup),
    };

    const [updated] = await db
      .update(driveConnections)
      .set({ syncPreferences: prefs, updatedAt: new Date() })
      .where(eq(driveConnections.organizationId, orgId))
      .returning();

    if (!updated) return res.status(404).json({ error: 'Google Drive is not connected yet.' });

    await logAudit({
      organizationId: orgId,
      userId: req.effectiveUser?.id ?? null,
      action: 'drive.preferences_update',
      entity: 'drive_connection',
      entityId: updated.id,
      ip: req.ip,
      meta: { ...prefs },
    });

    res.json({ syncPreferences: updated.syncPreferences });
  } catch (error) {
    console.error('Drive preferences failed:', error);
    res.status(500).json({ error: 'Failed to update Drive sync preferences.' });
  }
});

/**
 * POST /api/drive/backup-now
 * Runs an immediate backup of enabled entities into the NGO's Google Drive folder hierarchy.
 */
router.post('/backup-now', async (req: AuthRequest, res) => {
  try {
    const orgId = req.effectiveUser?.organizationId;
    if (!orgId) return res.status(400).json({ error: 'Organization scope required.' });

    const feature = await checkDriveFeatureEnabled(orgId);
    if (!feature.enabled) {
      return res.status(403).json({ error: feature.reason });
    }

    const result = await runTenantBackupNow({
      organizationId: orgId,
      userId: req.effectiveUser!.id,
      liveAccessToken: req.googleAccessToken,
      ip: req.ip,
    });

    res.json(result);
  } catch (error: unknown) {
    console.error('Drive backup-now failed:', error);
    const message = error instanceof Error ? error.message : 'Backup failed.';
    res.status(400).json({ error: message });
  }
});

/**
 * POST /api/drive/disconnect
 * Revokes token, pauses sync, keeps existing files intact in Google Drive.
 */
router.post('/disconnect', async (req: AuthRequest, res) => {
  try {
    const orgId = req.effectiveUser?.organizationId;
    if (!orgId) return res.status(400).json({ error: 'Organization scope required.' });

    await disconnectTenantGoogleDrive({
      organizationId: orgId,
      userId: req.effectiveUser!.id,
      ip: req.ip,
    });

    res.json({ disconnected: true });
  } catch (error) {
    console.error('Drive disconnect failed:', error);
    res.status(500).json({ error: 'Failed to disconnect Google Drive.' });
  }
});

/**
 * GET /api/drive/queue
 * Paginated sync queue with status & entity filters.
 */
router.get('/queue', async (req: AuthRequest, res) => {
  try {
    const orgId = req.effectiveUser?.organizationId;
    if (!orgId) return res.status(400).json({ error: 'Organization scope required.' });

    const status = typeof req.query.status === 'string' && req.query.status !== 'all' ? req.query.status : null;
    const entityType =
      typeof req.query.entityType === 'string' && req.query.entityType !== 'all' ? req.query.entityType : null;

    let rows = await db
      .select()
      .from(driveSyncQueue)
      .where(eq(driveSyncQueue.organizationId, orgId))
      .orderBy(desc(driveSyncQueue.createdAt))
      .limit(100);

    if (status) rows = rows.filter((r) => r.status === status);
    if (entityType) rows = rows.filter((r) => r.entityType === entityType);

    res.json({ items: rows });
  } catch (error) {
    console.error('Drive queue fetch failed:', error);
    res.status(500).json({ error: 'Failed to load Drive sync queue.' });
  }
});

/**
 * POST /api/drive/queue/:id/retry
 */
router.post('/queue/:id/retry', async (req: AuthRequest, res) => {
  try {
    const orgId = req.effectiveUser?.organizationId;
    if (!orgId) return res.status(400).json({ error: 'Organization scope required.' });

    const updated = await retryDriveQueueItem({
      organizationId: orgId,
      userId: req.effectiveUser!.id,
      queueId: req.params.id,
      liveAccessToken: req.googleAccessToken,
      ip: req.ip,
    });

    res.json(updated);
  } catch (error: unknown) {
    console.error('Drive retry failed:', error);
    const message = error instanceof Error ? error.message : 'Retry failed.';
    res.status(400).json({ error: message });
  }
});

/**
 * DELETE /api/drive/queue/:id
 */
router.delete('/queue/:id', async (req: AuthRequest, res) => {
  try {
    const orgId = req.effectiveUser?.organizationId;
    if (!orgId) return res.status(400).json({ error: 'Organization scope required.' });

    const [deleted] = await db
      .delete(driveSyncQueue)
      .where(and(eq(driveSyncQueue.id, req.params.id), eq(driveSyncQueue.organizationId, orgId)))
      .returning();

    if (!deleted) return res.status(404).json({ error: 'Queue item not found.' });
    res.json({ deleted: true });
  } catch (error) {
    console.error('Delete drive queue item failed:', error);
    res.status(500).json({ error: 'Failed to cancel queue item.' });
  }
});

export default router;
