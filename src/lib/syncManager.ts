import { apiFetch } from './api';
import { offlineDb, setLastSyncedAt, type PendingSubmissionRecord } from './offlineDb';

export interface SyncBatchResponse {
  acked: Array<{ clientUuid: string; serverId: string; deduplicated: boolean }>;
  failed: Array<{ clientUuid: string; error: string }>;
  syncedAt: string;
}

export async function enqueueOfflineSubmission(
  input: Omit<PendingSubmissionRecord, 'clientUuid' | 'status' | 'attempts' | 'createdAt'>
): Promise<PendingSubmissionRecord> {
  const record: PendingSubmissionRecord = {
    ...input,
    clientUuid: crypto.randomUUID(),
    status: 'pending',
    attempts: 0,
    lastError: null,
    createdAt: new Date().toISOString(),
  };

  await offlineDb.pendingSubmissions.put(record);
  return record;
}

/**
 * Syncs all pending IndexedDB submissions to POST /api/sync.
 * Server ACKs per client_uuid; local records are deleted ONLY after server ACK!
 */
export async function syncPendingSubmissions(): Promise<{
  syncedCount: number;
  failedCount: number;
  remainingCount: number;
}> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    const remaining = await offlineDb.pendingSubmissions.count();
    return { syncedCount: 0, failedCount: 0, remainingCount: remaining };
  }

  const pending = await offlineDb.pendingSubmissions.toArray();
  if (pending.length === 0) {
    return { syncedCount: 0, failedCount: 0, remainingCount: 0 };
  }

  // Mark as syncing
  await Promise.all(
    pending.map((item) =>
      offlineDb.pendingSubmissions.update(item.clientUuid, {
        status: 'syncing',
        attempts: item.attempts + 1,
      })
    )
  );

  try {
    const payload = pending.map((item) => {
      const attachments: Array<{ fileName: string; fileType: string; sizeBytes: number; fileUrl: string }> = [];
      if (item.photoBlob) {
        attachments.push({
          fileName: item.photoName || `field_photo_${item.clientUuid.slice(0, 8)}.jpg`,
          fileType: item.photoBlob.type || 'image/jpeg',
          sizeBytes: item.photoBlob.size,
          fileUrl: `indexeddb://${item.clientUuid}/photo`,
        });
      }
      return {
        clientUuid: item.clientUuid,
        projectId: item.projectId,
        formId: item.formId,
        payloadJson: {
          ...item.payloadJson,
          ...(item.signatureDataUrl ? { _signatureCaptured: true } : {}),
          ...(item.photoBlob ? { _photoCaptured: item.photoName || 'photo.jpg' } : {}),
        },
        gpsLat: item.gpsLat,
        gpsLng: item.gpsLng,
        createdAt: item.createdAt,
        attachments,
      };
    });

    const result = await apiFetch<SyncBatchResponse>('/api/sync', {
      method: 'POST',
      body: JSON.stringify({ submissions: payload }),
    });

    // Delete ONLY server-ACKed records from IndexedDB
    if (result.acked.length > 0) {
      await offlineDb.pendingSubmissions.bulkDelete(result.acked.map((a) => a.clientUuid));
      await setLastSyncedAt(result.syncedAt);
    }

    // Mark failed records with error message
    for (const fail of result.failed) {
      await offlineDb.pendingSubmissions.update(fail.clientUuid, {
        status: 'failed',
        lastError: fail.error,
      });
    }

    const remainingCount = await offlineDb.pendingSubmissions.count();
    return {
      syncedCount: result.acked.length,
      failedCount: result.failed.length,
      remainingCount,
    };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Network error during sync';
    await Promise.all(
      pending.map((item) =>
        offlineDb.pendingSubmissions.update(item.clientUuid, {
          status: 'failed',
          lastError: msg,
        })
      )
    );
    const remainingCount = await offlineDb.pendingSubmissions.count();
    return { syncedCount: 0, failedCount: pending.length, remainingCount };
  }
}
