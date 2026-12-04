import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Award,
  Building2,
  ClipboardList,
  Cloud,
  FileBarChart2,
  FileSpreadsheet,
  FolderKanban,
  KeyRound,
  LayoutDashboard,
  LayoutGrid,
  LogOut,
  Presentation,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Sprout,
  Upload,
  Users,
  X,
} from 'lucide-react';
import { useAuth, type AppRole } from './hooks/useAuth';
import { apiFetch } from './lib/api';
import { LoginPage } from './pages/auth/LoginPage';
import { SuperAdminConsole } from './pages/super-admin/SuperAdminConsole';
import { NgoDashboard } from './pages/ngo-admin/NgoDashboard';
import { FormBuilderView, ProjectsView, type ProjectItem } from './pages/ngo-admin/ProjectsAndForms';
import {
  DataTableView,
  ImportWizardView,
  ReportsView,
  UsersView,
} from './pages/ngo-admin/DataImportReportsUsers';
import { DriveSettingsPage } from './pages/ngo-admin/DriveSettingsPage';
import { FieldUserWorkspace } from './pages/field-user/FieldUserWorkspace';
import { ImpactModule } from './pages/impact/ImpactModule';
import { PWAInstallButton } from './components/pwa/PWAInstallButton';
import { ChangePasswordModal } from './components/auth/ChangePasswordModal';

type SuperTab = 'dashboard' | 'ngos' | 'permissions' | 'audit' | 'settings';
type NgoTab = 'dashboard' | 'impact' | 'projects' | 'forms' | 'import' | 'data' | 'reports' | 'users' | 'drive';

interface LauncherAppTile<T extends string> {
  id: T;
  label: string;
  subtitle: string;
  icon: React.ComponentType<{ className?: string }>;
  iconBg: string;
  iconColor: string;
  requiredAnyPermissions?: string[];
}

const NGO_APP_TILES: LauncherAppTile<NgoTab>[] = [
  {
    id: 'dashboard',
    label: 'Impact Home',
    subtitle: 'Donor KPIs & charts',
    icon: LayoutDashboard,
    iconBg: 'bg-emerald-50 border-emerald-100',
    iconColor: 'text-emerald-700',
    requiredAnyPermissions: ['view_projects', 'view_reports', 'view_all_submissions'],
  },
  {
    id: 'impact',
    label: 'Impact & MEL',
    subtitle: 'B/M/E, OECD & AI reports',
    icon: Award,
    iconBg: 'bg-emerald-100/70 border-emerald-200',
    iconColor: 'text-emerald-800',
    requiredAnyPermissions: ['manage_impact_mel', 'view_reports'],
  },
  {
    id: 'projects',
    label: 'Projects',
    subtitle: 'Programs & zones',
    icon: FolderKanban,
    iconBg: 'bg-teal-50 border-teal-100',
    iconColor: 'text-teal-700',
    requiredAnyPermissions: ['manage_projects', 'view_projects'],
  },
  {
    id: 'forms',
    label: 'Form Builder',
    subtitle: 'Manual & Excel forms',
    icon: ClipboardList,
    iconBg: 'bg-sky-50 border-sky-100',
    iconColor: 'text-sky-700',
    requiredAnyPermissions: ['create_forms', 'assign_forms'],
  },
  {
    id: 'data',
    label: 'Field Data',
    subtitle: 'Verify & export',
    icon: FileSpreadsheet,
    iconBg: 'bg-amber-50 border-amber-100',
    iconColor: 'text-amber-700',
    requiredAnyPermissions: ['view_all_submissions', 'verify_submissions'],
  },
  {
    id: 'import',
    label: 'Sheet Import',
    subtitle: 'Bulk Excel / CSV',
    icon: Upload,
    iconBg: 'bg-violet-50 border-violet-100',
    iconColor: 'text-violet-700',
    requiredAnyPermissions: ['import_data'],
  },
  {
    id: 'reports',
    label: 'Donor Reports',
    subtitle: 'PDF & Excel briefs',
    icon: FileBarChart2,
    iconBg: 'bg-rose-50 border-rose-100',
    iconColor: 'text-rose-700',
    requiredAnyPermissions: ['view_reports', 'generate_reports'],
  },
  {
    id: 'users',
    label: 'Staff & Roles',
    subtitle: 'Team, RBAC & logins',
    icon: Users,
    iconBg: 'bg-indigo-50 border-indigo-100',
    iconColor: 'text-indigo-700',
    requiredAnyPermissions: ['manage_staff', 'manage_permissions'],
  },
  {
    id: 'drive',
    label: 'Google Drive',
    subtitle: 'Auto backup sync',
    icon: Cloud,
    iconBg: 'bg-cyan-50 border-cyan-100',
    iconColor: 'text-cyan-700',
    requiredAnyPermissions: ['manage_drive'],
  },
];

