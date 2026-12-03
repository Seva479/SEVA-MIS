import React, { useEffect, useState } from 'react';
import {
  CalendarClock,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FileText,
  Printer,
  Search,
  Trash2,
  Upload,
  UserPlus,
  X,
} from 'lucide-react';
import { apiFetch } from '../../lib/api';
import type { FormItem, ProjectItem } from './ProjectsAndForms';
import { ConfirmModal } from '../../components/ui/ConfirmModal';

/* ============================================================================
 * 1. DATA TABLE VIEW (FILTERS, SEARCH, PAGINATION, STATUS, EXCELJS EXPORT)
 * ============================================================================ */
interface SubmissionRow {
  id: string;
  clientUuid: string;
  projectName: string;
  formName: string;
  collectorName: string;
  status: string;
  gpsLat: number | null;
  gpsLng: number | null;
  payloadJson: Record<string, unknown>;
  createdAt: string;
}

export const DataTableView: React.FC<{ selectedProjectId: string }> = ({ selectedProjectId }) => {
  const [rows, setRows] = useState<SubmissionRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<SubmissionRow | null>(null);

  const loadRows = async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({
        projectId: selectedProjectId,
        status: statusFilter,
        search,
        page: String(page),
        pageSize: '12',
      });
      const res = await apiFetch<{ items: SubmissionRow[]; total: number; totalPages: number }>(
        `/api/submissions?${params}`
      );
      setRows(res.items);
      setTotal(res.total);
      setTotalPages(res.totalPages);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadRows();
  }, [selectedProjectId, statusFilter, page]);

  const handleStatusChange = async (id: string, status: string) => {
    await apiFetch(`/api/submissions/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
    await loadRows();
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    await apiFetch(`/api/submissions/${deleteTarget.id}`, { method: 'DELETE' });
    setDeleteTarget(null);
    await loadRows();
  };

  const handleExportXlsx = async () => {
    setExporting(true);
    try {
      const blob = await apiFetch<Blob>(`/api/submissions/export?projectId=${selectedProjectId}`);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `ngo_submissions_${new Date().toISOString().slice(0, 10)}.xlsx`;
      a.click();
      URL.revokeObjectURL(url);
    } finally {
      setExporting(false);
    }
  };

  const statusColor = (st: string) => {
    if (st === 'verified') return 'text-emerald-700';
    if (st === 'flagged') return 'text-amber-700';
    if (st === 'rejected') return 'text-red-600';
    return 'text-teal-700';
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Field Submissions Data</h1>
          <p className="text-sm text-slate-500 tabular-nums">
            {total} total records in selected project scope
          </p>
        </div>
        <button
          type="button"
          disabled={exporting}
          onClick={() => void handleExportXlsx()}
          className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-4 py-2 text-xs font-medium text-white hover:bg-teal-800 disabled:opacity-50"
        >
          <Download className="h-3.5 w-3.5" />
          {exporting ? 'Building Excel...' : 'Export Excel (.xlsx)'}
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && void loadRows()}
            placeholder="Search villages, species, blocks, collectors..."
            className="w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 py-2 text-sm"
          />
        </div>
        <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
          {['all', 'verified', 'submitted', 'flagged', 'rejected'].map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => {
                setStatusFilter(st);
                setPage(1);
              }}
              className={`rounded-md px-3 py-1.5 text-xs font-medium capitalize transition ${
                statusFilter === st ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {st}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={() => {
            setPage(1);
            void loadRows();
          }}
          className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
        >
          Apply
        </button>
      </div>

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600">
            <tr>
              <th className="px-4 py-3">Date &amp; Form</th>
              <th className="px-4 py-3">Collector</th>
              <th className="px-4 py-3">Key Payload Fields</th>
              <th className="px-4 py-3">GPS</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {loading ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                  Loading submissions...
                </td>
              </tr>
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                  No submissions match the current filter.
                </td>
              </tr>
            ) : (
              rows.map((r) => {
                const summaryPairs = Object.entries(r.payloadJson || {})
                  .filter(([k, v]) => v !== '' && v !== null && !k.startsWith('_'))
                  .slice(0, 4);
                return (
                  <tr key={r.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3">
                      <div className="font-semibold text-slate-900">{r.formName}</div>
                      <div className="text-[11px] text-slate-500 font-mono">
                        {new Date(r.createdAt).toLocaleString()}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-slate-700">
                      <div>{r.collectorName}</div>
                      <div className="text-[11px] text-slate-400">{r.projectName}</div>
                    </td>
                    <td className="px-4 py-3 max-w-md">
                      <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-slate-700">
                        {summaryPairs.map(([k, v]) => (
                          <span key={k}>
                            <span className="text-slate-400">{k.replace(/_/g, ' ')}:</span>{' '}
                            <strong className="font-medium text-slate-900">{String(v)}</strong>
                          </span>
                        ))}
                      </div>
                    </td>
                    <td className="px-4 py-3 font-mono text-[11px] text-slate-600 whitespace-nowrap">
                      {r.gpsLat !== null && r.gpsLng !== null
                        ? `${r.gpsLat.toFixed(3)}, ${r.gpsLng.toFixed(3)}`
                        : '—'}
                    </td>
                    <td className="px-4 py-3">
                      <select
                        value={r.status}
                        onChange={(e) => void handleStatusChange(r.id, e.target.value)}
                        className={`rounded border border-slate-200 bg-white px-2 py-1 text-xs font-semibold capitalize ${statusColor(
                          r.status
                        )}`}
                      >
                        <option value="submitted">Submitted</option>
                        <option value="verified">Verified</option>
                        <option value="flagged">Flagged</option>
                        <option value="rejected">Rejected</option>
                      </select>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(r)}
                        className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                        aria-label="Delete submission"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
        <div className="flex items-center justify-between border-t border-slate-200 px-4 py-3 text-xs text-slate-600">
          <span className="tabular-nums">
            Page {page} of {totalPages} ({total} records)
          </span>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => p - 1)}
              className="rounded border border-slate-300 px-2.5 py-1 disabled:opacity-40"
            >
              Previous
            </button>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => p + 1)}
              className="rounded border border-slate-300 px-2.5 py-1 disabled:opacity-40"
            >
              Next
            </button>
          </div>
        </div>
      </div>

      <ConfirmModal
        open={!!deleteTarget}
        danger
        title="Delete submission record?"
        description="This permanently removes this field submission from PostgreSQL."
        confirmLabel="Delete Record"
        onConfirm={() => void handleDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
};

/* ============================================================================
 * 2. EXCEL / CSV SHEET IMPORT WIZARD (Upload -> Map -> Validate -> Import)
 * ============================================================================ */
export const ImportWizardView: React.FC<{ projects: ProjectItem[] }> = ({ projects }) => {
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [formsList, setFormsList] = useState<FormItem[]>([]);
  const [projectId, setProjectId] = useState(projects[0]?.id || '');
  const [formId, setFormId] = useState('');
  const [csvHeaders, setCsvHeaders] = useState<string[]>([]);
  const [parsedRows, setParsedRows] = useState<Array<Record<string, string>>>([]);
  const [columnMap, setColumnMap] = useState<Record<string, string>>({});
  const [importing, setImporting] = useState(false);
  const [importedCount, setImportedCount] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void apiFetch<FormItem[]>('/api/forms').then((data) => {
      setFormsList(data);
      if (data.length > 0) {
        setProjectId(data[0].projectId);
        setFormId(data[0].id);
      }
    });
  }, []);

  const selectedForm = formsList.find((f) => f.id === formId);

  const parseCsvText = (text: string) => {
    const lines = text.split(/\r?\n/).filter((l) => l.trim());
    if (lines.length < 2) {
      setError('CSV must include a header row and at least one data row.');
      return;
    }
    const headers = lines[0].split(',').map((h) => h.replace(/^"|"$/g, '').trim());
    const rows = lines.slice(1).map((line) => {
      const vals = line.split(',').map((v) => v.replace(/^"|"$/g, '').trim());
      const obj: Record<string, string> = {};
      headers.forEach((h, idx) => {
        obj[h] = vals[idx] ?? '';
      });
      return obj;
    });
    setCsvHeaders(headers);
    setParsedRows(rows);

    // Auto-map matching column names
    const autoMap: Record<string, string> = {};
    const fieldKeys = selectedForm?.schemaJson?.fields.map((f) => f.key) || [];
    for (const fk of fieldKeys) {
      const match = headers.find(
        (h) => h.toLowerCase().replace(/\s+/g, '_') === fk.toLowerCase()
      );
      if (match) autoMap[fk] = match;
    }
    setColumnMap(autoMap);
    setError(null);
    setStep(2);
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    parseCsvText(await file.text());
  };

  const loadSampleCsv = () => {
    const sample = `village,species,saplings_planted,survival_rate_pct,irrigation_needed,gps_lat,gps_lng
Velhe,Banyan,320,88,No,18.512,73.641
Mulshi,Bamboo,410,91,No,18.501,73.519
Bhor,Neem,245,74,Yes,18.148,73.841`;
    parseCsvText(sample);
  };

  const executeImport = async () => {
    if (!selectedForm) return;
    setImporting(true);
    setError(null);
    try {
      const mappedRows = parsedRows.map((raw) => {
        const payload: Record<string, unknown> = {};
        for (const field of selectedForm.schemaJson.fields) {
          const srcCol = columnMap[field.key];
          if (srcCol && raw[srcCol] !== undefined) {
            payload[field.key] = field.type === 'number' ? Number(raw[srcCol]) || 0 : raw[srcCol];
          }
        }
        return {
          payload,
          gps_lat: raw.gps_lat ? Number(raw.gps_lat) : undefined,
          gps_lng: raw.gps_lng ? Number(raw.gps_lng) : undefined,
        };
      });

      const res = await apiFetch<{ importedCount: number }>('/api/submissions/import', {
        method: 'POST',
        body: JSON.stringify({
          projectId: selectedForm.projectId,
          formId: selectedForm.id,
          rows: mappedRows,
        }),
      });
      setImportedCount(res.importedCount);
      setStep(4);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Bulk import failed.');
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h1 className="text-xl font-bold text-slate-900">Excel / CSV Sheet Import Wizard</h1>
        <p className="text-sm text-slate-500">
          Bulk-import historical field registers into your isolated NGO database
        </p>
      </div>

      {/* Stepper */}
      <div className="flex items-center gap-4 text-xs font-medium text-slate-500 border-b border-slate-200 pb-3">
        {['1. Upload Sheet', '2. Map Columns', '3. Validate Preview', '4. Complete'].map((label, idx) => (
          <span
            key={label}
            className={step === idx + 1 ? 'text-teal-800 font-semibold' : step > idx + 1 ? 'text-emerald-700' : ''}
          >
            {label}
          </span>
        ))}
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-800">
          {error}
        </div>
      )}

      {step === 1 && (
        <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Target Project</label>
              <select
                value={projectId}
                onChange={(e) => {
                  setProjectId(e.target.value);
                  const matching = formsList.find((f) => f.projectId === e.target.value);
                  if (matching) setFormId(matching.id);
                }}
                className="w-full rounded-lg border border-slate-300 px-3 py-2"
              >
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Target Form Schema</label>
              <select
                value={formId}
                onChange={(e) => setFormId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2"
              >
                {formsList
                  .filter((f) => !projectId || f.projectId === projectId)
                  .map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name} (v{f.version})
                    </option>
                  ))}
              </select>
            </div>
          </div>

          <div className="rounded-xl border-2 border-dashed border-slate-300 bg-slate-50 p-8 text-center">
            <FileSpreadsheet className="mx-auto h-8 w-8 text-teal-700" />
            <div className="mt-3 text-sm font-semibold text-slate-900">
              Upload a CSV spreadsheet exported from Excel or Google Sheets
            </div>
            <p className="mt-1 text-xs text-slate-500">Up to 500 rows per batch with automatic schema mapping</p>
            <div className="mt-5 flex flex-wrap justify-center gap-3">
              <label className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-4 py-2 text-xs font-medium text-white hover:bg-teal-800 cursor-pointer">
                <Upload className="h-3.5 w-3.5" />
                Select CSV File
                <input type="file" accept=".csv,text/csv" onChange={handleFileChange} className="hidden" />
              </label>
              <button
                type="button"
                onClick={loadSampleCsv}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Load 3-Row Sample CSV
              </button>
            </div>
          </div>
        </div>
      )}

      {step === 2 && selectedForm && (
        <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
          <h2 className="text-sm font-semibold text-slate-900">
            Map CSV Columns to &quot;{selectedForm.name}&quot; Fields
          </h2>
          <div className="space-y-3">
            {selectedForm.schemaJson.fields
              .filter((f) => f.type !== 'photo' && f.type !== 'signature')
              .map((field) => (
                <div key={field.key} className="grid grid-cols-1 sm:grid-cols-2 items-center gap-3 text-sm">
                  <div>
                    <div className="font-medium text-slate-900">
                      {field.label} {field.required && <span className="text-red-600">*</span>}
                    </div>
                    <div className="text-xs font-mono text-slate-500">{field.key}</div>
                  </div>
                  <select
                    value={columnMap[field.key] || ''}
                    onChange={(e) => setColumnMap({ ...columnMap, [field.key]: e.target.value })}
                    className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
                  >
                    <option value="">-- Skip field --</option>
                    {csvHeaders.map((h) => (
                      <option key={h} value={h}>
                        {h}
                      </option>
                    ))}
                  </select>
                </div>
              ))}
          </div>
          <div className="flex justify-between pt-3">
            <button
              type="button"
              onClick={() => setStep(1)}
              className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-medium text-slate-700"
            >
              Back
            </button>
            <button
              type="button"
              onClick={() => setStep(3)}
              className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-medium text-white hover:bg-teal-800"
            >
              Validate {parsedRows.length} Rows
            </button>
          </div>
        </div>
      )}

      {step === 3 && (
        <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
          <h2 className="text-sm font-semibold text-slate-900">
            Validation Preview ({parsedRows.length} rows ready to import)
          </h2>
          <div className="overflow-x-auto rounded-lg border border-slate-200">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200">
                <tr>
                  {csvHeaders.slice(0, 6).map((h) => (
                    <th key={h} className="px-3 py-2 font-semibold text-slate-600">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {parsedRows.slice(0, 5).map((r, i) => (
                  <tr key={i}>
                    {csvHeaders.slice(0, 6).map((h) => (
                      <td key={h} className="px-3 py-2 text-slate-700">
                        {r[h]}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex justify-between pt-2">
            <button
              type="button"
              onClick={() => setStep(2)}
              className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-medium text-slate-700"
            >
              Back to Mapping
            </button>
            <button
              type="button"
              disabled={importing}
              onClick={() => void executeImport()}
              className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-medium text-white hover:bg-teal-800 disabled:opacity-50"
            >
              {importing ? 'Importing...' : `Import ${parsedRows.length} Verified Records`}
            </button>
          </div>
        </div>
      )}

      {step === 4 && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-6 text-center space-y-3">
          <CheckCircle2 className="mx-auto h-10 w-10 text-emerald-700" />
          <h2 className="text-base font-semibold text-emerald-950">
            Successfully imported {importedCount} records into PostgreSQL
          </h2>
          <p className="text-xs text-emerald-800">
            All imported records are immediately reflected on your project dashboards and included in your next Google Drive backup.
          </p>
          <button
            type="button"
            onClick={() => {
              setStep(1);
              setParsedRows([]);
              setImportedCount(null);
            }}
            className="rounded-lg bg-emerald-700 px-4 py-2 text-xs font-medium text-white hover:bg-emerald-800"
          >
            Import Another Sheet
          </button>
        </div>
      )}
    </div>
  );
};

/* ============================================================================
 * 3. REPORTS & PDF PREVIEW + AUTO-INSIGHTS + SCHEDULE
 * ============================================================================ */
interface ReportRecord {
  id: string;
  name: string;
  projectName: string;
  type: string;
  scheduledCron: string | null;
  createdAt: string;
}

export const ReportsView: React.FC<{ selectedProjectId: string; projects: ProjectItem[] }> = ({
  selectedProjectId,
  projects,
}) => {
  const [reportsList, setReportsList] = useState<ReportRecord[]>([]);
  const [name, setName] = useState('Monthly Program Impact Brief');
  const [type, setType] = useState<'pdf' | 'xlsx'>('pdf');
  const [cron, setCron] = useState('0 7 1 * *');
  const [creating, setCreating] = useState(false);
  const [summaryStats, setSummaryStats] = useState<{
    total: number;
    verified: number;
    flagged: number;
    gpsPct: number;
    orgName: string;
  } | null>(null);

  const loadReports = async () => {
    const [rList, dash] = await Promise.all([
      apiFetch<ReportRecord[]>('/api/reports'),
      apiFetch<{
        organization: { name: string };
        kpis: { totalSubmissions: number; verifiedCount: number; flaggedCount: number; gpsCoveragePct: number };
      }>(`/api/dashboard?projectId=${selectedProjectId}&days=90`),
    ]);
    setReportsList(rList);
    setSummaryStats({
      total: dash.kpis.totalSubmissions,
      verified: dash.kpis.verifiedCount,
      flagged: dash.kpis.flaggedCount,
      gpsPct: dash.kpis.gpsCoveragePct,
      orgName: dash.organization.name,
    });
  };

  useEffect(() => {
    void loadReports();
  }, [selectedProjectId]);

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    try {
      await apiFetch('/api/reports', {
        method: 'POST',
        body: JSON.stringify({
          name,
          projectId: selectedProjectId,
          type,
          scheduledCron: cron || null,
        }),
      });
      await loadReports();
    } finally {
      setCreating(false);
    }
  };

  const downloadExcel = async () => {
    const blob = await apiFetch<Blob>(`/api/submissions/export?projectId=${selectedProjectId}`);
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `report_${new Date().toISOString().slice(0, 10)}.xlsx`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const activeProjName =
    selectedProjectId === 'all'
      ? 'All Organization Projects'
      : projects.find((p) => p.id === selectedProjectId)?.name || 'Selected Project';

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 no-print">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Reports &amp; Scheduled Exports</h1>
          <p className="text-sm text-slate-500">
            Generate donor-ready PDF briefs, ExcelJS spreadsheets, and automated recurring schedules
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <Printer className="h-3.5 w-3.5" />
            Print / Save PDF
          </button>
          <button
            type="button"
            onClick={() => void downloadExcel()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-teal-800"
          >
            <Download className="h-3.5 w-3.5" />
            Download Excel
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Live Printable PDF Preview + Auto-Insights */}
        <div className="lg:col-span-7 rounded-xl border border-slate-200 bg-white p-6 space-y-5">
          <div className="flex items-start justify-between border-b border-slate-200 pb-4">
            <div>
              <div className="text-xs font-medium text-teal-800">Executive Impact Preview</div>
              <h2 className="mt-1 text-lg font-bold text-slate-900">{name}</h2>
              <div className="text-xs text-slate-500 mt-0.5">
                {summaryStats?.orgName} · Scope: {activeProjName} · Generated {new Date().toLocaleDateString()}
              </div>
            </div>
            <FileText className="h-6 w-6 text-teal-700 shrink-0" />
          </div>

          {summaryStats && (
            <>
              <div className="grid grid-cols-3 gap-4 border-b border-slate-100 pb-4">
                <div>
                  <div className="text-xs text-slate-500">90-Day Submissions</div>
                  <div className="text-2xl font-bold text-slate-900 tabular-nums">{summaryStats.total}</div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">Verified Rate</div>
                  <div className="text-2xl font-bold text-emerald-700 tabular-nums">
                    {summaryStats.total ? Math.round((summaryStats.verified / summaryStats.total) * 100) : 0}%
                  </div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">GPS Geo-Tagged</div>
                  <div className="text-2xl font-bold text-teal-800 tabular-nums">{summaryStats.gpsPct}%</div>
                </div>
              </div>

              <div className="space-y-2 text-sm text-slate-700">
                <div className="font-semibold text-slate-900">Automated Field Insights</div>
                <ul className="list-disc pl-5 space-y-1.5 text-xs leading-relaxed">
                  <li>
                    Field teams logged <strong>{summaryStats.total}</strong> structured records in the last 90 days with{' '}
                    <strong>{summaryStats.verified}</strong> passing supervisor verification.
                  </li>
                  <li>
                    <strong>{summaryStats.flagged}</strong> records are currently flagged for field coordinator follow-up (e.g., urgent irrigation or overdue immunization referrals).
                  </li>
                  <li>
                    <strong>{summaryStats.gpsPct}%</strong> of field visits include verified latitude/longitude coordinates captured directly from mobile PWA devices.
                  </li>
                </ul>
              </div>
            </>
          )}
        </div>

        {/* Create & Schedule Report + History */}
        <div className="lg:col-span-5 space-y-5 no-print">
          <form onSubmit={handleGenerate} className="rounded-xl border border-slate-200 bg-white p-5 space-y-4 text-sm">
            <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
              <CalendarClock className="h-4 w-4 text-teal-700" />
              Save &amp; Schedule Report
            </h3>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Report Title</label>
              <input
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Format</label>
                <select
                  value={type}
                  onChange={(e) => setType(e.target.value as 'pdf' | 'xlsx')}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                >
                  <option value="pdf">PDF Executive Brief</option>
                  <option value="xlsx">ExcelJS Workbook (.xlsx)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Cron Schedule</label>
                <select
                  value={cron}
                  onChange={(e) => setCron(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                >
                  <option value="">One-time only</option>
                  <option value="0 7 * * 1">Weekly (Mon 7 AM)</option>
                  <option value="0 6 1 * *">Monthly (1st at 6 AM)</option>
                  <option value="0 22 * * *">Nightly (10 PM)</option>
                </select>
              </div>
            </div>
            <button
              type="submit"
              disabled={creating}
              className="w-full rounded-lg bg-teal-700 py-2 text-xs font-medium text-white hover:bg-teal-800 disabled:opacity-50"
            >
              {creating ? 'Saving...' : 'Generate & Save to Schedule'}
            </button>
          </form>

          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <h3 className="text-sm font-semibold text-slate-900 mb-3">Saved &amp; Scheduled Reports</h3>
            <div className="divide-y divide-slate-100 text-xs">
              {reportsList.map((r) => (
                <div key={r.id} className="py-2.5 flex items-center justify-between gap-2">
                  <div>
                    <div className="font-medium text-slate-900">{r.name}</div>
                    <div className="text-[11px] text-slate-500">
                      {r.projectName} · {r.type.toUpperCase()}
                      {r.scheduledCron ? ` · Cron: ${r.scheduledCron}` : ''}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => (r.type === 'xlsx' ? void downloadExcel() : window.print())}
                    className="text-teal-800 font-medium hover:underline shrink-0"
                  >
                    Download
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

/* ============================================================================
 * 4. USER MANAGEMENT VIEW (INVITE FIELD USERS & ADMINS, ASSIGN PROJECTS)
 * ============================================================================ */
interface TeamMemberRow {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  role: string;
  status: string;
  assignedProjects: Array<{ projectId: string; projectName: string }>;
}

export const UsersView: React.FC<{ projects: ProjectItem[] }> = ({ projects }) => {
  const [members, setMembers] = useState<TeamMemberRow[]>([]);
  const [showInvite, setShowInvite] = useState(false);
  const [inviteForm, setInviteForm] = useState({
    name: '',
    email: '',
    phone: '',
    role: 'FIELD_USER',
    projectIds: [] as string[],
  });
  const [msg, setMsg] = useState<string | null>(null);

  const loadMembers = async () => {
    const data = await apiFetch<TeamMemberRow[]>('/api/users');
    setMembers(data);
  };

  useEffect(() => {
    void loadMembers();
  }, []);

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiFetch('/api/users', {
      method: 'POST',
      body: JSON.stringify(inviteForm),
    });
    setShowInvite(false);
    setInviteForm({ name: '', email: '', phone: '', role: 'FIELD_USER', projectIds: [] });
    setMsg('Team member invited and assigned.');
    await loadMembers();
  };

  const toggleStatus = async (m: TeamMemberRow) => {
    const nextStatus = m.status === 'active' || m.status === 'invited' ? 'inactive' : 'active';
    await apiFetch(`/api/users/${m.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status: nextStatus }),
    });
    await loadMembers();
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Team &amp; Field Collectors</h1>
          <p className="text-sm text-slate-500">
            Invite Field Users and NGO Admins, assign project scopes, and manage access
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowInvite(true)}
          className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-4 py-2 text-xs font-medium text-white hover:bg-teal-800"
        >
          <UserPlus className="h-4 w-4" />
          Invite Member
        </button>
      </div>

      {msg && (
        <div className="flex items-center justify-between rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-900">
          <span>{msg}</span>
          <button type="button" onClick={() => setMsg(null)}>
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600">
            <tr>
              <th className="px-4 py-3">Member</th>
              <th className="px-4 py-3">Role</th>
              <th className="px-4 py-3">Assigned Projects</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3 text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {members.map((m) => (
              <tr key={m.id} className="hover:bg-slate-50/70">
                <td className="px-4 py-3">
                  <div className="font-semibold text-slate-900">{m.name}</div>
                  <div className="text-[11px] text-slate-500">
                    {m.email} {m.phone ? `· ${m.phone}` : ''}
                  </div>
                </td>
                <td className="px-4 py-3 font-mono text-slate-700">{m.role}</td>
                <td className="px-4 py-3 text-slate-600">
                  {m.role === 'NGO_ADMIN'
                    ? 'All Organization Projects'
                    : m.assignedProjects.length > 0
                      ? m.assignedProjects.map((p) => p.projectName).join(', ')
                      : 'None assigned'}
                </td>
                <td className="px-4 py-3 capitalize font-medium">
                  <span
                    className={
                      m.status === 'active'
                        ? 'text-emerald-700'
                        : m.status === 'invited'
                          ? 'text-amber-700'
                          : 'text-slate-500'
                    }
                  >
                    {m.status}
                  </span>
                </td>
                <td className="px-4 py-3 text-right">
                  <button
                    type="button"
                    onClick={() => void toggleStatus(m)}
                    className="font-medium text-teal-800 hover:underline"
                  >
                    {m.status === 'inactive' ? 'Activate' : 'Deactivate'}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {showInvite && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-semibold text-slate-900">Invite Team Member</h3>
              <button type="button" onClick={() => setShowInvite(false)}>
                <X className="h-4 w-4 text-slate-400" />
              </button>
            </div>
            <form onSubmit={handleInvite} className="mt-4 space-y-3.5 text-sm">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Full Name *</label>
                <input
                  required
                  value={inviteForm.name}
                  onChange={(e) => setInviteForm({ ...inviteForm, name: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Google Email *</label>
                <input
                  type="email"
                  required
                  value={inviteForm.email}
                  onChange={(e) => setInviteForm({ ...inviteForm, email: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Phone</label>
                  <input
                    value={inviteForm.phone}
                    onChange={(e) => setInviteForm({ ...inviteForm, phone: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Role</label>
                  <select
                    value={inviteForm.role}
                    onChange={(e) => setInviteForm({ ...inviteForm, role: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  >
                    <option value="FIELD_USER">Field User (PWA)</option>
                    <option value="NGO_ADMIN">NGO Admin</option>
                  </select>
                </div>
              </div>

              {inviteForm.role === 'FIELD_USER' && (
                <div>
                  <div className="text-xs font-medium text-slate-700 mb-1.5">Assign Projects</div>
                  <div className="space-y-1.5 rounded-lg border border-slate-200 p-2.5 max-h-32 overflow-y-auto">
                    {projects.map((p) => (
                      <label key={p.id} className="flex items-center gap-2 text-xs text-slate-700">
                        <input
                          type="checkbox"
                          checked={inviteForm.projectIds.includes(p.id)}
                          onChange={(e) => {
                            const next = e.target.checked
                              ? [...inviteForm.projectIds, p.id]
                              : inviteForm.projectIds.filter((id) => id !== p.id);
                            setInviteForm({ ...inviteForm, projectIds: next });
                          }}
                          className="h-4 w-4 rounded border-slate-300 text-teal-700"
                        />
                        {p.name}
                      </label>
                    ))}
                  </div>
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowInvite(false)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-medium text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-medium text-white hover:bg-teal-800"
                >
                  Send Invite
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
