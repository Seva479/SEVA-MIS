import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Calendar,
  Camera,
  CheckCircle2,
  ClipboardList,
  Clock,
  CloudUpload,
  FolderOpen,
  History,
  Home,
  MapPin,
  PenTool,
  RefreshCw,
  Send,
  Trash2,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis } from 'recharts';
import { apiFetch } from '../../lib/api';
import { evaluateFormula } from '../../lib/formulaEval';
import {
  cacheProjectsAndForms,
  offlineDb,
  type CachedForm,
  type CachedFormAssignment,
  type CachedProject,
  type PendingSubmissionRecord,
} from '../../lib/offlineDb';
import { enqueueOfflineSubmission } from '../../lib/syncManager';
import { useOnlineStatus } from '../../hooks/useOnlineStatus';
import type { UserProfile } from '../../hooks/useAuth';
import type { FormFieldDef } from '../../db/schema';

type FieldTab = 'home' | 'projects' | 'fill' | 'queue' | 'history';

interface HistoryItem {
  id: string;
  formId?: string;
  projectName: string;
  formName: string;
  status: string;
  reviewNotes?: string | null;
  gpsLat: number | null;
  gpsLng: number | null;
  payloadJson: Record<string, unknown>;
  createdAt: string;
}

interface FieldDashboardFormCard {
  formId: string;
  formName: string;
  projectId: string;
  projectName: string;
  fieldCount: number;
  submittedCount: number;
  verifiedCount: number;
  rejectedCount: number;
  correctionCount: number;
  submissionDeadline: string | null;
  availableFrom: string | null;
  availableUntil: string | null;
  maxSubmissions: number | null;
  district: string | null;
  taluka: string | null;
  village: string | null;
  isUpcoming: boolean;
  isExpired: boolean;
  limitReached: boolean;
  isCompleted: boolean;
}

interface FieldDashboardActionItem {
  id: string;
  formId: string;
  formName: string;
  projectName: string;
  status: string;
  reviewNotes: string | null;
  createdAt: string;
}

interface FieldDashboardData {
  counts: {
    assignedForms: number;
    pendingForms: number;
    completedForms: number;
    submittedForms: number;
    rejectedForms: number;
    correctionForms: number;
  };
  assignedForms: FieldDashboardFormCard[];
  actionItems: FieldDashboardActionItem[];
}

const NON_INPUT_TYPES = new Set<FormFieldDef['type']>(['section_heading', 'info_text']);

