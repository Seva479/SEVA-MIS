import React, { useEffect, useState } from 'react';
import {
  Award,
  BarChart3,
  ClipboardCheck,
  FileCheck2,
  FileText,
  Scale,
  ShieldCheck,
} from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { ImpactDashboardTab, type DashboardFilterState } from './ImpactDashboardTab';
import { AssessmentsDonorsTab, IndicatorsComparisonTab } from './AssessmentsIndicatorsTab';
import {
  EvidenceBeneficiariesTab,
  OecdEvaluationTab,
  type BeneficiaryRow,
  type EvidenceRow,
  type OecdRow,
} from './OecdEvidenceTab';
import {
  AutomatedReportsTab,
  DataQualityTab,
  type DataQualityAuditData,
  type ImpactReportRunRow,
} from './AutomatedReportsQualityTab';
import type { MelDashboardData } from './types';

type MelSubTab =
  | 'dashboard'
  | 'assessments'
  | 'indicators'
  | 'oecd'
  | 'evidence'
  | 'reports'
  | 'quality';

const DEFAULT_FILTERS: DashboardFilterState = {
  financialYear: 'all',
  projectId: 'all',
  donorId: 'all',
  district: 'all',
  blockTaluka: 'all',
  village: 'all',
  theme: 'all',
  assessmentType: 'all',
  indicatorId: 'all',
};

