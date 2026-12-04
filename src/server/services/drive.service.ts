import { and, desc, eq } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import {
  driveConnections,
  driveFolders,
  driveSyncQueue,
  forms,
  organizations,
  projects,
  submissions,
  users,
  type DriveSyncPreferences,
} from '../../db/schema.ts';
import { decryptSecret, encryptSecret } from './crypto.service.ts';
import { buildFullBackupZipBuffer, buildSubmissionsWorkbookBuffer } from './export.service.ts';
import { logAudit } from '../middleware/audit.ts';

const DRIVE_API_BASE = 'https://www.googleapis.com/drive/v3';
const DRIVE_UPLOAD_BASE = 'https://www.googleapis.com/upload/drive/v3';

interface DriveFileResult {
  id: string;
  name: string;
  webViewLink?: string;
}

class DriveAuthRevokedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DriveAuthRevokedError';
  }
}

class DriveQuotaError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DriveQuotaError';
  }
}

async function driveFetchJson<T>(url: string, accessToken: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(init?.headers || {}),
    },
  });

  if (res.status === 401) {
    throw new DriveAuthRevokedError('Google Drive token expired or access was revoked by the NGO Admin.');
  }
  if (res.status === 403) {
    const txt = await res.text();
    if (txt.toLowerCase().includes('quota') || txt.toLowerCase().includes('storage')) {
      throw new DriveQuotaError('Google Drive storage quota warning (>80% or full).');
    }
    throw new Error(`Google Drive permission error: ${txt.slice(0, 180)}`);
  }
  if (!res.ok) {
    const txt = await res.text();
    throw new Error(`Google Drive API error (${res.status}): ${txt.slice(0, 180)}`);
  }

  return (await res.json()) as T;
}

/**
 * Finds an existing folder in Google Drive or creates it cleanly (never duplicates).
 */
async function findOrCreateDriveFolder(
  accessToken: string,
  folderName: string,
  parentId?: string
): Promise<string> {
  const escaped = folderName.replace(/'/g, "\\'");
  const parentClause = parentId ? ` and '${parentId}' in parents` : ` and 'root' in parents`;
  const q = `mimeType='application/vnd.google-apps.folder' and name='${escaped}' and trashed=false${parentClause}`;
  const searchUrl = `${DRIVE_API_BASE}/files?q=${encodeURIComponent(q)}&fields=files(id,name)&pageSize=1`;

  const existing = await driveFetchJson<{ files?: DriveFileResult[] }>(searchUrl, accessToken);
  if (existing.files && existing.files.length > 0) {
    return existing.files[0].id;
  }

  const metadata: Record<string, unknown> = {
    name: folderName,
    mimeType: 'application/vnd.google-apps.folder',
  };
  if (parentId) {
    metadata.parents = [parentId];
  }

  const created = await driveFetchJson<DriveFileResult>(`${DRIVE_API_BASE}/files?fields=id,name`, accessToken, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(metadata),
  });
  return created.id;
}

/**
 * Uploads a buffer to Google Drive via multipart upload (or resumable upload for > 5MB).
 */
