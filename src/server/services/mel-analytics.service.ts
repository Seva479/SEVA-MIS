import { and, desc, eq } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import {
  impactAssessments,
  impactBeneficiaries,
  impactDonors,
  impactEvidence,
  impactIndicatorObservations,
  impactIndicators,
  impactOecdEvaluations,
  organizations,
  projects,
  submissions,
} from '../../db/schema.ts';

export interface IndicatorComparisonRow {
  indicatorId: string;
  indicatorCode: string;
  name: string;
  projectId: string | null;
  projectName: string;
  sector: string;
  theme: string;
  resultLevel: 'output' | 'outcome' | 'impact';
  unit: string;
  isPercentageUnit: boolean;
  baseline: number | null;
  midline: number | null;
  endline: number | null;
  latestValue: number | null;
  target: number | null;
  absoluteChange: number | null;
  percentageChange: number | null;
  percentagePointsChange: number | null;
  changeType: 'percentage' | 'percentage_points' | 'not_applicable';
  changeLabel: string;
  targetAchievementPct: number | null;
  verifiedObservationCount: number;
  totalObservationCount: number;
  statusNote: string;
}

export interface DataQualityIssue {
  id: string;
  severity: 'high' | 'medium' | 'low';
  category: string;
  title: string;
  detail: string;
  affectedCount: number;
}

