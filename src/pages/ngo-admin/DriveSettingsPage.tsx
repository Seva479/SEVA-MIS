import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Cloud,
  CloudOff,
  ExternalLink,
  FolderOpen,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Trash2,
  UploadCloud,
} from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { authorizeGoogleDrivePopup } from '../../lib/firebase';
import type { DriveSyncPreferences } from '../../db/schema';
import { ConfirmModal } from '../../components/ui/ConfirmModal';
import { GoogleSignInButton } from '../../components/ui/GoogleSignInButton';

interface DriveStatusResponse {
  featureEnabled: boolean;
  disabledReason: string | null;
  connection: {
    id: string;
    googleAccountEmail: string;
    rootFolderId: string | null;
    rootFolderName: string | null;
    driveFolderUrl: string | null;
    status: string;
    scopes: string[];
    syncPreferences: DriveSyncPreferences;
    storageWarning80pct: boolean;
    lastSyncAt: string | null;
    lastError: string | null;
    connectedAt: string;
  } | null;
  folders: Array<{ id: string; folderName: string; folderType: string; driveFolderId: string }>;
  summary: {
    pending: number;
    uploadedToday: number;
    totalUploaded: number;
    failed: number;
  };
}

interface QueueItem {
  id: string;
  entityType: string;
  fileName: string;
  fileMime: string;
  status: string;
  attempts: number;
  maxAttempts: number;
  errorMessage: string | null;
  driveFileId: string | null;
  createdAt: string;
  updatedAt: string;
}

