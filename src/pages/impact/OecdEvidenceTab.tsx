import React, { useState } from 'react';
import { CheckCircle2, FileCheck2, Lock, Plus, ShieldCheck, Trash2, Users, X } from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { EVIDENCE_TYPES, formatInr, OECD_CRITERIA } from './types';

export interface OecdRow {
  id: string;
  projectId: string;
  criterion: string;
  evaluationQuestions: string | null;
  indicatorsText: string | null;
  evidenceSources: string | null;
  findings: string | null;
  ratingScore: number;
  ratingScaleMax: number;
  strengths: string | null;
  challenges: string | null;
  recommendations: string | null;
}

export interface EvidenceRow {
  id: string;
  projectId: string | null;
  evidenceType: string;
  title: string;
  description: string | null;
  village: string | null;
  district: string | null;
  fileUrl: string | null;
  gpsLat: number | null;
  gpsLng: number | null;
  consentVerified: boolean;
  privacyLevel: string;
  verificationStatus: string;
  createdAt: string;
}

export interface BeneficiaryRow {
  id: string;
  projectId: string | null;
  beneficiaryCode: string;
  fullName: string;
  gender: string;
  ageGroup: string;
  socialCategory: string;
  district: string | null;
  blockTaluka: string | null;
  village: string | null;
  householdSize: number;
  baselineIncomeInr: number | null;
  currentIncomeInr: number | null;
  skillsAcquired: string | null;
  communityFeedback: string | null;
  consentGiven: boolean;
  verified: boolean;
}

/* ============================================================================
 * 1. OECD-DAC 6-CRITERIA EVALUATION WORKSPACE
 * ============================================================================ */