const SUPER_APP_TILES: LauncherAppTile<SuperTab>[] = [
  {
    id: 'dashboard',
    label: 'Global Impact',
    subtitle: 'Network KPIs',
    icon: LayoutDashboard,
    iconBg: 'bg-indigo-50 border-indigo-100',
    iconColor: 'text-indigo-700',
  },
  {
    id: 'ngos',
    label: 'NGO Tenants',
    subtitle: 'Accounts & credentials',
    icon: Building2,
    iconBg: 'bg-emerald-50 border-emerald-100',
    iconColor: 'text-emerald-700',
  },
  {
    id: 'permissions',
    label: 'Role Matrix',
    subtitle: 'RBAC permissions',
    icon: ShieldCheck,
    iconBg: 'bg-violet-50 border-violet-100',
    iconColor: 'text-violet-700',
  },
  {
    id: 'audit',
    label: 'Audit & Logins',
    subtitle: 'History & security',
    icon: ShieldAlert,
    iconBg: 'bg-amber-50 border-amber-100',
    iconColor: 'text-amber-700',
  },
  {
    id: 'settings',
    label: 'System Flags',
    subtitle: 'Drive & plans',
    icon: Settings,
    iconBg: 'bg-slate-100 border-slate-200',
    iconColor: 'text-slate-700',
  },
];

function isFieldWorkspaceRole(role: AppRole): boolean {
  return role === 'FIELD_USER' || role === 'DATA_ENUMERATOR';
}