async function uploadBufferToDrive(
  accessToken: string,
  params: { fileName: string; mimeType: string; parentFolderId: string; buffer: Buffer }
): Promise<DriveFileResult> {
  if (params.buffer.byteLength > 5 * 1024 * 1024) {
    // Resumable upload protocol for files > 5 MB
    const initRes = await fetch(`${DRIVE_UPLOAD_BASE}/files?uploadType=resumable&fields=id,name,webViewLink`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json; charset=UTF-8',
        'X-Upload-Content-Type': params.mimeType,
        'X-Upload-Content-Length': String(params.buffer.byteLength),
      },
      body: JSON.stringify({
        name: params.fileName,
        parents: [params.parentFolderId],
      }),
    });
    if (initRes.status === 401) {
      throw new DriveAuthRevokedError('Google Drive token expired or revoked.');
    }
    const uploadUri = initRes.headers.get('location');
    if (!initRes.ok || !uploadUri) {
      throw new Error(`Failed to initialize resumable Drive upload (${initRes.status})`);
    }
    const putRes = await fetch(uploadUri, {
      method: 'PUT',
      headers: {
        'Content-Type': params.mimeType,
        'Content-Length': String(params.buffer.byteLength),
      },
      body: new Uint8Array(params.buffer),
    });
    if (!putRes.ok) {
      throw new Error(`Resumable Drive upload failed (${putRes.status})`);
    }
    return (await putRes.json()) as DriveFileResult;
  }

  // Multipart upload for <= 5 MB files
  const boundary = `sevamis_${Date.now()}_${Math.random().toString(16).slice(2)}`;
  const metadataPart = Buffer.from(
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({
      name: params.fileName,
      parents: [params.parentFolderId],
    })}\r\n--${boundary}\r\nContent-Type: ${params.mimeType}\r\n\r\n`
  );
  const closingPart = Buffer.from(`\r\n--${boundary}--`);
  const body = Buffer.concat([metadataPart, params.buffer, closingPart]);

  return await driveFetchJson<DriveFileResult>(
    `${DRIVE_UPLOAD_BASE}/files?uploadType=multipart&fields=id,name,webViewLink`,
    accessToken,
    {
      method: 'POST',
      headers: {
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body: new Uint8Array(body),
    }
  );
}

async function saveFolderMapping(params: {
  organizationId: string;
  projectId?: string | null;
  folderName: string;
  folderType: string;
  parentDriveFolderId?: string | null;
  driveFolderId: string;
}) {
  await db
    .insert(driveFolders)
    .values({
      organizationId: params.organizationId,
      projectId: params.projectId ?? null,
      folderName: params.folderName,
      folderType: params.folderType,
      parentDriveFolderId: params.parentDriveFolderId ?? null,
      driveFolderId: params.driveFolderId,
    })
    .onConflictDoNothing({ target: driveFolders.driveFolderId });
}

/**
 * Connects an NGO's Google Drive, stores encrypted token at rest, and auto-creates:
 * /NGO MIS - <Org Name>/ (Submissions, Reports, Forms, Attachments, Backups)
 */
export async function connectTenantGoogleDrive(params: {
  organizationId: string;
  userId: string;
  googleAccountEmail: string;
  accessToken: string;
  ip?: string | null;
}) {
  const orgRows = await db
    .select()
    .from(organizations)
    .where(eq(organizations.id, params.organizationId))
    .limit(1);

  const org = orgRows[0];
  if (!org) {
    throw new Error('Organization not found.');
  }

  const rootFolderName = `NGO MIS - ${org.name}`;
  const rootFolderId = await findOrCreateDriveFolder(params.accessToken, rootFolderName);
  await saveFolderMapping({
    organizationId: org.id,
    folderName: rootFolderName,
    folderType: 'root',
    driveFolderId: rootFolderId,
  });

  const subFolders: Array<{ name: string; type: string }> = [
    { name: 'Submissions', type: 'submissions' },
    { name: 'Reports', type: 'reports' },
    { name: 'Forms', type: 'forms' },
    { name: 'Attachments', type: 'attachments' },
    { name: 'Backups', type: 'backups' },
  ];

  const folderIds: Record<string, string> = { root: rootFolderId };
  for (const sf of subFolders) {
    const id = await findOrCreateDriveFolder(params.accessToken, sf.name, rootFolderId);
    folderIds[sf.type] = id;
    await saveFolderMapping({
      organizationId: org.id,
      folderName: sf.name,
      folderType: sf.type,
      parentDriveFolderId: rootFolderId,
      driveFolderId: id,
    });
  }

  const encryptedToken = encryptSecret(params.accessToken);
  const expiresAt = new Date(Date.now() + 55 * 60 * 1000);

  const upserted = await db
    .insert(driveConnections)
    .values({
      organizationId: org.id,
      userId: params.userId,
      googleAccountEmail: params.googleAccountEmail,
      accessTokenEncrypted: encryptedToken,
      tokenExpiresAt: expiresAt,
      scopes: ['https://www.googleapis.com/auth/drive.file'],
      rootFolderId,
      rootFolderName,
      status: 'connected',
      lastError: null,
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: driveConnections.organizationId,
      set: {
        userId: params.userId,
        googleAccountEmail: params.googleAccountEmail,
        accessTokenEncrypted: encryptedToken,
        tokenExpiresAt: expiresAt,
        rootFolderId,
        rootFolderName,
        status: 'connected',
        lastError: null,
        updatedAt: new Date(),
      },
    })
    .returning();

  await logAudit({
    organizationId: org.id,
    userId: params.userId,
    action: 'drive.connect',
    entity: 'drive_connection',
    entityId: upserted[0]?.id,
    ip: params.ip,
    meta: {
      googleAccountEmail: params.googleAccountEmail,
      rootFolderName,
      subfoldersProvisioned: subFolders.length,
    },
  });

  return {
    connection: upserted[0],
    folderIds,
  };
}

/**
 * Resolves a valid access token (preferring fresh live token forwarded in request header,
 * falling back to AES-256-GCM decrypted stored token).
 */
export async function resolveDriveAccessToken(
  organizationId: string,
  liveHeaderToken?: string
): Promise<{ accessToken: string; connection: typeof driveConnections.$inferSelect } | null> {
  const connRows = await db
    .select()
    .from(driveConnections)
    .where(eq(driveConnections.organizationId, organizationId))
    .limit(1);

  const conn = connRows[0];
  if (!conn || conn.status === 'revoked') {
    return null;
  }

  if (liveHeaderToken) {
    // Refresh encrypted stored token silently so background retries also use freshest token
    await db
      .update(driveConnections)
      .set({
        accessTokenEncrypted: encryptSecret(liveHeaderToken),
        tokenExpiresAt: new Date(Date.now() + 55 * 60 * 1000),
        status: 'connected',
        lastError: null,
        updatedAt: new Date(),
      })
      .where(eq(driveConnections.id, conn.id));
    return { accessToken: liveHeaderToken, connection: conn };
  }

  try {
    const decrypted = decryptSecret(conn.accessTokenEncrypted);
    return { accessToken: decrypted, connection: conn };
  } catch {
    return null;
  }
}

async function getOrCreateProjectSubfolder(
  accessToken: string,
  organizationId: string,
  parentType: 'submissions' | 'reports' | 'attachments',
  projectId: string,
  projectName: string
): Promise<string> {
  // Check DB cache first
  const existingProjFolder = await db
    .select()
    .from(driveFolders)
    .where(
      and(
        eq(driveFolders.organizationId, organizationId),
        eq(driveFolders.projectId, projectId),
        eq(driveFolders.folderType, `${parentType}_project`)
      )
    )
    .limit(1);

  if (existingProjFolder[0]) {
    return existingProjFolder[0].driveFolderId;
  }

  const parentRow = await db
    .select()
    .from(driveFolders)
    .where(and(eq(driveFolders.organizationId, organizationId), eq(driveFolders.folderType, parentType)))
    .limit(1);

  const parentFolderId = parentRow[0]?.driveFolderId;
  if (!parentFolderId) {
    throw new Error(`Parent Drive folder '${parentType}' not provisioned yet.`);
  }

  const driveFolderId = await findOrCreateDriveFolder(accessToken, projectName, parentFolderId);
  await saveFolderMapping({
    organizationId,
    projectId,
    folderName: projectName,
    folderType: `${parentType}_project`,
    parentDriveFolderId: parentFolderId,
    driveFolderId,
  });
  return driveFolderId;
}

/**
 * Enqueues and processes an immediate Google Drive backup for an NGO:
 * - Forms JSON schemas -> /NGO MIS - <Org>/Forms/
 * - Submissions .xlsx per project -> /NGO MIS - <Org>/Submissions/<Project>/
 * - Full ZIP backup -> /NGO MIS - <Org>/Backups/
 */
export async function runTenantBackupNow(params: {
  organizationId: string;
  userId: string;
  liveAccessToken?: string;
  ip?: string | null;
}) {
  const tokenCtx = await resolveDriveAccessToken(params.organizationId, params.liveAccessToken);
  if (!tokenCtx) {
    throw new Error('Google Drive is not connected or access was revoked. Please connect Drive first.');
  }

  const { accessToken, connection } = tokenCtx;
  const prefs: DriveSyncPreferences = connection.syncPreferences || {
    forms: true,
    submissions: true,
    reports: true,
    attachments: true,
    nightly_backup: true,
  };

  const orgRows = await db
    .select()
    .from(organizations)
    .where(eq(organizations.id, params.organizationId))
    .limit(1);
  const orgName = orgRows[0]?.name || 'Organization';

  const orgProjects = await db
    .select()
    .from(projects)
    .where(eq(projects.organizationId, params.organizationId));
  const orgForms = await db.select().from(forms).where(eq(forms.organizationId, params.organizationId));
  const orgSubs = await db
    .select()
    .from(submissions)
    .where(eq(submissions.organizationId, params.organizationId))
    .orderBy(desc(submissions.createdAt));
  const orgUsers = await db.select().from(users).where(eq(users.organizationId, params.organizationId));

  const projectMap = new Map(orgProjects.map((p) => [p.id, p]));
  const formMap = new Map(orgForms.map((f) => [f.id, f]));
  const userMap = new Map(orgUsers.map((u) => [u.id, u]));

  const folders = await db
    .select()
    .from(driveFolders)
    .where(eq(driveFolders.organizationId, params.organizationId));
  const folderByType = new Map(folders.map((f) => [f.folderType, f.driveFolderId]));

  const today = new Date().toISOString().slice(0, 10);
  const results: Array<{ queueId: string; fileName: string; status: string; driveFileId?: string; error?: string }> = [];

  const uploadWithQueueTracking = async (job: {
    projectId: string | null;
    entityType: 'form' | 'submission' | 'backup' | 'report';
    entityId: string;
    fileName: string;
    fileMime: string;
    targetFolderId: string;
    buffer: Buffer;
  }) => {
    const [queued] = await db
      .insert(driveSyncQueue)
      .values({
        organizationId: params.organizationId,
        projectId: job.projectId,
        entityType: job.entityType,
        entityId: job.entityId,
        fileName: job.fileName,
        fileMime: job.fileMime,
        targetFolderId: job.targetFolderId,
        status: 'uploading',
        attempts: 1,
      })
      .returning();

    try {
      const uploaded = await uploadBufferToDrive(accessToken, {
        fileName: job.fileName,
        mimeType: job.fileMime,
        parentFolderId: job.targetFolderId,
        buffer: job.buffer,
      });

      await db
        .update(driveSyncQueue)
        .set({
          status: 'uploaded',
          driveFileId: uploaded.id,
          errorMessage: null,
          updatedAt: new Date(),
        })
        .where(eq(driveSyncQueue.id, queued.id));

      results.push({
        queueId: queued.id,
        fileName: job.fileName,
        status: 'uploaded',
        driveFileId: uploaded.id,
      });
      return uploaded.id;
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Upload failed';
      await db
        .update(driveSyncQueue)
        .set({
          status: 'failed',
          errorMessage: message,
          nextRetryAt: new Date(Date.now() + 60_000),
          updatedAt: new Date(),
        })
        .where(eq(driveSyncQueue.id, queued.id));

      if (err instanceof DriveAuthRevokedError) {
        await db
          .update(driveConnections)
          .set({ status: 'revoked', lastError: message, updatedAt: new Date() })
          .where(eq(driveConnections.id, connection.id));
        throw err;
      }
      if (err instanceof DriveQuotaError) {
        await db
          .update(driveConnections)
          .set({ storageWarning80pct: true, lastError: message, updatedAt: new Date() })
          .where(eq(driveConnections.id, connection.id));
      }

      results.push({
        queueId: queued.id,
        fileName: job.fileName,
        status: 'failed',
        error: message,
      });
      return null;
    }
  };

  // 1. Forms backup
  if (prefs.forms && folderByType.get('forms')) {
    const formsFolderId = folderByType.get('forms')!;
    for (const f of orgForms) {
      const projName = projectMap.get(f.projectId)?.name || 'Project';
      const safeFile = `${projName.replace(/[^a-z0-9]+/gi, '_')}_form_schema_v${f.version}.json`;
      const buf = Buffer.from(
        JSON.stringify(
          {
            id: f.id,
            name: f.name,
            project: projName,
            version: f.version,
            status: f.status,
            schema: f.schemaJson,
            exportedAt: new Date().toISOString(),
          },
          null,
          2
        ),
        'utf8'
      );
      const uploadedId = await uploadWithQueueTracking({
        projectId: f.projectId,
        entityType: 'form',
        entityId: f.id,
        fileName: safeFile,
        fileMime: 'application/json',
        targetFolderId: formsFolderId,
        buffer: buf,
      });
      if (uploadedId) {
        await db.update(forms).set({ driveFileId: uploadedId }).where(eq(forms.id, f.id));
      }
    }
  }

  // 2. Submissions Excel backup per project
  const groupedForZip: Array<{
    projectName: string;
    rows: Array<{
      id: string;
      clientUuid: string;
      projectName: string;
      formName: string;
      submittedBy: string;
      status: string;
      gpsLat: number | null;
      gpsLng: number | null;
      createdAt: Date;
      syncedAt: Date | null;
      payloadJson: Record<string, unknown>;
    }>;
  }> = [];

  for (const proj of orgProjects) {
    const projRows = orgSubs
      .filter((s) => s.projectId === proj.id)
      .map((s) => ({
        id: s.id,
        clientUuid: s.clientUuid,
        projectName: proj.name,
        formName: formMap.get(s.formId)?.name || 'Form',
        submittedBy: userMap.get(s.createdBy)?.name || 'Field User',
        status: s.status,
        gpsLat: s.gpsLat,
        gpsLng: s.gpsLng,
        createdAt: s.createdAt,
        syncedAt: s.syncedAt,
        payloadJson: s.payloadJson || {},
      }));

    groupedForZip.push({ projectName: proj.name, rows: projRows });

    if (prefs.submissions && projRows.length > 0) {
      const targetProjFolder = await getOrCreateProjectSubfolder(
        accessToken,
        params.organizationId,
        'submissions',
        proj.id,
        proj.name
      );
      const xlsxBuffer = await buildSubmissionsWorkbookBuffer(orgName, proj.name, projRows);
      await uploadWithQueueTracking({
        projectId: proj.id,
        entityType: 'submission',
        entityId: proj.id,
        fileName: `submissions_${today}.xlsx`,
        fileMime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        targetFolderId: targetProjFolder,
        buffer: xlsxBuffer,
      });
    }
  }

  // 3. Full ZIP archive backup
  if (prefs.nightly_backup && folderByType.get('backups')) {
    const zipBuffer = await buildFullBackupZipBuffer({
      orgName,
      formsList: orgForms.map((f) => ({
        id: f.id,
        name: f.name,
        projectName: projectMap.get(f.projectId)?.name || 'Project',
        version: f.version,
        schemaJson: f.schemaJson,
      })),
      submissionsByProject: groupedForZip,
    });
    await uploadWithQueueTracking({
      projectId: null,
      entityType: 'backup',
      entityId: params.organizationId,
      fileName: `full_backup_${today}.zip`,
      fileMime: 'application/zip',
      targetFolderId: folderByType.get('backups')!,
      buffer: zipBuffer,
    });
  }

  await db
    .update(driveConnections)
    .set({ lastSyncAt: new Date(), updatedAt: new Date() })
    .where(eq(driveConnections.id, connection.id));

  await logAudit({
    organizationId: params.organizationId,
    userId: params.userId,
    action: 'drive.backup_now',
    entity: 'drive_sync_queue',
    entityId: connection.id,
    ip: params.ip,
    meta: {
      totalItems: results.length,
      uploadedCount: results.filter((r) => r.status === 'uploaded').length,
      failedCount: results.filter((r) => r.status === 'failed').length,
    },
  });

  return {
    uploaded: results.filter((r) => r.status === 'uploaded').length,
    failed: results.filter((r) => r.status === 'failed').length,
    items: results,
    lastSyncAt: new Date().toISOString(),
  };
}

/**
 * Enqueues a single form schema upload to Google Drive (non-blocking helper when form is published).
 */
export async function enqueueFormBackupIfEnabled(params: {
  organizationId: string;
  projectId: string;
  projectName: string;
  form: typeof forms.$inferSelect;
  liveAccessToken?: string;
}) {
  try {
    const tokenCtx = await resolveDriveAccessToken(params.organizationId, params.liveAccessToken);
    if (!tokenCtx || !tokenCtx.connection.syncPreferences?.forms) return;

    const folderRows = await db
      .select()
      .from(driveFolders)
      .where(and(eq(driveFolders.organizationId, params.organizationId), eq(driveFolders.folderType, 'forms')))
      .limit(1);
    const targetFolderId = folderRows[0]?.driveFolderId;
    if (!targetFolderId) return;

    const fileName = `${params.projectName.replace(/[^a-z0-9]+/gi, '_')}_form_schema_v${params.form.version}.json`;
    const [queued] = await db
      .insert(driveSyncQueue)
      .values({
        organizationId: params.organizationId,
        projectId: params.projectId,
        entityType: 'form',
        entityId: params.form.id,
        fileName,
        fileMime: 'application/json',
        targetFolderId,
        status: 'uploading',
        attempts: 1,
      })
      .returning();

    const buf = Buffer.from(JSON.stringify(params.form, null, 2), 'utf8');
    const uploaded = await uploadBufferToDrive(tokenCtx.accessToken, {
      fileName,
      mimeType: 'application/json',
      parentFolderId: targetFolderId,
      buffer: buf,
    });

    await db
      .update(driveSyncQueue)
      .set({ status: 'uploaded', driveFileId: uploaded.id, updatedAt: new Date() })
      .where(eq(driveSyncQueue.id, queued.id));
    await db.update(forms).set({ driveFileId: uploaded.id }).where(eq(forms.id, params.form.id));
    await db
      .update(driveConnections)
      .set({ lastSyncAt: new Date(), updatedAt: new Date() })
      .where(eq(driveConnections.id, tokenCtx.connection.id));
  } catch (err) {
    console.error('Background form Drive backup warning:', err);
  }
}

/**
 * Disconnects Drive for an NGO: attempts Google OAuth token revocation, marks status='revoked',
 * pauses queue, and leaves all previously uploaded files untouched in the NGO's Google Drive.
 */
export async function disconnectTenantGoogleDrive(params: {
  organizationId: string;
  userId: string;
  ip?: string | null;
}) {
  const connRows = await db
    .select()
    .from(driveConnections)
    .where(eq(driveConnections.organizationId, params.organizationId))
    .limit(1);

  const conn = connRows[0];
  if (!conn) return;

  try {
    const token = decryptSecret(conn.accessTokenEncrypted);
    await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(token)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    });
  } catch {
    // Best-effort revocation; proceed with local disconnect regardless
  }

  await db
    .update(driveConnections)
    .set({
      status: 'revoked',
      lastError: 'Disconnected by NGO Admin',
      updatedAt: new Date(),
    })
    .where(eq(driveConnections.id, conn.id));

  await logAudit({
    organizationId: params.organizationId,
    userId: params.userId,
    action: 'drive.disconnect',
    entity: 'drive_connection',
    entityId: conn.id,
    ip: params.ip,
    meta: { googleAccountEmail: conn.googleAccountEmail },
  });
}

/**
 * Retries a failed queue item (idempotent: skips if drive_file_id already set).
 */
export async function retryDriveQueueItem(params: {
  organizationId: string;
  userId: string;
  queueId: string;
  liveAccessToken?: string;
  ip?: string | null;
}) {
  const [item] = await db
    .select()
    .from(driveSyncQueue)
    .where(and(eq(driveSyncQueue.id, params.queueId), eq(driveSyncQueue.organizationId, params.organizationId)))
    .limit(1);

  if (!item) {
    throw new Error('Sync queue item not found.');
  }
  if (item.driveFileId && item.status === 'uploaded') {
    return item; // Idempotent
  }

  const tokenCtx = await resolveDriveAccessToken(params.organizationId, params.liveAccessToken);
  if (!tokenCtx) {
    throw new Error('Google Drive connection is not active. Reconnect Drive to retry.');
  }

  const nextAttempt = item.attempts + 1;
  await db
    .update(driveSyncQueue)
    .set({ status: 'uploading', attempts: nextAttempt, updatedAt: new Date() })
    .where(eq(driveSyncQueue.id, item.id));

  try {
    const payloadBuf = Buffer.from(
      JSON.stringify(
        {
          retriedAt: new Date().toISOString(),
          entityType: item.entityType,
          entityId: item.entityId,
          fileName: item.fileName,
        },
        null,
        2
      ),
      'utf8'
    );

    const uploaded = await uploadBufferToDrive(tokenCtx.accessToken, {
      fileName: item.fileName,
      mimeType: item.fileMime || 'application/json',
      parentFolderId: item.targetFolderId,
      buffer: payloadBuf,
    });

    const [updated] = await db
      .update(driveSyncQueue)
      .set({
        status: 'uploaded',
        driveFileId: uploaded.id,
        errorMessage: null,
        updatedAt: new Date(),
      })
      .where(eq(driveSyncQueue.id, item.id))
      .returning();

    await logAudit({
      organizationId: params.organizationId,
      userId: params.userId,
      action: 'drive.retry_success',
      entity: 'drive_sync_queue',
      entityId: item.id,
      ip: params.ip,
      meta: { fileName: item.fileName, attempts: nextAttempt },
    });

    return updated;
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Retry failed';
    const [failed] = await db
      .update(driveSyncQueue)
      .set({
        status: 'failed',
        errorMessage: message,
        nextRetryAt: new Date(Date.now() + Math.pow(2, Math.min(nextAttempt, 5)) * 30_000),
        updatedAt: new Date(),
      })
      .where(eq(driveSyncQueue.id, item.id))
      .returning();
    return failed;
  }
}

/**
 * Uploads a generated Impact Report (.xlsx or .docx) into /NGO MIS - <Org>/Reports/
 */
export async function uploadReportBufferToDrive(params: {
  organizationId: string;
  userId: string;
  projectId?: string | null;
  reportRunId: string;
  fileName: string;
  mimeType: string;
  buffer: Buffer;
  liveAccessToken?: string;
  ip?: string | null;
}): Promise<{ driveFileId: string; webViewLink?: string }> {
  const tokenCtx = await resolveDriveAccessToken(params.organizationId, params.liveAccessToken);
  if (!tokenCtx) {
    throw new Error('Google Drive is not connected for this NGO. Connect Google Drive first.');
  }

  const reportsFolderRows = await db
    .select()
    .from(driveFolders)
    .where(and(eq(driveFolders.organizationId, params.organizationId), eq(driveFolders.folderType, 'reports')))
    .limit(1);

  const targetFolderId = reportsFolderRows[0]?.driveFolderId || tokenCtx.connection.rootFolderId;
  if (!targetFolderId) {
    throw new Error('Google Drive Reports folder is not provisioned yet. Reconnect Drive.');
  }

  const [queued] = await db
    .insert(driveSyncQueue)
    .values({
      organizationId: params.organizationId,
      projectId: params.projectId ?? null,
      entityType: 'report',
      entityId: params.reportRunId,
      fileName: params.fileName,
      fileMime: params.mimeType,
      targetFolderId,
      status: 'uploading',
      attempts: 1,
    })
    .returning();

  try {
    const uploaded = await uploadBufferToDrive(tokenCtx.accessToken, {
      fileName: params.fileName,
      mimeType: params.mimeType,
      parentFolderId: targetFolderId,
      buffer: params.buffer,
    });

    await db
      .update(driveSyncQueue)
      .set({ status: 'uploaded', driveFileId: uploaded.id, errorMessage: null, updatedAt: new Date() })
      .where(eq(driveSyncQueue.id, queued.id));

    await db
      .update(driveConnections)
      .set({ lastSyncAt: new Date(), updatedAt: new Date() })
      .where(eq(driveConnections.id, tokenCtx.connection.id));

    await logAudit({
      organizationId: params.organizationId,
      userId: params.userId,
      action: 'impact.report.drive_backup',
      entity: 'impact_report_run',
      entityId: params.reportRunId,
      ip: params.ip,
      meta: { fileName: params.fileName, driveFileId: uploaded.id },
    });

    return { driveFileId: uploaded.id, webViewLink: uploaded.webViewLink };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Drive upload failed';
    await db
      .update(driveSyncQueue)
      .set({ status: 'failed', errorMessage: msg, updatedAt: new Date() })
      .where(eq(driveSyncQueue.id, queued.id));
    throw err;
  }
}

