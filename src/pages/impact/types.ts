export const MEL_THEMES = [
  'Agriculture and Sustainable Farming',
  'Livelihood Development',
  'Women Empowerment',
  'Education',
  'Health and Nutrition',
  'Natural Resource Management',
  'Water Conservation',
  'Forest and Biodiversity Conservation',
  'Tribal Development',
  'Financial Inclusion',
  'Entrepreneurship Development',
  'Climate Resilience',
  'Community Institution Development',
  'Rights and Entitlements',
] as const;

export const ASSESSMENT_TYPES = [
  'Baseline Assessment',
  'Midline Assessment',
  'Endline Assessment',
  'Annual Impact Assessment',
  'Outcome Assessment',
  'Social Impact Assessment',
  'Thematic Assessment',
  'External Evaluation',
] as const;

export const OECD_CRITERIA = [
  'Relevance',
  'Coherence',
  'Effectiveness',
  'Efficiency',
  'Impact',
  'Sustainability',
] as const;

export const EVIDENCE_TYPES = [
  { value: 'beneficiary_photo', label: 'Beneficiary Photograph' },
  { value: 'before_after_photo', label: 'Before & After Photo' },
  { value: 'survey_record', label: 'Survey Record' },
  { value: 'attendance_sheet', label: 'Attendance Sheet' },
  { value: 'training_report', label: 'Training Report' },
  { value: 'meeting_record', label: 'Meeting Record / Minutes' },
  { value: 'case_study', label: 'Case Study' },
  { value: 'success_story', label: 'Success Story' },
  { value: 'govt_document', label: 'Government Document' },
  { value: 'video', label: 'Video Documentation' },
  { value: 'supporting_doc', label: 'Supporting Document' },
] as const;

export interface ComparisonRow {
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

export interface MelDashboardData {
  organization: {
    id: string;
    name: string;
    regNo: string;
    address: string | null;
    logoUrl: string | null;
  } | null;
  summary: {
    totalAssessments: number;
    completedAssessments: number;
    totalIndicators: number;
    totalRegisteredBeneficiaries: number;
    targetBeneficiaries: number;
    actualBeneficiaries: number;
    beneficiaryCoveragePct: number | null;
    avgTargetAchievementPct: number | null;
    oecdAverageScore: number | null;
    totalEvidence: number;
    verifiedEvidence: number;
    totalFieldSubmissions: number;
    grantCommittedInr: number;
    grantUtilizedInr: number;
    avgHouseholdBaselineIncome: number | null;
    avgHouseholdCurrentIncome: number | null;
    avgIncomeChangePct: number | null;
    dataQualityScore: number;
  };
  comparisonRows: ComparisonRow[];
  outputOutcomeImpact: {
    outputs: ComparisonRow[];
    outcomes: ComparisonRow[];
    impacts: ComparisonRow[];
    attributionNote: string;
  };
  disaggregation: {
    byGender: Array<{ label: string; count: number }>;
    byAgeGroup: Array<{ label: string; count: number }>;
    bySocialCategory: Array<{ label: string; count: number }>;
    byVillage: Array<{
      village: string;
      district: string;
      beneficiaries: number;
      avgBaselineIncome: number | null;
      avgCurrentIncome: number | null;
    }>;
    byDistrict: Array<{ label: string; count: number }>;
    byTheme: Array<{ theme: string; indicatorCount: number; avgAchievementPct: number | null }>;
    byProject: Array<{
      projectId: string;
      projectName: string;
      region: string;
      assessmentsCount: number;
      indicatorsCount: number;
      registeredBeneficiaries: number;
      targetBeneficiaries: number;
      actualBeneficiaries: number;
      coveragePct: number | null;
      avgTargetAchievementPct: number | null;
    }>;
    byDonor: Array<{
      donorId: string;
      name: string;
      donorType: string;
      grantAmountInr: number;
      utilizedAmountInr: number;
      utilizationPct: number | null;
      assessmentsCount: number;
      beneficiariesReached: number;
      focusThemes: string[];
    }>;
  };
  oecdSummary: Array<{
    criterion: string;
    averageScore: number | null;
    scaleMax: number;
    evaluationCount: number;
    latestFinding: string | null;
  }>;
  assessments: Array<{
    id: string;
    projectId: string;
    projectName: string;
    donorId: string | null;
    donorResolvedName: string | null;
    title: string;
    district: string | null;
    blockTaluka: string | null;
    village: string | null;
    assessmentType: string;
    financialYear: string;
    assessmentPeriod: string | null;
    startDate: string;
    endDate: string | null;
    objectives: string | null;
    targetBeneficiaries: number;
    actualBeneficiaries: number;
    coveragePct: number | null;
    status: string;
    assessmentTeam: string | null;
    remarks: string | null;
  }>;
  filterOptions: {
    financialYears: string[];
    projects: Array<{ id: string; name: string }>;
    donors: Array<{ id: string; name: string }>;
    districts: string[];
    blocks: string[];
    villages: string[];
    themes: string[];
    assessmentTypes: string[];
    indicators: Array<{ id: string; code: string; name: string }>;
  };
}

export function formatInr(amount: number | null | undefined): string {
  if (amount === null || amount === undefined || !Number.isFinite(amount)) return '—';
  if (amount >= 10_000_000) return `₹${(amount / 10_000_000).toFixed(2)} Cr`;
  if (amount >= 100_000) return `₹${(amount / 100_000).toFixed(2)} L`;
  return `₹${Math.round(amount).toLocaleString('en-IN')}`;
}