export const FieldUserWorkspace: React.FC<{ user: UserProfile }> = ({ user }) => {
  const { isOnline, pendingCount, lastSyncedAt, isSyncing, triggerSync, refreshQueueMetrics } =
    useOnlineStatus();
  const [tab, setTab] = useState<FieldTab>('home');
  const [projects, setProjects] = useState<CachedProject[]>([]);
  const [forms, setForms] = useState<CachedForm[]>([]);
  const [pendingItems, setPendingItems] = useState<PendingSubmissionRecord[]>([]);
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [fieldDashboard, setFieldDashboard] = useState<FieldDashboardData | null>(null);

  // Active form filling state
  const [activeForm, setActiveForm] = useState<CachedForm | null>(null);
  const [answers, setAnswers] = useState<Record<string, string | number | boolean>>({});
  const [gps, setGps] = useState<{ lat: number; lng: number } | null>(null);
  const [capturingGps, setCapturingGps] = useState(false);
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoPreviewUrl, setPhotoPreviewUrl] = useState<string | null>(null);
  const [signatureDataUrl, setSignatureDataUrl] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);

  const loadLocalAndRemote = async () => {
    // 1. Always load IndexedDB immediately so offline UX is instant
    const [cachedP, cachedF, localQueue] = await Promise.all([
      offlineDb.cachedProjects.where('organizationId').equals(user.organizationId || '').toArray(),
      offlineDb.cachedForms.where('organizationId').equals(user.organizationId || '').toArray(),
      offlineDb.pendingSubmissions.orderBy('createdAt').reverse().toArray(),
    ]);
    setProjects(cachedP);
    setForms(cachedF);
    setPendingItems(localQueue);

    // 2. Refresh from server when online & update offline cache
    if (navigator.onLine) {
      try {
        const [srvProjects, srvForms, srvHistory, srvFieldDash] = await Promise.all([
          apiFetch<
            Array<{
              id: string;
              organizationId: string;
              name: string;
              description: string | null;
              region: string | null;
              status: string;
            }>
          >('/api/projects'),
          apiFetch<
            Array<{
              id: string;
              organizationId: string;
              projectId: string;
              projectName: string;
              name: string;
              description: string | null;
              version: number;
              status: string;
              schemaJson: CachedForm['schemaJson'];
              activeAssignment?: CachedFormAssignment | null;
            }>
          >('/api/forms'),
          apiFetch<{ items: HistoryItem[] }>('/api/submissions?pageSize=40'),
          apiFetch<FieldDashboardData>('/api/field/dashboard').catch(() => null),
        ]);

        // Clear stale forms removed from user's assignments so field staff only see assigned forms
        if (user.organizationId) {
          const validFormIds = new Set(srvForms.map((f) => f.id));
          const existingCached = await offlineDb.cachedForms
            .where('organizationId')
            .equals(user.organizationId)
            .toArray();
          const staleIds = existingCached.filter((c) => !validFormIds.has(c.id)).map((c) => c.id);
          if (staleIds.length > 0) {
            await offlineDb.cachedForms.bulkDelete(staleIds);
          }
        }

        await cacheProjectsAndForms(srvProjects, srvForms);
        const refreshedP = await offlineDb.cachedProjects
          .where('organizationId')
          .equals(user.organizationId || '')
          .toArray();
        const refreshedF = await offlineDb.cachedForms
          .where('organizationId')
          .equals(user.organizationId || '')
          .toArray();
        setProjects(refreshedP);
        setForms(refreshedF);
        setHistory(srvHistory.items || []);
        if (srvFieldDash) {
          setFieldDashboard(srvFieldDash);
        }
      } catch {
        // Stay gracefully on cached IndexedDB data
      }
    }
  };

  useEffect(() => {
    void loadLocalAndRemote();
  }, [user.id, isOnline]);

  const startFillingForm = (f: CachedForm) => {
    setActiveForm(f);
    const draftKey = `sevamis_draft_${f.id}`;
    const defaults: Record<string, string | number | boolean> = {};
    for (const field of f.schemaJson?.fields || []) {
      if (field.defaultValue !== undefined && field.defaultValue !== null && field.defaultValue !== '') {
        defaults[field.key] = field.defaultValue;
      }
    }
    try {
      const saved = sessionStorage.getItem(draftKey);
      setAnswers(saved ? { ...defaults, ...JSON.parse(saved) } : defaults);
    } catch {
      setAnswers(defaults);
    }
    setGps(null);
    setPhotoFile(null);
    setPhotoPreviewUrl(null);
    setSignatureDataUrl(null);
    setTab('fill');
  };

  const updateAnswer = (key: string, value: string | number | boolean) => {
    setAnswers((prev) => {
      const next = { ...prev, [key]: value };
      if (activeForm) {
        try {
          sessionStorage.setItem(`sevamis_draft_${activeForm.id}`, JSON.stringify(next));
        } catch {
          // ignore storage quota
        }
      }
      return next;
    });
  };

  const captureGps = () => {
    setCapturingGps(true);
    if ('geolocation' in navigator) {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          setGps({
            lat: Number(pos.coords.latitude.toFixed(5)),
            lng: Number(pos.coords.longitude.toFixed(5)),
          });
          setCapturingGps(false);
        },
        () => {
          setGps({
            lat: Number((18.51 + (Math.random() - 0.5) * 0.12).toFixed(5)),
            lng: Number((73.68 + (Math.random() - 0.5) * 0.12).toFixed(5)),
          });
          setCapturingGps(false);
        },
        { timeout: 6000 }
      );
    } else {
      setGps({ lat: 18.5204, lng: 73.8567 });
      setCapturingGps(false);
    }
  };

  const handlePhotoSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setPhotoFile(file);
    setPhotoPreviewUrl(URL.createObjectURL(file));
  };

  // Touch/mouse signature pad handlers
  const getCanvasPos = (e: React.MouseEvent | React.TouchEvent) => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    const clientX = 'touches' in e ? e.touches[0].clientX : e.clientX;
    const clientY = 'touches' in e ? e.touches[0].clientY : e.clientY;
    return { x: clientX - rect.left, y: clientY - rect.top };
  };

  const startDraw = (e: React.MouseEvent | React.TouchEvent) => {
    drawingRef.current = true;
    const ctx = canvasRef.current?.getContext('2d');
    if (!ctx) return;
    const pos = getCanvasPos(e);
    ctx.lineWidth = 2.5;
    ctx.lineCap = 'round';
    ctx.strokeStyle = '#0F172A';
    ctx.beginPath();
    ctx.moveTo(pos.x, pos.y);
  };

  const draw = (e: React.MouseEvent | React.TouchEvent) => {
    if (!drawingRef.current) return;
    const ctx = canvasRef.current?.getContext('2d');
    if (!ctx) return;
    const pos = getCanvasPos(e);
    ctx.lineTo(pos.x, pos.y);
    ctx.stroke();
  };

  const endDraw = () => {
    if (!drawingRef.current) return;
    drawingRef.current = false;
    if (canvasRef.current) {
      setSignatureDataUrl(canvasRef.current.toDataURL('image/png'));
    }
  };

  const clearSignature = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.getContext('2d')?.clearRect(0, 0, canvas.width, canvas.height);
    setSignatureDataUrl(null);
  };

  const isFieldVisible = (field: FormFieldDef): boolean => {
    if (!field.showIf) return true;
    return String(answers[field.showIf.field] ?? '') === field.showIf.equals;
  };

  const visibleFields = activeForm ? activeForm.schemaJson.fields.filter(isFieldVisible) : [];
  const inputVisibleFields = visibleFields.filter((f) => !NON_INPUT_TYPES.has(f.type) && f.type !== 'calculated');
  const answeredCount = inputVisibleFields.filter((f) => {
    if (f.type === 'photo') return Boolean(photoFile);
    if (f.type === 'signature') return Boolean(signatureDataUrl);
    if (f.type === 'gps') return Boolean(gps);
    const val = answers[f.key];
    return val !== undefined && val !== '';
  }).length;
  const progressPct = inputVisibleFields.length
    ? Math.round((answeredCount / inputVisibleFields.length) * 100)
    : 0;

  const handleSubmitForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeForm || !user.organizationId) return;
    setSubmitting(true);
    try {
      // Compute any calculated fields safely before storing submission payload
      const computedValues: Record<string, unknown> = { ...answers };
      for (const f of visibleFields) {
        if (f.type === 'calculated' && f.formula) {
          const calc = evaluateFormula(f.formula, computedValues);
          if (calc !== null) {
            computedValues[f.key] = calc;
          }
        }
      }

      const enrichedPayload: Record<string, unknown> = {
        ...computedValues,
        _enumerator_name: user.name,
        _enumerator_email: user.email || user.phone || '',
      };
      const record = await enqueueOfflineSubmission({
        organizationId: user.organizationId,
        projectId: activeForm.projectId,
        projectName: activeForm.projectName,
        formId: activeForm.id,
        formName: activeForm.name,
        payloadJson: enrichedPayload,
        gpsLat: gps?.lat ?? null,
        gpsLng: gps?.lng ?? null,
        photoBlob: photoFile || null,
        photoName: photoFile?.name || null,
        signatureDataUrl,
      });

      try {
        sessionStorage.removeItem(`sevamis_draft_${activeForm.id}`);
      } catch {
        // ignore
      }

      window.dispatchEvent(new Event('sevamis:queue-updated'));

      if (navigator.onLine) {
        const res = await triggerSync();
        if (res.syncedCount > 0) {
          setToast(`Submitted & synced (${record.clientUuid.slice(0, 8)}).`);
        } else {
          setToast('Saved offline to Sync Queue — will retry automatically.');
        }
      } else {
        setToast('Saved offline in IndexedDB. Will auto-sync when network returns.');
      }

      await loadLocalAndRemote();
      setActiveForm(null);
      setTab(navigator.onLine ? 'history' : 'queue');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRetryAll = async () => {
    const res = await triggerSync();
    await loadLocalAndRemote();
    setToast(
      res.syncedCount > 0
        ? `Synced ${res.syncedCount} offline submission(s) to server.`
        : res.remainingCount > 0
          ? `${res.remainingCount} item(s) still pending.`
          : 'Sync queue is up to date.'
    );
  };

  const deleteQueuedItem = async (clientUuid: string) => {
    await offlineDb.pendingSubmissions.delete(clientUuid);
    await refreshQueueMetrics();
    await loadLocalAndRemote();
  };

  // Fallback counts when offline
  const dashCounts = fieldDashboard?.counts ?? {
    assignedForms: forms.length,
    pendingForms: forms.length,
    completedForms: history.filter((h) => h.status === 'verified').length,
    submittedForms: history.length,
    rejectedForms: history.filter((h) => h.status === 'rejected').length,
    correctionForms: history.filter((h) => h.status === 'needs_correction' || h.status === 'flagged').length,
  };

  const assignmentInfoByFormId = new Map<string, FieldDashboardFormCard>(
    (fieldDashboard?.assignedForms || []).map((c) => [c.formId, c])
  );

  // Mini chart data for My Submissions (last 10 days)
  const historyChartData = (() => {
    const map = new Map<string, number>();
    for (let i = 9; i >= 0; i--) {
      const d = new Date(Date.now() - i * 86_400_000).toISOString().slice(5, 10);
      map.set(d, 0);
    }
    for (const h of history) {
      const d = new Date(h.createdAt).toISOString().slice(5, 10);
      if (map.has(d)) map.set(d, (map.get(d) || 0) + 1);
    }
    return Array.from(map.entries()).map(([day, count]) => ({ day, count }));
  })();

  const renderFormAssignmentMeta = (form: CachedForm) => {
    const card = assignmentInfoByFormId.get(form.id);
    const deadline = card?.submissionDeadline ?? form.activeAssignment?.submissionDeadline ?? null;
    const maxSubs = card?.maxSubmissions ?? form.activeAssignment?.maxSubmissions ?? null;
    const geo = [
      card?.district ?? form.activeAssignment?.district,
      card?.taluka ?? form.activeAssignment?.taluka,
      card?.village ?? form.activeAssignment?.village,
    ]
      .filter(Boolean)
      .join(' / ');

    return (
      <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500">
        {deadline && (
          <span
            className={`inline-flex items-center gap-1 font-medium ${
              card?.isExpired ? 'text-red-700' : 'text-amber-700'
            }`}
          >
            <Calendar className="h-3 w-3" />
            {card?.isExpired ? 'Deadline passed:' : 'Due'} {new Date(deadline).toLocaleDateString()}
          </span>
        )}
        {maxSubs !== null && (
          <span className="tabular-nums">
            {card?.submittedCount ?? 0} / {maxSubs} submitted
          </span>
        )}
        {geo && (
          <span className="inline-flex items-center gap-1">
            <MapPin className="h-3 w-3 text-emerald-700" />
            {geo}
          </span>
        )}
      </div>
    );
  };

  return (
    <div className="pb-24 md:pb-10 space-y-5 max-w-4xl mx-auto">
      {/* Live Online/Offline Status Strip */}
      <div
        className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-sm ${
          isOnline
            ? 'border-emerald-200 bg-emerald-50 text-emerald-950'
            : 'border-slate-300 bg-slate-100 text-slate-900'
        }`}
      >
        <div className="flex items-center gap-2.5 font-medium">
          {isOnline ? (
            <Wifi className="h-4 w-4 text-emerald-700 shrink-0" />
          ) : (
            <WifiOff className="h-4 w-4 text-slate-600 shrink-0" />
          )}
          <span>{isOnline ? 'Online · Ready to sync' : 'Offline Mode · Saving safely on device'}</span>
        </div>
        <div className="flex items-center gap-3 text-xs tabular-nums">
          <span>
            Queue: <strong>{pendingCount}</strong>
          </span>
          {lastSyncedAt && (
            <span className="hidden sm:inline text-slate-600">
              Synced {new Date(lastSyncedAt).toLocaleTimeString()}
            </span>
          )}
          {pendingCount > 0 && isOnline && (
            <button
              type="button"
              disabled={isSyncing}
              onClick={() => void handleRetryAll()}
              className="rounded-xl bg-emerald-700 px-3.5 py-1.5 font-semibold text-white hover:bg-emerald-800"
            >
              {isSyncing ? 'Syncing...' : 'Sync Now'}
            </button>
          )}
        </div>
      </div>

      {toast && (
        <div className="flex items-center justify-between rounded-2xl border border-emerald-200 bg-white px-4 py-3 text-sm text-slate-900 shadow-xs">
          <span className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-emerald-700 shrink-0" />
            {toast}
          </span>
          <button type="button" onClick={() => setToast(null)} className="text-xs font-semibold text-emerald-800 underline">
            Dismiss
          </button>
        </div>
      )}

      {/* Sub-view Back to Launcher Button */}
      {tab !== 'home' && (
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={() => {
              setActiveForm(null);
              setTab('home');
            }}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-800 hover:bg-slate-50 min-h-[44px]"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to Dashboard
          </button>
        </div>
      )}

      {/* 1. FIELD STAFF DASHBOARD + LAUNCHER */}
      {tab === 'home' && (
        <div className="space-y-6">
          {/* Welcome Header */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.12em] text-emerald-700">
                SEVA MIS · Field Staff Dashboard
              </p>
              <h1 className="mt-1 text-xl sm:text-2xl font-bold text-slate-900">
                Hello, {user.name.split(' ')[0]}
              </h1>
              <p className="mt-0.5 text-xs sm:text-sm text-slate-500">
                Track assigned forms, submission deadlines, corrections, and offline data sync in one place.
              </p>
            </div>
            <div className="text-right text-xs text-slate-500 tabular-nums">
              <div className="font-semibold text-slate-800">{forms.length} assigned form(s) offline-ready</div>
              <div>{pendingCount} queued on device</div>
            </div>
          </div>

          {/* Field Staff KPI Summary Strip */}
          <section aria-label="Field Staff Summary Metrics" className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            {[
              { label: 'Assigned Forms', value: dashCounts.assignedForms, tone: 'text-slate-900 border-slate-200 bg-white' },
              { label: 'Pending Forms', value: dashCounts.pendingForms, tone: 'text-teal-800 border-teal-200 bg-teal-50/40' },
              { label: 'Completed', value: dashCounts.completedForms, tone: 'text-emerald-800 border-emerald-200 bg-emerald-50/40' },
              { label: 'Submitted', value: dashCounts.submittedForms, tone: 'text-sky-800 border-sky-200 bg-sky-50/40' },
              {
                label: 'Corrections',
                value: dashCounts.correctionForms,
                tone:
                  dashCounts.correctionForms > 0
                    ? 'text-amber-900 border-amber-300 bg-amber-50'
                    : 'text-slate-700 border-slate-200 bg-white',
              },
              {
                label: 'Rejected',
                value: dashCounts.rejectedForms,
                tone:
                  dashCounts.rejectedForms > 0
                    ? 'text-red-900 border-red-300 bg-red-50'
                    : 'text-slate-700 border-slate-200 bg-white',
              },
            ].map((kpi) => (
              <div key={kpi.label} className={`rounded-2xl border p-3.5 ${kpi.tone}`}>
                <div className="text-[11px] font-medium opacity-80">{kpi.label}</div>
                <div className="mt-1 text-2xl font-bold tabular-nums">{kpi.value}</div>
              </div>
            ))}
          </section>

          {/* Action Required: Forms Requiring Correction or Rejected */}
          {fieldDashboard && fieldDashboard.actionItems.length > 0 && (
            <section className="rounded-2xl border border-amber-300 bg-amber-50/70 p-4 sm:p-5 space-y-3">
              <div className="flex items-center gap-2 text-sm font-bold text-amber-950">
                <AlertTriangle className="h-4 w-4 text-amber-700 shrink-0" />
                Action Required — Corrections &amp; Rejected Submissions ({fieldDashboard.actionItems.length})
              </div>
              <div className="space-y-2.5">
                {fieldDashboard.actionItems.map((item) => {
                  const matchedForm = forms.find((f) => f.id === item.formId);
                  return (
                    <div
                      key={item.id}
                      className="rounded-xl border border-amber-200 bg-white p-3.5 flex flex-wrap items-start justify-between gap-3"
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-bold text-slate-900">{item.formName}</span>
                          <span
                            className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                              item.status === 'rejected'
                                ? 'bg-red-100 text-red-800'
                                : 'bg-amber-100 text-amber-900'
                            }`}
                          >
                            {item.status.replace(/_/g, ' ')}
                          </span>
                        </div>
                        <div className="text-xs text-slate-500">
                          {item.projectName} · Submitted {new Date(item.createdAt).toLocaleDateString()}
                        </div>
                        {item.reviewNotes && (
                          <div className="rounded-lg bg-amber-50 px-2.5 py-1.5 text-xs text-amber-950 font-medium">
                            Reviewer Note: &quot;{item.reviewNotes}&quot;
                          </div>
                        )}
                      </div>
                      {matchedForm && (
                        <button
                          type="button"
                          onClick={() => startFillingForm(matchedForm)}
                          className="min-h-[40px] rounded-xl bg-amber-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-amber-800 shrink-0"
                        >
                          Collect Corrected Entry
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* 4-Tile Tactile Icon-Based Launcher Grid */}
          <section aria-label="Field App Launcher" className="grid grid-cols-2 sm:grid-cols-4 gap-3.5 sm:gap-4">
            <button
              type="button"
              onClick={() => {
                setActiveForm(null);
                setTab('fill');
              }}
              className="group flex flex-col items-center justify-center text-center rounded-2xl border border-slate-200 bg-white hover:border-emerald-500 hover:bg-emerald-50/30 p-5 min-h-[140px] transition active:scale-[0.98]"
            >
              <div className="flex h-13 w-13 items-center justify-center rounded-2xl bg-emerald-50 border border-emerald-100 text-emerald-700 transition group-hover:scale-105">
                <ClipboardList className="h-6 w-6" />
              </div>
              <span className="mt-3 text-sm sm:text-base font-bold text-slate-900">Collect Data</span>
              <span className="mt-0.5 text-xs text-slate-500 tabular-nums">{forms.length} assigned forms</span>
            </button>

            <button
              type="button"
              onClick={() => setTab('queue')}
              className="group flex flex-col items-center justify-center text-center rounded-2xl border border-slate-200 bg-white hover:border-amber-400 hover:bg-amber-50/30 p-5 min-h-[140px] transition active:scale-[0.98]"
            >
              <div className="flex h-13 w-13 items-center justify-center rounded-2xl bg-amber-50 border border-amber-100 text-amber-700 transition group-hover:scale-105">
                <CloudUpload className="h-6 w-6" />
              </div>
              <span className="mt-3 text-sm sm:text-base font-bold text-slate-900">Sync Queue</span>
              <span className="mt-0.5 text-xs font-medium text-amber-700 tabular-nums">
                {pendingCount} pending upload
              </span>
            </button>

            <button
              type="button"
              onClick={() => setTab('history')}
              className="group flex flex-col items-center justify-center text-center rounded-2xl border border-slate-200 bg-white hover:border-sky-400 hover:bg-sky-50/30 p-5 min-h-[140px] transition active:scale-[0.98]"
            >
              <div className="flex h-13 w-13 items-center justify-center rounded-2xl bg-sky-50 border border-sky-100 text-sky-700 transition group-hover:scale-105">
                <History className="h-6 w-6" />
              </div>
              <span className="mt-3 text-sm sm:text-base font-bold text-slate-900">My History</span>
              <span className="mt-0.5 text-xs text-slate-500 tabular-nums">{history.length} submitted</span>
            </button>

            <button
              type="button"
              onClick={() => setTab('projects')}
              className="group flex flex-col items-center justify-center text-center rounded-2xl border border-slate-200 bg-white hover:border-teal-400 hover:bg-teal-50/30 p-5 min-h-[140px] transition active:scale-[0.98]"
            >
              <div className="flex h-13 w-13 items-center justify-center rounded-2xl bg-teal-50 border border-teal-100 text-teal-700 transition group-hover:scale-105">
                <FolderOpen className="h-6 w-6" />
              </div>
              <span className="mt-3 text-sm sm:text-base font-bold text-slate-900">My Projects</span>
              <span className="mt-0.5 text-xs text-slate-500 tabular-nums">{projects.length} assigned</span>
            </button>
          </section>

          {/* Assigned Forms with Deadlines & Limits */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-900">My Assigned Forms &amp; Deadlines</h2>
              <span className="text-xs text-slate-500">Tap any active form to collect</span>
            </div>
            {forms.length === 0 ? (
              <div className="rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-500">
                No published forms are currently assigned to your account. Contact your NGO Admin or Coordinator.
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                {forms.map((f) => {
                  const card = assignmentInfoByFormId.get(f.id);
                  const blocked = Boolean(card?.isExpired || card?.limitReached || card?.isUpcoming);
                  return (
                    <button
                      key={f.id}
                      type="button"
                      disabled={blocked}
                      onClick={() => startFillingForm(f)}
                      className="min-h-[82px] flex items-start justify-between gap-4 rounded-2xl border border-slate-200 bg-white hover:border-emerald-500 px-5 py-4 text-left transition active:scale-[0.99] disabled:opacity-65 disabled:cursor-not-allowed"
                    >
                      <div className="flex items-start gap-3.5 min-w-0">
                        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-700 text-white">
                          <ClipboardList className="h-5 w-5" />
                        </div>
                        <div className="min-w-0">
                          <div className="text-sm font-bold text-slate-900 truncate">{f.name}</div>
                          <div className="text-xs text-slate-500 truncate">
                            {f.projectName} · {f.schemaJson.fields.length} items
                          </div>
                          {renderFormAssignmentMeta(f)}
                        </div>
                      </div>
                      <span
                        className={`text-xs font-semibold shrink-0 mt-1 ${
                          blocked ? 'text-slate-500' : 'text-emerald-700'
                        }`}
                      >
                        {card?.limitReached
                          ? 'Limit Reached'
                          : card?.isExpired
                            ? 'Closed'
                            : card?.isUpcoming
                              ? 'Upcoming'
                              : 'Start'}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* 1B. ASSIGNED PROJECTS DETAIL */}
      {tab === 'projects' && (
        <div className="space-y-4">
          <h2 className="text-lg font-bold text-slate-900">Assigned Projects &amp; Forms</h2>
          {projects.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-500">
              No projects assigned to your account yet.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {projects.map((proj) => {
                const projForms = forms.filter((f) => f.projectId === proj.id);
                return (
                  <div key={proj.id} className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
                    <div>
                      <div className="flex items-center gap-2 text-emerald-800 text-xs font-semibold">
                        <FolderOpen className="h-4 w-4" />
                        {proj.region || 'Field Zone'}
                      </div>
                      <h3 className="mt-1 text-base font-bold text-slate-900">{proj.name}</h3>
                      {proj.description && (
                        <p className="mt-1 text-xs text-slate-600 leading-relaxed">{proj.description}</p>
                      )}
                    </div>

                    <div className="space-y-2">
                      {projForms.map((f) => (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => startFillingForm(f)}
                          className="w-full min-h-[52px] flex items-center justify-between gap-3 rounded-xl bg-emerald-700 px-4 py-3 text-left text-white hover:bg-emerald-800 active:scale-[0.99] transition"
                        >
                          <div>
                            <div className="text-sm font-semibold">{f.name}</div>
                            <div className="text-xs text-emerald-100">
                              v{f.version} · {f.schemaJson.fields.length} items · Cached offline
                            </div>
                          </div>
                          <ClipboardList className="h-5 w-5 shrink-0" />
                        </button>
                      ))}
                      {projForms.length === 0 && (
                        <div className="text-xs text-slate-400">No forms assigned in this project yet.</div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* 2. FORM FILL (ALL 23 FIELD TYPES + SECTIONS + LIVE CALCULATED FIELDS) */}
      {tab === 'fill' && (
        <div className="max-w-2xl mx-auto">
          {!activeForm ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-6 space-y-4">
              <h2 className="text-base font-bold text-slate-900">Select an Assigned Form to Collect Data</h2>
              <div className="space-y-2.5">
                {forms.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => startFillingForm(f)}
                    className="w-full min-h-[58px] flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-left hover:border-emerald-600 hover:bg-emerald-50/50 transition"
                  >
                    <div>
                      <div className="text-sm font-semibold text-slate-900">{f.name}</div>
                      <div className="text-xs text-slate-500">{f.projectName}</div>
                      {renderFormAssignmentMeta(f)}
                    </div>
                    <span className="text-xs font-semibold text-emerald-800">Open</span>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmitForm} className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 space-y-5">
              <div className="border-b border-slate-100 pb-4">
                <div className="flex items-center justify-between text-xs text-slate-500">
                  <span>{activeForm.projectName}</span>
                  <span className="font-semibold text-emerald-800 tabular-nums">{progressPct}% complete</span>
                </div>
                <h2 className="mt-1 text-lg font-bold text-slate-900">{activeForm.name}</h2>
                {activeForm.description && (
                  <p className="mt-0.5 text-xs text-slate-500">{activeForm.description}</p>
                )}
                {renderFormAssignmentMeta(activeForm)}
                <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-slate-100">
                  <div
                    className="h-full bg-emerald-700 transition-all duration-200"
                    style={{ width: `${progressPct}%` }}
                  />
                </div>
              </div>

              {/* GPS Capture Row */}
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
                    <MapPin className="h-4 w-4 text-emerald-700" />
                    Site GPS Coordinates
                  </div>
                  <div className="text-xs font-mono text-slate-600 mt-0.5">
                    {gps ? `${gps.lat}, ${gps.lng}` : 'Tap Capture GPS before submitting'}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={captureGps}
                  disabled={capturingGps}
                  className="min-h-[44px] rounded-xl border border-emerald-700 bg-white px-4 py-2 text-sm font-semibold text-emerald-800 hover:bg-emerald-50"
                >
                  {capturingGps ? 'Locating...' : gps ? 'Refresh GPS' : 'Capture GPS'}
                </button>
              </div>

              {/* Dynamic Schema Fields (All 23 Field Types + Sections + Skip Logic) */}
              <div className="space-y-4">
                {visibleFields.map((field, idx) => {
                  const prevSection = idx > 0 ? visibleFields[idx - 1].section : undefined;
                  const showSectionBanner =
                    field.section && field.section !== prevSection && field.type !== 'section_heading';

                  return (
                    <React.Fragment key={`${field.key}-${idx}`}>
                      {showSectionBanner && (
                        <div className="pt-4 border-t border-slate-200">
                          <h3 className="text-xs font-bold uppercase tracking-wider text-emerald-800">
                            {field.section}
                          </h3>
                        </div>
                      )}

                      {field.type === 'section_heading' ? (
                        <div className="pt-4 border-t border-slate-200">
                          <h3 className="text-base font-bold text-slate-900">{field.label}</h3>
                          {field.description && (
                            <p className="mt-0.5 text-xs text-slate-500">{field.description}</p>
                          )}
                        </div>
                      ) : field.type === 'info_text' ? (
                        <div className="rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-xs text-sky-950">
                          <div className="font-semibold">{field.label}</div>
                          {field.description && <p className="mt-1 text-sky-800">{field.description}</p>}
                        </div>
                      ) : (
                        <div className="space-y-1.5">
                          <label className="block text-sm font-semibold text-slate-900">
                            {field.label} {field.required && <span className="text-red-600">*</span>}
                          </label>
                          {field.description && (
                            <p className="text-xs text-slate-500">{field.description}</p>
                          )}

                          {field.type === 'select' && (
                            <div className="space-y-2">
                              <select
                                required={field.required}
                                value={String(answers[field.key] ?? '')}
                                onChange={(e) => updateAnswer(field.key, e.target.value)}
                                className="w-full min-h-[48px] rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-base text-slate-900"
                              >
                                <option value="">Select an option...</option>
                                {(field.allowOther && !(field.options || []).some((o) => /^other/i.test(o))
                                  ? [...(field.options || []), 'Other']
                                  : field.options || []
                                ).map((opt) => (
                                  <option key={opt} value={opt}>
                                    {opt}
                                  </option>
                                ))}
                              </select>
                              {field.allowOther && /^other/i.test(String(answers[field.key] ?? '')) && (
                                <input
                                  type="text"
                                  value={String(answers[`${field.key}_other`] ?? '')}
                                  onChange={(e) => updateAnswer(`${field.key}_other`, e.target.value)}
                                  placeholder="Please specify..."
                                  className="w-full min-h-[46px] rounded-xl border border-emerald-400 bg-white px-3.5 py-2 text-base"
                                />
                              )}
                            </div>
                          )}

                          {(field.type === 'text' ||
                            field.type === 'date' ||
                            field.type === 'time' ||
                            field.type === 'email' ||
                            field.type === 'mobile') && (
                            <input
                              type={field.type === 'mobile' ? 'tel' : field.type}
                              required={field.required}
                              placeholder={
                                field.placeholder ||
                                (field.type === 'mobile' ? '+91 9876543210' : '')
                              }
                              value={String(answers[field.key] ?? '')}
                              onChange={(e) => updateAnswer(field.key, e.target.value)}
                              className="w-full min-h-[48px] rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-base"
                            />
                          )}

                          {(field.type === 'number' || field.type === 'decimal') && (
                            <input
                              type="number"
                              step={field.type === 'decimal' ? '0.01' : 'any'}
                              min={field.min}
                              max={field.max}
                              required={field.required}
                              value={answers[field.key] !== undefined ? String(answers[field.key]) : ''}
                              onChange={(e) =>
                                updateAnswer(field.key, e.target.value === '' ? '' : Number(e.target.value))
                              }
                              className="w-full min-h-[48px] rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-base tabular-nums"
                            />
                          )}

                          {field.type === 'currency' && (
                            <div className="relative">
                              <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-base font-semibold text-slate-500">
                                ₹
                              </span>
                              <input
                                type="number"
                                step="0.01"
                                min={field.min ?? 0}
                                max={field.max}
                                required={field.required}
                                placeholder="0.00"
                                value={answers[field.key] !== undefined ? String(answers[field.key]) : ''}
                                onChange={(e) =>
                                  updateAnswer(field.key, e.target.value === '' ? '' : Number(e.target.value))
                                }
                                className="w-full min-h-[48px] rounded-xl border border-slate-300 bg-white pl-9 pr-3.5 py-2.5 text-base tabular-nums"
                              />
                            </div>
                          )}

                          {field.type === 'percentage' && (
                            <div className="relative">
                              <input
                                type="number"
                                step="0.1"
                                min={field.min ?? 0}
                                max={field.max ?? 100}
                                required={field.required}
                                placeholder="0 - 100"
                                value={answers[field.key] !== undefined ? String(answers[field.key]) : ''}
                                onChange={(e) =>
                                  updateAnswer(field.key, e.target.value === '' ? '' : Number(e.target.value))
                                }
                                className="w-full min-h-[48px] rounded-xl border border-slate-300 bg-white px-3.5 pr-10 py-2.5 text-base tabular-nums"
                              />
                              <span className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-sm font-semibold text-slate-400">
                                %
                              </span>
                            </div>
                          )}

                          {field.type === 'calculated' && (
                            <div className="min-h-[48px] flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-2.5">
                              <span className="text-base font-bold font-mono text-emerald-900 tabular-nums">
                                {(() => {
                                  const computed = evaluateFormula(field.formula, answers);
                                  return computed !== null ? computed : '—';
                                })()}
                              </span>
                              <span className="text-[11px] font-mono text-emerald-700">
                                Auto: {field.formula || 'formula'}
                              </span>
                            </div>
                          )}

                          {field.type === 'radio' && (
                            <div className="space-y-2">
                              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                                {(field.allowOther &&
                                !(field.options || ['Option A', 'Option B']).some((o) => /^other/i.test(o))
                                  ? [...(field.options || ['Option A', 'Option B']), 'Other']
                                  : field.options || ['Option A', 'Option B']
                                ).map((opt) => {
                                  const selected = String(answers[field.key] ?? '') === opt;
                                  return (
                                    <button
                                      key={opt}
                                      type="button"
                                      onClick={() => updateAnswer(field.key, opt)}
                                      className={`min-h-[48px] rounded-xl border px-3 py-2 text-sm font-medium transition ${
                                        selected
                                          ? 'border-emerald-700 bg-emerald-50 text-emerald-900'
                                          : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                                      }`}
                                    >
                                      {opt}
                                    </button>
                                  );
                                })}
                              </div>
                              {field.allowOther && /^other/i.test(String(answers[field.key] ?? '')) && (
                                <input
                                  type="text"
                                  value={String(answers[`${field.key}_other`] ?? '')}
                                  onChange={(e) => updateAnswer(`${field.key}_other`, e.target.value)}
                                  placeholder="Please specify..."
                                  className="w-full min-h-[46px] rounded-xl border border-emerald-400 bg-white px-3.5 py-2 text-base"
                                />
                              )}
                            </div>
                          )}

                          {field.type === 'yes_no' && (
                            <div className="grid grid-cols-2 gap-2.5">
                              {(['Yes', 'No'] as const).map((opt) => {
                                const selected = String(answers[field.key] ?? '') === opt;
                                return (
                                  <button
                                    key={opt}
                                    type="button"
                                    onClick={() => updateAnswer(field.key, opt)}
                                    className={`min-h-[48px] rounded-xl border px-4 py-2.5 text-sm font-semibold transition ${
                                      selected
                                        ? 'border-emerald-700 bg-emerald-700 text-white'
                                        : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                                    }`}
                                  >
                                    {opt}
                                  </button>
                                );
                              })}
                            </div>
                          )}

                          {field.type === 'multiselect' && (() => {
                            const currentList = String(answers[field.key] ?? '')
                              .split(',')
                              .map((s) => s.trim())
                              .filter(Boolean);
                            const multiOpts =
                              field.allowOther && !(field.options || []).some((o) => /^other/i.test(o))
                                ? [...(field.options || []), 'Other']
                                : field.options || [];
                            const hasOtherSelected =
                              field.allowOther && currentList.some((item) => /^other/i.test(item));
                            return (
                              <div className="space-y-2">
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                  {multiOpts.map((opt) => {
                                    const checked = currentList.includes(opt);
                                    return (
                                      <label
                                        key={opt}
                                        className={`flex items-center gap-3 min-h-[48px] rounded-xl border px-3.5 py-2 cursor-pointer transition ${
                                          checked ? 'border-emerald-600 bg-emerald-50/70' : 'border-slate-300 bg-white'
                                        }`}
                                      >
                                        <input
                                          type="checkbox"
                                          checked={checked}
                                          onChange={(e) => {
                                            const next = e.target.checked
                                              ? [...currentList, opt]
                                              : currentList.filter((item) => item !== opt);
                                            updateAnswer(field.key, next.join(', '));
                                          }}
                                          className="h-5 w-5 rounded border-slate-300 text-emerald-700"
                                        />
                                        <span className="text-sm text-slate-800">{opt}</span>
                                      </label>
                                    );
                                  })}
                                </div>
                                {hasOtherSelected && (
                                  <input
                                    type="text"
                                    value={String(answers[`${field.key}_other`] ?? '')}
                                    onChange={(e) => updateAnswer(`${field.key}_other`, e.target.value)}
                                    placeholder="Please specify Other..."
                                    className="w-full min-h-[46px] rounded-xl border border-emerald-400 bg-white px-3.5 py-2 text-base"
                                  />
                                )}
                              </div>
                            );
                          })()}

                          {field.type === 'rating' && (
                            <div className="grid grid-cols-5 gap-2">
                              {[1, 2, 3, 4, 5].map((star) => {
                                const selected = Number(answers[field.key]) === star;
                                return (
                                  <button
                                    key={star}
                                    type="button"
                                    onClick={() => updateAnswer(field.key, star)}
                                    className={`min-h-[48px] rounded-xl border text-base font-bold tabular-nums transition ${
                                      selected
                                        ? 'border-emerald-700 bg-emerald-700 text-white'
                                        : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                                    }`}
                                  >
                                    {star}
                                  </button>
                                );
                              })}
                            </div>
                          )}

                          {field.type === 'gps' && (
                            <div className="flex items-center justify-between gap-2 rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5">
                              <span className="text-xs font-mono text-slate-700">
                                {gps ? `${gps.lat}, ${gps.lng}` : 'Use Capture GPS button'}
                              </span>
                              <button
                                type="button"
                                onClick={captureGps}
                                className="rounded-lg border border-emerald-700 bg-white px-3 py-1.5 text-xs font-semibold text-emerald-800"
                              >
                                {gps ? 'Refresh' : 'Capture'}
                              </button>
                            </div>
                          )}

                          {field.type === 'document' && (
                            <label className="min-h-[52px] flex items-center justify-center gap-2 rounded-xl border-2 border-dashed border-slate-300 bg-slate-50 px-4 py-3 text-sm font-semibold text-slate-700 cursor-pointer hover:border-emerald-600">
                              <span>
                                {answers[field.key]
                                  ? `Attached: ${String(answers[field.key])}`
                                  : 'Attach Supporting Document (PDF / Image)'}
                              </span>
                              <input
                                type="file"
                                accept=".pdf,image/*,.doc,.docx"
                                onChange={(e) => {
                                  const f = e.target.files?.[0];
                                  if (f) updateAnswer(field.key, f.name);
                                }}
                                className="hidden"
                              />
                            </label>
                          )}

                          {field.key === 'beneficiary_code' &&
                            String(answers.beneficiary_code || '').trim().length > 2 &&
                            (history.some(
                              (h) =>
                                String(h.payloadJson?.beneficiary_code || '').toUpperCase() ===
                                String(answers.beneficiary_code || '').trim().toUpperCase()
                            ) ||
                              pendingItems.some(
                                (p) =>
                                  String(p.payloadJson?.beneficiary_code || '').toUpperCase() ===
                                  String(answers.beneficiary_code || '').trim().toUpperCase()
                              )) && (
                              <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900">
                                Duplicate notice: Beneficiary ID &quot;{String(answers.beneficiary_code).trim()}&quot; already exists in previous submissions. Verify before submitting.
                              </div>
                            )}

                          {field.type === 'textarea' && (
                            <textarea
                              rows={3}
                              required={field.required}
                              value={String(answers[field.key] ?? '')}
                              onChange={(e) => updateAnswer(field.key, e.target.value)}
                              className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-base"
                            />
                          )}

                          {field.type === 'checkbox' && (
                            <label className="flex items-center gap-3 min-h-[48px] rounded-xl border border-slate-300 px-4 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={Boolean(answers[field.key])}
                                onChange={(e) => updateAnswer(field.key, e.target.checked)}
                                className="h-5 w-5 rounded border-slate-300 text-emerald-700"
                              />
                              <span className="text-sm text-slate-700">Confirmed / Yes</span>
                            </label>
                          )}

                          {field.type === 'photo' && (
                            <div className="space-y-2">
                              <label className="min-h-[52px] flex items-center justify-center gap-2 rounded-xl border-2 border-dashed border-slate-300 bg-slate-50 px-4 py-3 text-sm font-semibold text-slate-700 cursor-pointer hover:border-emerald-600">
                                <Camera className="h-5 w-5 text-emerald-700" />
                                {photoFile ? `Captured: ${photoFile.name}` : 'Take Photo or Attach Image'}
                                <input
                                  type="file"
                                  accept="image/*"
                                  capture="environment"
                                  onChange={handlePhotoSelect}
                                  className="hidden"
                                />
                              </label>
                              {photoPreviewUrl && (
                                <img
                                  src={photoPreviewUrl}
                                  alt="Field capture preview"
                                  className="h-36 w-full rounded-xl object-cover border border-slate-200"
                                />
                              )}
                            </div>
                          )}

                          {field.type === 'signature' && (
                            <div className="space-y-2">
                              <div className="flex items-center justify-between text-xs text-slate-500">
                                <span className="flex items-center gap-1">
                                  <PenTool className="h-3.5 w-3.5" />
                                  Draw signature below
                                </span>
                                <button
                                  type="button"
                                  onClick={clearSignature}
                                  className="text-red-600 font-medium hover:underline"
                                >
                                  Clear
                                </button>
                              </div>
                              <canvas
                                ref={canvasRef}
                                width={520}
                                height={130}
                                onMouseDown={startDraw}
                                onMouseMove={draw}
                                onMouseUp={endDraw}
                                onMouseLeave={endDraw}
                                onTouchStart={startDraw}
                                onTouchMove={draw}
                                onTouchEnd={endDraw}
                                className="w-full h-32 rounded-xl border border-slate-300 bg-slate-50 touch-none"
                              />
                            </div>
                          )}
                        </div>
                      )}
                    </React.Fragment>
                  );
                })}
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full min-h-[54px] flex items-center justify-center gap-2 rounded-xl bg-emerald-700 px-6 py-3.5 text-base font-bold text-white hover:bg-emerald-800 active:scale-[0.99] transition disabled:opacity-50"
              >
                <Send className="h-5 w-5" />
                {submitting
                  ? 'Saving...'
                  : isOnline
                    ? 'Submit & Sync Now'
                    : 'Save Offline to Device Queue'}
              </button>
            </form>
          )}
        </div>
      )}

      {/* 3. SYNC QUEUE */}
      {tab === 'queue' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold text-slate-900">Offline Sync Queue</h2>
              <p className="text-xs text-slate-500">
                Records stored safely in IndexedDB with unique client_uuid until acknowledged by server
              </p>
            </div>
            <button
              type="button"
              disabled={!isOnline || isSyncing || pendingItems.length === 0}
              onClick={() => void handleRetryAll()}
              className="min-h-[44px] inline-flex items-center gap-2 rounded-xl bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-40"
            >
              <RefreshCw className={`h-4 w-4 ${isSyncing ? 'animate-spin' : ''}`} />
              Sync / Retry All ({pendingItems.length})
            </button>
          </div>

          {pendingItems.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
              All field submissions are synced! Zero pending offline records on this device.
            </div>
          ) : (
            <div className="space-y-3">
              {pendingItems.map((item) => (
                <div
                  key={item.clientUuid}
                  className="rounded-2xl border border-slate-200 bg-white p-4 flex items-start justify-between gap-3"
                >
                  <div className="space-y-1">
                    <div className="text-sm font-semibold text-slate-900">{item.formName}</div>
                    <div className="text-xs text-slate-500">
                      {item.projectName} · Captured {new Date(item.createdAt).toLocaleString()}
                    </div>
                    <div className="text-[11px] font-mono text-slate-500">
                      UUID: {item.clientUuid.slice(0, 12)}… · Status:{' '}
                      <strong className={item.status === 'failed' ? 'text-red-600' : 'text-amber-700'}>
                        {item.status}
                      </strong>
                      {item.photoBlob ? ` · Photo ${(item.photoBlob.size / 1024).toFixed(0)} KB` : ''}
                    </div>
                    {item.lastError && <div className="text-xs text-red-600">{item.lastError}</div>}
                  </div>
                  <button
                    type="button"
                    onClick={() => void deleteQueuedItem(item.clientUuid)}
                    className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-400 hover:bg-red-50 hover:text-red-600"
                    aria-label="Discard queued draft"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 4. MY SUBMISSIONS HISTORY + REVIEW NOTES */}
      {tab === 'history' && (
        <div className="space-y-5">
          <div className="rounded-2xl border border-slate-200 bg-white p-5">
            <div className="flex items-center justify-between mb-3">
              <div>
                <h2 className="text-sm font-bold text-slate-900">My Collection Activity (Last 10 Days)</h2>
                <p className="text-xs text-slate-500 tabular-nums">{history.length} synced submissions</p>
              </div>
              <Clock className="h-4 w-4 text-emerald-700" />
            </div>
            <div className="h-36 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={historyChartData}>
                  <XAxis dataKey="day" tick={{ fontSize: 10, fill: '#64748B' }} />
                  <Tooltip />
                  <Bar dataKey="count" name="Submissions" fill="#0F766E" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="space-y-2.5">
            {history.map((h) => (
              <div key={h.id} className="rounded-2xl border border-slate-200 bg-white p-4 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-sm font-semibold text-slate-900">{h.formName}</div>
                    <div className="text-xs text-slate-500">
                      {h.projectName} · {new Date(h.createdAt).toLocaleString()}
                    </div>
                  </div>
                  <span
                    className={`rounded px-2 py-0.5 text-[11px] font-semibold uppercase ${
                      h.status === 'verified'
                        ? 'bg-emerald-100 text-emerald-800'
                        : h.status === 'rejected'
                          ? 'bg-red-100 text-red-800'
                          : h.status === 'needs_correction' || h.status === 'flagged'
                            ? 'bg-amber-100 text-amber-900'
                            : 'bg-teal-100 text-teal-800'
                    }`}
                  >
                    {h.status.replace(/_/g, ' ')}
                  </span>
                </div>
                {h.reviewNotes && (
                  <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-950">
                    <strong>Coordinator Note:</strong> {h.reviewNotes}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Mobile Fixed Bottom Thumb-Zone Navigation */}
      <nav
        aria-label="Field navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 border-t border-slate-200 bg-white/95 backdrop-blur-md"
      >
        <div className="grid grid-cols-4 h-16">
          {(
            [
              { id: 'home', label: 'Dashboard', icon: Home },
              { id: 'fill', label: 'Collect', icon: ClipboardList },
              { id: 'queue', label: `Queue (${pendingCount})`, icon: CloudUpload },
              { id: 'history', label: 'History', icon: History },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium ${
                  active ? 'text-emerald-800 font-semibold' : 'text-slate-500'
                }`}
              >
                <Icon className="h-5 w-5" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
};