export const OecdEvaluationTab: React.FC<{
  evaluations: OecdRow[];
  projects: Array<{ id: string; name: string }>;
  onRefresh: () => Promise<void>;
}> = ({ evaluations, projects, onRefresh }) => {
  const [showForm, setShowForm] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [form, setForm] = useState({
    projectId: projects[0]?.id || '',
    criterion: OECD_CRITERIA[0] as string,
    ratingScore: '4.2',
    evaluationQuestions: '',
    indicatorsText: '',
    evidenceSources: '',
    findings: '',
    strengths: '',
    challenges: '',
    recommendations: '',
  });

  const projectMap = new Map(projects.map((p) => [p.id, p.name]));

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiFetch('/api/impact/oecd', {
      method: 'POST',
      body: JSON.stringify({
        ...form,
        projectId: form.projectId || projects[0]?.id,
        ratingScore: Number(form.ratingScore || 3),
      }),
    });
    setShowForm(false);
    setForm((p) => ({
      ...p,
      evaluationQuestions: '',
      findings: '',
      strengths: '',
      challenges: '',
      recommendations: '',
    }));
    setNotice(`Saved OECD-DAC "${form.criterion}" evaluation.`);
    await onRefresh();
  };

  const handleDelete = async (id: string) => {
    await apiFetch(`/api/impact/oecd/${id}`, { method: 'DELETE' });
    await onRefresh();
  };

  return (
    <div className="space-y-5">
      {notice && (
        <div className="flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-900">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice(null)}>
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-900">OECD-DAC Evaluation Framework</h2>
            <p className="text-xs text-slate-500">
              Structured ratings, evidence sources, findings, strengths, challenges, and recommendations across all 6 global evaluation criteria
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowForm((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-800"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Criterion Evaluation
          </button>
        </div>

        {/* 6-Criteria Score Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          {OECD_CRITERIA.map((c) => {
            const matching = evaluations.filter((e) => e.criterion.toLowerCase() === c.toLowerCase());
            const avg =
              matching.length > 0
                ? (matching.reduce((s, m) => s + m.ratingScore, 0) / matching.length).toFixed(1)
                : '—';
            return (
              <div key={c} className="rounded-xl border border-slate-200 bg-[#FAFBF9] p-3.5 text-center">
                <div className="text-xs font-semibold text-slate-600">{c}</div>
                <div className="mt-1.5 text-xl font-bold text-emerald-800 tabular-nums">{avg} / 5</div>
                <div className="mt-0.5 text-[11px] text-slate-500">{matching.length} entry(s)</div>
              </div>
            );
          })}
        </div>

        {showForm && (
          <form onSubmit={handleSave} className="rounded-xl border border-slate-200 bg-[#FAFBF9] p-4 space-y-3 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Project *</label>
                <select
                  required
                  value={form.projectId || projects[0]?.id || ''}
                  onChange={(e) => setForm({ ...form, projectId: e.target.value })}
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
                <label className="block font-semibold text-slate-700 mb-1">OECD-DAC Criterion *</label>
                <select
                  value={form.criterion}
                  onChange={(e) => setForm({ ...form, criterion: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
                >
                  {OECD_CRITERIA.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Rating Score (0.0 – 5.0) *</label>
                <input
                  type="number"
                  step="0.1"
                  min={0}
                  max={5}
                  required
                  value={form.ratingScore}
                  onChange={(e) => setForm({ ...form, ratingScore: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 tabular-nums"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-semibold text-slate-700 mb-1">Evaluation Questions</label>
                <input
                  value={form.evaluationQuestions}
                  onChange={(e) => setForm({ ...form, evaluationQuestions: e.target.value })}
                  placeholder="Key guiding questions for this criterion"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Evidence Sources</label>
                <input
                  value={form.evidenceSources}
                  onChange={(e) => setForm({ ...form, evidenceSources: e.target.value })}
                  placeholder="e.g., Endline survey, FGDs, MIS logs"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
                />
              </div>
              <div className="sm:col-span-3">
                <label className="block font-semibold text-slate-700 mb-1">Findings *</label>
                <textarea
                  rows={2}
                  required
                  value={form.findings}
                  onChange={(e) => setForm({ ...form, findings: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Strengths</label>
                <textarea
                  rows={2}
                  value={form.strengths}
                  onChange={(e) => setForm({ ...form, strengths: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Challenges</label>
                <textarea
                  rows={2}
                  value={form.challenges}
                  onChange={(e) => setForm({ ...form, challenges: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Recommendations</label>
                <textarea
                  rows={2}
                  value={form.recommendations}
                  onChange={(e) => setForm({ ...form, recommendations: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowForm(false)}
                className="rounded-lg border border-slate-300 px-3 py-1.5 font-medium text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-lg bg-emerald-700 px-4 py-1.5 font-semibold text-white hover:bg-emerald-800"
              >
                Save Evaluation
              </button>
            </div>
          </form>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {evaluations.map((ev) => (
            <div key={ev.id} className="rounded-xl border border-slate-200 bg-white p-4 space-y-2.5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="text-sm font-bold text-slate-900">
                    {ev.criterion}{' '}
                    <span className="ml-1.5 text-emerald-700 tabular-nums">
                      {ev.ratingScore.toFixed(1)} / {ev.ratingScaleMax}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {projectMap.get(ev.projectId) || 'Project'}
                    {ev.evidenceSources ? ` · Evidence: ${ev.evidenceSources}` : ''}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void handleDelete(ev.id)}
                  className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                  aria-label="Delete OECD evaluation"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
              {ev.findings && <p className="text-xs text-slate-700 leading-relaxed">{ev.findings}</p>}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1 text-[11px] border-t border-slate-100">
                {ev.strengths && (
                  <div>
                    <span className="font-semibold text-emerald-800">Strengths: </span>
                    <span className="text-slate-600">{ev.strengths}</span>
                  </div>
                )}
                {ev.challenges && (
                  <div>
                    <span className="font-semibold text-amber-800">Challenges: </span>
                    <span className="text-slate-600">{ev.challenges}</span>
                  </div>
                )}
              </div>
              {ev.recommendations && (
                <div className="text-[11px] text-slate-700 bg-slate-50 rounded-lg px-3 py-2">
                  <span className="font-semibold text-slate-900">Recommendation: </span>
                  {ev.recommendations}
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

/* ============================================================================
 * 2. EVIDENCE & BENEFICIARIES MANAGER (WITH CONSENT & PRIVACY SAFEGUARDS)
 * ============================================================================ */
export const EvidenceBeneficiariesTab: React.FC<{
  evidence: EvidenceRow[];
  beneficiaries: BeneficiaryRow[];
  projects: Array<{ id: string; name: string }>;
  onRefresh: () => Promise<void>;
}> = ({ evidence, beneficiaries, projects, onRefresh }) => {
  const [showEvForm, setShowEvForm] = useState(false);
  const [showBenForm, setShowBenForm] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const [evForm, setEvForm] = useState({
    title: '',
    projectId: projects[0]?.id || '',
    evidenceType: 'before_after_photo',
    village: '',
    district: '',
    description: '',
    fileUrl: '',
    privacyLevel: 'donor_shareable',
    consentVerified: true,
  });

  const [benForm, setBenForm] = useState({
    beneficiaryCode: '',
    fullName: '',
    projectId: projects[0]?.id || '',
    gender: 'Female',
    ageGroup: '26-45',
    socialCategory: 'OBC',
    district: '',
    blockTaluka: '',
    village: '',
    householdSize: '4',
    baselineIncomeInr: '',
    currentIncomeInr: '',
    skillsAcquired: '',
    communityFeedback: '',
    consentGiven: true,
  });

  const handleSaveEvidence = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiFetch('/api/impact/evidence', {
      method: 'POST',
      body: JSON.stringify(evForm),
    });
    setShowEvForm(false);
    setEvForm((p) => ({ ...p, title: '', description: '', fileUrl: '' }));
    setNotice('Evidence item recorded in Impact Evidence Repository.');
    await onRefresh();
  };

  const handleVerifyEvidence = async (id: string) => {
    await apiFetch(`/api/impact/evidence/${id}/verify`, {
      method: 'PATCH',
      body: JSON.stringify({ verificationStatus: 'verified' }),
    });
    await onRefresh();
  };

  const handleSaveBeneficiary = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiFetch('/api/impact/beneficiaries', {
      method: 'POST',
      body: JSON.stringify({
        ...benForm,
        householdSize: Number(benForm.householdSize || 4),
        baselineIncomeInr: benForm.baselineIncomeInr === '' ? null : Number(benForm.baselineIncomeInr),
        currentIncomeInr: benForm.currentIncomeInr === '' ? null : Number(benForm.currentIncomeInr),
      }),
    });
    setShowBenForm(false);
    setBenForm((p) => ({
      ...p,
      beneficiaryCode: '',
      fullName: '',
      baselineIncomeInr: '',
      currentIncomeInr: '',
      skillsAcquired: '',
      communityFeedback: '',
    }));
    setNotice('Beneficiary profile registered with consent tracking.');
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

      {/* Evidence Repository */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <FileCheck2 className="h-4 w-4 text-emerald-700" />
              Evidence &amp; Verification Documentation
            </h2>
            <p className="text-xs text-slate-500">
              Link geo-tagged photos, training sheets, case studies, and government documents with informed consent &amp; privacy controls
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowEvForm((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-800"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Evidence Record
          </button>
        </div>

        {showEvForm && (
          <form onSubmit={handleSaveEvidence} className="rounded-xl border border-slate-200 bg-[#FAFBF9] p-4 space-y-3 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <label className="block font-semibold text-slate-700 mb-1">Evidence Title *</label>
                <input
                  required
                  value={evForm.title}
                  onChange={(e) => setEvForm({ ...evForm, title: e.target.value })}
                  placeholder="e.g., Check Dam Desilting Before/After Geo-Tagged Photo"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Category *</label>
                <select
                  value={evForm.evidenceType}
                  onChange={(e) => setEvForm({ ...evForm, evidenceType: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
                >
                  {EVIDENCE_TYPES.map((t) => (
                    <option key={t.value} value={t.value}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Project</label>
                <select
                  value={evForm.projectId}
                  onChange={(e) => setEvForm({ ...evForm, projectId: e.target.value })}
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
                <label className="block font-semibold text-slate-700 mb-1">Village</label>
                <input
                  value={evForm.village}
                  onChange={(e) => setEvForm({ ...evForm, village: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Privacy Classification</label>
                <select
                  value={evForm.privacyLevel}
                  onChange={(e) => setEvForm({ ...evForm, privacyLevel: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
                >
                  <option value="donor_shareable">Donor Shareable</option>
                  <option value="internal">Internal MEL Only</option>
                  <option value="public">Public Report Ready</option>
                  <option value="confidential">Confidential / Restricted</option>
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className="block font-semibold text-slate-700 mb-1">Document / Media HTTPS Link (Optional)</label>
                <input
                  type="url"
                  placeholder="https://drive.google.com/..."
                  value={evForm.fileUrl}
                  onChange={(e) => setEvForm({ ...evForm, fileUrl: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
                />
              </div>
              <div className="flex items-end pb-2">
                <label className="inline-flex items-center gap-2 font-semibold text-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={evForm.consentVerified}
                    onChange={(e) => setEvForm({ ...evForm, consentVerified: e.target.checked })}
                    className="h-4 w-4 rounded border-slate-300 text-emerald-700"
                  />
                  Informed Consent Verified
                </label>
              </div>
              <div className="sm:col-span-3">
                <label className="block font-semibold text-slate-700 mb-1">Description</label>
                <textarea
                  rows={2}
                  value={evForm.description}
                  onChange={(e) => setEvForm({ ...evForm, description: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowEvForm(false)}
                className="rounded-lg border border-slate-300 px-3 py-1.5 font-medium text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-lg bg-emerald-700 px-4 py-1.5 font-semibold text-white hover:bg-emerald-800"
              >
                Save Evidence
              </button>
            </div>
          </form>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
              <tr>
                <th className="px-3 py-2.5 font-semibold">Evidence Title &amp; Details</th>
                <th className="px-3 py-2.5 font-semibold">Category</th>
                <th className="px-3 py-2.5 font-semibold">Location</th>
                <th className="px-3 py-2.5 font-semibold">Consent &amp; Privacy</th>
                <th className="px-3 py-2.5 text-right font-semibold">Verification</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {evidence.map((e) => (
                <tr key={e.id} className="hover:bg-slate-50/70">
                  <td className="px-3 py-3">
                    <div className="font-semibold text-slate-900">{e.title}</div>
                    {e.description && <div className="text-[11px] text-slate-500 mt-0.5">{e.description}</div>}
                  </td>
                  <td className="px-3 py-3 capitalize text-slate-700">
                    {e.evidenceType.replace(/_/g, ' ')}
                  </td>
                  <td className="px-3 py-3 text-slate-600">
                    {[e.village, e.district].filter(Boolean).join(', ') || '—'}
                  </td>
                  <td className="px-3 py-3">
                    <div className="flex items-center gap-1.5">
                      <Lock className="h-3 w-3 text-slate-400" />
                      <span className="capitalize text-slate-700">{e.privacyLevel.replace(/_/g, ' ')}</span>
                    </div>
                    <div className={`text-[11px] font-medium ${e.consentVerified ? 'text-emerald-700' : 'text-amber-700'}`}>
                      {e.consentVerified ? 'Consent verified' : 'Consent pending'}
                    </div>
                  </td>
                  <td className="px-3 py-3 text-right">
                    {e.verificationStatus === 'verified' ? (
                      <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                        <CheckCircle2 className="h-3.5 w-3.5" /> Verified
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void handleVerifyEvidence(e.id)}
                        className="rounded-lg border border-emerald-700 px-2.5 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-50"
                      >
                        Verify
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Beneficiary Register */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <Users className="h-4 w-4 text-emerald-700" />
              Beneficiary Impact Register &amp; Consent Log
            </h2>
            <p className="text-xs text-slate-500">
              Unique Beneficiary IDs, household baseline-to-current income shifts, and safeguarding consent records
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowBenForm((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-700 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-900 hover:bg-emerald-100"
          >
            <Plus className="h-3.5 w-3.5" />
            Register Beneficiary
          </button>
        </div>

        {showBenForm && (
          <form onSubmit={handleSaveBeneficiary} className="rounded-xl border border-slate-200 bg-[#FAFBF9] p-4 space-y-3 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <input
                required
                placeholder="Unique Code (e.g. BEN-015) *"
                value={benForm.beneficiaryCode}
                onChange={(e) => setBenForm({ ...benForm, beneficiaryCode: e.target.value })}
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono"
              />
              <input
                required
                placeholder="Full Name *"
                value={benForm.fullName}
                onChange={(e) => setBenForm({ ...benForm, fullName: e.target.value })}
                className="rounded-lg border border-slate-300 bg-white px-3 py-2"
              />
              <select
                value={benForm.gender}
                onChange={(e) => setBenForm({ ...benForm, gender: e.target.value })}
                className="rounded-lg border border-slate-300 bg-white px-3 py-2"
              >
                <option>Female</option>
                <option>Male</option>
                <option>Other</option>
              </select>
              <select
                value={benForm.ageGroup}
                onChange={(e) => setBenForm({ ...benForm, ageGroup: e.target.value })}
                className="rounded-lg border border-slate-300 bg-white px-3 py-2"
              >
                <option>0-17</option>
                <option>18-25</option>
                <option>26-45</option>
                <option>46-60</option>
                <option>60+</option>
              </select>
              <select
                value={benForm.socialCategory}
                onChange={(e) => setBenForm({ ...benForm, socialCategory: e.target.value })}
                className="rounded-lg border border-slate-300 bg-white px-3 py-2"
              >
                <option>ST</option>
                <option>SC</option>
                <option>OBC</option>
                <option>General</option>
                <option>Minority</option>
                <option>NT/DNT</option>
              </select>
              <input
                placeholder="Village *"
                value={benForm.village}
                onChange={(e) => setBenForm({ ...benForm, village: e.target.value })}
                className="rounded-lg border border-slate-300 bg-white px-3 py-2"
              />
              <input
                placeholder="District *"
                value={benForm.district}
                onChange={(e) => setBenForm({ ...benForm, district: e.target.value })}
                className="rounded-lg border border-slate-300 bg-white px-3 py-2"
              />
              <select
                value={benForm.projectId}
                onChange={(e) => setBenForm({ ...benForm, projectId: e.target.value })}
                className="rounded-lg border border-slate-300 bg-white px-3 py-2"
              >
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
              <input
                type="number"
                min={0}
                placeholder="Baseline Annual Income (INR)"
                value={benForm.baselineIncomeInr}
                onChange={(e) => setBenForm({ ...benForm, baselineIncomeInr: e.target.value })}
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 tabular-nums"
              />
              <input
                type="number"
                min={0}
                placeholder="Current Annual Income (INR)"
                value={benForm.currentIncomeInr}
                onChange={(e) => setBenForm({ ...benForm, currentIncomeInr: e.target.value })}
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 tabular-nums"
              />
              <input
                placeholder="Skills Acquired"
                value={benForm.skillsAcquired}
                onChange={(e) => setBenForm({ ...benForm, skillsAcquired: e.target.value })}
                className="rounded-lg border border-slate-300 bg-white px-3 py-2"
              />
              <label className="flex items-center gap-2 font-semibold text-slate-800 px-2">
                <input
                  type="checkbox"
                  checked={benForm.consentGiven}
                  onChange={(e) => setBenForm({ ...benForm, consentGiven: e.target.checked })}
                  className="h-4 w-4 rounded border-slate-300 text-emerald-700"
                />
                Informed Consent Given
              </label>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowBenForm(false)}
                className="rounded-lg border border-slate-300 px-3 py-1.5 font-medium text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-lg bg-emerald-700 px-4 py-1.5 font-semibold text-white hover:bg-emerald-800"
              >
                Save Beneficiary
              </button>
            </div>
          </form>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
              <tr>
                <th className="px-3 py-2.5 font-semibold">Code &amp; Participant</th>
                <th className="px-3 py-2.5 font-semibold">Demographics</th>
                <th className="px-3 py-2.5 font-semibold">Village / District</th>
                <th className="px-3 py-2.5 font-semibold text-right">Baseline → Current Income</th>
                <th className="px-3 py-2.5 text-right font-semibold">Consent</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {beneficiaries.map((b) => (
                <tr key={b.id} className="hover:bg-slate-50/70">
                  <td className="px-3 py-3">
                    <div className="font-semibold text-slate-900">{b.fullName}</div>
                    <div className="text-[11px] font-mono text-slate-500">{b.beneficiaryCode}</div>
                  </td>
                  <td className="px-3 py-3 text-slate-600">
                    {b.gender} · {b.ageGroup} yrs · {b.socialCategory}
                  </td>
                  <td className="px-3 py-3 text-slate-600">
                    {[b.village, b.district].filter(Boolean).join(', ') || '—'}
                  </td>
                  <td className="px-3 py-3 text-right tabular-nums">
                    <span className="text-slate-600">{formatInr(b.baselineIncomeInr)}</span>
                    <span className="mx-1 text-slate-400">→</span>
                    <span className="font-bold text-emerald-700">{formatInr(b.currentIncomeInr)}</span>
                  </td>
                  <td className="px-3 py-3 text-right">
                    {b.consentGiven ? (
                      <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                        <ShieldCheck className="h-3.5 w-3.5" /> Signed
                      </span>
                    ) : (
                      <span className="text-amber-700 font-medium">Anonymize Only</span>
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