export const ImpactModule: React.FC<{
  selectedProjectId: string;
}> = ({ selectedProjectId }) => {
  const [subTab, setSubTab] = useState<MelSubTab>('dashboard');
  const [filters, setFilters] = useState<DashboardFilterState>({
    ...DEFAULT_FILTERS,
    projectId: selectedProjectId || 'all',
  });

  const [dashboard, setDashboard] = useState<MelDashboardData | null>(null);
  const [donors, setDonors] = useState<
    Array<{
      id: string;
      name: string;
      donorType: string;
      contactPerson: string | null;
      contactEmail: string | null;
      grantAmountInr: number;
      utilizedAmountInr: number;
      focusThemes: string[];
    }>
  >([]);
  const [observations, setObservations] = useState<
    Array<{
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
    }>
  >([]);
  const [oecd, setOecd] = useState<OecdRow[]>([]);
  const [evidence, setEvidence] = useState<EvidenceRow[]>([]);
  const [beneficiaries, setBeneficiaries] = useState<BeneficiaryRow[]>([]);
  const [reports, setReports] = useState<ImpactReportRunRow[]>([]);
  const [qualityAudit, setQualityAudit] = useState<DataQualityAuditData | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setFilters((prev) => ({ ...prev, projectId: selectedProjectId || 'all' }));
  }, [selectedProjectId]);

  const loadAll = async (activeFilters: DashboardFilterState = filters) => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      Object.entries(activeFilters).forEach(([k, v]) => {
        if (v && v !== 'all') qs.set(k, v);
      });
      const qStr = qs.toString() ? `?${qs.toString()}` : '';
      const dqQs = activeFilters.projectId !== 'all' ? `?projectId=${activeFilters.projectId}` : '';

      const [dashData, donorsData, obsData, oecdData, evData, benData, repData, dqData] =
        await Promise.all([
          apiFetch<MelDashboardData>(`/api/impact/dashboard${qStr}`),
          apiFetch<typeof donors>('/api/impact/donors'),
          apiFetch<typeof observations>('/api/impact/observations'),
          apiFetch<OecdRow[]>('/api/impact/oecd'),
          apiFetch<EvidenceRow[]>('/api/impact/evidence'),
          apiFetch<BeneficiaryRow[]>('/api/impact/beneficiaries'),
          apiFetch<ImpactReportRunRow[]>('/api/impact/reports'),
          apiFetch<DataQualityAuditData>(`/api/impact/data-quality${dqQs}`),
        ]);

      setDashboard(dashData);
      setDonors(donorsData);
      setObservations(obsData);
      setOecd(oecdData);
      setEvidence(evData);
      setBeneficiaries(benData);
      setReports(repData);
      setQualityAudit(dqData);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAll(filters);
  }, [
    filters.financialYear,
    filters.projectId,
    filters.donorId,
    filters.district,
    filters.blockTaluka,
    filters.village,
    filters.theme,
    filters.assessmentType,
    filters.indicatorId,
  ]);

  const navItems: Array<{ id: MelSubTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'dashboard', label: 'Impact Dashboard', icon: BarChart3 },
    { id: 'assessments', label: 'Assessments & Donors', icon: ClipboardCheck },
    { id: 'indicators', label: 'Indicators & B/M/E', icon: Scale },
    { id: 'oecd', label: 'OECD-DAC', icon: Award },
    { id: 'evidence', label: 'Evidence & Beneficiaries', icon: FileCheck2 },
    { id: 'reports', label: 'Automated Reports & AI', icon: FileText },
    { id: 'quality', label: `Data Quality (${qualityAudit?.score ?? '—'})`, icon: ShieldCheck },
  ];

  const projectsList = dashboard?.filterOptions.projects || [];
  const assessmentsList = (dashboard?.assessments || []).map((a) => ({ id: a.id, title: a.title }));

  return (
    <div className="space-y-6">
      {/* Module Header */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 space-y-4 no-print">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.12em] text-emerald-700">
              SEVA MIS · Monitoring, Evaluation &amp; Learning
            </p>
            <h1 className="mt-1 text-xl sm:text-2xl font-bold text-slate-900">
              Impact Assessment &amp; Automated Reporting
            </h1>
            <p className="mt-0.5 text-xs sm:text-sm text-slate-500">
              Evidence-based Baseline/Midline/Endline comparison, OECD-DAC evaluation, safeguarding audit, and board-ready PDF/Excel/Word reports
            </p>
          </div>
        </div>

        {/* Clean Horizontal Sub-Navigation */}
        <nav aria-label="Impact Assessment sections" className="flex flex-wrap gap-2 pt-2 border-t border-slate-100">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = subTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setSubTab(item.id)}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-semibold transition ${
                  active
                    ? 'border-emerald-700 bg-emerald-700 text-white'
                    : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-white hover:border-emerald-400'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {item.label}
              </button>
            );
          })}
        </nav>
      </div>

      {/* Active MEL Tab Content */}
      {subTab === 'dashboard' && (
        <ImpactDashboardTab
          data={dashboard}
          loading={loading}
          filters={filters}
          onChangeFilter={(patch) => setFilters((prev) => ({ ...prev, ...patch }))}
          onResetFilters={() => setFilters({ ...DEFAULT_FILTERS })}
        />
      )}

      {subTab === 'assessments' && (
        <AssessmentsDonorsTab
          data={dashboard}
          donors={donors}
          projects={projectsList}
          onRefresh={() => loadAll(filters)}
        />
      )}

      {subTab === 'indicators' && (
        <IndicatorsComparisonTab
          comparisonRows={dashboard?.comparisonRows || []}
          observations={observations}
          projects={projectsList}
          assessments={assessmentsList}
          onRefresh={() => loadAll(filters)}
        />
      )}

      {subTab === 'oecd' && (
        <OecdEvaluationTab evaluations={oecd} projects={projectsList} onRefresh={() => loadAll(filters)} />
      )}

      {subTab === 'evidence' && (
        <EvidenceBeneficiariesTab
          evidence={evidence}
          beneficiaries={beneficiaries}
          projects={projectsList}
          onRefresh={() => loadAll(filters)}
        />
      )}

      {subTab === 'reports' && (
        <AutomatedReportsTab
          dashboard={dashboard}
          reports={reports}
          onRefresh={() => loadAll(filters)}
        />
      )}

      {subTab === 'quality' && (
        <DataQualityTab audit={qualityAudit} onRefresh={() => loadAll(filters)} />
      )}
    </div>
  );
};