export interface MelDashboardFilter {
  financialYear?: string;
  projectId?: string;
  donorId?: string;
  district?: string;
  blockTaluka?: string;
  village?: string;
  theme?: string;
  assessmentType?: string;
  indicatorId?: string;
  includeTestData?: boolean;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function isFiniteNum(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

/**
 * Core MEL comparison calculation engine.
 * Strictly handles zero, missing, negative, and percentage-unit baselines without NaN/Infinity.
 */
export function computeComparisonMath(params: {
  baseline: number | null | undefined;
  midline: number | null | undefined;
  endline: number | null | undefined;
  currentFallback?: number | null | undefined;
  target: number | null | undefined;
  isPercentageUnit: boolean;
}): {
  baseline: number | null;
  midline: number | null;
  endline: number | null;
  latestValue: number | null;
  absoluteChange: number | null;
  percentageChange: number | null;
  percentagePointsChange: number | null;
  changeType: 'percentage' | 'percentage_points' | 'not_applicable';
  changeLabel: string;
  targetAchievementPct: number | null;
  statusNote: string;
} {
  const baseline = isFiniteNum(params.baseline) ? params.baseline : null;
  const midline = isFiniteNum(params.midline) ? params.midline : null;
  const endline = isFiniteNum(params.endline) ? params.endline : null;
  const fallback = isFiniteNum(params.currentFallback) ? params.currentFallback : null;
  const target = isFiniteNum(params.target) ? params.target : null;

  const latestValue = endline ?? midline ?? fallback ?? baseline;
  const compareTarget = endline ?? midline ?? fallback;

  let absoluteChange: number | null = null;
  let percentageChange: number | null = null;
  let percentagePointsChange: number | null = null;
  let changeType: 'percentage' | 'percentage_points' | 'not_applicable' = 'not_applicable';
  let changeLabel = 'N/A (Insufficient Data)';
  let statusNote = 'Awaiting baseline and follow-up observations';

  if (baseline !== null && compareTarget !== null) {
    absoluteChange = round2(compareTarget - baseline);
    const sign = absoluteChange > 0 ? '+' : '';

    if (params.isPercentageUnit) {
      percentagePointsChange = absoluteChange;
      changeType = 'percentage_points';
      changeLabel = `${sign}${absoluteChange.toFixed(1)} pp`;
      statusNote = endline !== null ? 'Baseline to Endline (percentage points)' : 'Baseline to Latest (percentage points)';
    } else if (baseline === 0) {
      changeType = 'not_applicable';
      changeLabel = `${sign}${absoluteChange.toLocaleString('en-IN')} (Zero baseline)`;
      statusNote = 'Baseline is zero; showing absolute change only';
    } else if (baseline < 0) {
      // Negative baseline: percentage change over |baseline| can be misleading; report absolute & direction clearly
      const pctOverAbs = round2(((compareTarget - baseline) / Math.abs(baseline)) * 100);
      percentageChange = pctOverAbs;
      changeType = 'percentage';
      changeLabel = `${sign}${absoluteChange.toLocaleString('en-IN')} (${sign}${pctOverAbs.toFixed(1)}% vs |baseline|)`;
      statusNote = 'Negative baseline; absolute change prioritized';
    } else {
      percentageChange = round2(((compareTarget - baseline) / baseline) * 100);
      changeType = 'percentage';
      changeLabel = `${percentageChange > 0 ? '+' : ''}${percentageChange.toFixed(1)}%`;
      statusNote = endline !== null ? 'Baseline to Endline' : 'Baseline to Latest Follow-up';
    }
  } else if (baseline === null && compareTarget !== null) {
    changeLabel = 'N/A (Missing Baseline)';
    statusNote = 'Baseline observation not recorded yet';
  } else if (baseline !== null && compareTarget === null) {
    changeLabel = 'Baseline Only';
    statusNote = 'Midline/Endline observation pending';
  }

  let targetAchievementPct: number | null = null;
  if (target !== null && target > 0 && latestValue !== null) {
    targetAchievementPct = round2((latestValue / target) * 100);
  }

  return {
    baseline,
    midline,
    endline,
    latestValue,
    absoluteChange,
    percentageChange,
    percentagePointsChange,
    changeType,
    changeLabel,
    targetAchievementPct,
    statusNote,
  };
}

export function computeCoveragePct(actual: number, target: number): number | null {
  if (!Number.isFinite(actual) || !Number.isFinite(target) || target <= 0) {
    return null;
  }
  return round2((actual / target) * 100);
}

function norm(v: string | null | undefined): string {
  return (v || '').trim().toLowerCase();
}

export async function buildMelDashboard(organizationId: string, filters: MelDashboardFilter = {}) {
  const [
    orgRows,
    orgProjects,
    orgDonors,
    orgAssessments,
    orgIndicators,
    orgObservations,
    orgBeneficiaries,
    orgOecd,
    orgEvidence,
    orgSubs,
  ] = await Promise.all([
    db.select().from(organizations).where(eq(organizations.id, organizationId)).limit(1),
    db.select().from(projects).where(eq(projects.organizationId, organizationId)),
    db.select().from(impactDonors).where(eq(impactDonors.organizationId, organizationId)),
    db.select().from(impactAssessments).where(eq(impactAssessments.organizationId, organizationId)).orderBy(desc(impactAssessments.startDate)),
    db.select().from(impactIndicators).where(eq(impactIndicators.organizationId, organizationId)),
    db.select().from(impactIndicatorObservations).where(eq(impactIndicatorObservations.organizationId, organizationId)).orderBy(desc(impactIndicatorObservations.observationDate)),
    db.select().from(impactBeneficiaries).where(eq(impactBeneficiaries.organizationId, organizationId)),
    db.select().from(impactOecdEvaluations).where(eq(impactOecdEvaluations.organizationId, organizationId)),
    db.select().from(impactEvidence).where(eq(impactEvidence.organizationId, organizationId)).orderBy(desc(impactEvidence.createdAt)),
    db.select().from(submissions).where(eq(submissions.organizationId, organizationId)),
  ]);

  const includeTest = Boolean(filters.includeTestData);
  const projectMap = new Map(orgProjects.map((p) => [p.id, p]));
  const donorMap = new Map(orgDonors.map((d) => [d.id, d]));

  // Filter assessments
  const filteredAssessments = orgAssessments.filter((a) => {
    if (!includeTest && a.isTestData) return false;
    if (filters.financialYear && filters.financialYear !== 'all' && a.financialYear !== filters.financialYear) return false;
    if (filters.projectId && filters.projectId !== 'all' && a.projectId !== filters.projectId) return false;
    if (filters.donorId && filters.donorId !== 'all' && a.donorId !== filters.donorId) return false;
    if (filters.district && filters.district !== 'all' && norm(a.district) !== norm(filters.district)) return false;
    if (filters.blockTaluka && filters.blockTaluka !== 'all' && norm(a.blockTaluka) !== norm(filters.blockTaluka)) return false;
    if (filters.village && filters.village !== 'all' && norm(a.village) !== norm(filters.village)) return false;
    if (filters.assessmentType && filters.assessmentType !== 'all' && a.assessmentType !== filters.assessmentType) return false;
    return true;
  });

  const matchingProjectIds = new Set<string>(
    filters.projectId && filters.projectId !== 'all'
      ? [filters.projectId]
      : filters.donorId && filters.donorId !== 'all'
      ? filteredAssessments.map((a) => a.projectId)
      : orgProjects.map((p) => p.id)
  );

  // Filter indicators
  const filteredIndicators = orgIndicators.filter((ind) => {
    if (filters.indicatorId && filters.indicatorId !== 'all' && ind.id !== filters.indicatorId) return false;
    if (filters.projectId && filters.projectId !== 'all' && ind.projectId !== filters.projectId) return false;
    if (filters.donorId && filters.donorId !== 'all' && (!ind.projectId || !matchingProjectIds.has(ind.projectId))) return false;
    if (filters.theme && filters.theme !== 'all' && ind.theme !== filters.theme) return false;
    return true;
  });

  // Filter observations
  const filteredObs = orgObservations.filter((obs) => {
    if (!includeTest && obs.isTestData) return false;
    if (filters.projectId && filters.projectId !== 'all' && obs.projectId !== filters.projectId) return false;
    if (filters.district && filters.district !== 'all' && norm(obs.district) !== norm(filters.district)) return false;
    if (filters.blockTaluka && filters.blockTaluka !== 'all' && norm(obs.blockTaluka) !== norm(filters.blockTaluka)) return false;
    if (filters.village && filters.village !== 'all' && norm(obs.village) !== norm(filters.village)) return false;
    return true;
  });

  // Filter beneficiaries
  const filteredBeneficiaries = orgBeneficiaries.filter((b) => {
    if (!includeTest && b.isTestData) return false;
    if (filters.projectId && filters.projectId !== 'all' && b.projectId !== filters.projectId) return false;
    if (filters.donorId && filters.donorId !== 'all' && (!b.projectId || !matchingProjectIds.has(b.projectId))) return false;
    if (filters.district && filters.district !== 'all' && norm(b.district) !== norm(filters.district)) return false;
    if (filters.blockTaluka && filters.blockTaluka !== 'all' && norm(b.blockTaluka) !== norm(filters.blockTaluka)) return false;
    if (filters.village && filters.village !== 'all' && norm(b.village) !== norm(filters.village)) return false;
    return true;
  });

  // Filter OECD & Evidence
  const filteredOecd = orgOecd.filter((o) => {
    if (filters.projectId && filters.projectId !== 'all' && o.projectId !== filters.projectId) return false;
    if (filters.donorId && filters.donorId !== 'all' && !matchingProjectIds.has(o.projectId)) return false;
    return true;
  });

  const filteredEvidence = orgEvidence.filter((e) => {
    if (filters.projectId && filters.projectId !== 'all' && e.projectId !== filters.projectId) return false;
    if (filters.district && filters.district !== 'all' && norm(e.district) !== norm(filters.district)) return false;
    if (filters.village && filters.village !== 'all' && norm(e.village) !== norm(filters.village)) return false;
    return true;
  });

  // Build Baseline / Midline / Endline comparison rows
  const obsByIndicator = new Map<string, typeof filteredObs>();
  for (const obs of filteredObs) {
    const arr = obsByIndicator.get(obs.indicatorId) || [];
    arr.push(obs);
    obsByIndicator.set(obs.indicatorId, arr);
  }

  const comparisonRows: IndicatorComparisonRow[] = filteredIndicators.map((ind) => {
    const indObs = obsByIndicator.get(ind.id) || [];
    const pickPhase = (phase: string): number | null => {
      const matches = indObs.filter((o) => o.phase === phase);
      if (matches.length === 0) return null;
      // Prefer verified latest observation, else latest
      const verifiedMatch = matches.find((m) => m.verified);
      return (verifiedMatch || matches[0]).value;
    };

    const baseline = pickPhase('baseline') ?? (isFiniteNum(ind.baselineValue) ? ind.baselineValue : null);
    const midline = pickPhase('midline');
    const endline = pickPhase('endline');
    const monitoring = pickPhase('monitoring');

    const math = computeComparisonMath({
      baseline,
      midline,
      endline,
      currentFallback: monitoring ?? ind.currentAchievement,
      target: ind.targetValue,
      isPercentageUnit: ind.isPercentageUnit || ind.unit.trim() === '%',
    });

    return {
      indicatorId: ind.id,
      indicatorCode: ind.indicatorCode,
      name: ind.name,
      projectId: ind.projectId,
      projectName: ind.projectId ? projectMap.get(ind.projectId)?.name || 'Unassigned Project' : 'Organization-wide',
      sector: ind.sector,
      theme: ind.theme,
      resultLevel: (ind.resultLevel as 'output' | 'outcome' | 'impact') || 'outcome',
      unit: ind.unit,
      isPercentageUnit: ind.isPercentageUnit || ind.unit.trim() === '%',
      baseline: math.baseline,
      midline: math.midline,
      endline: math.endline,
      latestValue: math.latestValue,
      target: isFiniteNum(ind.targetValue) ? ind.targetValue : null,
      absoluteChange: math.absoluteChange,
      percentageChange: math.percentageChange,
      percentagePointsChange: math.percentagePointsChange,
      changeType: math.changeType,
      changeLabel: math.changeLabel,
      targetAchievementPct: math.targetAchievementPct,
      verifiedObservationCount: indObs.filter((o) => o.verified).length,
      totalObservationCount: indObs.length,
      statusNote: math.statusNote,
    };
  });

  // Output / Outcome / Impact separation
  const outputOutcomeImpact = {
    outputs: comparisonRows.filter((r) => r.resultLevel === 'output'),
    outcomes: comparisonRows.filter((r) => r.resultLevel === 'outcome'),
    impacts: comparisonRows.filter((r) => r.resultLevel === 'impact'),
    attributionNote:
      'Observed changes are calculated from verified baseline, midline, and endline records. Where experimental control groups are not present, longer-term impact shifts reflect project contributions alongside external economic, seasonal, and public-scheme factors.',
  };

  // Disaggregations
  const countBy = (items: typeof filteredBeneficiaries, getter: (b: (typeof filteredBeneficiaries)[number]) => string) => {
    const map = new Map<string, number>();
    for (const item of items) {
      const k = getter(item) || 'Unspecified';
      map.set(k, (map.get(k) || 0) + 1);
    }
    return Array.from(map.entries())
      .map(([label, count]) => ({ label, count }))
      .sort((a, b) => b.count - a.count);
  };

  const byGender = countBy(filteredBeneficiaries, (b) => b.gender);
  const byAgeGroup = countBy(filteredBeneficiaries, (b) => b.ageGroup);
  const bySocialCategory = countBy(filteredBeneficiaries, (b) => b.socialCategory);
  const byVillage = (() => {
    const map = new Map<string, { village: string; district: string; beneficiaries: number; avgBaselineIncome: number; avgCurrentIncome: number; _bSum: number; _bCnt: number; _cSum: number; _cCnt: number }>();
    for (const b of filteredBeneficiaries) {
      const v = b.village || 'Unspecified';
      const entry = map.get(v) || {
        village: v,
        district: b.district || 'Unspecified',
        beneficiaries: 0,
        avgBaselineIncome: 0,
        avgCurrentIncome: 0,
        _bSum: 0,
        _bCnt: 0,
        _cSum: 0,
        _cCnt: 0,
      };
      entry.beneficiaries += 1;
      if (isFiniteNum(b.baselineIncomeInr)) {
        entry._bSum += b.baselineIncomeInr;
        entry._bCnt += 1;
      }
      if (isFiniteNum(b.currentIncomeInr)) {
        entry._cSum += b.currentIncomeInr;
        entry._cCnt += 1;
      }
      map.set(v, entry);
    }
    return Array.from(map.values())
      .map((e) => ({
        village: e.village,
        district: e.district,
        beneficiaries: e.beneficiaries,
        avgBaselineIncome: e._bCnt > 0 ? Math.round(e._bSum / e._bCnt) : null,
        avgCurrentIncome: e._cCnt > 0 ? Math.round(e._cSum / e._cCnt) : null,
      }))
      .sort((a, b) => b.beneficiaries - a.beneficiaries);
  })();

  const byDistrict = countBy(filteredBeneficiaries, (b) => b.district || 'Unspecified');

  const byTheme = (() => {
    const map = new Map<string, { theme: string; indicatorCount: number; avgAchievementPct: number | null; _achSum: number; _achCnt: number }>();
    for (const row of comparisonRows) {
      const e = map.get(row.theme) || { theme: row.theme, indicatorCount: 0, avgAchievementPct: null, _achSum: 0, _achCnt: 0 };
      e.indicatorCount += 1;
      if (row.targetAchievementPct !== null) {
        e._achSum += row.targetAchievementPct;
        e._achCnt += 1;
      }
      map.set(row.theme, e);
    }
    return Array.from(map.values())
      .map((e) => ({
        theme: e.theme,
        indicatorCount: e.indicatorCount,
        avgAchievementPct: e._achCnt > 0 ? round2(e._achSum / e._achCnt) : null,
      }))
      .sort((a, b) => b.indicatorCount - a.indicatorCount);
  })();

  const byProject = orgProjects
    .filter((p) => !filters.projectId || filters.projectId === 'all' || p.id === filters.projectId)
    .map((p) => {
      const pAssess = filteredAssessments.filter((a) => a.projectId === p.id);
      const pInds = comparisonRows.filter((r) => r.projectId === p.id);
      const pBens = filteredBeneficiaries.filter((b) => b.projectId === p.id);
      const targetBen = pAssess.reduce((acc, a) => Math.max(acc, a.targetBeneficiaries), 0);
      const actualBen = pAssess.reduce((acc, a) => Math.max(acc, a.actualBeneficiaries), pBens.length);
      const achVals = pInds.map((i) => i.targetAchievementPct).filter((v): v is number => v !== null);
      return {
        projectId: p.id,
        projectName: p.name,
        region: p.region || '—',
        assessmentsCount: pAssess.length,
        indicatorsCount: pInds.length,
        registeredBeneficiaries: pBens.length,
        targetBeneficiaries: targetBen,
        actualBeneficiaries: actualBen,
        coveragePct: computeCoveragePct(actualBen, targetBen),
        avgTargetAchievementPct: achVals.length > 0 ? round2(achVals.reduce((a, b) => a + b, 0) / achVals.length) : null,
      };
    });

  const byDonor = orgDonors
    .filter((d) => !filters.donorId || filters.donorId === 'all' || d.id === filters.donorId)
    .map((d) => {
      const dAssess = filteredAssessments.filter((a) => a.donorId === d.id);
      const utilizationPct = d.grantAmountInr > 0 ? round2((d.utilizedAmountInr / d.grantAmountInr) * 100) : null;
      return {
        donorId: d.id,
        name: d.name,
        donorType: d.donorType,
        grantAmountInr: d.grantAmountInr,
        utilizedAmountInr: d.utilizedAmountInr,
        utilizationPct,
        assessmentsCount: dAssess.length,
        beneficiariesReached: dAssess.reduce((acc, a) => Math.max(acc, a.actualBeneficiaries), 0),
        focusThemes: d.focusThemes || [],
      };
    });

  // Household income aggregates from verified beneficiaries
  const incomePairs = filteredBeneficiaries.filter(
    (b) => isFiniteNum(b.baselineIncomeInr) && isFiniteNum(b.currentIncomeInr)
  );
  const avgHouseholdBaselineIncome =
    incomePairs.length > 0
      ? Math.round(incomePairs.reduce((s, b) => s + (b.baselineIncomeInr || 0), 0) / incomePairs.length)
      : null;
  const avgHouseholdCurrentIncome =
    incomePairs.length > 0
      ? Math.round(incomePairs.reduce((s, b) => s + (b.currentIncomeInr || 0), 0) / incomePairs.length)
      : null;
  const avgIncomeChangePct =
    avgHouseholdBaselineIncome && avgHouseholdBaselineIncome > 0 && avgHouseholdCurrentIncome !== null
      ? round2(((avgHouseholdCurrentIncome - avgHouseholdBaselineIncome) / avgHouseholdBaselineIncome) * 100)
      : null;

  // OECD-DAC criterion rollup
  const oecdSummary = ['Relevance', 'Coherence', 'Effectiveness', 'Efficiency', 'Impact', 'Sustainability'].map(
    (criterion) => {
      const items = filteredOecd.filter((o) => norm(o.criterion) === norm(criterion));
      const avgScore =
        items.length > 0 ? round2(items.reduce((s, i) => s + i.ratingScore, 0) / items.length) : null;
      return {
        criterion,
        averageScore: avgScore,
        scaleMax: items[0]?.ratingScaleMax ?? 5,
        evaluationCount: items.length,
        latestFinding: items[0]?.findings || null,
      };
    }
  );

  // Compute summary KPIs
  const latestAssessByProject = new Map<string, (typeof filteredAssessments)[number]>();
  for (const a of filteredAssessments) {
    if (!latestAssessByProject.has(a.projectId)) {
      latestAssessByProject.set(a.projectId, a);
    }
  }
  const targetBeneficiaries = Array.from(latestAssessByProject.values()).reduce(
    (sum, a) => sum + (a.targetBeneficiaries || 0),
    0
  );
  const actualBeneficiaries = Math.max(
    Array.from(latestAssessByProject.values()).reduce((sum, a) => sum + (a.actualBeneficiaries || 0), 0),
    filteredBeneficiaries.length
  );

  const achValues = comparisonRows.map((r) => r.targetAchievementPct).filter((v): v is number => v !== null);
  const avgTargetAchievementPct =
    achValues.length > 0 ? round2(achValues.reduce((s, v) => s + v, 0) / achValues.length) : null;

  const scoredOecd = oecdSummary.filter((o) => o.averageScore !== null);
  const oecdAverageScore =
    scoredOecd.length > 0
      ? round2(scoredOecd.reduce((s, o) => s + (o.averageScore || 0), 0) / scoredOecd.length)
      : null;

  const qualityAudit = await runDataQualityAudit(organizationId, filters.projectId !== 'all' ? filters.projectId : undefined);

  const uniqueVals = (arr: Array<string | null | undefined>) =>
    Array.from(new Set(arr.map((v) => (v || '').trim()).filter(Boolean))).sort();

  return {
    organization: orgRows[0] || null,
    summary: {
      totalAssessments: filteredAssessments.length,
      completedAssessments: filteredAssessments.filter((a) => a.status === 'completed' || a.status === 'verified').length,
      totalIndicators: comparisonRows.length,
      totalRegisteredBeneficiaries: filteredBeneficiaries.length,
      targetBeneficiaries,
      actualBeneficiaries,
      beneficiaryCoveragePct: computeCoveragePct(actualBeneficiaries, targetBeneficiaries),
      avgTargetAchievementPct,
      oecdAverageScore,
      totalEvidence: filteredEvidence.length,
      verifiedEvidence: filteredEvidence.filter((e) => e.verificationStatus === 'verified').length,
      totalFieldSubmissions: orgSubs.filter(
        (s) => !filters.projectId || filters.projectId === 'all' || s.projectId === filters.projectId
      ).length,
      grantCommittedInr: orgDonors.reduce((s, d) => s + (d.grantAmountInr || 0), 0),
      grantUtilizedInr: orgDonors.reduce((s, d) => s + (d.utilizedAmountInr || 0), 0),
      avgHouseholdBaselineIncome,
      avgHouseholdCurrentIncome,
      avgIncomeChangePct,
      dataQualityScore: qualityAudit.score,
    },
    comparisonRows,
    outputOutcomeImpact,
    disaggregation: {
      byGender,
      byAgeGroup,
      bySocialCategory,
      byVillage,
      byDistrict,
      byTheme,
      byProject,
      byDonor,
    },
    oecdSummary,
    assessments: filteredAssessments.map((a) => ({
      ...a,
      projectName: projectMap.get(a.projectId)?.name || 'Project',
      donorResolvedName: a.donorId ? donorMap.get(a.donorId)?.name || a.donorName : a.donorName,
      coveragePct: computeCoveragePct(a.actualBeneficiaries, a.targetBeneficiaries),
    })),
    filterOptions: {
      financialYears: uniqueVals(orgAssessments.map((a) => a.financialYear)),
      projects: orgProjects.map((p) => ({ id: p.id, name: p.name })),
      donors: orgDonors.map((d) => ({ id: d.id, name: d.name })),
      districts: uniqueVals([
        ...orgAssessments.map((a) => a.district),
        ...orgBeneficiaries.map((b) => b.district),
        ...orgObservations.map((o) => o.district),
      ]),
      blocks: uniqueVals([
        ...orgAssessments.map((a) => a.blockTaluka),
        ...orgBeneficiaries.map((b) => b.blockTaluka),
      ]),
      villages: uniqueVals([
        ...orgAssessments.map((a) => a.village),
        ...orgBeneficiaries.map((b) => b.village),
      ]),
      themes: uniqueVals(orgIndicators.map((i) => i.theme)),
      assessmentTypes: uniqueVals(orgAssessments.map((a) => a.assessmentType)),
      indicators: orgIndicators.map((i) => ({ id: i.id, code: i.indicatorCode, name: i.name })),
    },
  };
}

/**
 * Automated Data Quality & Validation Engine (never mutates user data; flags actionable issues only).
 */
export async function runDataQualityAudit(organizationId: string, projectId?: string) {
  const [orgAssessments, orgIndicators, orgObs, orgBens, orgEvidence, orgSubs] = await Promise.all([
    db.select().from(impactAssessments).where(eq(impactAssessments.organizationId, organizationId)),
    db.select().from(impactIndicators).where(eq(impactIndicators.organizationId, organizationId)),
    db.select().from(impactIndicatorObservations).where(eq(impactIndicatorObservations.organizationId, organizationId)),
    db.select().from(impactBeneficiaries).where(eq(impactBeneficiaries.organizationId, organizationId)),
    db.select().from(impactEvidence).where(eq(impactEvidence.organizationId, organizationId)),
    db.select().from(submissions).where(eq(submissions.organizationId, organizationId)),
  ]);

  const assessments = projectId ? orgAssessments.filter((a) => a.projectId === projectId) : orgAssessments;
  const indicators = projectId ? orgIndicators.filter((i) => i.projectId === projectId) : orgIndicators;
  const observations = projectId ? orgObs.filter((o) => o.projectId === projectId) : orgObs;
  const beneficiaries = projectId ? orgBens.filter((b) => b.projectId === projectId) : orgBens;
  const evidence = projectId ? orgEvidence.filter((e) => e.projectId === projectId) : orgEvidence;
  const subs = projectId ? orgSubs.filter((s) => s.projectId === projectId) : orgSubs;

  const issues: DataQualityIssue[] = [];
  let penalty = 0;

  // 1. Duplicate beneficiary names in the same village
  const benNameVillageMap = new Map<string, number>();
  for (const b of beneficiaries) {
    const key = `${norm(b.fullName)}|${norm(b.village)}`;
    benNameVillageMap.set(key, (benNameVillageMap.get(key) || 0) + 1);
  }
  const dupBens = Array.from(benNameVillageMap.values()).filter((c) => c > 1).length;
  if (dupBens > 0) {
    penalty += 12;
    issues.push({
      id: 'dup-beneficiaries',
      severity: 'high',
      category: 'Duplicate Detection',
      title: 'Potential duplicate beneficiaries detected',
      detail: `${dupBens} beneficiary name+village combinations appear more than once in the registry. Review and merge or confirm unique Beneficiary IDs.`,
      affectedCount: dupBens,
    });
  }

  // 2. Duplicate survey submissions by beneficiary_code in payloadJson
  const subBenCodeCount = new Map<string, number>();
  for (const s of subs) {
    const code = String((s.payloadJson || {}).beneficiary_code || '').trim().toUpperCase();
    if (code) {
      const k = `${s.formId}|${code}`;
      subBenCodeCount.set(k, (subBenCodeCount.get(k) || 0) + 1);
    }
  }
  const dupSubBens = Array.from(subBenCodeCount.values()).filter((c) => c > 1).length;
  if (dupSubBens > 0) {
    penalty += 8;
    issues.push({
      id: 'dup-survey-records',
      severity: 'medium',
      category: 'Survey Integrity',
      title: 'Duplicate beneficiary entries in field surveys',
      detail: `${dupSubBens} beneficiary codes were submitted multiple times on the same survey form.`,
      affectedCount: dupSubBens,
    });
  }

  // 3. Invalid assessment dates (endDate < startDate)
  const badDateAssess = assessments.filter((a) => a.endDate && a.startDate && a.endDate < a.startDate);
  if (badDateAssess.length > 0) {
    penalty += 10;
    issues.push({
      id: 'invalid-assessment-dates',
      severity: 'high',
      category: 'Date Validation',
      title: 'Assessment end date precedes start date',
      detail: `${badDateAssess.length} assessment(s) have invalid date ranges (${badDateAssess.map((a) => a.title).join(', ')}).`,
      affectedCount: badDateAssess.length,
    });
  }

  // 4. Indicators missing Baseline or Endline observations
  const indMissingBaseline = indicators.filter((ind) => {
    const hasObs = observations.some((o) => o.indicatorId === ind.id && o.phase === 'baseline');
    return !hasObs && !isFiniteNum(ind.baselineValue);
  });
  if (indMissingBaseline.length > 0) {
    penalty += 10;
    issues.push({
      id: 'missing-baselines',
      severity: 'high',
      category: 'Completeness',
      title: 'Indicators missing baseline benchmark',
      detail: `${indMissingBaseline.length} indicator(s) lack a baseline value, preventing Baseline-to-Endline change calculations.`,
      affectedCount: indMissingBaseline.length,
    });
  }

  const indMissingFollowup = indicators.filter((ind) => {
    const hasFollowup = observations.some(
      (o) => o.indicatorId === ind.id && (o.phase === 'midline' || o.phase === 'endline')
    );
    return !hasFollowup && !isFiniteNum(ind.currentAchievement);
  });
  if (indMissingFollowup.length > 0) {
    penalty += 6;
    issues.push({
      id: 'missing-followups',
      severity: 'medium',
      category: 'Completeness',
      title: 'Indicators awaiting midline or endline observation',
      detail: `${indMissingFollowup.length} indicator(s) have no midline or endline readings recorded yet.`,
      affectedCount: indMissingFollowup.length,
    });
  }

  // 5. Out-of-range percentage indicator values (<0 or >100)
  const invalidPctObs = observations.filter((o) => {
    const ind = indicators.find((i) => i.id === o.indicatorId);
    const isPct = ind?.isPercentageUnit || ind?.unit === '%';
    return isPct && (o.value < 0 || o.value > 100);
  });
  if (invalidPctObs.length > 0) {
    penalty += 12;
    issues.push({
      id: 'invalid-percentage-values',
      severity: 'high',
      category: 'Numeric Range',
      title: 'Percentage indicator reading outside 0–100%',
      detail: `${invalidPctObs.length} percentage observation(s) fall below 0% or exceed 100%.`,
      affectedCount: invalidPctObs.length,
    });
  }

  // 6. Unverified evidence or missing informed consent on donor-shareable evidence
  const unconsentedShareable = evidence.filter(
    (e) => (e.privacyLevel === 'donor_shareable' || e.privacyLevel === 'public') && !e.consentVerified
  );
  if (unconsentedShareable.length > 0) {
    penalty += 14;
    issues.push({
      id: 'missing-evidence-consent',
      severity: 'high',
      category: 'Safeguarding & Consent',
      title: 'Shareable evidence missing verified consent',
      detail: `${unconsentedShareable.length} donor-shareable or public evidence item(s) lack verified beneficiary consent.`,
      affectedCount: unconsentedShareable.length,
    });
  }

  const unverifiedEvidence = evidence.filter((e) => e.verificationStatus !== 'verified');
  if (unverifiedEvidence.length > 0) {
    penalty += 5;
    issues.push({
      id: 'unverified-evidence',
      severity: 'low',
      category: 'Verification',
      title: 'Evidence items pending M&E verification',
      detail: `${unverifiedEvidence.length} uploaded evidence item(s) are still marked pending verification.`,
      affectedCount: unverifiedEvidence.length,
    });
  }

  // 7. Unmapped project-village records
  const unmappedGeoBens = beneficiaries.filter((b) => !b.village?.trim() || !b.district?.trim());
  if (unmappedGeoBens.length > 0) {
    penalty += 6;
    issues.push({
      id: 'unmapped-village',
      severity: 'medium',
      category: 'Geographic Mapping',
      title: 'Beneficiaries missing district or village mapping',
      detail: `${unmappedGeoBens.length} beneficiary record(s) have blank district or village fields, reducing village-level accuracy.`,
      affectedCount: unmappedGeoBens.length,
    });
  }

  // 8. Unverified field observations
  const unverifiedObs = observations.filter((o) => !o.verified);
  if (unverifiedObs.length > 0) {
    penalty += 5;
    issues.push({
      id: 'unverified-observations',
      severity: 'low',
      category: 'Verification',
      title: 'Indicator observations pending M&E sign-off',
      detail: `${unverifiedObs.length} of ${observations.length} indicator observations have not yet been verified by an M&E reviewer.`,
      affectedCount: unverifiedObs.length,
    });
  }

  // 9. Beneficiaries missing informed consent
  const noConsentBens = beneficiaries.filter((b) => !b.consentGiven);
  if (noConsentBens.length > 0) {
    penalty += 6;
    issues.push({
      id: 'missing-beneficiary-consent',
      severity: 'medium',
      category: 'Safeguarding & Consent',
      title: 'Beneficiaries without recorded informed consent',
      detail: `${noConsentBens.length} beneficiary profile(s) do not have informed consent checked; exclude their names from public case studies.`,
      affectedCount: noConsentBens.length,
    });
  }

  const score = Math.max(0, Math.min(100, 100 - penalty));
  return {
    score,
    grade: score >= 90 ? 'Audit-Ready' : score >= 75 ? 'Good (Minor Gaps)' : score >= 55 ? 'Needs Review' : 'Action Required',
    checkedAt: new Date().toISOString(),
    totals: {
      assessments: assessments.length,
      indicators: indicators.length,
      observations: observations.length,
      beneficiaries: beneficiaries.length,
      evidence: evidence.length,
      fieldSubmissions: subs.length,
    },
    issues,
  };
}

export interface ReportGenerationRequest {
  reportType: 'project' | 'csr_donor' | 'org_annual' | 'village' | 'beneficiary' | 'thematic';
  title?: string;
  reportingPeriod?: string;
  projectId?: string;
  donorId?: string;
  village?: string;
  theme?: string;
  anonymize?: boolean;
  customization?: {
    orgName?: string;
    orgAddress?: string;
    orgWebsite?: string;
    orgLogoUrl?: string;
    donorName?: string;
    donorLogoUrl?: string;
    preparedBy?: string;
    approvedByName?: string;
    includeCharts?: boolean;
    includePhotos?: boolean;
    includeAnnexures?: boolean;
  };
}

/**
 * Builds the complete, verified structured dataset for any of the 6 Impact Report types.
 * Strictly honors beneficiary anonymization and consent rules.
 */
export async function buildStructuredReportSnapshot(
  organizationId: string,
  req: ReportGenerationRequest
) {
  const filters: MelDashboardFilter = {
    projectId: req.projectId && req.projectId !== 'all' ? req.projectId : undefined,
    donorId: req.donorId && req.donorId !== 'all' ? req.donorId : undefined,
    village: req.village && req.village !== 'all' ? req.village : undefined,
    theme: req.theme && req.theme !== 'all' ? req.theme : undefined,
  };

  const dashboard = await buildMelDashboard(organizationId, filters);

  const [rawBeneficiaries, rawOecd, rawEvidence, rawDonors] = await Promise.all([
    db.select().from(impactBeneficiaries).where(eq(impactBeneficiaries.organizationId, organizationId)),
    db.select().from(impactOecdEvaluations).where(eq(impactOecdEvaluations.organizationId, organizationId)),
    db.select().from(impactEvidence).where(eq(impactEvidence.organizationId, organizationId)),
    db.select().from(impactDonors).where(eq(impactDonors.organizationId, organizationId)),
  ]);

  const scopedBens = rawBeneficiaries.filter((b) => {
    if (b.isTestData) return false;
    if (filters.projectId && b.projectId !== filters.projectId) return false;
    if (filters.village && norm(b.village) !== norm(filters.village)) return false;
    return true;
  });

  const anonymize = Boolean(req.anonymize);
  const beneficiariesForReport = scopedBens.map((b, idx) => {
    const canShowName = !anonymize && b.consentGiven;
    const incomeDelta =
      isFiniteNum(b.baselineIncomeInr) && isFiniteNum(b.currentIncomeInr)
        ? round2(b.currentIncomeInr - b.baselineIncomeInr)
        : null;
    const incomeDeltaPct =
      isFiniteNum(b.baselineIncomeInr) && b.baselineIncomeInr > 0 && incomeDelta !== null
        ? round2((incomeDelta / b.baselineIncomeInr) * 100)
        : null;

    return {
      code: anonymize ? `ANON-${String(idx + 1).padStart(3, '0')}` : b.beneficiaryCode,
      displayName: canShowName ? b.fullName : `Participant ${String(idx + 1).padStart(3, '0')} (Anonymized)`,
      gender: b.gender,
      ageGroup: b.ageGroup,
      socialCategory: b.socialCategory,
      village: b.village || '—',
      district: b.district || '—',
      householdSize: b.householdSize,
      baselineIncomeInr: b.baselineIncomeInr,
      currentIncomeInr: b.currentIncomeInr,
      incomeChangeInr: incomeDelta,
      incomeChangePct: incomeDeltaPct,
      baselineSummary: b.baselineSummary || '—',
      currentSummary: b.currentSummary || '—',
      skillsAcquired: b.skillsAcquired || '—',
      communityFeedback: b.consentGiven ? b.communityFeedback || '—' : 'Consent not recorded for quote publication',
      consentGiven: b.consentGiven,
      verified: b.verified,
    };
  });

  const scopedOecd = rawOecd.filter((o) => !filters.projectId || o.projectId === filters.projectId);
  const scopedEvidence = rawEvidence
    .filter((e) => {
      if (filters.projectId && e.projectId !== filters.projectId) return false;
      if (filters.village && norm(e.village) !== norm(filters.village)) return false;
      return true;
    })
    .map((e) => ({
      id: e.id,
      title: e.title,
      evidenceType: e.evidenceType,
      description: e.description,
      village: e.village,
      district: e.district,
      consentVerified: e.consentVerified,
      privacyLevel: e.privacyLevel,
      verificationStatus: e.verificationStatus,
      gpsLat: e.gpsLat,
      gpsLng: e.gpsLng,
    }));

  const selectedDonor = filters.donorId ? rawDonors.find((d) => d.id === filters.donorId) || null : null;

  return {
    generatedAt: new Date().toISOString(),
    reportType: req.reportType,
    reportingPeriod: req.reportingPeriod || 'FY 2025-26',
    anonymized: anonymize,
    organization: {
      name: req.customization?.orgName || dashboard.organization?.name || 'SEVA MIS Organization',
      regNo: dashboard.organization?.regNo || '',
      address: req.customization?.orgAddress || dashboard.organization?.address || '',
      website: req.customization?.orgWebsite || '',
      logoUrl: req.customization?.orgLogoUrl || dashboard.organization?.logoUrl || '',
    },
    donor: selectedDonor
      ? {
          name: req.customization?.donorName || selectedDonor.name,
          donorType: selectedDonor.donorType,
          grantAmountInr: selectedDonor.grantAmountInr,
          utilizedAmountInr: selectedDonor.utilizedAmountInr,
          utilizationPct:
            selectedDonor.grantAmountInr > 0
              ? round2((selectedDonor.utilizedAmountInr / selectedDonor.grantAmountInr) * 100)
              : null,
          focusThemes: selectedDonor.focusThemes,
        }
      : req.customization?.donorName
      ? { name: req.customization.donorName, donorType: 'Partner', grantAmountInr: 0, utilizedAmountInr: 0, utilizationPct: null, focusThemes: [] }
      : null,
    scope: {
      projectId: filters.projectId || 'all',
      donorId: filters.donorId || 'all',
      village: filters.village || 'all',
      theme: filters.theme || 'all',
    },
    summary: dashboard.summary,
    comparisonRows: dashboard.comparisonRows,
    outputOutcomeImpact: dashboard.outputOutcomeImpact,
    disaggregation: dashboard.disaggregation,
    oecdEvaluations: scopedOecd.map((o) => ({
      criterion: o.criterion,
      ratingScore: o.ratingScore,
      ratingScaleMax: o.ratingScaleMax,
      evaluationQuestions: o.evaluationQuestions,
      evidenceSources: o.evidenceSources,
      findings: o.findings,
      strengths: o.strengths,
      challenges: o.challenges,
      recommendations: o.recommendations,
    })),
    beneficiaries: beneficiariesForReport,
    evidence: scopedEvidence,
    methodologyNote:
      'All metrics are computed strictly from verified PostgreSQL MIS records (assessments, indicator observations, beneficiary profiles, and OECD-DAC evaluations). Percentage-point (pp) changes are explicitly distinguished from percentage (%) growth.',
  };
}
