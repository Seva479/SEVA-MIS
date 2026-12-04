import Dexie, { type Table } from 'dexie';
import type { FormSchemaJson } from '../db/schema';

export interface CachedProject {
  id: string;
  organizationId: string;
  name: string;
  description: string | null;
  region: string | null;
  status: string;
  cachedAt: string;
}

export interface CachedFormAssignment {
  submissionDeadline: string | null;
  availableFrom: string | null;
  availableUntil: string | null;
  maxSubmissions: number | null;
  district: string | null;
  taluka: string | null;
  village: string | null;
}

export interface CachedForm {
  id: string;
  organizationId: string;
  projectId: string;
  projectName: string;
  name: string;
  description: string | null;
  version: number;
  status: string;
  schemaJson: FormSchemaJson;
  activeAssignment?: CachedFormAssignment | null;
  cachedAt: string;
}

export interface PendingSubmissionRecord {
  clientUuid: string;
  organizationId: string;
  projectId: string;
  projectName: string;
  formId: string;
  formName: string;
  payloadJson: Record<string, unknown>;
  gpsLat: number | null;
  gpsLng: number | null;
  photoBlob?: Blob | null;
  photoName?: string | null;
  signatureDataUrl?: string | null;
  status: 'pending' | 'syncing' | 'failed';
  attempts: number;
  lastError?: string | null;
  createdAt: string;
}

export interface DashboardCacheRecord {
  key: string;
  data: unknown;
  updatedAt: string;
}

export interface SyncMetaRecord {
  key: string;
  value: string;
}

class SevaMisOfflineDB extends Dexie {
  cachedProjects!: Table<CachedProject, string>;
  cachedForms!: Table<CachedForm, string>;
  pendingSubmissions!: Table<PendingSubmissionRecord, string>;
  dashboardCache!: Table<DashboardCacheRecord, string>;
  syncMeta!: Table<SyncMetaRecord, string>;

  constructor() {
    super('sevamis_offline_v1');
    this.version(1).stores({
      cachedProjects: 'id, organizationId',
      cachedForms: 'id, organizationId, projectId',
      pendingSubmissions: 'clientUuid, organizationId, projectId, formId, status, createdAt',
      dashboardCache: 'key, updatedAt',
      syncMeta: 'key',
    });
  }
}

export const offlineDb = new SevaMisOfflineDB();

export async function setLastSyncedAt(isoDate: string): Promise<void> {
  await offlineDb.syncMeta.put({ key: 'lastSyncedAt', value: isoDate });
}

export async function getLastSyncedAt(): Promise<string | null> {
  const row = await offlineDb.syncMeta.get('lastSyncedAt');
  return row?.value ?? null;
}

export async function cacheProjectsAndForms(
  projects: Array<{ id: string; organizationId: string; name: string; description?: string | null; region?: string | null; status: string }>,
  forms: Array<{
    id: string;
    organizationId: string;
    projectId: string;
    projectName?: string;
    name: string;
    description?: string | null;
    version: number;
    status: string;
    schemaJson: FormSchemaJson;
    activeAssignment?: CachedFormAssignment | null;
  }>
): Promise<void> {
  const now = new Date().toISOString();
  await offlineDb.transaction('rw', offlineDb.cachedProjects, offlineDb.cachedForms, async () => {
    for (const p of projects) {
      await offlineDb.cachedProjects.put({
        id: p.id,
        organizationId: p.organizationId,
        name: p.name,
        description: p.description ?? null,
        region: p.region ?? null,
        status: p.status,
        cachedAt: now,
      });
    }
    for (const f of forms) {
      await offlineDb.cachedForms.put({
        id: f.id,
        organizationId: f.organizationId,
        projectId: f.projectId,
        projectName: f.projectName || 'Project',
        name: f.name,
        description: f.description ?? null,
        version: f.version,
        status: f.status,
        schemaJson: f.schemaJson,
        activeAssignment: f.activeAssignment ?? null,
        cachedAt: now,
      });
    }
  });
}

export async function saveDashboardCache(key: string, data: unknown): Promise<void> {
  await offlineDb.dashboardCache.put({
    key,
    data,
    updatedAt: new Date().toISOString(),
  });
}

export async function loadDashboardCache<T>(key: string): Promise<{ data: T; updatedAt: string } | null> {
  const row = await offlineDb.dashboardCache.get(key);
  if (!row) return null;
  return { data: row.data as T, updatedAt: row.updatedAt };
}