export default function App() {
  const {
    user,
    authUser,
    authMethod,
    loading,
    canSwitchRoles,
    switcherAccounts,
    signOut,
    switchAccount,
  } = useAuth();

  const [superTab, setSuperTab] = useState<SuperTab>('dashboard');
  const [ngoTab, setNgoTab] = useState<NgoTab>('dashboard');
  const [launcherOpen, setLauncherOpen] = useState(false);
  const [donorMode, setDonorMode] = useState(false);
  const [changePwdOpen, setChangePwdOpen] = useState(false);

  const [orgProjects, setOrgProjects] = useState<ProjectItem[]>([]);
  const [selectedProjectId, setSelectedProjectId] = useState<string>('all');

  const refreshOrgProjects = async () => {
    if (!user || user.role === 'SUPER_ADMIN' || isFieldWorkspaceRole(user.role)) return;
    try {
      const data = await apiFetch<ProjectItem[]>('/api/projects');
      setOrgProjects(data);
    } catch {
      // ignore offline
    }
  };

  useEffect(() => {
    setSelectedProjectId('all');
    setLauncherOpen(false);
    setDonorMode(false);
    if (user?.role === 'SUPER_ADMIN') {
      setSuperTab('dashboard');
    } else if (user && !isFieldWorkspaceRole(user.role)) {
      setNgoTab('dashboard');
      void refreshOrgProjects();
    }
  }, [user?.id, user?.role]);

  if (loading) {
    return (
      <div className="min-h-screen bg-[#F8FAF8] flex items-center justify-center p-6">
        <div className="flex flex-col items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-emerald-700 text-white">
            <Sprout className="h-6 w-6" />
          </div>
          <div className="text-base font-bold text-slate-900">SEVA MIS</div>
          <div className="text-xs text-slate-500">Loading your workspace...</div>
        </div>
      </div>
    );
  }

  if (!user) {
    return <LoginPage />;
  }

  // Mandatory first-login initial password change gate for password sessions
  if (authUser?.mustChangePassword && authMethod !== 'google') {
    return (
      <div className="min-h-screen bg-[#F8FAF8]">
        <ChangePasswordModal open forced />
      </div>
    );
  }

  const renderRoleSwitcher = () => {
    if (!canSwitchRoles || switcherAccounts.length === 0) return null;
    return (
      <select
        aria-label="Switch active role workspace"
        value={user.id}
        onChange={(e) => {
          const val = e.target.value;
          void switchAccount(val === authUser?.id ? null : val);
        }}
        className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-800 max-w-[200px] sm:max-w-[240px] truncate hover:border-slate-300 focus:border-emerald-700 focus:outline-none"
      >
        {switcherAccounts.map((acc) => (
          <option key={acc.id} value={acc.id} className="text-slate-900">
            [{acc.role}] {acc.name} ({acc.organizationName})
          </option>
        ))}
      </select>
    );
  };

  /* ==========================================================================
   * 1. FIELD STAFF — CLEAN MOBILE APP LAUNCHER & ASSIGNED FORMS WORKSPACE
   * ========================================================================== */
  if (isFieldWorkspaceRole(user.role)) {
    return (
      <div className="min-h-screen bg-[#F8FAF8] flex flex-col">
        <header className="sticky top-0 z-30 flex items-center justify-between gap-3 border-b border-slate-200/80 bg-white/95 backdrop-blur-md px-4 sm:px-6 h-16">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-700 text-white shrink-0">
              <Sprout className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="text-sm font-bold text-slate-900 whitespace-nowrap leading-tight">
                SEVA MIS Field
              </div>
              <div className="text-[11px] text-slate-500 truncate">
                {user.organizationName}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {renderRoleSwitcher()}
            <PWAInstallButton />
            <button
              type="button"
              onClick={() => setChangePwdOpen(true)}
              className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
              title="Change password"
              aria-label="Change password"
            >
              <KeyRound className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => void signOut()}
              className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
              title="Sign out"
              aria-label="Sign out"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </header>

        <main className="flex-1 px-4 sm:px-6 py-5 sm:py-6">
          <FieldUserWorkspace user={user} />
        </main>

        <ChangePasswordModal open={changePwdOpen} onClose={() => setChangePwdOpen(false)} />
      </div>
    );
  }

  /* ==========================================================================
   * 2. SUPER ADMIN — CLEAN ICON-BASED APP LAUNCHER CONSOLE
   * ========================================================================== */
  if (user.role === 'SUPER_ADMIN') {
    const activeTile = SUPER_APP_TILES.find((t) => t.id === superTab);

    return (
      <div className="min-h-screen bg-[#F8FAF8] flex flex-col">
        <header className="sticky top-0 z-30 flex items-center justify-between gap-3 border-b border-slate-200/80 bg-white/95 backdrop-blur-md px-4 sm:px-8 h-16">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => {
                setSuperTab('dashboard');
                setLauncherOpen(false);
              }}
              className="flex items-center gap-2.5 shrink-0 text-left"
            >
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-700 text-white">
                <Sprout className="h-5 w-5" />
              </div>
              <div className="hidden sm:block">
                <div className="text-sm font-bold text-slate-900 leading-tight">SEVA MIS</div>
                <div className="text-[11px] text-slate-500">Super Admin Platform</div>
              </div>
            </button>

            {superTab !== 'dashboard' && (
              <button
                type="button"
                onClick={() => setSuperTab('dashboard')}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 whitespace-nowrap"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Home
              </button>
            )}

            <button
              type="button"
              onClick={() => setLauncherOpen((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition whitespace-nowrap ${
                launcherOpen
                  ? 'border-indigo-600 bg-indigo-50 text-indigo-800'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
              aria-expanded={launcherOpen}
            >
              <LayoutGrid className="h-3.5 w-3.5" />
              Apps
            </button>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {renderRoleSwitcher()}
            <PWAInstallButton />
            <button
              type="button"
              onClick={() => setChangePwdOpen(true)}
              className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
              title="Change password"
              aria-label="Change password"
            >
              <KeyRound className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => void signOut()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              title="Sign out"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden md:inline">Sign Out</span>
            </button>
          </div>
        </header>

        {launcherOpen && (
          <div className="fixed inset-0 z-40 bg-slate-950/30 backdrop-blur-[2px]" onClick={() => setLauncherOpen(false)}>
            <div className="mx-auto mt-20 max-w-2xl px-4" onClick={(e) => e.stopPropagation()}>
              <div className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 shadow-xl">
                <div className="flex items-center justify-between pb-4 border-b border-slate-100">
                  <div>
                    <h2 className="text-base font-bold text-slate-900">Platform Apps</h2>
                    <p className="text-xs text-slate-500">Choose a management module</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setLauncherOpen(false)}
                    className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                    aria-label="Close app launcher"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
                <div className="mt-5 grid grid-cols-2 sm:grid-cols-3 gap-3.5">
                  {SUPER_APP_TILES.map((tile) => {
                    const Icon = tile.icon;
                    const active = superTab === tile.id;
                    return (
                      <button
                        key={tile.id}
                        type="button"
                        onClick={() => {
                          setSuperTab(tile.id);
                          setLauncherOpen(false);
                        }}
                        className={`flex flex-col items-center text-center rounded-2xl border p-4 transition active:scale-[0.98] ${
                          active
                            ? 'border-indigo-600 bg-indigo-50/50'
                            : 'border-slate-200/90 bg-white hover:border-indigo-300 hover:bg-slate-50/60'
                        }`}
                      >
                        <div
                          className={`flex h-12 w-12 items-center justify-center rounded-2xl border ${tile.iconBg} ${tile.iconColor}`}
                        >
                          <Icon className="h-6 w-6" />
                        </div>
                        <span className="mt-3 text-sm font-semibold text-slate-900">{tile.label}</span>
                        <span className="mt-0.5 text-[11px] text-slate-500">{tile.subtitle}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        )}

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto space-y-6">
          {superTab === 'dashboard' && (
            <section aria-label="Platform navigation launcher" className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-semibold uppercase tracking-[0.12em] text-slate-500">
                  Quick Launcher
                </h2>
                <span className="text-xs text-slate-500">{user.email}</span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3.5">
                {SUPER_APP_TILES.map((tile) => {
                  const Icon = tile.icon;
                  const active = superTab === tile.id;
                  return (
                    <button
                      key={tile.id}
                      type="button"
                      onClick={() => setSuperTab(tile.id)}
                      className={`flex items-center gap-3.5 rounded-2xl border bg-white p-4 text-left transition active:scale-[0.99] ${
                        active
                          ? 'border-indigo-600 ring-1 ring-indigo-600/20'
                          : 'border-slate-200 hover:border-indigo-300 hover:bg-slate-50/50'
                      }`}
                    >
                      <div
                        className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border ${tile.iconBg} ${tile.iconColor}`}
                      >
                        <Icon className="h-6 w-6" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-slate-900 truncate">{tile.label}</div>
                        <div className="text-xs text-slate-500 truncate">{tile.subtitle}</div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          {superTab !== 'dashboard' && activeTile && (
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <button
                type="button"
                onClick={() => setSuperTab('dashboard')}
                className="hover:text-slate-900 font-medium"
              >
                Platform Home
              </button>
              <span aria-hidden="true">/</span>
              <span className="font-semibold text-slate-800">{activeTile.label}</span>
            </div>
          )}

          <SuperAdminConsole activeTab={superTab} />
        </main>

        <ChangePasswordModal open={changePwdOpen} onClose={() => setChangePwdOpen(false)} />
      </div>
    );
  }

  /* ==========================================================================
   * 3. NGO ADMIN & STAFF ROLES — RBAC-FILTERED DONOR DASHBOARD + APP LAUNCHER
   * ========================================================================== */
  const userPerms = user.permissions || [];
  const allowedNgoTiles = NGO_APP_TILES.filter((tile) => {
    if (user.role === 'NGO_ADMIN') return true;
    if (!tile.requiredAnyPermissions || tile.requiredAnyPermissions.length === 0) return true;
    return tile.requiredAnyPermissions.some((p) => userPerms.includes(p));
  });

  const safeActiveTab = allowedNgoTiles.some((t) => t.id === ngoTab)
    ? ngoTab
    : (allowedNgoTiles[0]?.id || 'dashboard');
  const activeNgoTile = allowedNgoTiles.find((t) => t.id === safeActiveTab);
  const moduleLauncherTiles = allowedNgoTiles.filter((t) => t.id !== 'dashboard');

  return (
    <div className="min-h-screen bg-[#F8FAF8] flex flex-col">
      <header className="sticky top-0 z-30 flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/80 bg-white/95 backdrop-blur-md px-4 sm:px-8 py-2.5 min-h-16 no-print">
        <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
          <button
            type="button"
            onClick={() => {
              setNgoTab('dashboard');
              setLauncherOpen(false);
            }}
            className="flex items-center gap-2.5 shrink-0 text-left"
          >
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-700 text-white">
              <Sprout className="h-5 w-5" />
            </div>
            <div className="hidden sm:block min-w-0">
              <div className="text-sm font-bold text-slate-900 leading-tight">SEVA MIS</div>
              <div className="text-[11px] text-slate-500 max-w-[180px] truncate">
                {user.organizationName || 'NGO Workspace'} · {user.role.replace(/_/g, ' ')}
              </div>
            </div>
          </button>

          {safeActiveTab !== 'dashboard' && (
            <button
              type="button"
              onClick={() => setNgoTab('dashboard')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 whitespace-nowrap"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Dashboard
            </button>
          )}

          {!donorMode && (
            <button
              type="button"
              onClick={() => setLauncherOpen((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition whitespace-nowrap ${
                launcherOpen
                  ? 'border-emerald-700 bg-emerald-50 text-emerald-800'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
              aria-expanded={launcherOpen}
            >
              <LayoutGrid className="h-3.5 w-3.5" />
              All Apps
            </button>
          )}

          <div className="flex items-center">
            <label htmlFor="project-scope" className="sr-only">
              Project scope
            </label>
            <select
              id="project-scope"
              value={selectedProjectId}
              onChange={(e) => setSelectedProjectId(e.target.value)}
              className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-800 max-w-[165px] sm:max-w-[230px] truncate hover:border-slate-300 focus:border-emerald-700 focus:outline-none"
            >
              <option value="all">All Projects ({orgProjects.length})</option>
              {orgProjects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {safeActiveTab === 'dashboard' && (
            <button
              type="button"
              onClick={() => {
                setDonorMode((v) => !v);
                setLauncherOpen(false);
              }}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition whitespace-nowrap ${
                donorMode
                  ? 'border-emerald-700 bg-emerald-700 text-white hover:bg-emerald-800'
                  : 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
              }`}
            >
              <Presentation className="h-3.5 w-3.5" />
              <span>{donorMode ? 'Exit Donor View' : 'Donor View'}</span>
            </button>
          )}
          {!donorMode && renderRoleSwitcher()}
          {!donorMode && <PWAInstallButton />}
          {!donorMode && (
            <button
              type="button"
              onClick={() => setChangePwdOpen(true)}
              className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
              title="Change password"
              aria-label="Change password"
            >
              <KeyRound className="h-3.5 w-3.5" />
            </button>
          )}
          {!donorMode && (
            <button
              type="button"
              onClick={() => void signOut()}
              className="flex h-9 w-9 sm:w-auto sm:px-3 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50"
              title="Sign out"
              aria-label="Sign out"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden lg:inline">Sign Out</span>
            </button>
          )}
        </div>
      </header>

      {launcherOpen && (
        <div
          className="fixed inset-0 z-40 bg-slate-950/30 backdrop-blur-[2px] no-print"
          onClick={() => setLauncherOpen(false)}
        >
          <div className="mx-auto mt-20 max-w-3xl px-4" onClick={(e) => e.stopPropagation()}>
            <div className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 shadow-xl">
              <div className="flex items-center justify-between pb-4 border-b border-slate-100">
                <div>
                  <h2 className="text-base font-bold text-slate-900">
                    {user.organizationName || 'NGO Workspace'} Apps
                  </h2>
                  <p className="text-xs text-slate-500">
                    Showing modules authorized for your role ({user.role.replace(/_/g, ' ')})
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setLauncherOpen(false)}
                  className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                  aria-label="Close app launcher"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="mt-5 grid grid-cols-2 sm:grid-cols-4 gap-3.5">
                {allowedNgoTiles.map((tile) => {
                  const Icon = tile.icon;
                  const active = safeActiveTab === tile.id;
                  return (
                    <button
                      key={tile.id}
                      type="button"
                      onClick={() => {
                        setNgoTab(tile.id);
                        setLauncherOpen(false);
                      }}
                      className={`flex flex-col items-center text-center rounded-2xl border p-4 min-h-[116px] justify-center transition active:scale-[0.98] ${
                        active
                          ? 'border-emerald-700 bg-emerald-50/50'
                          : 'border-slate-200/90 bg-white hover:border-emerald-300 hover:bg-slate-50/60'
                      }`}
                    >
                      <div
                        className={`flex h-12 w-12 items-center justify-center rounded-2xl border ${tile.iconBg} ${tile.iconColor}`}
                      >
                        <Icon className="h-6 w-6" />
                      </div>
                      <span className="mt-3 text-sm font-semibold text-slate-900">{tile.label}</span>
                      <span className="mt-0.5 text-[11px] text-slate-500">{tile.subtitle}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      <main className="flex-1 px-4 sm:px-6 lg:px-8 py-6 sm:py-8 max-w-7xl w-full mx-auto space-y-8">
        {safeActiveTab === 'dashboard' && (
          <NgoDashboard
            selectedProjectId={selectedProjectId}
            projects={orgProjects}
            onSelectProject={setSelectedProjectId}
            donorMode={donorMode}
            onToggleDonorMode={() => setDonorMode((v) => !v)}
            onNavigate={(t) => {
              if (allowedNgoTiles.some((tile) => tile.id === t)) {
                setNgoTab(t as NgoTab);
              }
            }}
            launcherSlot={
              !donorMode && moduleLauncherTiles.length > 0 ? (
                <section
                  aria-label="Workspace App Launcher"
                  className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 no-print"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                    <div>
                      <h2 className="text-base font-bold text-slate-900">Workspace Launcher</h2>
                      <p className="text-xs text-slate-500">
                        One-tap access to your authorized SEVA MIS modules
                      </p>
                    </div>
                    <span className="text-xs font-medium text-slate-400">
                      {moduleLauncherTiles.length} apps available
                    </span>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-3">
                    {moduleLauncherTiles.map((tile) => {
                      const Icon = tile.icon;
                      return (
                        <button
                          key={tile.id}
                          type="button"
                          onClick={() => setNgoTab(tile.id)}
                          className="group flex flex-col items-center justify-center text-center rounded-2xl border border-slate-200/80 bg-[#FAFBF9] hover:bg-white hover:border-emerald-400 hover:shadow-xs px-3 py-4 min-h-[112px] transition active:scale-[0.98]"
                        >
                          <div
                            className={`flex h-12 w-12 items-center justify-center rounded-2xl border transition group-hover:scale-105 ${tile.iconBg} ${tile.iconColor}`}
                          >
                            <Icon className="h-6 w-6" />
                          </div>
                          <span className="mt-2.5 text-xs font-semibold text-slate-900 leading-tight">
                            {tile.label}
                          </span>
                          <span className="mt-0.5 text-[11px] text-slate-500 leading-tight">
                            {tile.subtitle}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </section>
              ) : null
            }
          />
        )}

        {safeActiveTab !== 'dashboard' && (
          <div className="space-y-5">
            {activeNgoTile && (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div
                    className={`flex h-10 w-10 items-center justify-center rounded-xl border ${activeNgoTile.iconBg} ${activeNgoTile.iconColor}`}
                  >
                    <activeNgoTile.icon className="h-5 w-5" />
                  </div>
                  <div>
                    <div className="flex items-center gap-1.5 text-xs text-slate-500">
                      <button
                        type="button"
                        onClick={() => setNgoTab('dashboard')}
                        className="hover:text-emerald-800 font-medium"
                      >
                        Impact Home
                      </button>
                      <span aria-hidden="true">/</span>
                      <span className="text-slate-700 font-semibold">{activeNgoTile.label}</span>
                    </div>
                    <div className="text-xs text-slate-500">{activeNgoTile.subtitle}</div>
                  </div>
                </div>
              </div>
            )}

            {safeActiveTab === 'impact' && <ImpactModule selectedProjectId={selectedProjectId} />}
            {safeActiveTab === 'projects' && <ProjectsView onProjectsChanged={() => void refreshOrgProjects()} />}
            {safeActiveTab === 'forms' && (
              <FormBuilderView selectedProjectId={selectedProjectId} projects={orgProjects} />
            )}
            {safeActiveTab === 'import' && <ImportWizardView projects={orgProjects} />}
            {safeActiveTab === 'data' && <DataTableView selectedProjectId={selectedProjectId} />}
            {safeActiveTab === 'reports' && (
              <ReportsView selectedProjectId={selectedProjectId} projects={orgProjects} />
            )}
            {safeActiveTab === 'users' && <UsersView projects={orgProjects} />}
            {safeActiveTab === 'drive' && <DriveSettingsPage />}
          </div>
        )}
      </main>

      <ChangePasswordModal open={changePwdOpen} onClose={() => setChangePwdOpen(false)} />
    </div>
  );
}
