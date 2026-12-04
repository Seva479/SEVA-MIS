import React, { useState } from 'react';
import { CheckCircle2, Plus, Trash2, X } from 'lucide-react';
import { apiFetch } from '../../lib/api';
import {
  ASSESSMENT_TYPES,
  formatInr,
  MEL_THEMES,
  type ComparisonRow,
  type MelDashboardData,
} from './types';

interface DonorRow {
  id: string;
  name: string;
  donorType: string;
  contactPerson: string | null;
  contactEmail: string | null;
  grantAmountInr: number;
  utilizedAmountInr: number;
  focusThemes: string[];
}

interface ObservationRow {
  id: string;
  indicatorId: string;
  phase: string;
  observationDate: string;
  value: number;
  village: string | null;
  district: string | null;
  sampleSize: number;
  verified: boolean;
  sourceNotes: string | null;
}

export const AssessmentsDonorsTab: React.FC<{
  data: MelDashboardData | null;
  donors: DonorRow[];
  projects: Array<{ id: string; name: string }>;
  onRefresh: () => Promise<void>;
}> = ({ data, donors, projects, onRefresh }) => {
  const [showAssessForm, setShowAssessForm] = useState(false);
  const [showDonorForm, setShowDonorForm] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const [donorForm, setDonorForm] = useState({
    name: '',
    donorType: 'CSR Partner',
    contactPerson: '',
    contactEmail: '',
    grantAmountInr: '',
    utilizedAmountInr: '',
    focusTheme: MEL_THEMES[0] as string,
  });

  const [assessForm, setAssessForm] = useState({
    title: '',
    projectId: projects[0]?.id || '',
    donorId: '',
    donorName: '',
    projectLocation: '',
    district: '',
    blockTaluka: '',
    village: '',
    assessmentType: ASSESSMENT_TYPES[0] as string,
    financialYear: 'FY 2025-26',
    assessmentPeriod: '',
    startDate: new Date().toISOString().slice(0, 10),
    endDate: '',
    objectives: '',
    targetBeneficiaries: '500',
    actualBeneficiaries: '0',
    status: 'in_progress',
    assessmentTeam: '',
    remarks: '',
  });

  const handleCreateDonor = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiFetch('/api/impact/donors', {
      method: 'POST',
      body: JSON.stringify({
        name: donorForm.name,
        donorType: donorForm.donorType,
        contactPerson: donorForm.contactPerson,
        contactEmail: donorForm.contactEmail,
        grantAmountInr: Number(donorForm.grantAmountInr || 0),
        utilizedAmountInr: Number(donorForm.utilizedAmountInr || 0),
        focusThemes: [donorForm.focusTheme],
      }),
    });
    setShowDonorForm(false);
    setDonorForm({
      name: '',
      donorType: 'CSR Partner',
      contactPerson: '',
      contactEmail: '',
      grantAmountInr: '',
      utilizedAmountInr: '',
      focusTheme: MEL_THEMES[0],
    });
    setNotice('CSR / Donor partner registered.');
    await onRefresh();
  };

  const handleCreateAssessment = async (e: React.FormEvent) => {
    e.preventDefault();
    const chosenDonor = donors.find((d) => d.id === assessForm.donorId);
    await apiFetch('/api/impact/assessments', {
      method: 'POST',
      body: JSON.stringify({
        ...assessForm,
        projectId: assessForm.projectId || projects[0]?.id,
        donorId: assessForm.donorId || null,
        donorName: chosenDonor?.name || assessForm.donorName,
        targetBeneficiaries: Number(assessForm.targetBeneficiaries || 0),
        actualBeneficiaries: Number(assessForm.actualBeneficiaries || 0),
      }),
    });
    setShowAssessForm(false);
    setAssessForm((prev) => ({ ...prev, title: '', objectives: '', remarks: '' }));
    setNotice('Impact Assessment created and saved to PostgreSQL.');
    await onRefresh();
  };

  const handleStatusChange = async (id: string, status: string) => {
    await apiFetch(`/api/impact/assessments/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
    await onRefresh();
  };

  const handleDeleteAssessment = async (id: string) => {
    await apiFetch(`/api/impact/assessments/${id}`, { method: 'DELETE' });
    setNotice('Assessment deleted.');
    await onRefresh();
  };

  return (
    <div className="space-y-6">
      {notice && (
        <div className="flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-900">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice(null)}>
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Assessments Section */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-900">Impact Assessments</h2>
            <p className="text-xs text-slate-500">
              Manage Baseline, Midline, Endline, Outcome, Social Impact, Thematic, and External Evaluations
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowAssessForm((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-800"
          >
            <Plus className="h-3.5 w-3.5" />
            New Assessment
          </button>
        </div>

        {showAssessForm && (
          <form onSubmit={handleCreateAssessment} className="rounded-xl border border-slate-200 bg-[#FAFBF9] p-4 space-y-3 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <label className="block font-semibold text-slate-700 mb-1">Assessment Title *</label>
                <input
                  required
                  value={assessForm.title}
                  onChange={(e) => setAssessForm({ ...assessForm, title: e.target.value })}
                  placeholder="e.g., Mulshi Watershed Endline Impact Study 2026"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Assessment Type *</label>
                <select
                  value={assessForm.assessmentType}
                  onChange={(e) => setAssessForm({ ...assessForm, assessmentType: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
                >
                  {ASSESSMENT_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Project *</label>
                <select
                  required
                  value={assessForm.projectId || projects[0]?.id || ''}
                  onChange={(e) => setAssessForm({ ...assessForm, projectId: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
                >
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Donor / CSR Partner</label>
                <select
                  value={assessForm.donorId}
                  onChange={(e) => setAssessForm({ ...assessForm, donorId: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
                >
                  <option value="">Select Donor (optional)</option>
                  {donors.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Financial Year</label>
                <input
                  value={assessForm.financialYear}
                  onChange={(e) => setAssessForm({ ...assessForm, financialYear: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">District</label>
                <input
                  value={assessForm.district}
                  onChange={(e) => setAssessForm({ ...assessForm, district: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Block / Taluka</label>
                <input
                  value={assessForm.blockTaluka}
                  onChange={(e) => setAssessForm({ ...assessForm, blockTaluka: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Village</label>
                <input
                  value={assessForm.village}
                  onChange={(e) => setAssessForm({ ...assessForm, village: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Start Date *</label>
                <input
                  type="date"
                  required
                  value={assessForm.startDate}
                  onChange={(e) => setAssessForm({ ...assessForm, startDate: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">End Date</label>
                <input
                  type="date"
                  value={assessForm.endDate}
                  onChange={(e) => setAssessForm({ ...assessForm, endDate: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Assessment Period</label>
                <input
                  value={assessForm.assessmentPeriod}
                  onChange={(e) => setAssessForm({ ...assessForm, assessmentPeriod: e.target.value })}
                  placeholder="e.g., Jan 2026 - Mar 2026"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Target Beneficiaries</label>
                <input
                  type="number"
                  min={0}
                  value={assessForm.targetBeneficiaries}
                  onChange={(e) => setAssessForm({ ...assessForm, targetBeneficiaries: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 tabular-nums"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Actual Beneficiaries Reached</label>
                <input
                  type="number"
                  min={0}
                  value={assessForm.actualBeneficiaries}
                  onChange={(e) => setAssessForm({ ...assessForm, actualBeneficiaries: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 tabular-nums"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Assessment Team</label>
                <input
                  value={assessForm.assessmentTeam}
                  onChange={(e) => setAssessForm({ ...assessForm, assessmentTeam: e.target.value })}
                  placeholder="Lead evaluator, field team"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
                />
              </div>
              <div className="sm:col-span-3">
                <label className="block font-semibold text-slate-700 mb-1">Objectives &amp; Remarks</label>
                <textarea
                  rows={2}
                  value={assessForm.objectives}
                  onChange={(e) => setAssessForm({ ...assessForm, objectives: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowAssessForm(false)}
                className="rounded-lg border border-slate-300 px-3 py-1.5 font-medium text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-lg bg-emerald-700 px-4 py-1.5 font-semibold text-white hover:bg-emerald-800"
              >
                Save Assessment
              </button>
            </div>
          </form>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
              <tr>
                <th className="px-3 py-2.5 font-semibold">Assessment &amp; Project</th>
                <th className="px-3 py-2.5 font-semibold">Type &amp; Period</th>
                <th className="px-3 py-2.5 font-semibold">Location</th>
                <th className="px-3 py-2.5 font-semibold text-right">Beneficiary Coverage</th>
                <th className="px-3 py-2.5 font-semibold">Status</th>
                <th className="px-3 py-2.5 text-right font-semibold">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {(data?.assessments || []).map((a) => (
                <tr key={a.id} className="hover:bg-slate-50/70">
                  <td className="px-3 py-3">
                    <div className="font-semibold text-slate-900">{a.title}</div>
                    <div className="text-[11px] text-slate-500">
                      {a.projectName} {a.donorResolvedName ? `· ${a.donorResolvedName}` : ''}
                    </div>
                  </td>
                  <td className="px-3 py-3">
                    <div className="font-medium text-slate-800">{a.assessmentType}</div>
                    <div className="text-[11px] text-slate-500">
                      {a.financialYear} · {a.startDate}
                    </div>
                  </td>
                  <td className="px-3 py-3 text-slate-600">
                    {[a.village, a.blockTaluka, a.district].filter(Boolean).join(', ') || '—'}
                  </td>
                  <td className="px-3 py-3 text-right tabular-nums">
                    <div className="font-semibold text-slate-900">
                      {a.actualBeneficiaries.toLocaleString('en-IN')} / {a.targetBeneficiaries.toLocaleString('en-IN')}
                    </div>
                    <div className="text-[11px] text-emerald-700 font-medium">
                      {a.coveragePct !== null ? `${a.coveragePct}% coverage` : 'No target'}
                    </div>
                  </td>
                  <td className="px-3 py-3">
                    <select
                      value={a.status}
                      onChange={(e) => void handleStatusChange(a.id, e.target.value)}
                      className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700"
                    >
                      <option value="planned">Planned</option>
                      <option value="in_progress">In Progress</option>
                      <option value="completed">Completed</option>
                      <option value="verified">Verified</option>
                    </select>
                  </td>
                  <td className="px-3 py-3 text-right">
                    <button
                      type="button"
                      onClick={() => void handleDeleteAssessment(a.id)}
                      className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                      aria-label="Delete assessment"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* CSR & Donors Registry */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-900">CSR Partners &amp; Donors</h2>
            <p className="text-xs text-slate-500">Track grant commitments, utilization, and donor-scoped impact reports</p>
          </div>
          <button
            type="button"
            onClick={() => setShowDonorForm((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-700 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-900 hover:bg-emerald-100"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Donor / CSR
          </button>
        </div>

        {showDonorForm && (
          <form onSubmit={handleCreateDonor} className="rounded-xl border border-slate-200 bg-[#FAFBF9] p-4 grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <input
              required
              placeholder="Donor / CSR Partner Name *"
              value={donorForm.name}
              onChange={(e) => setDonorForm({ ...donorForm, name: e.target.value })}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2"
            />
            <select
              value={donorForm.donorType}
              onChange={(e) => setDonorForm({ ...donorForm, donorType: e.target.value })}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2"
            >
              <option>CSR Partner</option>
              <option>Foundation</option>
              <option>Government</option>
              <option>Bilateral</option>
            </select>
            <input
              placeholder="Contact Person"
              value={donorForm.contactPerson}
              onChange={(e) => setDonorForm({ ...donorForm, contactPerson: e.target.value })}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2"
            />
            <input
              type="number"
              min={0}
              placeholder="Committed Grant (INR)"
              value={donorForm.grantAmountInr}
              onChange={(e) => setDonorForm({ ...donorForm, grantAmountInr: e.target.value })}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 tabular-nums"
            />
            <input
              type="number"
              min={0}
              placeholder="Utilized Amount (INR)"
              value={donorForm.utilizedAmountInr}
              onChange={(e) => setDonorForm({ ...donorForm, utilizedAmountInr: e.target.value })}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 tabular-nums"
            />
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowDonorForm(false)}
                className="rounded-lg border border-slate-300 px-3 py-2 font-medium text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-lg bg-emerald-700 px-4 py-2 font-semibold text-white hover:bg-emerald-800"
              >
                Save Donor
              </button>
            </div>
          </form>
        )}

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
          {donors.map((d) => {
            const pct = d.grantAmountInr > 0 ? Math.round((d.utilizedAmountInr / d.grantAmountInr) * 100) : 0;
            return (
              <div key={d.id} className="rounded-xl border border-slate-200 bg-[#FAFBF9] p-4 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-sm font-bold text-slate-900">{d.name}</div>
                    <div className="text-[11px] text-slate-500">
                      {d.donorType} {d.contactPerson ? `· ${d.contactPerson}` : ''}
                    </div>
                  </div>
                </div>
                <div className="flex items-center justify-between text-xs pt-1 tabular-nums">
                  <span className="text-slate-600">Utilized: {formatInr(d.utilizedAmountInr)}</span>
                  <span className="font-bold text-emerald-700">{pct}% of {formatInr(d.grantAmountInr)}</span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-slate-200 overflow-hidden">
                  <div className="h-full bg-emerald-700" style={{ width: `${Math.min(100, pct)}%` }} />
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};

/* ============================================================================
 * INDICATORS & BASELINE / MIDLINE / ENDLINE COMPARISON ENGINE TAB
 * ============================================================================ */
export const IndicatorsComparisonTab: React.FC<{
  comparisonRows: ComparisonRow[];
  observations: ObservationRow[];
  projects: Array<{ id: string; name: string }>;
  assessments: Array<{ id: string; title: string }>;
  onRefresh: () => Promise<void>;
}> = ({ comparisonRows, observations, projects, assessments, onRefresh }) => {
  const [showIndForm, setShowIndForm] = useState(false);
  const [showObsForm, setShowObsForm] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [customTheme, setCustomTheme] = useState('');

  const [indForm, setIndForm] = useState({
    indicatorCode: '',
    name: '',
    projectId: projects[0]?.id || '',
    sector: 'Rural Development',
    theme: MEL_THEMES[0] as string,
    resultLevel: 'outcome',
    unit: 'Count',
    isPercentageUnit: false,
    baselineValue: '',
    targetValue: '',
    dataSource: '',
    collectionMethod: 'Structured Survey',
    frequency: 'Quarterly',
    verificationMethod: '',
  });

  const [obsForm, setObsForm] = useState({
    indicatorId: comparisonRows[0]?.indicatorId || '',
    assessmentId: assessments[0]?.id || '',
    phase: 'endline',
    observationDate: new Date().toISOString().slice(0, 10),
    value: '',
    district: '',
    village: '',
    sampleSize: '100',
    sourceNotes: '',
    verified: true,
  });

  const handleCreateIndicator = async (e: React.FormEvent) => {
    e.preventDefault();
    const themeToUse = customTheme.trim() || indForm.theme;
    await apiFetch('/api/impact/indicators', {
      method: 'POST',
      body: JSON.stringify({
        ...indForm,
        theme: themeToUse,
        projectId: indForm.projectId || null,
        isPercentageUnit: indForm.isPercentageUnit || indForm.unit.trim() === '%',
      }),
    });
    setShowIndForm(false);
    setCustomTheme('');
    setIndForm((p) => ({ ...p, indicatorCode: '', name: '', baselineValue: '', targetValue: '' }));
    setNotice('Indicator added to MEL Indicator Library.');
    await onRefresh();
  };

  const handleRecordObservation = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiFetch('/api/impact/observations', {
      method: 'POST',
      body: JSON.stringify({
        ...obsForm,
        indicatorId: obsForm.indicatorId || comparisonRows[0]?.indicatorId,
        assessmentId: obsForm.assessmentId || null,
        value: Number(obsForm.value),
        sampleSize: Number(obsForm.sampleSize || 0),
      }),
    });
    setShowObsForm(false);
    setObsForm((p) => ({ ...p, value: '', sourceNotes: '' }));
    setNotice('Phase observation logged and B/M/E comparison recalculated.');
    await onRefresh();
  };

  const handleVerifyObs = async (obsId: string) => {
    await apiFetch(`/api/impact/observations/${obsId}/verify`, { method: 'PATCH' });
    setNotice('Observation verified.');
    await onRefresh();
  };

  const handleDeleteIndicator = async (id: string) => {
    await apiFetch(`/api/impact/indicators/${id}`, { method: 'DELETE' });
    setNotice('Indicator removed.');
    await onRefresh();
  };

  const indNameById = new Map(comparisonRows.map((r) => [r.indicatorId, `${r.indicatorCode} · ${r.name}`]));

  return (
    <div className="space-y-6">
      {notice && (
        <div className="flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-900">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice(null)}>
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Baseline / Midline / Endline Comparison Engine Table */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              Baseline, Midline &amp; Endline Comparison Engine
            </h2>
            <p className="text-xs text-slate-500">
              Automatically distinguishes percentage-point (pp) shifts from percentage (%) growth and handles zero/missing baselines safely
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setShowObsForm((v) => !v);
                setShowIndForm(false);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-700 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-900 hover:bg-emerald-100"
            >
              <Plus className="h-3.5 w-3.5" />
              Log Observation (B/M/E)
            </button>
            <button
              type="button"
              onClick={() => {
                setShowIndForm((v) => !v);
                setShowObsForm(false);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-800"
            >
              <Plus className="h-3.5 w-3.5" />
              New Indicator
            </button>
          </div>
        </div>

        {showIndForm && (
          <form onSubmit={handleCreateIndicator} className="rounded-xl border border-slate-200 bg-[#FAFBF9] p-4 space-y-3 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Indicator Code *</label>
                <input
                  required
                  placeholder="e.g., IND-AG-08"
                  value={indForm.indicatorCode}
                  onChange={(e) => setIndForm({ ...indForm, indicatorCode: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-semibold text-slate-700 mb-1">Indicator Name *</label>
                <input
                  required
                  placeholder="e.g., Households adopting drip irrigation"
                  value={indForm.name}
                  onChange={(e) => setIndForm({ ...indForm, name: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Project</label>
                <select
                  value={indForm.projectId}
                  onChange={(e) => setIndForm({ ...indForm, projectId: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
                >
                  <option value="">Organization-wide</option>
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Theme (14 Standard or Custom)</label>
                <select
                  value={indForm.theme}
                  onChange={(e) => setIndForm({ ...indForm, theme: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
                >
                  {MEL_THEMES.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Custom Theme (Optional Override)</label>
                <input
                  placeholder="Enter custom NGO theme"
                  value={customTheme}
                  onChange={(e) => setCustomTheme(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Result Level</label>
                <select
                  value={indForm.resultLevel}
                  onChange={(e) => setIndForm({ ...indForm, resultLevel: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
                >
                  <option value="output">Output</option>
                  <option value="outcome">Outcome</option>
                  <option value="impact">Longer-Term Impact</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Unit of Measurement</label>
                <input
                  value={indForm.unit}
                  onChange={(e) => setIndForm({ ...indForm, unit: e.target.value })}
                  placeholder="INR, Acres, %, Households"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
                />
              </div>
              <div className="flex items-end pb-2">
                <label className="inline-flex items-center gap-2 font-medium text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={indForm.isPercentageUnit || indForm.unit.trim() === '%'}
                    onChange={(e) => setIndForm({ ...indForm, isPercentageUnit: e.target.checked })}
                    className="h-4 w-4 rounded border-slate-300 text-emerald-700"
                  />
                  Rate / Percentage (report in pp)
                </label>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Baseline Value</label>
                <input
                  type="number"
                  step="any"
                  value={indForm.baselineValue}
                  onChange={(e) => setIndForm({ ...indForm, baselineValue: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 tabular-nums"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Target Value</label>
                <input
                  type="number"
                  step="any"
                  value={indForm.targetValue}
                  onChange={(e) => setIndForm({ ...indForm, targetValue: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 tabular-nums"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Verification Method</label>
                <input
                  placeholder="e.g., GPS audit, PHC register"
                  value={indForm.verificationMethod}
                  onChange={(e) => setIndForm({ ...indForm, verificationMethod: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowIndForm(false)}
                className="rounded-lg border border-slate-300 px-3 py-1.5 font-medium text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-lg bg-emerald-700 px-4 py-1.5 font-semibold text-white hover:bg-emerald-800"
              >
                Create Indicator
              </button>
            </div>
          </form>
        )}

        {showObsForm && (
          <form onSubmit={handleRecordObservation} className="rounded-xl border border-slate-200 bg-[#FAFBF9] p-4 space-y-3 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <label className="block font-semibold text-slate-700 mb-1">Indicator *</label>
                <select
                  required
                  value={obsForm.indicatorId || comparisonRows[0]?.indicatorId || ''}
                  onChange={(e) => setObsForm({ ...obsForm, indicatorId: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
                >
                  {comparisonRows.map((r) => (
                    <option key={r.indicatorId} value={r.indicatorId}>
                      {r.indicatorCode} · {r.name} ({r.unit})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Phase *</label>
                <select
                  value={obsForm.phase}
                  onChange={(e) => setObsForm({ ...obsForm, phase: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
                >
                  <option value="baseline">Baseline</option>
                  <option value="midline">Midline</option>
                  <option value="endline">Endline</option>
                  <option value="monitoring">Periodic Monitoring</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Observed Value *</label>
                <input
                  type="number"
                  step="any"
                  required
                  value={obsForm.value}
                  onChange={(e) => setObsForm({ ...obsForm, value: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 tabular-nums"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Observation Date *</label>
                <input
                  type="date"
                  required
                  value={obsForm.observationDate}
                  onChange={(e) => setObsForm({ ...obsForm, observationDate: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Sample Size (n)</label>
                <input
                  type="number"
                  min={0}
                  value={obsForm.sampleSize}
                  onChange={(e) => setObsForm({ ...obsForm, sampleSize: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 tabular-nums"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Village</label>
                <input
                  value={obsForm.village}
                  onChange={(e) => setObsForm({ ...obsForm, village: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-semibold text-slate-700 mb-1">Data Source / Verification Notes</label>
                <input
                  value={obsForm.sourceNotes}
                  onChange={(e) => setObsForm({ ...obsForm, sourceNotes: e.target.value })}
                  placeholder="e.g., Verified against field CAPI dataset"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowObsForm(false)}
                className="rounded-lg border border-slate-300 px-3 py-1.5 font-medium text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-lg bg-emerald-700 px-4 py-1.5 font-semibold text-white hover:bg-emerald-800"
              >
                Save Observation
              </button>
            </div>
          </form>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
              <tr>
                <th className="px-3 py-2.5 font-semibold">Indicator &amp; Theme</th>
                <th className="px-3 py-2.5 font-semibold">Level</th>
                <th className="px-3 py-2.5 font-semibold text-right">Baseline</th>
                <th className="px-3 py-2.5 font-semibold text-right">Midline</th>
                <th className="px-3 py-2.5 font-semibold text-right">Endline</th>
                <th className="px-3 py-2.5 font-semibold text-right">Target</th>
                <th className="px-3 py-2.5 font-semibold text-right">Change</th>
                <th className="px-3 py-2.5 font-semibold text-right">Target %</th>
                <th className="px-3 py-2.5 text-right font-semibold">Del</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {comparisonRows.map((r) => (
                <tr key={r.indicatorId} className="hover:bg-slate-50/70">
                  <td className="px-3 py-3">
                    <div className="font-semibold text-slate-900">
                      <span className="font-mono text-emerald-800 mr-1.5">{r.indicatorCode}</span>
                      {r.name}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {r.theme} · {r.projectName} · Unit: {r.unit}
                    </div>
                  </td>
                  <td className="px-3 py-3 uppercase text-[11px] font-semibold text-slate-600">
                    {r.resultLevel}
                  </td>
                  <td className="px-3 py-3 text-right tabular-nums text-slate-700">
                    {r.baseline !== null ? r.baseline.toLocaleString('en-IN') : '—'}
                  </td>
                  <td className="px-3 py-3 text-right tabular-nums text-slate-700">
                    {r.midline !== null ? r.midline.toLocaleString('en-IN') : '—'}
                  </td>
                  <td className="px-3 py-3 text-right tabular-nums font-semibold text-slate-900">
                    {r.endline !== null ? r.endline.toLocaleString('en-IN') : '—'}
                  </td>
                  <td className="px-3 py-3 text-right tabular-nums text-slate-600">
                    {r.target !== null ? r.target.toLocaleString('en-IN') : '—'}
                  </td>
                  <td className="px-3 py-3 text-right tabular-nums font-bold text-emerald-700">
                    {r.changeLabel}
                  </td>
                  <td className="px-3 py-3 text-right tabular-nums font-semibold text-slate-800">
                    {r.targetAchievementPct !== null ? `${r.targetAchievementPct}%` : '—'}
                  </td>
                  <td className="px-3 py-3 text-right">
                    <button
                      type="button"
                      onClick={() => void handleDeleteIndicator(r.indicatorId)}
                      className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                      aria-label="Delete indicator"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Recent Phase Observations Ledger */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
        <h3 className="text-sm font-bold text-slate-900">Indicator Observations &amp; M&amp;E Verification Log</h3>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 text-slate-500">
              <tr>
                <th className="py-2 pr-3 font-semibold">Indicator</th>
                <th className="py-2 pr-3 font-semibold">Phase</th>
                <th className="py-2 pr-3 font-semibold">Date</th>
                <th className="py-2 pr-3 font-semibold text-right">Value</th>
                <th className="py-2 pr-3 font-semibold">Village / Notes</th>
                <th className="py-2 text-right font-semibold">Verification</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {observations.slice(0, 15).map((obs) => (
                <tr key={obs.id}>
                  <td className="py-2.5 pr-3 font-medium text-slate-900">
                    {indNameById.get(obs.indicatorId) || obs.indicatorId.slice(0, 8)}
                  </td>
                  <td className="py-2.5 pr-3 capitalize font-semibold text-teal-800">{obs.phase}</td>
                  <td className="py-2.5 pr-3 tabular-nums text-slate-600">{obs.observationDate}</td>
                  <td className="py-2.5 pr-3 text-right tabular-nums font-bold text-slate-900">
                    {obs.value.toLocaleString('en-IN')}
                  </td>
                  <td className="py-2.5 pr-3 text-slate-600">
                    {[obs.village, obs.sourceNotes].filter(Boolean).join(' · ') || '—'}
                  </td>
                  <td className="py-2.5 text-right">
                    {obs.verified ? (
                      <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                        <CheckCircle2 className="h-3.5 w-3.5" /> Verified
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void handleVerifyObs(obs.id)}
                        className="rounded-lg border border-emerald-700 px-2.5 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-50"
                      >
                        Verify Now
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
