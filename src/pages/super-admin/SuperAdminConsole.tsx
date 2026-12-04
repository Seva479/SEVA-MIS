import React, { useEffect, useState } from 'react';
import {
  Activity,
  Building2,
  CheckCircle2,
  Cloud,
  Download,
  Edit3,
  FileCheck2,
  HeartPulse,
  History,
  IndianRupee,
  KeyRound,
  Layers,
  Mail,
  MapPin,
  Percent,
  Plus,
  Search,
  Settings,
  Shield,
  Sprout,
  Trash2,
  Users,
  Wheat,
  X,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { apiFetch } from '../../lib/api';
import { ConfirmModal } from '../../components/ui/ConfirmModal';
import { PermissionMatrixPanel } from '../../components/rbac/PermissionMatrixPanel';

type AdminTab = 'dashboard' | 'ngos' | 'permissions' | 'audit' | 'settings';

type AdminImpactIconKey =
  | 'users'
  | 'currency'
  | 'sprout'
  | 'wheat'
  | 'percent'
  | 'heart'
  | 'map'
  | 'check'
  | 'layers'
  | 'activity';

interface AdminDynamicKpiCard {
  key: string;
  label: string;
  formattedValue: string;
  subtitle: string;
  icon: AdminImpactIconKey;
  colorTone: 'emerald' | 'amber' | 'teal' | 'sky' | 'indigo' | 'rose';
}

interface OverviewData {
  dynamicImpact?: {
    scopeLabel: string;
    totalRecords: number;
    kpiCards: AdminDynamicKpiCard[];
  };
  filters?: {
    organizations: Array<{ id: string; name: string }>;
    projects: Array<{ id: string; name: string; organizationId: string; organizationName: string }>;
    forms: Array<{ id: string; name: string; projectId: string; projectName: string }>;
  };
  kpis: {
    totalNgos: number;
    activeNgos: number;
    totalProjects: number;
    totalUsers: number;
    fieldUsers: number;
    totalSubmissions: number;
    verifiedRate: number;
    connectedDriveOrgs: number;
  };
  activityTrend: Array<{ date: string; fullDate: string; submissions: number }>;
  submissionsPerNgo: Array<{
    id: string;
    name: string;
    shortName: string;
    submissions: number;
    verified: number;
    projects: number;
    users: number;
    driveConnected: boolean;
  }>;
}

interface OrgListItem {
  id: string;
  name: string;
  regNo: string;
  type: string;
  email: string | null;
  phone: string | null;
  contactPerson: string | null;
  address: string | null;
  state: string | null;
  district: string | null;
  plan: string;
  status: string;
  subscriptionStatus: string;
  driveBackupEnabled: boolean;
  storageQuotaMb: number;
  projectCount: number;
  userCount: number;
  submissionCount: number;
  primaryAdminId: string | null;
  primaryAdminEmail: string | null;
  primaryAdminName: string | null;
  lastLoginAt: string | null;
  driveStatus: string;
  driveAccountEmail: string | null;
  lastDriveSyncAt: string | null;
  createdAt: string;
}

interface LoginHistoryRow {
  id: string;
  organizationId: string | null;
  organizationName?: string;
  userId: string | null;
  userName?: string;
  userRole?: string;
  identifier: string;
  authMethod: string;
  success: boolean;
  failureReason: string | null;
  ip: string | null;
  createdAt: string;
}

interface OrgDetailData {
  organization: OrgListItem;
  users: Array<{
    id: string;
    name: string;
    username?: string | null;
    email: string;
    phone?: string | null;
    role: string;
    status: string;
    mustChangePassword?: boolean;
    lastLoginAt: string | null;
  }>;
  projects: Array<{ id: string; name: string; region: string | null; status: string; formCount: number; submissionCount: number }>;
  usage: {
    totalUsers: number;
    totalProjects: number;
    totalForms: number;
    totalSubmissions: number;
    estimatedStorageMb: number;
    storageQuotaMb: number;
  };
  drive: {
    connection: {
      googleAccountEmail: string;
      rootFolderName: string | null;
      status: string;
      lastSyncAt: string | null;
      lastError: string | null;
    } | null;
    recentQueue: Array<{ id: string; fileName: string; entityType: string; status: string; createdAt: string }>;
  };
  loginHistory?: LoginHistoryRow[];
}

interface AuditLogRow {
  id: string;
  organizationName: string;
  userName: string;
  userEmail: string;
  action: string;
  entity: string;
  entityId: string | null;
  metaJson: Record<string, unknown>;
  createdAt: string;
}

export const SuperAdminConsole: React.FC<{ activeTab: AdminTab }> = ({ activeTab }) => {
  const [overview, setOverview] = useState<OverviewData | null>(null);
  const [impactOrgId, setImpactOrgId] = useState<string>('all');
  const [impactProjectId, setImpactProjectId] = useState<string>('all');
  const [impactFormId, setImpactFormId] = useState<string>('all');

  const [orgs, setOrgs] = useState<OrgListItem[]>([]);
  const [orgSearch, setOrgSearch] = useState('');
  const [orgStatusFilter, setOrgStatusFilter] = useState('all');
  const [orgPage, setOrgPage] = useState(1);
  const [orgTotalPages, setOrgTotalPages] = useState(1);

  const [selectedOrgDetail, setSelectedOrgDetail] = useState<OrgDetailData | null>(null);
  const [detailSubTab, setDetailSubTab] = useState<'info' | 'users' | 'projects' | 'usage' | 'drive' | 'logins'>('info');

  const [auditLogs, setAuditLogs] = useState<AuditLogRow[]>([]);
  const [auditFilter, setAuditFilter] = useState('');
  const [auditViewMode, setAuditViewMode] = useState<'audit' | 'logins'>('audit');
  const [platformLoginHistory, setPlatformLoginHistory] = useState<LoginHistoryRow[]>([]);

  const [settings, setSettings] = useState<Record<string, Record<string, unknown>>>({});
  const [savingSettings, setSavingSettings] = useState(false);

  const [showAddModal, setShowAddModal] = useState(false);
  const [addForm, setAddForm] = useState({
    name: '',
    regNo: '',
    type: 'Multi-Sector Social Development',
    email: '',
    phone: '',
    contactPerson: '',
    address: '',
    state: '',
    district: '',
    username: '',
    initialPassword: '',
    confirmPassword: '',
    status: 'active',
    plan: 'growth',
    subscriptionStatus: 'active',
    driveBackupEnabled: true,
  });
  const [submittingOrg, setSubmittingOrg] = useState(false);

  // Edit NGO Modal
  const [editOrgTarget, setEditOrgTarget] = useState<OrgListItem | null>(null);
  const [editForm, setEditForm] = useState({
    name: '',
    regNo: '',
    type: '',
    email: '',
    phone: '',
    contactPerson: '',
    address: '',
    state: '',
    district: '',
    plan: 'growth',
    status: 'active',
    subscriptionStatus: 'active',
    driveBackupEnabled: true,
  });

  // Reset NGO Password Modal
  const [resetPwdOrg, setResetPwdOrg] = useState<OrgListItem | null>(null);
  const [resetPwdForm, setResetPwdForm] = useState({
    newPassword: '',
    confirmPassword: '',
    requireChangeOnLogin: true,
  });

  // Change NGO Login Email Modal
  const [changeEmailOrg, setChangeEmailOrg] = useState<OrgListItem | null>(null);
  const [newOrgEmail, setNewOrgEmail] = useState('');

  const [deleteTarget, setDeleteTarget] = useState<OrgListItem | null>(null);
  const [bannerMsg, setBannerMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadOverview = async () => {
    try {
      const params = new URLSearchParams({
        organizationId: impactOrgId,
        projectId: impactProjectId,
        formId: impactFormId,
      });
      const data = await apiFetch<OverviewData>(`/api/admin/overview?${params}`);
      setOverview(data);
    } catch (e: unknown) {
      setErrorMsg(e instanceof Error ? e.message : 'Failed to load overview');
    }
  };

  const loadOrgs = async () => {
    try {
      const params = new URLSearchParams({
        page: String(orgPage),
        pageSize: '8',
        search: orgSearch,
        status: orgStatusFilter,
      });
      const data = await apiFetch<{ items: OrgListItem[]; totalPages: number }>(`/api/admin/orgs?${params}`);
      setOrgs(data.items);
      setOrgTotalPages(data.totalPages);
    } catch (e: unknown) {
      setErrorMsg(e instanceof Error ? e.message : 'Failed to load NGOs');
    }
  };

  const loadAudit = async () => {
    try {
      const q = auditFilter ? `?action=${encodeURIComponent(auditFilter)}` : '';
      const data = await apiFetch<AuditLogRow[]>(`/api/admin/audit-logs${q}`);
      setAuditLogs(data);
    } catch (e: unknown) {
      setErrorMsg(e instanceof Error ? e.message : 'Failed to load audit logs');
    }
  };

  const loadPlatformLoginHistory = async () => {
    try {
      const data = await apiFetch<LoginHistoryRow[]>('/api/admin/login-history?limit=100');
      setPlatformLoginHistory(data);
    } catch (e: unknown) {
      setErrorMsg(e instanceof Error ? e.message : 'Failed to load login history');
    }
  };

  const loadSettings = async () => {
    try {
      const data = await apiFetch<Record<string, Record<string, unknown>>>('/api/admin/settings');
      setSettings(data);
    } catch (e: unknown) {
      setErrorMsg(e instanceof Error ? e.message : 'Failed to load settings');
    }
  };

  useEffect(() => {
    setErrorMsg(null);
    if (activeTab === 'dashboard') void loadOverview();
    if (activeTab === 'ngos') void loadOrgs();
    if (activeTab === 'audit') {
      void loadAudit();
      void loadPlatformLoginHistory();
    }
    if (activeTab === 'settings') void loadSettings();
  }, [activeTab, orgPage, orgStatusFilter, impactOrgId, impactProjectId, impactFormId]);

  const openOrgDetail = async (orgId: string) => {
    try {
      const data = await apiFetch<OrgDetailData>(`/api/admin/orgs/${orgId}`);
      setSelectedOrgDetail(data);
      setDetailSubTab('info');
    } catch (e: unknown) {
      setErrorMsg(e instanceof Error ? e.message : 'Failed to open NGO detail');
    }
  };

  const openEditOrg = (org: OrgListItem) => {
    setEditOrgTarget(org);
    setEditForm({
      name: org.name || '',
      regNo: org.regNo || '',
      type: org.type || 'Multi-Sector Social Development',
      email: org.email || org.primaryAdminEmail || '',
      phone: org.phone || '',
      contactPerson: org.contactPerson || org.primaryAdminName || '',
      address: org.address || '',
      state: org.state || '',
      district: org.district || '',
      plan: org.plan || 'growth',
      status: org.status || 'active',
      subscriptionStatus: org.subscriptionStatus || 'active',
      driveBackupEnabled: Boolean(org.driveBackupEnabled),
    });
  };

  const handleCreateOrg = async (e: React.FormEvent) => {
    e.preventDefault();
    if (addForm.initialPassword !== addForm.confirmPassword) {
      setErrorMsg('Initial Password and Confirm Password must match.');
      return;
    }
    setSubmittingOrg(true);
    setErrorMsg(null);
    try {
      await apiFetch('/api/admin/orgs', {
        method: 'POST',
        body: JSON.stringify(addForm),
      });
      setShowAddModal(false);
      setAddForm({
        name: '',
        regNo: '',
        type: 'Multi-Sector Social Development',
        email: '',
        phone: '',
        contactPerson: '',
        address: '',
        state: '',
        district: '',
        username: '',
        initialPassword: '',
        confirmPassword: '',
        status: 'active',
        plan: 'growth',
        subscriptionStatus: 'active',
        driveBackupEnabled: true,
      });
      setBannerMsg('NGO account and NGO Admin credentials created. Admin will be required to change initial password on first login.');
      await Promise.all([loadOrgs(), loadOverview()]);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to create NGO');
    } finally {
      setSubmittingOrg(false);
    }
  };

  const handleSaveEditOrg = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editOrgTarget) return;
    setSubmittingOrg(true);
    setErrorMsg(null);
    try {
      await apiFetch(`/api/admin/orgs/${editOrgTarget.id}`, {
        method: 'PATCH',
        body: JSON.stringify(editForm),
      });
      setBannerMsg(`Updated NGO details for ${editForm.name}.`);
      const targetId = editOrgTarget.id;
      setEditOrgTarget(null);
      await loadOrgs();
      if (selectedOrgDetail?.organization.id === targetId) {
        await openOrgDetail(targetId);
      }
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to update NGO details.');
    } finally {
      setSubmittingOrg(false);
    }
  };

  const handleResetOrgPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetPwdOrg) return;
    if (resetPwdForm.newPassword !== resetPwdForm.confirmPassword) {
      setErrorMsg('New Password and Confirm Password do not match.');
      return;
    }
    setSubmittingOrg(true);
    setErrorMsg(null);
    try {
      await apiFetch(`/api/admin/orgs/${resetPwdOrg.id}/reset-password`, {
        method: 'POST',
        body: JSON.stringify(resetPwdForm),
      });
      setBannerMsg(`Password reset for ${resetPwdOrg.name}. Prior active sessions have been revoked.`);
      setResetPwdOrg(null);
      setResetPwdForm({ newPassword: '', confirmPassword: '', requireChangeOnLogin: true });
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to reset NGO password.');
    } finally {
      setSubmittingOrg(false);
    }
  };

  const handleChangeOrgEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!changeEmailOrg) return;
    setSubmittingOrg(true);
    setErrorMsg(null);
    try {
      await apiFetch(`/api/admin/orgs/${changeEmailOrg.id}/change-email`, {
        method: 'PATCH',
        body: JSON.stringify({ newEmail: newOrgEmail }),
      });
      setBannerMsg(`Updated login email for ${changeEmailOrg.name} to ${newOrgEmail}.`);
      const targetId = changeEmailOrg.id;
      setChangeEmailOrg(null);
      setNewOrgEmail('');
      await loadOrgs();
      if (selectedOrgDetail?.organization.id === targetId) {
        await openOrgDetail(targetId);
      }
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to update NGO login email.');
    } finally {
      setSubmittingOrg(false);
    }
  };

  const handleToggleOrgField = async (org: OrgListItem, patch: Record<string, unknown>) => {
    try {
      await apiFetch(`/api/admin/orgs/${org.id}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      setBannerMsg(`Updated ${org.name}.`);
      await loadOrgs();
      if (selectedOrgDetail?.organization.id === org.id) {
        await openOrgDetail(org.id);
      }
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Update failed');
    }
  };

  const handleDeleteOrg = async () => {
    if (!deleteTarget) return;
    try {
      await apiFetch(`/api/admin/orgs/${deleteTarget.id}`, { method: 'DELETE' });
      setBannerMsg(`Deleted ${deleteTarget.name}.`);
      setDeleteTarget(null);
      setSelectedOrgDetail(null);
      await loadOrgs();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Delete failed');
    }
  };

  const handleSaveGlobalDriveFlag = async (enabled: boolean) => {
    setSavingSettings(true);
    try {
      const updated = await apiFetch<Record<string, Record<string, unknown>>>('/api/admin/settings', {
        method: 'PATCH',
        body: JSON.stringify({ global_drive_backup_enabled: { enabled } }),
      });
      setSettings(updated);
      setBannerMsg(`Google Drive backup globally ${enabled ? 'enabled' : 'disabled'}.`);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save setting');
    } finally {
      setSavingSettings(false);
    }
  };

  const exportOverviewCsv = () => {
    if (!overview) return;
    const rows = [
      ['NGO Name', 'Projects', 'Users', 'Submissions', 'Verified', 'Drive Connected'],
      ...overview.submissionsPerNgo.map((r) => [
        r.name,
        String(r.projects),
        String(r.users),
        String(r.submissions),
        String(r.verified),
        r.driveConnected ? 'Yes' : 'No',
      ]),
    ];
    const csv = rows.map((r) => r.map((v) => `"${v.replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `sevamis_global_overview_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      {bannerMsg && (
        <div className="flex items-center justify-between rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-900">
          <span>{bannerMsg}</span>
          <button type="button" onClick={() => setBannerMsg(null)} className="text-emerald-700 hover:text-emerald-950">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}
      {errorMsg && (
        <div className="flex items-center justify-between rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-800">
          <span>{errorMsg}</span>
          <button type="button" onClick={() => setErrorMsg(null)} className="text-red-700 hover:text-red-950">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* 1. GLOBAL DASHBOARD */}
      {activeTab === 'dashboard' && overview && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h1 className="text-xl font-bold text-slate-900">Global Platform Console</h1>
              <p className="text-sm text-slate-500">
                Aggregated multi-tenant NGO activity across all active organizations
              </p>
            </div>
            <button
              type="button"
              onClick={exportOverviewCsv}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" />
              Export CSV
            </button>
          </div>

          {overview.dynamicImpact && (
            <div className="space-y-4">
              <div className="rounded-2xl border border-slate-200 bg-white p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2.5">
                  <span className="text-xs font-semibold uppercase tracking-[0.1em] text-slate-500">
                    Form Impact Scope:
                  </span>
                  <select
                    aria-label="Filter global impact by NGO"
                    value={impactOrgId}
                    onChange={(e) => {
                      setImpactOrgId(e.target.value);
                      setImpactProjectId('all');
                      setImpactFormId('all');
                    }}
                    className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-800 max-w-[200px] truncate"
                  >
                    <option value="all">All NGOs ({overview.filters?.organizations.length || 0})</option>
                    {(overview.filters?.organizations || []).map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.name}
                      </option>
                    ))}
                  </select>

                  <select
                    aria-label="Filter global impact by Project"
                    value={impactProjectId}
                    onChange={(e) => {
                      setImpactProjectId(e.target.value);
                      setImpactFormId('all');
                    }}
                    className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-800 max-w-[210px] truncate"
                  >
                    <option value="all">All Projects ({overview.filters?.projects.length || 0})</option>
                    {(overview.filters?.projects || []).map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>

                  <select
                    aria-label="Filter global impact by Form"
                    value={impactFormId}
                    onChange={(e) => setImpactFormId(e.target.value)}
                    className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-800 max-w-[230px] truncate"
                  >
                    <option value="all">All Forms ({overview.filters?.forms.length || 0})</option>
                    {(overview.filters?.forms || []).map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="text-xs text-slate-500 tabular-nums">
                  {overview.dynamicImpact.scopeLabel} ·{' '}
                  <strong className="text-slate-800">{overview.dynamicImpact.totalRecords}</strong> records
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {overview.dynamicImpact.kpiCards.slice(0, 4).map((card) => {
                  const iconLookup: Record<AdminImpactIconKey, React.ComponentType<{ className?: string }>> = {
                    users: Users,
                    currency: IndianRupee,
                    sprout: Sprout,
                    wheat: Wheat,
                    percent: Percent,
                    heart: HeartPulse,
                    map: MapPin,
                    check: CheckCircle2,
                    layers: Layers,
                    activity: Activity,
                  };
                  const toneLookup: Record<AdminDynamicKpiCard['colorTone'], string> = {
                    emerald: 'bg-emerald-50 border-emerald-100 text-emerald-700',
                    amber: 'bg-amber-50 border-amber-100 text-amber-700',
                    teal: 'bg-teal-50 border-teal-100 text-teal-700',
                    sky: 'bg-sky-50 border-sky-100 text-sky-700',
                    indigo: 'bg-indigo-50 border-indigo-100 text-indigo-700',
                    rose: 'bg-rose-50 border-rose-100 text-rose-700',
                  };
                  const Icon = iconLookup[card.icon] || Activity;
                  return (
                    <div
                      key={card.key}
                      className="rounded-2xl border border-slate-200 bg-white p-5 flex items-start justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-slate-500 truncate">{card.label}</div>
                        <div className="mt-2 text-2xl font-bold text-slate-950 tabular-nums">
                          {card.formattedValue}
                        </div>
                        <div className="mt-1 text-xs text-slate-500 tabular-nums truncate">
                          {card.subtitle}
                        </div>
                      </div>
                      <div
                        className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border ${toneLookup[card.colorTone]}`}
                      >
                        <Icon className="h-5 w-5" />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="rounded-2xl border border-slate-200 bg-white p-5">
              <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                <span>Onboarded NGOs</span>
                <Building2 className="h-4 w-4 text-indigo-700" />
              </div>
              <div className="mt-2 text-2xl font-bold text-slate-900 tabular-nums">
                {overview.kpis.totalNgos}
              </div>
              <div className="mt-1 text-xs text-slate-500 tabular-nums">
                {overview.kpis.activeNgos} active · {overview.kpis.connectedDriveOrgs} Drive connected
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                <span>Active Projects</span>
                <Activity className="h-4 w-4 text-indigo-700" />
              </div>
              <div className="mt-2 text-2xl font-bold text-slate-900 tabular-nums">
                {overview.kpis.totalProjects}
              </div>
              <div className="mt-1 text-xs text-slate-500">Across isolated tenant schemas</div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                <span>Platform Users</span>
                <Users className="h-4 w-4 text-indigo-700" />
              </div>
              <div className="mt-2 text-2xl font-bold text-slate-900 tabular-nums">
                {overview.kpis.totalUsers}
              </div>
              <div className="mt-1 text-xs text-slate-500 tabular-nums">
                {overview.kpis.fieldUsers} mobile field collectors
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                <span>Field Submissions</span>
                <FileCheck2 className="h-4 w-4 text-indigo-700" />
              </div>
              <div className="mt-2 text-2xl font-bold text-slate-900 tabular-nums">
                {overview.kpis.totalSubmissions}
              </div>
              <div className="mt-1 text-xs text-emerald-700 font-medium tabular-nums">
                {overview.kpis.verifiedRate}% verified quality rate
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">Global Activity Trend (30 Days)</h2>
                  <p className="text-xs text-slate-500">Daily field submissions across all NGOs</p>
                </div>
              </div>
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={overview.activityTrend}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                    <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#64748B' }} />
                    <YAxis tick={{ fontSize: 11, fill: '#64748B' }} allowDecimals={false} />
                    <Tooltip />
                    <Area
                      type="monotone"
                      dataKey="submissions"
                      stroke="#4338CA"
                      fill="#E0E7FF"
                      strokeWidth={2}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">Submissions per Organization</h2>
                  <p className="text-xs text-slate-500">Total vs verified field records by tenant</p>
                </div>
              </div>
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={overview.submissionsPerNgo}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                    <XAxis dataKey="shortName" tick={{ fontSize: 11, fill: '#64748B' }} />
                    <YAxis tick={{ fontSize: 11, fill: '#64748B' }} allowDecimals={false} />
                    <Tooltip />
                    <Bar dataKey="submissions" name="Total" fill="#4338CA" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="verified" name="Verified" fill="#16A34A" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>
        </>
      )}

      {/* 2. NGO MANAGEMENT + NGO DETAIL */}
      {activeTab === 'ngos' && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h1 className="text-xl font-bold text-slate-900">NGO Tenants</h1>
              <p className="text-sm text-slate-500">
                Onboard NGOs, assign initial NGO Admins, manage plans, and control Google Drive backup flags
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowAddModal(true)}
              className="inline-flex items-center gap-2 rounded-lg bg-indigo-700 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-800 whitespace-nowrap"
            >
              <Plus className="h-4 w-4" />
              Add NGO
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <input
                type="text"
                value={orgSearch}
                onChange={(e) => setOrgSearch(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && void loadOrgs()}
                placeholder="Search by NGO name, registration no, or sector..."
                className="w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 py-2 text-sm text-slate-900 focus:border-indigo-600 focus:outline-none"
              />
            </div>
            <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1">
              {['all', 'active', 'inactive', 'suspended', 'blocked'].map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => {
                    setOrgStatusFilter(st);
                    setOrgPage(1);
                  }}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium capitalize transition ${
                    orgStatusFilter === st
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => void loadOrgs()}
              className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Search
            </button>
          </div>

          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <tr>
                  <th className="px-4 py-3">Organization &amp; Login</th>
                  <th className="px-4 py-3">Plan &amp; Status</th>
                  <th className="px-4 py-3 text-right">Usage</th>
                  <th className="px-4 py-3">Last Login</th>
                  <th className="px-4 py-3">Drive Backup</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {orgs.map((org) => (
                  <tr key={org.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3">
                      <button
                        type="button"
                        onClick={() => void openOrgDetail(org.id)}
                        className="text-left font-semibold text-indigo-700 hover:underline"
                      >
                        {org.name}
                      </button>
                      <div className="text-xs text-slate-500">
                        {org.regNo} · {org.district ? `${org.district}, ` : ''}{org.state || org.type}
                      </div>
                      <div className="text-[11px] text-slate-500 font-mono">
                        {org.primaryAdminEmail || org.email || '—'}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="text-xs font-medium capitalize text-slate-900">
                        {org.plan} · <span className="text-slate-500">{org.subscriptionStatus || 'active'}</span>
                      </div>
                      <div
                        className={`text-xs font-semibold capitalize ${
                          org.status === 'active'
                            ? 'text-emerald-700'
                            : org.status === 'inactive'
                              ? 'text-slate-500'
                              : 'text-red-600'
                        }`}
                      >
                        {org.status}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right text-xs tabular-nums text-slate-700">
                      <div>{org.projectCount} proj · {org.userCount} users</div>
                      <div className="font-medium text-slate-900">{org.submissionCount} submissions</div>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600 whitespace-nowrap">
                      {org.lastLoginAt ? new Date(org.lastLoginAt).toLocaleString() : 'Never logged in'}
                    </td>
                    <td className="px-4 py-3">
                      <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={org.driveBackupEnabled}
                          onChange={(e) =>
                            void handleToggleOrgField(org, { driveBackupEnabled: e.target.checked })
                          }
                          className="h-4 w-4 rounded border-slate-300 text-indigo-700"
                        />
                        <span>{org.driveBackupEnabled ? 'Allowed' : 'Disabled'}</span>
                      </label>
                      <div className="text-[11px] text-slate-500 capitalize">
                        Drive: {org.driveStatus}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => openEditOrg(org)}
                          className="rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-indigo-700"
                          title="Edit NGO details"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setResetPwdOrg(org);
                            setResetPwdForm({ newPassword: '', confirmPassword: '', requireChangeOnLogin: true });
                          }}
                          className="rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-emerald-700"
                          title="Reset NGO Admin password"
                        >
                          <KeyRound className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setChangeEmailOrg(org);
                            setNewOrgEmail(org.primaryAdminEmail || org.email || '');
                          }}
                          className="rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-sky-700"
                          title="Change NGO login email"
                        >
                          <Mail className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void openOrgDetail(org.id)}
                          className="text-xs font-medium text-indigo-700 hover:underline"
                        >
                          Inspect
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void handleToggleOrgField(org, {
                              status: org.status === 'active' ? 'suspended' : 'active',
                            })
                          }
                          className="text-xs font-medium text-amber-700 hover:underline"
                        >
                          {org.status === 'active' ? 'Suspend' : 'Activate'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(org)}
                          className="inline-flex items-center text-xs font-medium text-red-600 hover:text-red-800"
                          aria-label={`Delete ${org.name}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="flex items-center justify-between border-t border-slate-200 px-4 py-3 text-xs text-slate-600">
              <span>
                Page {orgPage} of {orgTotalPages}
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={orgPage <= 1}
                  onClick={() => setOrgPage((p) => p - 1)}
                  className="rounded border border-slate-300 px-2.5 py-1 disabled:opacity-40"
                >
                  Previous
                </button>
                <button
                  type="button"
                  disabled={orgPage >= orgTotalPages}
                  onClick={() => setOrgPage((p) => p + 1)}
                  className="rounded border border-slate-300 px-2.5 py-1 disabled:opacity-40"
                >
                  Next
                </button>
              </div>
            </div>
          </div>

          {/* NGO DETAIL PANEL (Info | Users | Projects | Usage | Drive | Logins) */}
          {selectedOrgDetail && (
            <div className="rounded-xl border border-indigo-200 bg-white p-6 space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-4">
                <div>
                  <h2 className="text-lg font-bold text-slate-900">
                    {selectedOrgDetail.organization.name}
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {selectedOrgDetail.organization.regNo} · {selectedOrgDetail.organization.type} ·{' '}
                    {[selectedOrgDetail.organization.district, selectedOrgDetail.organization.state]
                      .filter(Boolean)
                      .join(', ') || selectedOrgDetail.organization.address || 'No address listed'}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => openEditOrg(selectedOrgDetail.organization)}
                    className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    Edit NGO
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setResetPwdOrg(selectedOrgDetail.organization);
                      setResetPwdForm({ newPassword: '', confirmPassword: '', requireChangeOnLogin: true });
                    }}
                    className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    Reset Password
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void handleToggleOrgField(selectedOrgDetail.organization, {
                        status: selectedOrgDetail.organization.status === 'blocked' ? 'active' : 'blocked',
                      })
                    }
                    className="rounded-lg border border-red-200 px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50"
                  >
                    {selectedOrgDetail.organization.status === 'blocked' ? 'Unblock NGO' : 'Block NGO'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedOrgDetail(null)}
                    className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap gap-1 rounded-lg bg-slate-100 p-1 w-fit">
                {(['info', 'users', 'projects', 'usage', 'drive', 'logins'] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setDetailSubTab(t)}
                    className={`rounded-md px-3.5 py-1.5 text-xs font-medium capitalize transition ${
                      detailSubTab === t
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {t === 'logins' ? 'Login History' : t}
                  </button>
                ))}
              </div>

              {detailSubTab === 'info' && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-sm">
                  <div>
                    <div className="text-xs text-slate-500">Organization Email / Contact</div>
                    <div className="font-semibold text-slate-900 mt-0.5">
                      {selectedOrgDetail.organization.email || '—'}
                    </div>
                    <div className="text-xs text-slate-500">
                      {selectedOrgDetail.organization.contactPerson || '—'} · {selectedOrgDetail.organization.phone || 'No mobile'}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-slate-500">Plan &amp; Subscription</div>
                    <div className="font-semibold capitalize text-slate-900 mt-0.5">
                      {selectedOrgDetail.organization.plan} ({selectedOrgDetail.organization.subscriptionStatus || 'active'})
                    </div>
                    <div className="text-xs text-slate-500 capitalize">
                      Account Status: {selectedOrgDetail.organization.status}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-slate-500">Address &amp; Location</div>
                    <div className="font-semibold text-slate-900 mt-0.5">
                      {selectedOrgDetail.organization.address || '—'}
                    </div>
                    <div className="text-xs text-slate-500">
                      {[selectedOrgDetail.organization.district, selectedOrgDetail.organization.state].filter(Boolean).join(', ') || '—'}
                    </div>
                  </div>
                </div>
              )}

              {detailSubTab === 'users' && (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-200 text-slate-500">
                      <tr>
                        <th className="py-2 pr-4">Name</th>
                        <th className="py-2 pr-4">Email / Mobile</th>
                        <th className="py-2 pr-4">Role</th>
                        <th className="py-2 pr-4">Last Login</th>
                        <th className="py-2">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {selectedOrgDetail.users.map((u) => (
                        <tr key={u.id}>
                          <td className="py-2.5 pr-4 font-medium text-slate-900">{u.name}</td>
                          <td className="py-2.5 pr-4 text-slate-600">
                            {u.email} {u.phone ? `· ${u.phone}` : ''}
                          </td>
                          <td className="py-2.5 pr-4 font-mono text-slate-700">{u.role}</td>
                          <td className="py-2.5 pr-4 text-slate-500">
                            {u.lastLoginAt ? new Date(u.lastLoginAt).toLocaleString() : 'Never'}
                          </td>
                          <td className="py-2.5 capitalize text-slate-700">{u.status}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {detailSubTab === 'projects' && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {selectedOrgDetail.projects.map((p) => (
                    <div key={p.id} className="rounded-lg border border-slate-200 p-4">
                      <div className="font-semibold text-sm text-slate-900">{p.name}</div>
                      <div className="text-xs text-slate-500 mt-0.5">{p.region || 'Regional'}</div>
                      <div className="mt-2 text-xs text-slate-700 tabular-nums">
                        {p.formCount} forms · {p.submissionCount} submissions · {p.status}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {detailSubTab === 'usage' && (
                <div className="space-y-4">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-sm">
                    <div>
                      <div className="text-xs text-slate-500">Total Users</div>
                      <div className="text-lg font-bold tabular-nums">{selectedOrgDetail.usage.totalUsers}</div>
                    </div>
                    <div>
                      <div className="text-xs text-slate-500">Total Forms</div>
                      <div className="text-lg font-bold tabular-nums">{selectedOrgDetail.usage.totalForms}</div>
                    </div>
                    <div>
                      <div className="text-xs text-slate-500">Submissions</div>
                      <div className="text-lg font-bold tabular-nums">{selectedOrgDetail.usage.totalSubmissions}</div>
                    </div>
                    <div>
                      <div className="text-xs text-slate-500">Storage Used</div>
                      <div className="text-lg font-bold tabular-nums">
                        {selectedOrgDetail.usage.estimatedStorageMb} / {selectedOrgDetail.usage.storageQuotaMb} MB
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {detailSubTab === 'drive' && (
                <div className="space-y-4 text-sm">
                  {selectedOrgDetail.drive.connection ? (
                    <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 space-y-1.5">
                      <div className="font-semibold text-slate-900">
                        Connected: {selectedOrgDetail.drive.connection.googleAccountEmail}
                      </div>
                      <div className="text-xs text-slate-600">
                        Root Folder: {selectedOrgDetail.drive.connection.rootFolderName} · Status:{' '}
                        <span className="capitalize font-medium">{selectedOrgDetail.drive.connection.status}</span>
                      </div>
                      <div className="text-xs text-slate-500">
                        Last Sync:{' '}
                        {selectedOrgDetail.drive.connection.lastSyncAt
                          ? new Date(selectedOrgDetail.drive.connection.lastSyncAt).toLocaleString()
                          : 'Never'}
                      </div>
                    </div>
                  ) : (
                    <div className="text-xs text-slate-500">
                      This NGO Admin has not connected their Google Drive account yet.
                    </div>
                  )}
                </div>
              )}

              {detailSubTab === 'logins' && (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-200 text-slate-500">
                      <tr>
                        <th className="py-2 pr-4">Date &amp; Time</th>
                        <th className="py-2 pr-4">Identifier</th>
                        <th className="py-2 pr-4">Method</th>
                        <th className="py-2 pr-4">Result</th>
                        <th className="py-2">Notes</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {(selectedOrgDetail.loginHistory || []).length === 0 ? (
                        <tr>
                          <td colSpan={5} className="py-6 text-center text-slate-500">
                            No login activity recorded yet for this organization.
                          </td>
                        </tr>
                      ) : (
                        (selectedOrgDetail.loginHistory || []).map((row) => (
                          <tr key={row.id}>
                            <td className="py-2 pr-4 font-mono text-slate-600 whitespace-nowrap">
                              {new Date(row.createdAt).toLocaleString()}
                            </td>
                            <td className="py-2 pr-4 font-medium text-slate-900">{row.identifier}</td>
                            <td className="py-2 pr-4 font-mono text-slate-600">{row.authMethod}</td>
                            <td className={`py-2 pr-4 font-semibold ${row.success ? 'text-emerald-700' : 'text-red-600'}`}>
                              {row.success ? 'Success' : 'Failed'}
                            </td>
                            <td className="py-2 text-slate-500">{row.failureReason || '—'}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </>
      )}

      {/* 2B. SYSTEM ROLE PERMISSION MATRIX */}
      {activeTab === 'permissions' && <PermissionMatrixPanel mode="super_admin" />}

      {/* 3. AUDIT LOGS & PLATFORM LOGIN HISTORY */}
      {activeTab === 'audit' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h1 className="text-xl font-bold text-slate-900">Global Audit Trail &amp; Login History</h1>
              <p className="text-sm text-slate-500">
                Track tenant changes, credential resets, and authentication events across all NGOs
              </p>
            </div>
            <div className="flex items-center gap-1 rounded-xl bg-slate-100 p-1">
              <button
                type="button"
                onClick={() => setAuditViewMode('audit')}
                className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${
                  auditViewMode === 'audit' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                Action Audit Logs
              </button>
              <button
                type="button"
                onClick={() => setAuditViewMode('logins')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${
                  auditViewMode === 'logins' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                <History className="h-3.5 w-3.5" />
                NGO Login History
              </button>
            </div>
          </div>

          {auditViewMode === 'audit' ? (
            <>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={auditFilter}
                  onChange={(e) => setAuditFilter(e.target.value)}
                  placeholder="Filter by action (e.g. drive, org, rbac, auth)..."
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm flex-1 max-w-sm"
                />
                <button
                  type="button"
                  onClick={() => void loadAudit()}
                  className="rounded-lg bg-indigo-700 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-indigo-800"
                >
                  Filter
                </button>
              </div>
              <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600">
                    <tr>
                      <th className="px-4 py-3">Timestamp</th>
                      <th className="px-4 py-3">Organization</th>
                      <th className="px-4 py-3">Actor</th>
                      <th className="px-4 py-3">Action</th>
                      <th className="px-4 py-3">Entity</th>
                      <th className="px-4 py-3">Metadata</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {auditLogs.map((log) => (
                      <tr key={log.id} className="hover:bg-slate-50">
                        <td className="px-4 py-2.5 font-mono text-slate-600 whitespace-nowrap">
                          {new Date(log.createdAt).toLocaleString()}
                        </td>
                        <td className="px-4 py-2.5 font-medium text-slate-900">{log.organizationName}</td>
                        <td className="px-4 py-2.5 text-slate-700">{log.userName}</td>
                        <td className="px-4 py-2.5 font-mono text-indigo-700">{log.action}</td>
                        <td className="px-4 py-2.5 text-slate-600">{log.entity}</td>
                        <td className="px-4 py-2.5 font-mono text-[11px] text-slate-500 max-w-xs truncate">
                          {JSON.stringify(log.metaJson)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600">
                  <tr>
                    <th className="px-4 py-3">Timestamp</th>
                    <th className="px-4 py-3">Organization</th>
                    <th className="px-4 py-3">User</th>
                    <th className="px-4 py-3">Identifier</th>
                    <th className="px-4 py-3">Method</th>
                    <th className="px-4 py-3">Outcome</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {platformLoginHistory.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                        No login events recorded yet.
                      </td>
                    </tr>
                  ) : (
                    platformLoginHistory.map((row) => (
                      <tr key={row.id} className="hover:bg-slate-50">
                        <td className="px-4 py-2.5 font-mono text-slate-600 whitespace-nowrap">
                          {new Date(row.createdAt).toLocaleString()}
                        </td>
                        <td className="px-4 py-2.5 font-medium text-slate-900">{row.organizationName}</td>
                        <td className="px-4 py-2.5 text-slate-700">
                          {row.userName} {row.userRole ? `(${row.userRole})` : ''}
                        </td>
                        <td className="px-4 py-2.5 font-mono text-slate-600">{row.identifier}</td>
                        <td className="px-4 py-2.5 font-mono text-slate-600">{row.authMethod}</td>
                        <td className="px-4 py-2.5">
                          <span className={`font-semibold ${row.success ? 'text-emerald-700' : 'text-red-600'}`}>
                            {row.success ? 'Success' : 'Failed'}
                          </span>
                          {row.failureReason && (
                            <span className="ml-1.5 text-slate-500">· {row.failureReason}</span>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* 4. SYSTEM SETTINGS */}
      {activeTab === 'settings' && (
        <div className="space-y-6 max-w-3xl">
          <div>
            <h1 className="text-xl font-bold text-slate-900">Platform Settings &amp; Feature Flags</h1>
            <p className="text-sm text-slate-500">
              Control global Google Drive backup availability, tenant quotas, and outbound SMTP alerts
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-5">
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-start gap-3">
                <Cloud className="h-5 w-5 text-indigo-700 mt-0.5" />
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">
                    Global Google Drive Per-Tenant Backup
                  </h2>
                  <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                    Master feature flag. Disabling this pauses Google Drive OAuth connections and scheduled backups across all NGO tenants immediately.
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={savingSettings}
                onClick={() =>
                  void handleSaveGlobalDriveFlag(
                    !((settings.global_drive_backup_enabled as { enabled?: boolean })?.enabled ?? true)
                  )
                }
                className={`rounded-lg px-4 py-2 text-xs font-semibold transition whitespace-nowrap ${
                  ((settings.global_drive_backup_enabled as { enabled?: boolean })?.enabled ?? true)
                    ? 'bg-emerald-700 text-white hover:bg-emerald-800'
                    : 'bg-slate-200 text-slate-700 hover:bg-slate-300'
                }`}
              >
                {((settings.global_drive_backup_enabled as { enabled?: boolean })?.enabled ?? true)
                  ? 'Enabled Globally'
                  : 'Disabled Globally'}
              </button>
            </div>

            <div className="border-t border-slate-100 pt-5">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <Shield className="h-4 w-4 text-indigo-700" />
                Plan Tiers &amp; Tenant Quotas
              </div>
              <div className="mt-3 grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
                {(['starter', 'growth', 'enterprise'] as const).map((tier) => {
                  const tierInfo = (settings.plans?.[tier] || {}) as Record<string, number>;
                  return (
                    <div key={tier} className="rounded-lg border border-slate-200 bg-slate-50 p-4">
                      <div className="font-semibold capitalize text-slate-900">{tier}</div>
                      <div className="mt-2 space-y-1 text-slate-600 tabular-nums">
                        <div>Users: up to {tierInfo.maxUsers ?? 50}</div>
                        <div>Projects: up to {tierInfo.maxProjects ?? 10}</div>
                        <div>Storage: {tierInfo.storageMb ?? 5120} MB</div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="border-t border-slate-100 pt-5">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <Settings className="h-4 w-4 text-indigo-700" />
                Outbound Invite &amp; Alert SMTP
              </div>
              <div className="mt-2 text-xs text-slate-600 font-mono">
                Host: {String((settings.smtp as Record<string, unknown>)?.host || 'smtp.sendgrid.net')} · Port:{' '}
                {String((settings.smtp as Record<string, unknown>)?.port || 587)} · From:{' '}
                {String((settings.smtp as Record<string, unknown>)?.fromEmail || 'noreply@sevamis.org')}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ADD NGO + FIRST ADMIN MODAL (12-Field Exclusive Super Admin Provisioning) */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-2xl rounded-2xl border border-slate-200 bg-white p-6 shadow-xl max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">Create New NGO Account</h3>
                <p className="text-xs text-slate-500">
                  NGO Admin will sign in with Organization Email ID + Initial Password and change password on first login.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="rounded p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleCreateOrg} className="mt-4 space-y-4 text-sm">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">1. NGO / Organization Name *</label>
                  <input
                    required
                    value={addForm.name}
                    onChange={(e) => setAddForm({ ...addForm, name: e.target.value })}
                    placeholder="e.g., Gramin Vikas Foundation"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">2. Registration Number *</label>
                  <input
                    required
                    value={addForm.regNo}
                    onChange={(e) => setAddForm({ ...addForm, regNo: e.target.value })}
                    placeholder="NGO-MH-2026-102"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">3. Organization Email ID (Login) *</label>
                  <input
                    type="email"
                    required
                    value={addForm.email}
                    onChange={(e) => setAddForm({ ...addForm, email: e.target.value })}
                    placeholder="admin@ngo.org"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">4. Registered Mobile Number</label>
                  <input
                    value={addForm.phone}
                    onChange={(e) => setAddForm({ ...addForm, phone: e.target.value })}
                    placeholder="+919876543210"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">5. Contact Person Name *</label>
                  <input
                    required
                    value={addForm.contactPerson}
                    onChange={(e) => setAddForm({ ...addForm, contactPerson: e.target.value })}
                    placeholder="Full name of authorized NGO Admin"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Primary Sector</label>
                  <input
                    value={addForm.type}
                    onChange={(e) => setAddForm({ ...addForm, type: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">6. Address</label>
                <input
                  value={addForm.address}
                  onChange={(e) => setAddForm({ ...addForm, address: e.target.value })}
                  placeholder="Headquarters street address"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">7. State</label>
                  <input
                    value={addForm.state}
                    onChange={(e) => setAddForm({ ...addForm, state: e.target.value })}
                    placeholder="e.g., Maharashtra"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">8. District</label>
                  <input
                    value={addForm.district}
                    onChange={(e) => setAddForm({ ...addForm, district: e.target.value })}
                    placeholder="e.g., Pune"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">9. Username (optional)</label>
                  <input
                    value={addForm.username}
                    onChange={(e) => setAddForm({ ...addForm, username: e.target.value })}
                    placeholder="e.g., graminvikas"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 border-t border-slate-200 pt-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">10. Initial Password *</label>
                  <input
                    type="password"
                    required
                    value={addForm.initialPassword}
                    onChange={(e) => setAddForm({ ...addForm, initialPassword: e.target.value })}
                    placeholder="Min 8 chars, upper, lower, number"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">11. Confirm Password *</label>
                  <input
                    type="password"
                    required
                    value={addForm.confirmPassword}
                    onChange={(e) => setAddForm({ ...addForm, confirmPassword: e.target.value })}
                    placeholder="Re-enter initial password"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">12. Account Status</label>
                  <select
                    value={addForm.status}
                    onChange={(e) => setAddForm({ ...addForm, status: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  >
                    <option value="active">Active</option>
                    <option value="inactive">Inactive</option>
                    <option value="suspended">Suspended</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Plan Tier</label>
                  <select
                    value={addForm.plan}
                    onChange={(e) => setAddForm({ ...addForm, plan: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  >
                    <option value="starter">Starter</option>
                    <option value="growth">Growth</option>
                    <option value="enterprise">Enterprise</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Subscription Status</label>
                  <select
                    value={addForm.subscriptionStatus}
                    onChange={(e) => setAddForm({ ...addForm, subscriptionStatus: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  >
                    <option value="active">Active</option>
                    <option value="trial">Trial</option>
                    <option value="expired">Expired</option>
                  </select>
                </div>
              </div>

              <label className="flex items-center gap-2 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={addForm.driveBackupEnabled}
                  onChange={(e) => setAddForm({ ...addForm, driveBackupEnabled: e.target.checked })}
                  className="h-4 w-4 rounded border-slate-300 text-indigo-700"
                />
                Enable per-tenant Google Drive backup for this NGO
              </label>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-medium text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingOrg}
                  className="rounded-lg bg-indigo-700 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-800 disabled:opacity-50"
                >
                  {submittingOrg ? 'Creating...' : 'Create NGO Account'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* EDIT NGO DETAILS MODAL */}
      {editOrgTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-xl rounded-2xl border border-slate-200 bg-white p-6 shadow-xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-bold text-slate-900">Edit NGO Details · {editOrgTarget.name}</h3>
              <button type="button" onClick={() => setEditOrgTarget(null)}>
                <X className="h-4 w-4 text-slate-400" />
              </button>
            </div>
            <form onSubmit={handleSaveEditOrg} className="mt-4 space-y-3.5 text-sm">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">NGO Name</label>
                  <input
                    required
                    value={editForm.name}
                    onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Registration No.</label>
                  <input
                    required
                    value={editForm.regNo}
                    onChange={(e) => setEditForm({ ...editForm, regNo: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Contact Person</label>
                  <input
                    value={editForm.contactPerson}
                    onChange={(e) => setEditForm({ ...editForm, contactPerson: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Registered Mobile</label>
                  <input
                    value={editForm.phone}
                    onChange={(e) => setEditForm({ ...editForm, phone: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">State</label>
                  <input
                    value={editForm.state}
                    onChange={(e) => setEditForm({ ...editForm, state: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">District</label>
                  <input
                    value={editForm.district}
                    onChange={(e) => setEditForm({ ...editForm, district: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Sector</label>
                  <input
                    value={editForm.type}
                    onChange={(e) => setEditForm({ ...editForm, type: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Address</label>
                <input
                  value={editForm.address}
                  onChange={(e) => setEditForm({ ...editForm, address: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Account Status</label>
                  <select
                    value={editForm.status}
                    onChange={(e) => setEditForm({ ...editForm, status: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  >
                    <option value="active">Active</option>
                    <option value="inactive">Inactive</option>
                    <option value="suspended">Suspended</option>
                    <option value="blocked">Blocked</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Plan</label>
                  <select
                    value={editForm.plan}
                    onChange={(e) => setEditForm({ ...editForm, plan: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  >
                    <option value="starter">Starter</option>
                    <option value="growth">Growth</option>
                    <option value="enterprise">Enterprise</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Subscription</label>
                  <select
                    value={editForm.subscriptionStatus}
                    onChange={(e) => setEditForm({ ...editForm, subscriptionStatus: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  >
                    <option value="active">Active</option>
                    <option value="trial">Trial</option>
                    <option value="expired">Expired</option>
                    <option value="suspended">Suspended</option>
                  </select>
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditOrgTarget(null)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-medium text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingOrg}
                  className="rounded-lg bg-indigo-700 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-800 disabled:opacity-50"
                >
                  {submittingOrg ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* RESET NGO ADMIN PASSWORD MODAL */}
      {resetPwdOrg && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-bold text-slate-900">Reset NGO Password · {resetPwdOrg.name}</h3>
              <button type="button" onClick={() => setResetPwdOrg(null)}>
                <X className="h-4 w-4 text-slate-400" />
              </button>
            </div>
            <form onSubmit={handleResetOrgPassword} className="mt-4 space-y-3.5 text-sm">
              <p className="text-xs text-slate-500">
                Sets a new password for {resetPwdOrg.primaryAdminEmail || resetPwdOrg.email} and revokes active sessions.
              </p>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">New Password *</label>
                <input
                  type="password"
                  required
                  value={resetPwdForm.newPassword}
                  onChange={(e) => setResetPwdForm({ ...resetPwdForm, newPassword: e.target.value })}
                  placeholder="Min 8 chars, upper, lower, number"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Confirm Password *</label>
                <input
                  type="password"
                  required
                  value={resetPwdForm.confirmPassword}
                  onChange={(e) => setResetPwdForm({ ...resetPwdForm, confirmPassword: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <label className="flex items-center gap-2 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={resetPwdForm.requireChangeOnLogin}
                  onChange={(e) =>
                    setResetPwdForm({ ...resetPwdForm, requireChangeOnLogin: e.target.checked })
                  }
                  className="h-4 w-4 rounded border-slate-300 text-indigo-700"
                />
                Require NGO Admin to change password on next login
              </label>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setResetPwdOrg(null)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-medium text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingOrg}
                  className="rounded-lg bg-indigo-700 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-800 disabled:opacity-50"
                >
                  {submittingOrg ? 'Resetting...' : 'Reset Password'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* CHANGE NGO LOGIN EMAIL MODAL */}
      {changeEmailOrg && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-bold text-slate-900">Change NGO Login Email</h3>
              <button type="button" onClick={() => setChangeEmailOrg(null)}>
                <X className="h-4 w-4 text-slate-400" />
              </button>
            </div>
            <form onSubmit={handleChangeOrgEmail} className="mt-4 space-y-3.5 text-sm">
              <p className="text-xs text-slate-500">
                Updating the login email for <strong>{changeEmailOrg.name}</strong> will sign out its current admin sessions.
              </p>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">New Login Email ID *</label>
                <input
                  type="email"
                  required
                  value={newOrgEmail}
                  onChange={(e) => setNewOrgEmail(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setChangeEmailOrg(null)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-medium text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingOrg}
                  className="rounded-lg bg-indigo-700 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-800 disabled:opacity-50"
                >
                  {submittingOrg ? 'Updating...' : 'Update Login Email'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmModal
        open={!!deleteTarget}
        danger
        title={`Delete ${deleteTarget?.name}?`}
        description="This permanently deletes the NGO, its projects, forms, and database records. Existing files already uploaded to the NGO's own Google Drive will remain untouched."
        confirmLabel="Delete NGO"
        onConfirm={() => void handleDeleteOrg()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
};
