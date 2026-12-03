import React, { useEffect, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  ClipboardList,
  Cloud,
  Download,
  FileSpreadsheet,
  FolderKanban,
  HeartPulse,
  IndianRupee,
  Layers,
  MapPin,
  Percent,
  Printer,
  RefreshCw,
  Sprout,
  TrendingUp,
  Users,
  Wheat,
  WifiOff,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { apiFetch } from '../../lib/api';
import { loadDashboardCache, saveDashboardCache } from '../../lib/offlineDb';
import { GpsClusterMap, type GpsPoint } from '../../components/charts/GpsClusterMap';
import { OrgWorkflowDiagram } from '../../components/charts/OrgWorkflowDiagram';
import type { ProjectItem } from './ProjectsAndForms';

type ImpactIconKey =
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

interface DynamicKpiCard {
  key: string;
  label: string;
  value: number;
  formattedValue: string;
  subtitle: string;
  aggregation: 'sum' | 'avg' | 'count_true' | 'distinct' | 'count';
  unit: string | null;
  icon: ImpactIconKey;
  colorTone: 'emerald' | 'amber' | 'teal' | 'sky' | 'indigo' | 'rose';
}

interface DynamicMetricOption {
  key: string;
  label: string;
  aggregation: 'sum' | 'avg' | 'count';
  isCurrency: boolean;
  isPercent: boolean;
  unit: string | null;
}

interface DynamicBreakdownRow {
  category: string;
  entries: number;
  metrics: Record<string, number>;
}

interface DynamicBreakdownDimension {
  fieldKey: string;
  fieldLabel: string;
  distinctCount: number;
  rows: DynamicBreakdownRow[];
}

interface FormImpactCardSummary {
  formId: string;
  formName: string;
  projectId: string;
  projectName: string;
  entries: number;
  verifiedPct: number;
  highlights: Array<{ label: string; formattedValue: string }>;
}

interface AvailableFormOption {
  id: string;
  name: string;
  projectId: string;
  projectName: string;
  status: string;
  fieldCount: number;
  submissionCount: number;
}

interface DashboardPayload {
  organization: { id: string; name: string; type: string; plan: string; driveBackupEnabled: boolean };
  scope: {
    projectId: string;
    projectName: string;
    formId: string;
    formName: string;
  };
  availableForms: AvailableFormOption[];
  dynamicImpact: {
    scopeLabel: string;
    totalRecords: number;
    kpiCards: DynamicKpiCard[];
    metricOptions: DynamicMetricOption[];
    breakdowns: DynamicBreakdownDimension[];
    formSummaries: FormImpactCardSummary[];
  };
  kpis: {
    totalSubmissions: number;
    verifiedCount: number;
    flaggedCount: number;
    activeProjects: number;
    publishedForms: number;
    fieldCollectors: number;
    gpsCoveragePct: number;
  };
  driveSummary: {
    enabledForOrg: boolean;
    status: string;
    googleAccountEmail: string | null;
    rootFolderName: string | null;
    lastSyncAt: string | null;
  };
  entriesOverTime: Array<{ date: string; fullDate: string; entries: number }>;
  regionDistribution: Array<{ name: string; value: number }>;
  statusDistribution: Array<{ name: string; key: string; value: number }>;
  gpsPoints: GpsPoint[];
}

const PIE_COLORS: Record<string, string> = {
  verified: '#15803D',
  submitted: '#0F766E',
  flagged: '#D97706',
  rejected: '#DC2626',
};

const BAR_COLORS = ['#0F766E', '#15803D', '#0284C7', '#D97706', '#65A30D', '#0D9488'];

const ICON_MAP: Record<ImpactIconKey, React.ComponentType<{ className?: string }>> = {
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

const TONE_CLASSES: Record<DynamicKpiCard['colorTone'], string> = {
  emerald: 'bg-emerald-50 border-emerald-100 text-emerald-700',
  amber: 'bg-amber-50 border-amber-100 text-amber-700',
  teal: 'bg-teal-50 border-teal-100 text-teal-700',
  sky: 'bg-sky-50 border-sky-100 text-sky-700',
  indigo: 'bg-indigo-50 border-indigo-100 text-indigo-700',
  rose: 'bg-rose-50 border-rose-100 text-rose-700',
};

function formatRelativeTime(iso: string | null): string {
  if (!iso) return 'Not backed up yet';
  const diffMs = Date.now() - new Date(iso).getTime();
  const mins = Math.max(0, Math.round(diffMs / 60_000));
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins} min ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs} hr ago`;
  return `${Math.round(hrs / 24)} days ago`;
}

function formatAxisMetric(val: number, metric: DynamicMetricOption | undefined): string {
  if (!metric) return String(val);
  if (metric.isCurrency) {
    if (Math.abs(val) >= 10_000_000) return `₹${(val / 10_000_000).toFixed(1)}Cr`;
    if (Math.abs(val) >= 100_000) return `₹${(val / 100_000).toFixed(1)}L`;
    return `₹${Math.round(val).toLocaleString('en-IN')}`;
  }
  if (metric.isPercent) return `${val}%`;
  return metric.unit ? `${val} ${metric.unit}` : val.toLocaleString('en-IN');
}

export const NgoDashboard: React.FC<{
  selectedProjectId: string;
  projects?: ProjectItem[];
  onSelectProject?: (projectId: string) => void;
  donorMode?: boolean;
  onToggleDonorMode?: () => void;
  onNavigate: (tab: string) => void;
  launcherSlot?: React.ReactNode;
}> = ({
  selectedProjectId,
  projects = [],
  onSelectProject,
  donorMode = false,
  onNavigate,
  launcherSlot,
}) => {
  const [days, setDays] = useState(30);
  const [selectedFormId, setSelectedFormId] = useState<string>('all');
  const [selectedDimensionKey, setSelectedDimensionKey] = useState<string>('');
  const [selectedMetricKey, setSelectedMetricKey] = useState<string>('');

  const [data, setData] = useState<DashboardPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [offlineFallbackAt, setOfflineFallbackAt] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Reset form filter when project changes so stale form IDs from another project aren't kept
  useEffect(() => {
    setSelectedFormId('all');
  }, [selectedProjectId]);

  const cacheKey = `ngo_dash_v3_${selectedProjectId}_${selectedFormId}_${days}`;

  const fetchDashboard = async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        projectId: selectedProjectId,
        formId: selectedFormId,
        days: String(days),
      });
      const res = await apiFetch<DashboardPayload>(`/api/dashboard?${params}`);
      setData(res);
      setOfflineFallbackAt(null);
      await saveDashboardCache(cacheKey, res);
    } catch (err: unknown) {
      const cached = await loadDashboardCache<DashboardPayload>(cacheKey);
      if (cached) {
        setData(cached.data);
        setOfflineFallbackAt(cached.updatedAt);
      } else {
        setError(err instanceof Error ? err.message : 'Unable to load dashboard.');
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void fetchDashboard();
  }, [selectedProjectId, selectedFormId, days]);

  // Keep active chart dimension & metric synchronized whenever form/project changes
  useEffect(() => {
    if (!data?.dynamicImpact) return;
    const dims = data.dynamicImpact.breakdowns;
    const metrics = data.dynamicImpact.metricOptions;

    if (!dims.some((d) => d.fieldKey === selectedDimensionKey)) {
      setSelectedDimensionKey(dims[0]?.fieldKey || '');
    }
    if (!metrics.some((m) => m.key === selectedMetricKey)) {
      setSelectedMetricKey(metrics[0]?.key || '__entries');
    }
  }, [data]);

  const activeDimension =
    data?.dynamicImpact.breakdowns.find((d) => d.fieldKey === selectedDimensionKey) ||
    data?.dynamicImpact.breakdowns[0] ||
    null;

  const activeMetric =
    data?.dynamicImpact.metricOptions.find((m) => m.key === selectedMetricKey) ||
    data?.dynamicImpact.metricOptions[0] || {
      key: '__entries',
      label: 'Submissions',
      aggregation: 'count' as const,
      isCurrency: false,
      isPercent: false,
      unit: null,
    };

  const chartRows = (activeDimension?.rows || [])
    .map((r) => ({
      category: r.category,
      value: r.metrics[activeMetric.key] ?? r.entries,
      entries: r.entries,
    }))
    .sort((a, b) => b.value - a.value)
    .slice(0, 8);

  const exportBreakdownCsv = () => {
    if (!activeDimension || !data) return;
    const metricCols = data.dynamicImpact.metricOptions;
    const header = [activeDimension.fieldLabel, ...metricCols.map((m) => m.label)];
    const rows = activeDimension.rows.map((r) => [
      `"${r.category.replace(/"/g, '""')}"`,
      ...metricCols.map((m) => String(r.metrics[m.key] ?? 0)),
    ]);
    const csv = [header.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `impact_${activeDimension.fieldKey}_${days}d.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const exportTrendCsv = () => {
    if (!data) return;
    const csv = [
      ['Date', 'Entries'],
      ...data.entriesOverTime.map((d) => [d.fullDate, String(d.entries)]),
    ]
      .map((r) => r.join(','))
      .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `entries_trend_${days}d.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (loading && !data) {
    return (
      <div className="space-y-6">
        <div className="h-44 rounded-2xl border border-slate-200 bg-white animate-pulse" />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-32 rounded-2xl border border-slate-200 bg-white animate-pulse" />
          ))}
        </div>
        <div className="h-72 rounded-2xl border border-slate-200 bg-white animate-pulse" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="rounded-2xl border border-red-200 bg-red-50 p-6 text-sm text-red-800">
        {error || 'Dashboard data is unavailable.'}
      </div>
    );
  }

  const verifiedPct = data.kpis.totalSubmissions
    ? Math.round((data.kpis.verifiedCount / data.kpis.totalSubmissions) * 100)
    : 0;

  const kpiCards = data.dynamicImpact.kpiCards;
  const kpiGridCols =
    kpiCards.length <= 2
      ? 'grid-cols-1 sm:grid-cols-2'
      : kpiCards.length === 3
        ? 'grid-cols-1 sm:grid-cols-3'
        : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4';

  return (
    <div className="space-y-6 sm:space-y-7">
      {offlineFallbackAt && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs font-medium text-amber-950 no-print">
          <div className="flex items-center gap-2">
            <WifiOff className="h-4 w-4 shrink-0" />
            <span>
              Offline mode — showing cached form analytics from{' '}
              {new Date(offlineFallbackAt).toLocaleString()}.
            </span>
          </div>
          <button
            type="button"
            onClick={() => void fetchDashboard()}
            className="underline font-semibold"
          >
            Retry
          </button>
        </div>
      )}

      {/* Editorial Donor Impact Hero Banner */}
      <section className="relative overflow-hidden rounded-2xl border border-slate-200 bg-emerald-950 text-white">
        <img
          src="/src/assets/images/donor_impact_hero_1796290598708.jpg"
          alt={`${data.organization.name} live project and form impact overview`}
          referrerPolicy="no-referrer"
          className="absolute inset-0 h-full w-full object-cover opacity-55"
        />
        <div className="absolute inset-0 bg-gradient-to-r from-slate-950/90 via-emerald-950/75 to-slate-950/55" />

        <div className="relative z-10 flex flex-col lg:flex-row lg:items-end justify-between gap-6 p-6 sm:p-8">
          <div className="space-y-2 max-w-2xl">
            <div className="text-xs font-semibold uppercase tracking-[0.14em] text-emerald-300">
              {donorMode ? 'Donor Impact Brief' : 'Live Form-Driven Impact'} · Last {days} Days
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-white">
              {selectedFormId !== 'all'
                ? data.scope.formName
                : selectedProjectId !== 'all'
                  ? data.scope.projectName
                  : data.organization.name}
            </h1>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs sm:text-sm text-emerald-50/90">
              <span>{data.dynamicImpact.scopeLabel}</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">{data.kpis.totalSubmissions} form records</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">{data.kpis.gpsCoveragePct}% GPS geo-verified</span>
              {!donorMode && (
                <>
                  <span aria-hidden="true">·</span>
                  <button
                    type="button"
                    onClick={() => onNavigate('drive')}
                    className="inline-flex items-center gap-1.5 font-medium text-emerald-200 hover:text-white hover:underline"
                  >
                    <Cloud className="h-3.5 w-3.5" />
                    {data.driveSummary.status === 'connected'
                      ? `Drive synced ${formatRelativeTime(data.driveSummary.lastSyncAt)}`
                      : data.driveSummary.status === 'revoked'
                        ? 'Reconnect Google Drive'
                        : 'Connect Google Drive'}
                  </button>
                </>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 no-print">
            <div className="flex items-center gap-1 rounded-xl bg-white/15 backdrop-blur-sm p-1 border border-white/15">
              {[7, 30, 90].map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setDays(d)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                    days === d ? 'bg-white text-slate-900' : 'text-white/85 hover:text-white'
                  }`}
                >
                  {d}d
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-white/15 hover:bg-white/25 border border-white/20 px-3.5 py-2 text-xs font-semibold text-white transition whitespace-nowrap"
            >
              <Printer className="h-3.5 w-3.5" />
              Print Brief
            </button>

            <button
              type="button"
              onClick={() => void fetchDashboard()}
              className="rounded-xl bg-white/15 hover:bg-white/25 border border-white/20 p-2 text-white transition"
              title="Refresh impact metrics"
              aria-label="Refresh impact metrics"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>
      </section>

      {/* Project & Form Impact Filter Bar — dynamically adapts all KPIs & charts to the selected Project + Form */}
      <section
        aria-label="Filter impact by project and form"
        className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 space-y-3.5 no-print"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="text-xs font-semibold uppercase tracking-[0.1em] text-slate-500">
              Impact Source:
            </span>

            {onSelectProject && projects.length > 0 && (
              <div className="flex items-center gap-1.5">
                <FolderKanban className="h-4 w-4 text-emerald-700 shrink-0" />
                <select
                  aria-label="Filter impact by project"
                  value={selectedProjectId}
                  onChange={(e) => onSelectProject(e.target.value)}
                  className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-800 max-w-[230px] truncate hover:border-slate-300 focus:border-emerald-700 focus:outline-none"
                >
                  <option value="all">All Projects ({projects.length})</option>
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="flex items-center gap-1.5">
              <ClipboardList className="h-4 w-4 text-teal-700 shrink-0" />
              <select
                aria-label="Filter impact by form"
                value={selectedFormId}
                onChange={(e) => setSelectedFormId(e.target.value)}
                className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-800 max-w-[260px] truncate hover:border-slate-300 focus:border-emerald-700 focus:outline-none"
              >
                <option value="all">All Forms ({data.availableForms.length})</option>
                {data.availableForms.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name} ({f.submissionCount})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="text-xs text-slate-500 tabular-nums">
            Showing live metrics strictly from{' '}
            <strong className="text-slate-800">{data.dynamicImpact.totalRecords}</strong> form submissions
          </div>
        </div>

        {/* Fast 1-Tap Form Selector Tabs */}
        {data.availableForms.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setSelectedFormId('all')}
              className={`rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                selectedFormId === 'all'
                  ? 'border-emerald-700 bg-emerald-700 text-white'
                  : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-emerald-300 hover:bg-white'
              }`}
            >
              All Forms ({data.availableForms.reduce((s, f) => s + f.submissionCount, 0)})
            </button>
            {data.availableForms.map((f) => {
              const active = selectedFormId === f.id;
              return (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setSelectedFormId(f.id)}
                  className={`rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                    active
                      ? 'border-emerald-700 bg-emerald-700 text-white'
                      : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-emerald-300 hover:bg-white'
                  }`}
                >
                  {f.name}{' '}
                  <span className={active ? 'text-emerald-100' : 'text-slate-400'}>
                    · {f.submissionCount}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* Dynamic Form-Data-Driven KPI Widgets */}
      <section aria-label="Dynamic Form Impact Metrics" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              {selectedFormId !== 'all' ? `${data.scope.formName} — Impact Metrics` : 'Form Data Impact Summary'}
            </h2>
            <p className="text-xs text-slate-500">
              Calculated directly from actual fields submitted in the selected project &amp; form
            </p>
          </div>
        </div>

        <div className={`grid ${kpiGridCols} gap-4`}>
          {kpiCards.map((card) => {
            const Icon = ICON_MAP[card.icon] || Activity;
            const toneClass = TONE_CLASSES[card.colorTone] || TONE_CLASSES.emerald;
            return (
              <div
                key={card.key}
                className="rounded-2xl border border-slate-200 bg-white p-5 flex items-start justify-between gap-4"
              >
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-slate-500 truncate">{card.label}</div>
                  <div className="mt-2 text-2xl sm:text-3xl font-bold tracking-tight text-slate-950 tabular-nums">
                    {card.formattedValue}
                  </div>
                  <div className="mt-1.5 text-xs text-slate-600 tabular-nums line-clamp-2">
                    {card.subtitle}
                  </div>
                </div>
                <div
                  className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border ${toneClass}`}
                >
                  <Icon className="h-6 w-6" />
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Per-Form Impact Snapshot Grid (shown when viewing "All Forms" across 2+ forms so each form's unique impact is clear) */}
      {selectedFormId === 'all' && data.dynamicImpact.formSummaries.length > 1 && (
        <section aria-label="Impact by Form" className="space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-base font-bold text-slate-900">Impact Breakdown by Form</h2>
              <p className="text-xs text-slate-500">
                Click any form card to view its dedicated KPI widgets and field charts
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {data.dynamicImpact.formSummaries.map((fs) => (
              <button
                key={fs.formId}
                type="button"
                onClick={() => setSelectedFormId(fs.formId)}
                className="rounded-2xl border border-slate-200 bg-white hover:border-emerald-500 p-5 text-left transition space-y-3.5 active:scale-[0.99]"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-[11px] font-semibold text-emerald-700 truncate">
                      {fs.projectName}
                    </div>
                    <div className="mt-0.5 text-sm font-bold text-slate-900 truncate">
                      {fs.formName}
                    </div>
                  </div>
                  <span className="text-xs font-semibold text-slate-600 tabular-nums shrink-0">
                    {fs.entries} entries
                  </span>
                </div>

                {fs.highlights.length > 0 ? (
                  <div className="grid grid-cols-2 gap-3 pt-2 border-t border-slate-100">
                    {fs.highlights.slice(0, 4).map((h) => (
                      <div key={h.label} className="min-w-0">
                        <div className="text-[11px] text-slate-500 truncate">{h.label}</div>
                        <div className="text-sm font-bold text-slate-900 tabular-nums truncate">
                          {h.formattedValue}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="pt-2 border-t border-slate-100 text-xs text-slate-500">
                    No submissions in last {days} days
                  </div>
                )}
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Icon-Based App Launcher Grid (injected from App.tsx when not in Donor Presentation Mode) */}
      {launcherSlot}

      {/* Concise MIS Operational Highlights Strip */}
      <section
        aria-label="Program Operations Summary"
        className="grid grid-cols-2 lg:grid-cols-4 gap-3.5"
      >
        <div className="rounded-2xl border border-slate-200 bg-white px-4 py-3.5 flex items-center gap-3.5">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-700">
            <CheckCircle2 className="h-5 w-5 text-emerald-700" />
          </div>
          <div className="min-w-0">
            <div className="text-[11px] font-medium text-slate-500">Verified Field Records</div>
            <div className="text-base font-bold text-slate-900 tabular-nums">
              {data.kpis.totalSubmissions}{' '}
              <span className="text-xs font-medium text-emerald-700">({verifiedPct}%)</span>
            </div>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white px-4 py-3.5 flex items-center gap-3.5">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-700">
            <FolderKanban className="h-5 w-5 text-teal-700" />
          </div>
          <div className="min-w-0">
            <div className="text-[11px] font-medium text-slate-500">Active Scope</div>
            <div className="text-base font-bold text-slate-900 tabular-nums">
              {data.kpis.activeProjects}{' '}
              <span className="text-xs font-normal text-slate-500">
                projects · {data.kpis.publishedForms} forms
              </span>
            </div>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white px-4 py-3.5 flex items-center gap-3.5">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-700">
            <MapPin className="h-5 w-5 text-sky-700" />
          </div>
          <div className="min-w-0">
            <div className="text-[11px] font-medium text-slate-500">Geo-Tagged Sites</div>
            <div className="text-base font-bold text-slate-900 tabular-nums">
              {data.gpsPoints.length}{' '}
              <span className="text-xs font-normal text-slate-500">({data.kpis.gpsCoveragePct}%)</span>
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={() => !donorMode && onNavigate('drive')}
          className="rounded-2xl border border-slate-200 bg-white px-4 py-3.5 flex items-center gap-3.5 text-left hover:border-emerald-300 transition"
        >
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-700">
            <Cloud className="h-5 w-5 text-cyan-700" />
          </div>
          <div className="min-w-0">
            <div className="text-[11px] font-medium text-slate-500">Google Drive Backup</div>
            <div className="text-sm font-bold text-slate-900 capitalize truncate">
              {data.driveSummary.status === 'connected'
                ? formatRelativeTime(data.driveSummary.lastSyncAt)
                : data.driveSummary.status}
            </div>
          </div>
        </button>
      </section>

      {/* Primary Charts Row: Dynamic Form Field Breakdown + Field Activity Trend */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                {activeDimension
                  ? `${activeMetric.label} by ${activeDimension.fieldLabel}`
                  : 'Form Field Breakdown'}
              </h2>
              <p className="text-xs text-slate-500">
                Dynamically aggregated from fields in{' '}
                {selectedFormId !== 'all' ? data.scope.formName : data.scope.projectName}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 no-print">
              {data.dynamicImpact.breakdowns.length > 1 && (
                <select
                  aria-label="Group chart by form field"
                  value={activeDimension?.fieldKey || ''}
                  onChange={(e) => setSelectedDimensionKey(e.target.value)}
                  className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-700"
                >
                  {data.dynamicImpact.breakdowns.map((d) => (
                    <option key={d.fieldKey} value={d.fieldKey}>
                      By {d.fieldLabel}
                    </option>
                  ))}
                </select>
              )}

              {data.dynamicImpact.metricOptions.length > 1 && (
                <select
                  aria-label="Select chart metric"
                  value={activeMetric.key}
                  onChange={(e) => setSelectedMetricKey(e.target.value)}
                  className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-700"
                >
                  {data.dynamicImpact.metricOptions.map((m) => (
                    <option key={m.key} value={m.key}>
                      {m.label}
                    </option>
                  ))}
                </select>
              )}

              {activeDimension && (
                <button
                  type="button"
                  onClick={exportBreakdownCsv}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
                >
                  <Download className="h-3.5 w-3.5" />
                  CSV
                </button>
              )}
            </div>
          </div>

          {chartRows.length === 0 ? (
            <div className="h-64 flex items-center justify-center text-sm text-slate-500 text-center px-4">
              No field submissions recorded for this form and date range yet.
            </div>
          ) : (
            <>
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={chartRows}
                    layout="vertical"
                    margin={{ left: 10, right: 20, top: 4, bottom: 4 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" horizontal={false} />
                    <XAxis
                      type="number"
                      tick={{ fontSize: 11, fill: '#64748B' }}
                      tickFormatter={(v) => formatAxisMetric(Number(v), activeMetric)}
                    />
                    <YAxis
                      dataKey="category"
                      type="category"
                      width={116}
                      tick={{ fontSize: 11, fill: '#1E293B', fontWeight: 500 }}
                    />
                    <Tooltip
                      formatter={(val) => [
                        formatAxisMetric(Number(val ?? 0), activeMetric),
                        activeMetric.label,
                      ]}
                    />
                    <Bar dataKey="value" name={activeMetric.label} radius={[0, 6, 6, 0]}>
                      {chartRows.map((entry, idx) => (
                        <Cell
                          key={entry.category}
                          fill={BAR_COLORS[idx % BAR_COLORS.length]}
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>

              {/* Clean Top 3 Category Highlights */}
              <div className="mt-4 pt-4 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                {chartRows.slice(0, 3).map((item) => (
                  <div key={item.category} className="space-y-0.5">
                    <div className="font-semibold text-slate-900 truncate">{item.category}</div>
                    <div className="text-slate-700 font-medium tabular-nums">
                      {formatAxisMetric(item.value, activeMetric)}
                    </div>
                    <div className="text-[11px] text-slate-500 tabular-nums">
                      {item.entries} submissions
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>

        <div className="lg:col-span-5 rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-4">
              <div>
                <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                  <TrendingUp className="h-4 w-4 text-emerald-700" />
                  Field Activity Trend
                </h2>
                <p className="text-xs text-slate-500">
                  Daily entries ({days}d) · {data.scope.formName}
                </p>
              </div>
              <button
                type="button"
                onClick={exportTrendCsv}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50 no-print"
              >
                <Download className="h-3.5 w-3.5" />
                CSV
              </button>
            </div>

            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={data.entriesOverTime}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                  <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#64748B' }} />
                  <YAxis tick={{ fontSize: 11, fill: '#64748B' }} allowDecimals={false} />
                  <Tooltip />
                  <Area
                    type="monotone"
                    dataKey="entries"
                    name="Field Entries"
                    stroke="#0F766E"
                    fill="#CCFBF1"
                    strokeWidth={2}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="mt-5 pt-4 border-t border-slate-100 flex items-center justify-between gap-4 text-xs">
            <div>
              <div className="text-slate-500">Active Field Collectors</div>
              <div className="mt-0.5 text-sm font-bold text-slate-900 tabular-nums">
                {data.kpis.fieldCollectors} team members
              </div>
            </div>
            <div className="text-right">
              <div className="text-slate-500">Data Audit Integrity</div>
              <div className="mt-0.5 text-sm font-bold text-emerald-700 tabular-nums">
                {verifiedPct}% verified · {data.kpis.flaggedCount} flagged
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Geo Impact Map + Quality & Regional Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <div>
              <h2 className="text-base font-bold text-slate-900">Geo-Verified Field Impact Map</h2>
              <p className="text-xs text-slate-500">
                Scoped GPS plots for {data.scope.formName} · Green verified · Teal submitted · Amber flagged
              </p>
            </div>
            {!donorMode && (
              <button
                type="button"
                onClick={() => onNavigate('data')}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-800 hover:underline no-print"
              >
                <FileSpreadsheet className="h-3.5 w-3.5" />
                Inspect Records
              </button>
            )}
          </div>
          <GpsClusterMap points={data.gpsPoints} heightClass="h-80" />
        </div>

        <div className="lg:col-span-5 rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 space-y-5">
          <div>
            <h2 className="text-base font-bold text-slate-900">Verification &amp; Geographic Reach</h2>
            <p className="text-xs text-slate-500">Audit status and top reporting areas in active scope</p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
            <div className="h-40 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={data.statusDistribution}
                    dataKey="value"
                    nameKey="name"
                    innerRadius={42}
                    outerRadius={66}
                    paddingAngle={3}
                  >
                    {data.statusDistribution.map((entry) => (
                      <Cell key={entry.key} fill={PIE_COLORS[entry.key] || '#0F766E'} />
                    ))}
                  </Pie>
                  <Tooltip />
                </PieChart>
              </ResponsiveContainer>
            </div>

            <div className="space-y-2 text-xs">
              {data.statusDistribution.map((s) => (
                <div key={s.key} className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-2 font-medium text-slate-700">
                    <span
                      className="h-2.5 w-2.5 rounded-sm shrink-0"
                      style={{ backgroundColor: PIE_COLORS[s.key] || '#0F766E' }}
                    />
                    {s.name}
                  </span>
                  <span className="font-bold text-slate-900 tabular-nums">{s.value}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="pt-4 border-t border-slate-100 space-y-2.5">
            <div className="text-xs font-semibold text-slate-700">Top Participating Locations</div>
            {data.regionDistribution.slice(0, 5).map((r) => {
              const maxVal = data.regionDistribution[0]?.value || 1;
              const pct = Math.max(8, Math.round((r.value / maxVal) * 100));
              return (
                <div key={r.name} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-800 truncate">{r.name}</span>
                    <span className="text-slate-500 tabular-nums">{r.value} entries</span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-emerald-700"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Data Pipeline Architecture Summary (hidden in Donor Presentation Mode) */}
      {!donorMode && (
        <OrgWorkflowDiagram
          orgName={data.organization.name}
          projectCount={data.kpis.activeProjects}
          collectorCount={data.kpis.fieldCollectors}
          submissionCount={data.kpis.totalSubmissions}
          driveConnected={data.driveSummary.status === 'connected'}
        />
      )}
    </div>
  );
};
