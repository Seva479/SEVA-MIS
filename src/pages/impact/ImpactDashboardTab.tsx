import React from 'react';
import {
  Award,
  CheckCircle2,
  FileCheck2,
  Filter,
  IndianRupee,
  RotateCcw,
  ShieldCheck,
  Target,
  TrendingUp,
  Users,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { formatInr, type MelDashboardData } from './types';

export interface DashboardFilterState {
  financialYear: string;
  projectId: string;
  donorId: string;
  district: string;
  blockTaluka: string;
  village: string;
  theme: string;
  assessmentType: string;
  indicatorId: string;
}

const CHART_COLORS = ['#15803D', '#0D9488', '#0284C7', '#D97706', '#7C3AED', '#DC2626'];

export const ImpactDashboardTab: React.FC<{
  data: MelDashboardData | null;
  loading: boolean;
  filters: DashboardFilterState;
  onChangeFilter: (patch: Partial<DashboardFilterState>) => void;
  onResetFilters: () => void;
}> = ({ data, loading, filters, onChangeFilter, onResetFilters }) => {
  if (loading && !data) {
    return (
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className="h-28 rounded-2xl border border-slate-200 bg-white animate-pulse" />
        ))}
      </div>
    );
  }

  if (!data) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
        No Impact Assessment data loaded yet.
      </div>
    );
  }

  const { summary, comparisonRows, outputOutcomeImpact, disaggregation, oecdSummary, filterOptions } = data;

  const bmeChartData = comparisonRows.slice(0, 8).map((r) => ({
    code: r.indicatorCode,
    name: r.name.length > 26 ? `${r.name.slice(0, 24)}…` : r.name,
    Baseline: r.baseline ?? 0,
    Midline: r.midline ?? 0,
    Endline: r.endline ?? r.latestValue ?? 0,
    Target: r.target ?? 0,
  }));

  const oecdChartData = oecdSummary.map((o) => ({
    criterion: o.criterion,
    Score: o.averageScore ?? 0,
  }));

  return (
    <div className="space-y-6">
      {/* Multi-Filter Control Strip */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.1em] text-slate-600">
            <Filter className="h-3.5 w-3.5 text-emerald-700" />
            Impact Analytics Filters
          </div>
          <button
            type="button"
            onClick={onResetFilters}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
          >
            <RotateCcw className="h-3 w-3" />
            Reset Filters
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5 text-xs">
          <select
            aria-label="Financial Year"
            value={filters.financialYear}
            onChange={(e) => onChangeFilter({ financialYear: e.target.value })}
            className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-medium text-slate-800"
          >
            <option value="all">All Financial Years</option>
            {filterOptions.financialYears.map((fy) => (
              <option key={fy} value={fy}>
                {fy}
              </option>
            ))}
          </select>

          <select
            aria-label="Project Filter"
            value={filters.projectId}
            onChange={(e) => onChangeFilter({ projectId: e.target.value })}
            className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-medium text-slate-800"
          >
            <option value="all">All Projects</option>
            {filterOptions.projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>

          <select
            aria-label="Donor Filter"
            value={filters.donorId}
            onChange={(e) => onChangeFilter({ donorId: e.target.value })}
            className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-medium text-slate-800"
          >
            <option value="all">All Donors / CSR</option>
            {filterOptions.donors.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>

          <select
            aria-label="District Filter"
            value={filters.district}
            onChange={(e) => onChangeFilter({ district: e.target.value })}
            className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-medium text-slate-800"
          >
            <option value="all">All Districts</option>
            {filterOptions.districts.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>

          <select
            aria-label="Taluka Block Filter"
            value={filters.blockTaluka}
            onChange={(e) => onChangeFilter({ blockTaluka: e.target.value })}
            className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-medium text-slate-800"
          >
            <option value="all">All Blocks / Talukas</option>
            {filterOptions.blocks.map((b) => (
              <option key={b} value={b}>
                {b}
              </option>
            ))}
          </select>

          <select
            aria-label="Village Filter"
            value={filters.village}
            onChange={(e) => onChangeFilter({ village: e.target.value })}
            className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-medium text-slate-800"
          >
            <option value="all">All Villages</option>
            {filterOptions.villages.map((v) => (
              <option key={v} value={v}>
                {v}
              </option>
            ))}
          </select>

          <select
            aria-label="Theme Filter"
            value={filters.theme}
            onChange={(e) => onChangeFilter({ theme: e.target.value })}
            className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-medium text-slate-800"
          >
            <option value="all">All Themes</option>
            {filterOptions.themes.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>

          <select
            aria-label="Assessment Type Filter"
            value={filters.assessmentType}
            onChange={(e) => onChangeFilter({ assessmentType: e.target.value })}
            className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-medium text-slate-800"
          >
            <option value="all">All Assessment Types</option>
            {filterOptions.assessmentTypes.map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </select>

          <select
            aria-label="Indicator Filter"
            value={filters.indicatorId}
            onChange={(e) => onChangeFilter({ indicatorId: e.target.value })}
            className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-medium text-slate-800 sm:col-span-2"
          >
            <option value="all">All Indicators ({filterOptions.indicators.length})</option>
            {filterOptions.indicators.map((ind) => (
              <option key={ind.id} value={ind.id}>
                {ind.code} · {ind.name}
              </option>
            ))}
          </select>
        </div>
      </section>

      {/* Executive KPI Row */}
      <section className="grid grid-cols-2 lg:grid-cols-6 gap-3.5">
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Beneficiary Reach</span>
            <Users className="h-4 w-4 text-emerald-700" />
          </div>
          <div className="mt-2 text-2xl font-bold text-slate-900 tabular-nums">
            {summary.actualBeneficiaries.toLocaleString('en-IN')}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 tabular-nums">
            Target {summary.targetBeneficiaries.toLocaleString('en-IN')} ·{' '}
            <strong className="text-emerald-700">
              {summary.beneficiaryCoveragePct !== null ? `${summary.beneficiaryCoveragePct}%` : '—'}
            </strong>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Target Achievement</span>
            <Target className="h-4 w-4 text-teal-700" />
          </div>
          <div className="mt-2 text-2xl font-bold text-slate-900 tabular-nums">
            {summary.avgTargetAchievementPct !== null ? `${summary.avgTargetAchievementPct}%` : '—'}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 tabular-nums">
            Across {summary.totalIndicators} indicators
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Household Income</span>
            <TrendingUp className="h-4 w-4 text-sky-700" />
          </div>
          <div className="mt-2 text-2xl font-bold text-slate-900 tabular-nums">
            {summary.avgIncomeChangePct !== null
              ? `${summary.avgIncomeChangePct > 0 ? '+' : ''}${summary.avgIncomeChangePct}%`
              : '—'}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 tabular-nums">
            {formatInr(summary.avgHouseholdBaselineIncome)} → {formatInr(summary.avgHouseholdCurrentIncome)}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>OECD-DAC Score</span>
            <Award className="h-4 w-4 text-amber-600" />
          </div>
          <div className="mt-2 text-2xl font-bold text-slate-900 tabular-nums">
            {summary.oecdAverageScore !== null ? `${summary.oecdAverageScore} / 5` : '—'}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">6 evaluation criteria</div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>CSR / Grant Utilized</span>
            <IndianRupee className="h-4 w-4 text-indigo-700" />
          </div>
          <div className="mt-2 text-2xl font-bold text-slate-900 tabular-nums">
            {formatInr(summary.grantUtilizedInr)}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 tabular-nums">
            of {formatInr(summary.grantCommittedInr)} committed
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Data Quality</span>
            <ShieldCheck className="h-4 w-4 text-emerald-700" />
          </div>
          <div className="mt-2 text-2xl font-bold text-slate-900 tabular-nums">
            {summary.dataQualityScore}/100
          </div>
          <div className="mt-1 text-[11px] text-slate-500 tabular-nums">
            {summary.verifiedEvidence}/{summary.totalEvidence} verified evidence
          </div>
        </div>
      </section>

      {/* Visual Charts Row */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-7 rounded-2xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-sm font-bold text-slate-900">Baseline vs Midline vs Endline Performance</h3>
              <p className="text-xs text-slate-500">Verified indicator readings across assessment phases</p>
            </div>
          </div>
          {bmeChartData.length === 0 ? (
            <div className="h-64 flex items-center justify-center text-xs text-slate-400">
              No indicators match the active filter criteria.
            </div>
          ) : (
            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={bmeChartData} margin={{ top: 8, right: 12, left: 0, bottom: 20 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                  <XAxis dataKey="code" tick={{ fontSize: 11, fill: '#475569' }} />
                  <YAxis tick={{ fontSize: 11, fill: '#475569' }} />
                  <Tooltip
                    formatter={(val) =>
                      typeof val === 'number' ? val.toLocaleString('en-IN') : String(val ?? '')
                    }
                  />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Bar dataKey="Baseline" fill="#94A3B8" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="Midline" fill="#0EA5E9" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="Endline" fill="#15803D" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="lg:col-span-5 rounded-2xl border border-slate-200 bg-white p-5 space-y-5">
          <div>
            <h3 className="text-sm font-bold text-slate-900">OECD-DAC Evaluation Profile</h3>
            <p className="text-xs text-slate-500">Average rating out of 5 across six criteria</p>
          </div>
          <div className="h-44 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={oecdChartData} layout="vertical" margin={{ top: 0, right: 16, left: 16, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#F1F5F9" />
                <XAxis type="number" domain={[0, 5]} tick={{ fontSize: 11, fill: '#64748B' }} />
                <YAxis type="category" dataKey="criterion" width={92} tick={{ fontSize: 11, fill: '#334155' }} />
                <Tooltip formatter={(val) => `${val} / 5`} />
                <Bar dataKey="Score" fill="#0F766E" radius={[0, 4, 4, 0]} barSize={16} />
              </BarChart>
            </ResponsiveContainer>
          </div>

          <div className="border-t border-slate-100 pt-4">
            <div className="text-xs font-bold text-slate-900 mb-2">Beneficiary Gender &amp; Social Disaggregation</div>
            <div className="grid grid-cols-2 gap-3 items-center">
              <div className="h-28">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={disaggregation.byGender}
                      dataKey="count"
                      nameKey="label"
                      cx="50%"
                      cy="50%"
                      innerRadius={24}
                      outerRadius={44}
                    >
                      {disaggregation.byGender.map((_, idx) => (
                        <Cell key={idx} fill={CHART_COLORS[idx % CHART_COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="space-y-1.5 text-xs">
                {disaggregation.byGender.map((g, idx) => (
                  <div key={g.label} className="flex items-center justify-between">
                    <span className="flex items-center gap-1.5 text-slate-600">
                      <span
                        className="h-2.5 w-2.5 rounded-full"
                        style={{ backgroundColor: CHART_COLORS[idx % CHART_COLORS.length] }}
                      />
                      {g.label}
                    </span>
                    <span className="font-semibold text-slate-900 tabular-nums">{g.count}</span>
                  </div>
                ))}
                {disaggregation.bySocialCategory.slice(0, 3).map((s) => (
                  <div key={s.label} className="flex items-center justify-between text-[11px] text-slate-500">
                    <span>Category: {s.label}</span>
                    <span className="tabular-nums font-medium">{s.count}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Output / Outcome / Impact Separation */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-slate-900">Results Chain: Output, Outcome &amp; Longer-Term Impact</h3>
            <p className="text-xs text-slate-500 mt-0.5">{outputOutcomeImpact.attributionNote}</p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {(
            [
              { title: '1. Outputs (Direct Deliverables)', rows: outputOutcomeImpact.outputs, tone: 'text-sky-800' },
              { title: '2. Outcomes (Practice & Access Shifts)', rows: outputOutcomeImpact.outcomes, tone: 'text-teal-800' },
              { title: '3. Longer-Term Impacts (Wellbeing & Income)', rows: outputOutcomeImpact.impacts, tone: 'text-emerald-800' },
            ] as const
          ).map((bucket) => (
            <div key={bucket.title} className="rounded-xl border border-slate-200 bg-[#FAFBF9] p-4 space-y-2.5">
              <div className={`text-xs font-bold ${bucket.tone}`}>{bucket.title}</div>
              {bucket.rows.length === 0 ? (
                <div className="text-xs text-slate-400">No indicators mapped at this result level.</div>
              ) : (
                bucket.rows.map((r) => (
                  <div key={r.indicatorId} className="border-t border-slate-200/70 pt-2 first:border-t-0 first:pt-0">
                    <div className="text-xs font-semibold text-slate-900">{r.name}</div>
                    <div className="mt-0.5 flex items-center justify-between text-[11px] text-slate-600 tabular-nums">
                      <span>
                        {r.baseline ?? '—'} → <strong>{r.latestValue ?? '—'}</strong> {r.unit}
                      </span>
                      <span className="font-semibold text-emerald-700">{r.changeLabel}</span>
                    </div>
                  </div>
                ))
              )}
            </div>
          ))}
        </div>
      </section>

      {/* Village-Level & Donor-Level Analysis Tables */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900">Village-Level Impact Coverage</h3>
            <span className="text-xs text-slate-500">{disaggregation.byVillage.length} villages</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 text-slate-500">
                <tr>
                  <th className="py-2 pr-3 font-semibold">Village</th>
                  <th className="py-2 pr-3 font-semibold">District</th>
                  <th className="py-2 pr-3 font-semibold text-right">Beneficiaries</th>
                  <th className="py-2 font-semibold text-right">Avg Income Shift</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {disaggregation.byVillage.map((v) => (
                  <tr key={`${v.village}-${v.district}`}>
                    <td className="py-2.5 pr-3 font-semibold text-slate-900">{v.village}</td>
                    <td className="py-2.5 pr-3 text-slate-600">{v.district}</td>
                    <td className="py-2.5 pr-3 text-right tabular-nums font-medium">{v.beneficiaries}</td>
                    <td className="py-2.5 text-right tabular-nums text-emerald-700 font-medium">
                      {formatInr(v.avgBaselineIncome)} → {formatInr(v.avgCurrentIncome)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900">Donor / CSR Portfolio Performance</h3>
            <FileCheck2 className="h-4 w-4 text-emerald-700" />
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 text-slate-500">
                <tr>
                  <th className="py-2 pr-3 font-semibold">CSR / Donor Partner</th>
                  <th className="py-2 pr-3 font-semibold text-right">Grant</th>
                  <th className="py-2 pr-3 font-semibold text-right">Utilized</th>
                  <th className="py-2 font-semibold text-right">Reach</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {disaggregation.byDonor.map((d) => (
                  <tr key={d.donorId}>
                    <td className="py-2.5 pr-3">
                      <div className="font-semibold text-slate-900">{d.name}</div>
                      <div className="text-[11px] text-slate-500">{d.donorType}</div>
                    </td>
                    <td className="py-2.5 pr-3 text-right tabular-nums">{formatInr(d.grantAmountInr)}</td>
                    <td className="py-2.5 pr-3 text-right tabular-nums text-emerald-700 font-medium">
                      {d.utilizationPct !== null ? `${d.utilizationPct}%` : '—'}
                    </td>
                    <td className="py-2.5 text-right tabular-nums font-semibold">
                      {d.beneficiariesReached.toLocaleString('en-IN')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>
    </div>
  );
};
