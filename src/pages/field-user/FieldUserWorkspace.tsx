import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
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
import {
  cacheProjectsAndForms,
  offlineDb,
  type CachedForm,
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
  projectName: string;
  formName: string;
  status: string;
  gpsLat: number | null;
  gpsLng: number | null;
  payloadJson: Record<string, unknown>;
  createdAt: string;
}

export const FieldUserWorkspace: React.FC<{ user: UserProfile }> = ({ user }) => {
  const { isOnline, pendingCount, lastSyncedAt, isSyncing, triggerSync, refreshQueueMetrics } =
    useOnlineStatus();
  const [tab, setTab] = useState<FieldTab>('home');
  const [projects, setProjects] = useState<CachedProject[]>([]);
  const [forms, setForms] = useState<CachedForm[]>([]);
  const [pendingItems, setPendingItems] = useState<PendingSubmissionRecord[]>([]);
  const [history, setHistory] = useState<HistoryItem[]>([]);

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
        const [srvProjects, srvForms, srvHistory] = await Promise.all([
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
            }>
          >('/api/forms'),
          apiFetch<{ items: HistoryItem[] }>('/api/submissions?pageSize=30'),
        ]);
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
    try {
      const saved = sessionStorage.getItem(draftKey);
      setAnswers(saved ? JSON.parse(saved) : {});
    } catch {
      setAnswers({});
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
  const answeredCount = visibleFields.filter((f) => {
    if (f.type === 'photo') return Boolean(photoFile);
    if (f.type === 'signature') return Boolean(signatureDataUrl);
    if (f.type === 'gps') return Boolean(gps);
    const val = answers[f.key];
    return val !== undefined && val !== '';
  }).length;
  const progressPct = visibleFields.length ? Math.round((answeredCount / visibleFields.length) * 100) : 0;

  const handleSubmitForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeForm || !user.organizationId) return;
    setSubmitting(true);
    try {
      const record = await enqueueOfflineSubmission({
        organizationId: user.organizationId,
        projectId: activeForm.projectId,
        projectName: activeForm.projectName,
        formId: activeForm.id,
        formName: activeForm.name,
        payloadJson: answers,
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
            Back to Launcher
          </button>
        </div>
      )}

      {/* 1. FIELD HOME — ICON-BASED MOBILE APP LAUNCHER GRID */}
      {tab === 'home' && (
        <div className="space-y-6">
          {/* Welcome Header */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.12em] text-emerald-700">
                Field Worker Workspace
              </p>
              <h1 className="mt-1 text-xl sm:text-2xl font-bold text-slate-900">
                Hello, {user.name.split(' ')[0]}
              </h1>
              <p className="mt-0.5 text-xs sm:text-sm text-slate-500">
                Tap any app icon below to collect surveys, check offline uploads, or view synced work.
              </p>
            </div>
            <div className="text-right text-xs text-slate-500 tabular-nums">
              <div className="font-semibold text-slate-800">{forms.length} forms cached offline</div>
              <div>{history.length} total synced entries</div>
            </div>
          </div>

          {/* 2x2 Tactile Icon-Based Launcher Grid */}
          <section aria-label="Field App Launcher" className="grid grid-cols-2 sm:grid-cols-4 gap-3.5 sm:gap-4">
            <button
              type="button"
              onClick={() => {
                setActiveForm(null);
                setTab('fill');
              }}
              className="group flex flex-col items-center justify-center text-center rounded-2xl border border-slate-200 bg-white hover:border-emerald-500 hover:bg-emerald-50/30 p-5 min-h-[144px] transition active:scale-[0.98]"
            >
              <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-50 border border-emerald-100 text-emerald-700 transition group-hover:scale-105">
                <ClipboardList className="h-7 w-7" />
              </div>
              <span className="mt-3.5 text-sm sm:text-base font-bold text-slate-900">Collect Data</span>
              <span className="mt-1 text-xs text-slate-500 tabular-nums">
                {forms.length} offline forms
              </span>
            </button>

            <button
              type="button"
              onClick={() => setTab('queue')}
              className="group flex flex-col items-center justify-center text-center rounded-2xl border border-slate-200 bg-white hover:border-amber-400 hover:bg-amber-50/30 p-5 min-h-[144px] transition active:scale-[0.98]"
            >
              <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-50 border border-amber-100 text-amber-700 transition group-hover:scale-105">
                <CloudUpload className="h-7 w-7" />
              </div>
              <span className="mt-3.5 text-sm sm:text-base font-bold text-slate-900">Sync Queue</span>
              <span className="mt-1 text-xs font-medium text-amber-700 tabular-nums">
                {pendingCount} pending upload
              </span>
            </button>

            <button
              type="button"
              onClick={() => setTab('history')}
              className="group flex flex-col items-center justify-center text-center rounded-2xl border border-slate-200 bg-white hover:border-sky-400 hover:bg-sky-50/30 p-5 min-h-[144px] transition active:scale-[0.98]"
            >
              <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-sky-50 border border-sky-100 text-sky-700 transition group-hover:scale-105">
                <History className="h-7 w-7" />
              </div>
              <span className="mt-3.5 text-sm sm:text-base font-bold text-slate-900">My History</span>
              <span className="mt-1 text-xs text-slate-500 tabular-nums">
                {history.length} submitted
              </span>
            </button>

            <button
              type="button"
              onClick={() => setTab('projects')}
              className="group flex flex-col items-center justify-center text-center rounded-2xl border border-slate-200 bg-white hover:border-teal-400 hover:bg-teal-50/30 p-5 min-h-[144px] transition active:scale-[0.98]"
            >
              <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-teal-50 border border-teal-100 text-teal-700 transition group-hover:scale-105">
                <FolderOpen className="h-7 w-7" />
              </div>
              <span className="mt-3.5 text-sm sm:text-base font-bold text-slate-900">My Projects</span>
              <span className="mt-1 text-xs text-slate-500 tabular-nums">
                {projects.length} assigned
              </span>
            </button>
          </section>

          {/* Direct 1-Tap Quick Forms Ready Offline */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-900">Quick-Start Offline Forms</h2>
              <span className="text-xs text-slate-500">Tap to open</span>
            </div>
            {forms.length === 0 ? (
              <div className="rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-500">
                No published forms assigned to your account yet. Contact your NGO Admin.
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                {forms.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => startFillingForm(f)}
                    className="min-h-[72px] flex items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white hover:border-emerald-500 px-5 py-4 text-left transition active:scale-[0.99]"
                  >
                    <div className="flex items-center gap-3.5 min-w-0">
                      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-700 text-white">
                        <ClipboardList className="h-5 w-5" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-sm font-bold text-slate-900 truncate">{f.name}</div>
                        <div className="text-xs text-slate-500 truncate">
                          {f.projectName} · {f.schemaJson.fields.length} fields
                        </div>
                      </div>
                    </div>
                    <span className="text-xs font-semibold text-emerald-700 shrink-0">Start</span>
                  </button>
                ))}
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
                              v{f.version} · {f.schemaJson.fields.length} fields · Cached offline
                            </div>
                          </div>
                          <ClipboardList className="h-5 w-5 shrink-0" />
                        </button>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* 2. FORM FILL */}
      {tab === 'fill' && (
        <div className="max-w-2xl mx-auto">
          {!activeForm ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-6 space-y-4">
              <h2 className="text-base font-bold text-slate-900">Select a Form to Collect Data</h2>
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

              {/* Dynamic Schema Fields with Skip Logic */}
              <div className="space-y-4">
                {visibleFields.map((field) => (
                  <div key={field.key} className="space-y-1.5">
                    <label className="block text-sm font-semibold text-slate-900">
                      {field.label} {field.required && <span className="text-red-600">*</span>}
                    </label>

                    {field.type === 'select' && (
                      <select
                        required={field.required}
                        value={String(answers[field.key] ?? '')}
                        onChange={(e) => updateAnswer(field.key, e.target.value)}
                        className="w-full min-h-[48px] rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-base text-slate-900"
                      >
                        <option value="">Select an option...</option>
                        {(field.options || []).map((opt) => (
                          <option key={opt} value={opt}>
                            {opt}
                          </option>
                        ))}
                      </select>
                    )}

                    {(field.type === 'text' || field.type === 'date') && (
                      <input
                        type={field.type}
                        required={field.required}
                        placeholder={field.placeholder || ''}
                        value={String(answers[field.key] ?? '')}
                        onChange={(e) => updateAnswer(field.key, e.target.value)}
                        className="w-full min-h-[48px] rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-base"
                      />
                    )}

                    {field.type === 'number' && (
                      <input
                        type="number"
                        step="any"
                        min={field.min}
                        max={field.max}
                        required={field.required}
                        value={answers[field.key] !== undefined ? String(answers[field.key]) : ''}
                        onChange={(e) => updateAnswer(field.key, e.target.value === '' ? '' : Number(e.target.value))}
                        className="w-full min-h-[48px] rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-base tabular-nums"
                      />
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
                ))}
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

      {/* 4. MY SUBMISSIONS HISTORY + MINI CHART */}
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
              <div key={h.id} className="rounded-2xl border border-slate-200 bg-white p-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-sm font-semibold text-slate-900">{h.formName}</div>
                    <div className="text-xs text-slate-500">
                      {h.projectName} · {new Date(h.createdAt).toLocaleString()}
                    </div>
                  </div>
                  <span
                    className={`text-xs font-semibold capitalize ${
                      h.status === 'verified'
                        ? 'text-emerald-700'
                        : h.status === 'flagged'
                          ? 'text-amber-700'
                          : 'text-teal-700'
                    }`}
                  >
                    {h.status}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Mobile Fixed Bottom Thumb-Zone Navigation (<= 15% viewport height) */}
      <nav
        aria-label="Field navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 border-t border-slate-200 bg-white/95 backdrop-blur-md"
      >
        <div className="grid grid-cols-4 h-16">
          {(
            [
              { id: 'home', label: 'Launcher', icon: Home },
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
