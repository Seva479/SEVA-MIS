import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  CloudUpload,
  Download,
  FileSpreadsheet,
  FileText,
  Printer,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { MEL_THEMES, type ComparisonRow, type MelDashboardData } from './types';

export interface ImpactReportRunRow {
  id: string;
  reportType: string;
  title: string;
  reportingPeriod: string;
  approvalStatus: string;
  driveFileId: string | null;
  customizationJson: Record<string, unknown>;
  computedDataJson: Record<string, unknown>;
  aiNarrativeJson: Record<string, unknown> | null;
  createdAt: string;
}

export interface DataQualityAuditData {
  score: number;
  grade: string;
  checkedAt: string;
  totals: {
    assessments: number;
    indicators: number;
    observations: number;
    beneficiaries: number;
    evidence: number;
    fieldSubmissions: number;
  };
  issues: Array<{
    id: string;
    severity: 'high' | 'medium' | 'low';
    category: string;
    title: string;
    detail: string;
    affectedCount: number;
  }>;
}

const REPORT_TYPES = [
  { id: 'project', label: 'Project-Wise Impact Assessment Report' },
  { id: 'csr_donor', label: 'CSR / Donor Impact Report' },
  { id: 'org_annual', label: 'Organization Annual Impact Report' },
  { id: 'village', label: 'Village-Wise Impact Report' },
  { id: 'beneficiary', label: 'Beneficiary-Wise Impact Report' },
  { id: 'thematic', label: 'Thematic Impact Report' },
] as const;