export const DriveSettingsPage: React.FC = () => {
  const [statusData, setStatusData] = useState<DriveStatusResponse | null>(null);
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [queueFilter, setQueueFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [connecting, setConnecting] = useState(false);
  const [backingUp, setBackingUp] = useState(false);
  const [showDisconnectConfirm, setShowDisconnectConfirm] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadAll = async () => {
    setLoading(true);
    setError(null);
    try {
      const [st, q] = await Promise.all([
        apiFetch<DriveStatusResponse>('/api/drive/status'),
        apiFetch<{ items: QueueItem[] }>(`/api/drive/queue?status=${queueFilter}`),
      ]);
      setStatusData(st);
      setQueue(q.items);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to load Drive settings.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAll();
  }, [queueFilter]);

  const handleConnectDrive = async () => {
    setConnecting(true);
    setError(null);
    setNotice(null);
    try {
      const authResult = await authorizeGoogleDrivePopup();
      const res = await apiFetch<{ rootFolderName: string; googleAccountEmail: string }>(
        '/api/drive/connect',
        {
          method: 'POST',
          googleAccessTokenOverride: authResult.accessToken,
          body: JSON.stringify({ googleAccountEmail: authResult.email }),
        }
      );
      setNotice(
        `Connected Google Drive (${res.googleAccountEmail}) and provisioned "${res.rootFolderName}" folder hierarchy.`
      );
      await loadAll();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to connect Google Drive.');
    } finally {
      setConnecting(false);
    }
  };

  const handleTogglePreference = async (key: keyof DriveSyncPreferences) => {
    if (!statusData?.connection) return;
    const nextPrefs: DriveSyncPreferences = {
      ...statusData.connection.syncPreferences,
      [key]: !statusData.connection.syncPreferences[key],
    };
    try {
      await apiFetch('/api/drive/preferences', {
        method: 'POST',
        body: JSON.stringify(nextPrefs),
      });
      await loadAll();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to update sync preferences.');
    }
  };

  const handleBackupNow = async () => {
    setBackingUp(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch<{ uploaded: number; failed: number }>('/api/drive/backup-now', {
        method: 'POST',
      });
      setNotice(
        `Backup complete: ${res.uploaded} file(s) uploaded to your Google Drive${
          res.failed > 0 ? ` (${res.failed} failed — see queue below)` : ''
        }.`
      );
      await loadAll();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Backup failed.');
      await loadAll();
    } finally {
      setBackingUp(false);
    }
  };

  const handleDisconnect = async () => {
    setDisconnecting(true);
    try {
      await apiFetch('/api/drive/disconnect', { method: 'POST' });
      setShowDisconnectConfirm(false);
      setNotice('Google Drive disconnected. Existing backup files remain untouched in your Google Drive.');
      await loadAll();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Disconnect failed.');
    } finally {
      setDisconnecting(false);
    }
  };

  const handleRetryItem = async (id: string) => {
    try {
      await apiFetch(`/api/drive/queue/${id}/retry`, { method: 'POST' });
      await loadAll();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Retry failed.');
    }
  };

  const handleCancelItem = async (id: string) => {
    await apiFetch(`/api/drive/queue/${id}`, { method: 'DELETE' });
    await loadAll();
  };

  if (loading && !statusData) {
    return <div className="h-64 rounded-xl border border-slate-200 bg-white animate-pulse" />;
  }

  const conn = statusData?.connection;
  const isConnected = conn?.status === 'connected';

  return (
    <div className="space-y-6 max-w-5xl">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Google Drive Backup</h1>
          <p className="text-sm text-slate-500">
            Automatically back up your NGO&apos;s forms, Excel submissions, reports, and ZIP archives directly into your own Google Drive
          </p>
        </div>
        {isConnected && statusData?.featureEnabled && (
          <button
            type="button"
            disabled={backingUp}
            onClick={() => void handleBackupNow()}
            className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-50"
          >
            <UploadCloud className={`h-4 w-4 ${backingUp ? 'animate-bounce' : ''}`} />
            {backingUp ? 'Backing up to Drive...' : 'Backup Now'}
          </button>
        )}
      </div>

      {!statusData?.featureEnabled && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900 flex items-start gap-3">
          <AlertTriangle className="h-5 w-5 shrink-0 mt-0.5" />
          <div>
            <div className="font-semibold">Google Drive Backup Disabled</div>
            <p className="text-xs mt-0.5">{statusData?.disabledReason}</p>
          </div>
        </div>
      )}

      {conn?.status === 'revoked' && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-900 flex items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <AlertTriangle className="h-5 w-5 shrink-0 mt-0.5 text-red-600" />
            <div>
              <div className="font-semibold">Google Drive Access Revoked or Expired</div>
              <p className="text-xs mt-0.5">
                Sync queue is paused ({conn.lastError || 'Token revoked'}). Reconnect Google Drive below to resume automatic backups.
              </p>
            </div>
          </div>
          <GoogleSignInButton onClick={() => void handleConnectDrive()} loading={connecting} label="Reconnect Drive" />
        </div>
      )}

      {conn?.storageWarning80pct && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-900">
          Warning: Your connected Google Drive storage has reported a quota alert (over 80% full). Free up space in Drive to prevent upload failures.
        </div>
      )}

      {notice && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900 flex items-center gap-2">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}
      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {error}
        </div>
      )}

      {/* Connection Card */}
      <div className="rounded-xl border border-slate-200 bg-white p-6">
        {!conn || conn.status !== 'connected' ? (
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-6">
            <div className="space-y-1.5 max-w-xl">
              <div className="flex items-center gap-2 text-slate-900 font-semibold">
                <Cloud className="h-5 w-5 text-teal-700" />
                Connect Your NGO&apos;s Own Google Drive
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                Uses least-privilege <code className="bg-slate-100 px-1 py-0.5 rounded">drive.file</code> access. Tokens are encrypted at rest with AES-256-GCM and every file is owned strictly by your Google account—never stored in a shared platform Drive.
              </p>
              <div className="pt-1 text-[11px] font-mono text-slate-500">
                Auto-creates: /NGO MIS - &lt;Org&gt;/ (Submissions, Reports, Forms, Attachments, Backups)
              </div>
            </div>
            <GoogleSignInButton
              onClick={() => void handleConnectDrive()}
              loading={connecting}
              label="Connect Google Drive"
              className="shrink-0"
            />
          </div>
        ) : (
          <div className="space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-sm font-semibold text-emerald-800">
                  <ShieldCheck className="h-4 w-4" />
                  Connected to {conn.googleAccountEmail}
                </div>
                <div className="text-xs text-slate-500">
                  Connected on {new Date(conn.connectedAt).toLocaleDateString()} · Last backup:{' '}
                  {conn.lastSyncAt ? new Date(conn.lastSyncAt).toLocaleString() : 'Never run yet'}
                </div>
                <div className="pt-1 flex flex-wrap items-center gap-3 text-xs">
                  <span className="inline-flex items-center gap-1.5 font-medium text-slate-800">
                    <FolderOpen className="h-3.5 w-3.5 text-teal-700" />
                    {conn.rootFolderName}
                  </span>
                  {conn.driveFolderUrl && (
                    <a
                      href={conn.driveFolderUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-medium text-teal-800 hover:underline"
                    >
                      Open in Google Drive
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleConnectDrive()}
                  disabled={connecting}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Refresh Auth
                </button>
                <button
                  type="button"
                  onClick={() => setShowDisconnectConfirm(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-100"
                >
                  <CloudOff className="h-3.5 w-3.5" />
                  Disconnect Drive
                </button>
              </div>
            </div>

            {/* Per-Entity Sync Preferences */}
            <div>
              <h2 className="text-xs font-semibold text-slate-800 mb-3">Automatic Sync Preferences</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                {(
                  [
                    { key: 'forms', label: 'Form Schemas', sub: 'JSON on publish' },
                    { key: 'submissions', label: 'Submissions', sub: 'Excel .xlsx / project' },
                    { key: 'reports', label: 'Reports', sub: 'PDF & Excel outputs' },
                    { key: 'attachments', label: 'Attachments', sub: 'Field photos & docs' },
                    { key: 'nightly_backup', label: 'Full ZIP Archive', sub: 'Scheduled & on-demand' },
                  ] as const
                ).map((item) => (
                  <label
                    key={item.key}
                    className={`flex items-start gap-2.5 rounded-lg border p-3 cursor-pointer transition ${
                      conn.syncPreferences[item.key]
                        ? 'border-teal-600 bg-teal-50/50'
                        : 'border-slate-200 bg-white'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={Boolean(conn.syncPreferences[item.key])}
                      onChange={() => void handleTogglePreference(item.key)}
                      className="mt-0.5 h-4 w-4 rounded border-slate-300 text-teal-700"
                    />
                    <div>
                      <div className="text-xs font-semibold text-slate-900">{item.label}</div>
                      <div className="text-[11px] text-slate-500">{item.sub}</div>
                    </div>
                  </label>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Sync Status Summary KPIs */}
      {statusData && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="text-xs text-slate-500">Pending / Uploading</div>
            <div className="mt-1 text-2xl font-bold text-blue-700 tabular-nums">
              {statusData.summary.pending}
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="text-xs text-slate-500">Uploaded Today</div>
            <div className="mt-1 text-2xl font-bold text-emerald-700 tabular-nums">
              {statusData.summary.uploadedToday}
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="text-xs text-slate-500">Total Backed Up</div>
            <div className="mt-1 text-2xl font-bold text-slate-900 tabular-nums">
              {statusData.summary.totalUploaded}
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="text-xs text-slate-500">Failed Items</div>
            <div className="mt-1 text-2xl font-bold text-red-600 tabular-nums">
              {statusData.summary.failed}
            </div>
          </div>
        </div>
      )}

      {/* Sync Queue Table */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3.5">
          <h2 className="text-sm font-semibold text-slate-900">Drive Backup Sync Queue</h2>
          <div className="flex items-center gap-2">
            <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
              {['all', 'uploaded', 'pending', 'failed'].map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setQueueFilter(st)}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium capitalize ${
                    queueFilter === st ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => void loadAll()}
              className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50"
              aria-label="Refresh queue"
            >
              <RefreshCw className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600">
              <tr>
                <th className="px-4 py-3">File Name</th>
                <th className="px-4 py-3">Entity</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Attempts</th>
                <th className="px-4 py-3">Updated</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {queue.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                    No backup items in queue yet. Connect Google Drive and click &quot;Backup Now&quot; to test live uploads.
                  </td>
                </tr>
              ) : (
                queue.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3">
                      <div className="font-medium text-slate-900">{item.fileName}</div>
                      {item.errorMessage && (
                        <div className="text-[11px] text-red-600 mt-0.5">{item.errorMessage}</div>
                      )}
                    </td>
                    <td className="px-4 py-3 capitalize text-slate-600">{item.entityType}</td>
                    <td className="px-4 py-3 capitalize font-semibold">
                      <span
                        className={
                          item.status === 'uploaded'
                            ? 'text-emerald-700'
                            : item.status === 'failed'
                              ? 'text-red-600'
                              : item.status === 'uploading'
                                ? 'text-blue-700'
                                : 'text-amber-700'
                        }
                      >
                        {item.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 tabular-nums text-slate-600">
                      {item.attempts} / {item.maxAttempts}
                    </td>
                    <td className="px-4 py-3 font-mono text-[11px] text-slate-500 whitespace-nowrap">
                      {new Date(item.updatedAt).toLocaleString()}
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap space-x-2">
                      {item.driveFileId && (
                        <a
                          href={`https://drive.google.com/file/d/${item.driveFileId}/view`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-teal-800 font-medium hover:underline"
                        >
                          Open
                        </a>
                      )}
                      {item.status === 'failed' && (
                        <button
                          type="button"
                          onClick={() => void handleRetryItem(item.id)}
                          className="inline-flex items-center gap-1 text-blue-700 font-medium hover:underline"
                        >
                          <RotateCcw className="h-3 w-3" />
                          Retry
                        </button>
                      )}
                      {item.status !== 'uploaded' && (
                        <button
                          type="button"
                          onClick={() => void handleCancelItem(item.id)}
                          className="text-red-600 hover:text-red-800"
                          aria-label="Cancel queue item"
                        >
                          <Trash2 className="h-3.5 w-3.5 inline" />
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <ConfirmModal
        open={showDisconnectConfirm}
        danger
        loading={disconnecting}
        title="Disconnect Google Drive?"
        description="This revokes SEVA MIS's access token and pauses automatic backups for your organization. All folders and files already uploaded to your Google Drive will remain intact."
        confirmLabel="Disconnect Drive"
        onConfirm={() => void handleDisconnect()}
        onCancel={() => setShowDisconnectConfirm(false)}
      />
    </div>
  );
};