export const AutomatedReportsTab: React.FC<{
  dashboard: MelDashboardData | null;
  reports: ImpactReportRunRow[];
  onRefresh: () => Promise<void>;
}> = ({ dashboard, reports, onRefresh }) => {
  const [selectedReport, setSelectedReport] = useState<ImpactReportRunRow | null>(reports[0] || null);
  const [generating, setGenerating] = useState(false);
  const [draftingAi, setDraftingAi] = useState(false);
  const [backingUp, setBackingUp] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [config, setConfig] = useState({
    reportType: 'project' as (typeof REPORT_TYPES)[number]['id'],
    title: 'Annual Project Impact Assessment Report',
    reportingPeriod: 'FY 2025-26',
    projectId: dashboard?.filterOptions.projects[0]?.id || 'all',
    donorId: 'all',
    village: 'all',
    theme: MEL_THEMES[0] as string,
    anonymize: false,
    orgName: dashboard?.organization?.name || '',
    orgAddress: dashboard?.organization?.address || '',
    orgWebsite: '',
    donorName: '',
    preparedBy: 'MEL Evaluation Team',
    approvedByName: '',
    includeAnnexures: true,
  });

  const activeReport = selectedReport || reports[0] || null;

  const handleGenerateReport = async (e: React.FormEvent) => {
    e.preventDefault();
    setGenerating(true);
    setErrorMsg(null);
    setNotice(null);
    try {
      const created = await apiFetch<ImpactReportRunRow>('/api/impact/reports/generate', {
        method: 'POST',
        body: JSON.stringify({
          reportType: config.reportType,
          title: config.title,
          reportingPeriod: config.reportingPeriod,
          projectId: config.projectId,
          donorId: config.donorId,
          village: config.village,
          theme: config.reportType === 'thematic' ? config.theme : undefined,
          anonymize: config.anonymize,
          customization: {
            orgName: config.orgName || dashboard?.organization?.name,
            orgAddress: config.orgAddress,
            orgWebsite: config.orgWebsite,
            donorName: config.donorName,
            preparedBy: config.preparedBy,
            approvedByName: config.approvedByName,
            includeAnnexures: config.includeAnnexures,
          },
        }),
      });
      setSelectedReport(created);
      setNotice(`Generated verified report snapshot "${created.title}". Ready for Gemini AI narrative drafting & export.`);
      await onRefresh();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to generate report.');
    } finally {
      setGenerating(false);
    }
  };

  const handleDraftAi = async () => {
    if (!activeReport) return;
    setDraftingAi(true);
    setErrorMsg(null);
    setNotice(null);
    try {
      const res = await apiFetch<{ report: ImpactReportRunRow }>(`/api/impact/reports/${activeReport.id}/ai-draft`, {
        method: 'POST',
      });
      setSelectedReport(res.report);
      setNotice('Gemini AI drafted grounded analytical narrative using anonymized verified records. Review before approving.');
      await onRefresh();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Gemini AI drafting failed.');
    } finally {
      setDraftingAi(false);
    }
  };

  const handleApproval = async (status: 'in_review' | 'approved' | 'published') => {
    if (!activeReport) return;
    setErrorMsg(null);
    try {
      const updated = await apiFetch<ImpactReportRunRow>(`/api/impact/reports/${activeReport.id}/approval`, {
        method: 'PATCH',
        body: JSON.stringify({ approvalStatus: status }),
      });
      setSelectedReport(updated);
      setNotice(`Report status updated to "${status.replace(/_/g, ' ')}".`);
      await onRefresh();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not update approval status.');
    }
  };

  const handleDownload = async (format: 'xlsx' | 'docx') => {
    if (!activeReport) return;
    try {
      const blob = await apiFetch<Blob>(`/api/impact/reports/${activeReport.id}/export?format=${format}`);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${activeReport.title.replace(/[^a-z0-9]+/gi, '_').slice(0, 50)}.${format}`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : `Failed to download ${format.toUpperCase()} export.`);
    }
  };

  const handleBackupToDrive = async () => {
    if (!activeReport) return;
    setBackingUp(true);
    setErrorMsg(null);
    try {
      const res = await apiFetch<{ fileName: string }>(`/api/impact/reports/${activeReport.id}/backup-drive`, {
        method: 'POST',
        body: JSON.stringify({ format: 'docx' }),
      });
      setNotice(`Backed up "${res.fileName}" to your NGO's connected Google Drive Reports folder.`);
      await onRefresh();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Google Drive backup failed.');
    } finally {
      setBackingUp(false);
    }
  };

  const computed = (activeReport?.computedDataJson || {}) as Record<string, unknown>;
  const summary = (computed.summary || {}) as Record<string, unknown>;
  const compRows = (Array.isArray(computed.comparisonRows) ? computed.comparisonRows : []) as ComparisonRow[];
  const ai = (activeReport?.aiNarrativeJson || null) as Record<string, unknown> | null;

  return (
    <div className="space-y-6">
      {notice && (
        <div className="flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-900 no-print">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice(null)}>
            <X className="h-4 w-4" />
          </button>
        </div>
      )}
      {errorMsg && (
        <div className="flex items-center justify-between rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-900 no-print">
          <span>{errorMsg}</span>
          <button type="button" onClick={() => setErrorMsg(null)}>
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: Generator & Customization Form */}
        <div className="lg:col-span-4 space-y-5 no-print">
          <form onSubmit={handleGenerateReport} className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3.5 text-xs">
            <div>
              <h2 className="text-sm font-bold text-slate-900">Generate Automated Impact Report</h2>
              <p className="text-[11px] text-slate-500">
                Select report scope, branding customization, and beneficiary privacy rules
              </p>
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">Report Type *</label>
              <select
                value={config.reportType}
                onChange={(e) => {
                  const nextType = e.target.value as (typeof REPORT_TYPES)[number]['id'];
                  const found = REPORT_TYPES.find((r) => r.id === nextType);
                  setConfig({
                    ...config,
                    reportType: nextType,
                    title: found?.label || config.title,
                  });
                }}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-medium"
              >
                {REPORT_TYPES.map((rt) => (
                  <option key={rt.id} value={rt.id}>
                    {rt.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">Custom Report Title *</label>
              <input
                required
                value={config.title}
                onChange={(e) => setConfig({ ...config, title: e.target.value })}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Reporting Period</label>
                <input
                  value={config.reportingPeriod}
                  onChange={(e) => setConfig({ ...config, reportingPeriod: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Project Scope</label>
                <select
                  value={config.projectId}
                  onChange={(e) => setConfig({ ...config, projectId: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2"
                >
                  <option value="all">All Projects</option>
                  {(dashboard?.filterOptions.projects || []).map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {config.reportType === 'csr_donor' && (
              <div>
                <label className="block font-semibold text-slate-700 mb-1">CSR / Donor Partner</label>
                <select
                  value={config.donorId}
                  onChange={(e) => setConfig({ ...config, donorId: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
                >
                  <option value="all">All Donors</option>
                  {(dashboard?.filterOptions.donors || []).map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {config.reportType === 'village' && (
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Target Village</label>
                <select
                  value={config.village}
                  onChange={(e) => setConfig({ ...config, village: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
                >
                  <option value="all">All Villages</option>
                  {(dashboard?.filterOptions.villages || []).map((v) => (
                    <option key={v} value={v}>
                      {v}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {config.reportType === 'thematic' && (
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Impact Theme</label>
                <select
                  value={config.theme}
                  onChange={(e) => setConfig({ ...config, theme: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
                >
                  {MEL_THEMES.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="border-t border-slate-100 pt-3 space-y-2.5">
              <div className="font-semibold text-slate-800">Branding &amp; Sign-off</div>
              <input
                placeholder="Prepared By (e.g. MEL Lead)"
                value={config.preparedBy}
                onChange={(e) => setConfig({ ...config, preparedBy: e.target.value })}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
              />
              <input
                placeholder="Approved By (Name / Designation)"
                value={config.approvedByName}
                onChange={(e) => setConfig({ ...config, approvedByName: e.target.value })}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
              />
              <input
                placeholder="Organization Website (https://...)"
                value={config.orgWebsite}
                onChange={(e) => setConfig({ ...config, orgWebsite: e.target.value })}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
              />
              <label className="flex items-center gap-2 font-semibold text-slate-800 cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={config.anonymize}
                  onChange={(e) => setConfig({ ...config, anonymize: e.target.checked })}
                  className="h-4 w-4 rounded border-slate-300 text-emerald-700"
                />
                Anonymized Reporting (mask beneficiary names &amp; IDs)
              </label>
            </div>

            <button
              type="submit"
              disabled={generating}
              className="w-full rounded-xl bg-emerald-700 py-2.5 text-xs font-bold text-white hover:bg-emerald-800 disabled:opacity-50"
            >
              {generating ? 'Computing Verified Snapshot...' : 'Generate Verified Impact Report'}
            </button>
          </form>

          {/* Report History */}
          <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-2.5">
            <h3 className="text-xs font-bold uppercase tracking-[0.08em] text-slate-500">
              Generated Reports ({reports.length})
            </h3>
            <div className="space-y-1.5 max-h-72 overflow-y-auto">
              {reports.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => setSelectedReport(r)}
                  className={`w-full rounded-xl border px-3 py-2.5 text-left transition ${
                    activeReport?.id === r.id
                      ? 'border-emerald-600 bg-emerald-50/70'
                      : 'border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <div className="text-xs font-semibold text-slate-900 truncate">{r.title}</div>
                  <div className="mt-0.5 flex items-center justify-between text-[11px] text-slate-500">
                    <span>{r.reportingPeriod}</span>
                    <span className="capitalize font-semibold text-emerald-800">
                      {r.approvalStatus.replace(/_/g, ' ')}
                    </span>
                  </div>
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Right: Printable Board-Ready Report Preview + AI Drafting + Exports */}
        <div className="lg:col-span-8 space-y-4">
          {!activeReport ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
              Configure a report on the left and click <strong>Generate Verified Impact Report</strong> to compile actual PostgreSQL MIS data, run Gemini AI narrative analysis, and export to PDF, Excel, or Word.
            </div>
          ) : (
            <>
              {/* Action Toolbar */}
              <div className="rounded-2xl border border-slate-200 bg-white p-4 flex flex-wrap items-center justify-between gap-2.5 no-print">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={draftingAi}
                    onClick={() => void handleDraftAi()}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-800 disabled:opacity-50"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    {draftingAi ? 'Drafting via Gemini...' : ai ? 'Regenerate AI Narrative' : 'Draft AI Narrative (Gemini)'}
                  </button>
                  {activeReport.approvalStatus !== 'approved' && activeReport.approvalStatus !== 'published' && (
                    <button
                      type="button"
                      onClick={() => void handleApproval('approved')}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-700 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-900 hover:bg-emerald-100"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Approve Report
                    </button>
                  )}
                  {activeReport.approvalStatus === 'approved' && (
                    <button
                      type="button"
                      onClick={() => void handleApproval('published')}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-800"
                    >
                      <ShieldCheck className="h-3.5 w-3.5" />
                      Mark Published
                    </button>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <Printer className="h-3.5 w-3.5" />
                    PDF / Print
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDownload('xlsx')}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-700" />
                    Excel (.xlsx)
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDownload('docx')}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <FileText className="h-3.5 w-3.5 text-sky-700" />
                    Word (.docx)
                  </button>
                  <button
                    type="button"
                    disabled={backingUp}
                    onClick={() => void handleBackupToDrive()}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-cyan-700 bg-cyan-50 px-3 py-2 text-xs font-semibold text-cyan-900 hover:bg-cyan-100 disabled:opacity-50"
                  >
                    <CloudUpload className="h-3.5 w-3.5" />
                    {backingUp ? 'Uploading...' : 'Drive Backup'}
                  </button>
                </div>
              </div>

              {/* Printable Report Document Sheet */}
              <article className="rounded-2xl border border-slate-200 bg-white p-6 sm:p-8 space-y-6">
                <header className="border-b border-slate-200 pb-5 flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <div className="text-xs font-bold uppercase tracking-[0.12em] text-emerald-700">
                      {String((computed.organization as Record<string, unknown> | undefined)?.name || 'SEVA MIS')} ·{' '}
                      {activeReport.reportType.replace(/_/g, ' ').toUpperCase()}
                    </div>
                    <h2 className="mt-1.5 text-xl font-bold text-slate-900">{activeReport.title}</h2>
                    <div className="mt-1 text-xs text-slate-500">
                      Period: {activeReport.reportingPeriod} · Status:{' '}
                      <strong className="uppercase text-slate-800">{activeReport.approvalStatus.replace(/_/g, ' ')}</strong>
                      {computed.anonymized ? ' · Anonymized Participant Mode' : ''}
                    </div>
                  </div>
                  <div className="text-right text-[11px] text-slate-500">
                    <div>Prepared by: {String(activeReport.customizationJson?.preparedBy || 'MEL Team')}</div>
                    <div>Generated: {new Date(activeReport.createdAt).toLocaleDateString('en-IN')}</div>
                  </div>
                </header>

                {/* Part 1: Verified Quantitative Data */}
                <section className="space-y-3">
                  <div className="text-xs font-bold uppercase tracking-[0.1em] text-slate-500">
                    Part A · Verified PostgreSQL MIS Data (Auditable Figures)
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div className="rounded-xl border border-slate-200 bg-[#FAFBF9] p-3">
                      <div className="text-[11px] text-slate-500">Beneficiaries Reached</div>
                      <div className="mt-1 text-lg font-bold text-slate-900 tabular-nums">
                        {Number(summary.actualBeneficiaries || 0).toLocaleString('en-IN')}
                      </div>
                    </div>
                    <div className="rounded-xl border border-slate-200 bg-[#FAFBF9] p-3">
                      <div className="text-[11px] text-slate-500">Coverage vs Target</div>
                      <div className="mt-1 text-lg font-bold text-emerald-700 tabular-nums">
                        {summary.beneficiaryCoveragePct !== null && summary.beneficiaryCoveragePct !== undefined
                          ? `${summary.beneficiaryCoveragePct}%`
                          : '—'}
                      </div>
                    </div>
                    <div className="rounded-xl border border-slate-200 bg-[#FAFBF9] p-3">
                      <div className="text-[11px] text-slate-500">Avg Target Achievement</div>
                      <div className="mt-1 text-lg font-bold text-slate-900 tabular-nums">
                        {summary.avgTargetAchievementPct !== null && summary.avgTargetAchievementPct !== undefined
                          ? `${summary.avgTargetAchievementPct}%`
                          : '—'}
                      </div>
                    </div>
                    <div className="rounded-xl border border-slate-200 bg-[#FAFBF9] p-3">
                      <div className="text-[11px] text-slate-500">OECD-DAC / Data Quality</div>
                      <div className="mt-1 text-lg font-bold text-slate-900 tabular-nums">
                        {summary.oecdAverageScore ? `${summary.oecdAverageScore}/5` : '—'} · {String(summary.dataQualityScore ?? '—')}/100
                      </div>
                    </div>
                  </div>

                  {/* B/M/E Comparison Table */}
                  <div className="overflow-x-auto rounded-xl border border-slate-200">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                        <tr>
                          <th className="px-3 py-2 font-semibold">Indicator</th>
                          <th className="px-3 py-2 font-semibold text-right">Baseline</th>
                          <th className="px-3 py-2 font-semibold text-right">Midline</th>
                          <th className="px-3 py-2 font-semibold text-right">Endline</th>
                          <th className="px-3 py-2 font-semibold text-right">Change</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {compRows.map((r) => (
                          <tr key={r.indicatorId}>
                            <td className="px-3 py-2 font-medium text-slate-900">
                              {r.name} <span className="text-slate-400">({r.unit})</span>
                            </td>
                            <td className="px-3 py-2 text-right tabular-nums">{r.baseline ?? '—'}</td>
                            <td className="px-3 py-2 text-right tabular-nums">{r.midline ?? '—'}</td>
                            <td className="px-3 py-2 text-right tabular-nums font-semibold">{r.endline ?? '—'}</td>
                            <td className="px-3 py-2 text-right tabular-nums font-bold text-emerald-700">
                              {r.changeLabel}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>

                {/* Part 2: AI-Assisted Analytical Narrative (Clearly separated & review-gated) */}
                {ai && (
                  <section className="space-y-4 border-t border-slate-200 pt-5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="text-xs font-bold uppercase tracking-[0.1em] text-indigo-700">
                        Part B · AI-Assisted Analytical Interpretation (Gemini Grounded Draft)
                      </div>
                      <span className="text-[11px] font-semibold text-slate-600">
                        Review Status: {activeReport.approvalStatus.replace(/_/g, ' ').toUpperCase()}
                      </span>
                    </div>

                    <div className="space-y-2">
                      <h3 className="text-sm font-bold text-slate-900">Executive Summary</h3>
                      <p className="text-xs text-slate-700 leading-relaxed whitespace-pre-line">
                        {String(ai.executiveSummary || '')}
                      </p>
                    </div>

                    {Array.isArray(ai.keyAchievements) && ai.keyAchievements.length > 0 && (
                      <div className="space-y-1.5">
                        <h4 className="text-xs font-bold text-slate-900">Verified Key Achievements</h4>
                        <ul className="list-disc pl-5 space-y-1 text-xs text-slate-700">
                          {ai.keyAchievements.map((item, i) => (
                            <li key={i}>{String(item)}</li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {Boolean(ai.trendsAndPatterns) && (
                      <div className="space-y-1.5">
                        <h4 className="text-xs font-bold text-slate-900">Trends &amp; Patterns</h4>
                        <p className="text-xs text-slate-700 leading-relaxed">{String(ai.trendsAndPatterns)}</p>
                      </div>
                    )}

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      {Array.isArray(ai.gapsAndChallenges) && ai.gapsAndChallenges.length > 0 && (
                        <div className="rounded-xl border border-amber-200 bg-amber-50/40 p-3.5 space-y-1.5">
                          <h4 className="text-xs font-bold text-amber-900">Gaps &amp; Challenges</h4>
                          <ul className="list-disc pl-4 space-y-1 text-xs text-slate-700">
                            {ai.gapsAndChallenges.map((g, i) => (
                              <li key={i}>{String(g)}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                      {Array.isArray(ai.recommendations) && ai.recommendations.length > 0 && (
                        <div className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-3.5 space-y-1.5">
                          <h4 className="text-xs font-bold text-emerald-900">Actionable Recommendations</h4>
                          <ul className="list-disc pl-4 space-y-1 text-xs text-slate-700">
                            {ai.recommendations.map((rec, i) => (
                              <li key={i}>{String(rec)}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </div>

                    {Boolean(ai.attributionDisclaimer) && (
                      <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-[11px] text-slate-600">
                        <strong className="text-slate-800">Methodological &amp; Attribution Note: </strong>
                        {String(ai.attributionDisclaimer)}
                      </div>
                    )}
                  </section>
                )}
              </article>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

/* ============================================================================
 * DATA QUALITY AUDIT TAB
 * ============================================================================ */
export const DataQualityTab: React.FC<{
  audit: DataQualityAuditData | null;
  onRefresh: () => Promise<void>;
}> = ({ audit, onRefresh }) => {
  if (!audit) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
        Loading data quality audit...
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="rounded-2xl border border-slate-200 bg-white p-6 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <div className="flex h-16 w-16 items-center justify-center rounded-2xl border border-emerald-200 bg-emerald-50 text-2xl font-bold text-emerald-800 tabular-nums">
            {audit.score}
          </div>
          <div>
            <div className="text-xs font-semibold uppercase tracking-[0.1em] text-slate-500">
              Data Quality &amp; Safeguarding Audit Score
            </div>
            <h2 className="text-lg font-bold text-slate-900">{audit.grade}</h2>
            <p className="text-xs text-slate-500">
              Checked {audit.totals.assessments} assessments · {audit.totals.indicators} indicators ·{' '}
              {audit.totals.observations} observations · {audit.totals.beneficiaries} beneficiaries ·{' '}
              {audit.totals.evidence} evidence records
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void onRefresh()}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          <Download className="h-3.5 w-3.5 rotate-180" />
          Re-Run Audit
        </button>
      </div>

      {audit.issues.length === 0 ? (
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-6 text-center space-y-2">
          <CheckCircle2 className="h-8 w-8 text-emerald-700 mx-auto" />
          <div className="text-sm font-bold text-emerald-950">All Data Quality &amp; Safeguarding Checks Passed</div>
          <p className="text-xs text-emerald-800">
            Zero duplicate beneficiary IDs, invalid date ranges, out-of-range percentages, or unconsented shareable evidence detected.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {audit.issues.map((issue) => (
            <div
              key={issue.id}
              className="rounded-2xl border border-slate-200 bg-white p-4 flex items-start justify-between gap-4"
            >
              <div className="flex items-start gap-3">
                <AlertTriangle
                  className={`h-5 w-5 shrink-0 mt-0.5 ${
                    issue.severity === 'high'
                      ? 'text-red-600'
                      : issue.severity === 'medium'
                        ? 'text-amber-600'
                        : 'text-slate-500'
                  }`}
                />
                <div>
                  <div className="text-xs font-semibold uppercase tracking-[0.06em] text-slate-500">
                    {issue.category} · {issue.severity} priority
                  </div>
                  <div className="text-sm font-bold text-slate-900 mt-0.5">{issue.title}</div>
                  <p className="text-xs text-slate-600 mt-1">{issue.detail}</p>
                </div>
              </div>
              <div className="text-right text-xs font-bold text-slate-800 tabular-nums shrink-0">
                {issue.affectedCount} record(s)
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
