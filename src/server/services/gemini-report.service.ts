import { GoogleGenAI, Type } from '@google/genai';
import { eq } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import { impactAiJobs, impactReportRuns } from '../../db/schema.ts';

const GEMINI_MODEL = 'gemini-4-hydrogen';

export interface StructuredAiImpactNarrative {
  executiveSummary: string;
  keyAchievements: string[];
  trendsAndPatterns: string;
  indicatorCommentary: Array<{
    indicatorCode: string;
    indicatorName: string;
    interpretation: string;
  }>;
  oecdSynthesis: string;
  gapsAndChallenges: string[];
  recommendations: string[];
  donorHighlights: string[];
  caseStudyDrafts: Array<{
    title: string;
    narrative: string;
    consentNote: string;
  }>;
  dataCompletenessNotes: string[];
  attributionDisclaimer: string;
  generatedByModel: string;
  generatedAt: string;
}

/**
 * Strips any personally identifiable names before dispatching structured metrics to Gemini.
 */
function buildAnonymizedGeminiPayload(computedData: Record<string, unknown>) {
  const beneficiaries = Array.isArray(computedData.beneficiaries)
    ? (computedData.beneficiaries as Array<Record<string, unknown>>).slice(0, 25).map((b, i) => ({
        participantRef: `P-${String(i + 1).padStart(3, '0')}`,
        gender: b.gender,
        ageGroup: b.ageGroup,
        socialCategory: b.socialCategory,
        village: b.village,
        district: b.district,
        baselineIncomeInr: b.baselineIncomeInr,
        currentIncomeInr: b.currentIncomeInr,
        incomeChangePct: b.incomeChangePct,
        baselineSummary: b.baselineSummary,
        currentSummary: b.currentSummary,
        skillsAcquired: b.skillsAcquired,
        consentGiven: Boolean(b.consentGiven),
        communityFeedback: b.consentGiven ? b.communityFeedback : null,
      }))
    : [];

  return {
    reportType: computedData.reportType,
    reportingPeriod: computedData.reportingPeriod,
    organizationName: (computedData.organization as Record<string, unknown> | undefined)?.name || 'NGO',
    donor: computedData.donor || null,
    scope: computedData.scope || {},
    summary: computedData.summary || {},
    comparisonRows: Array.isArray(computedData.comparisonRows) ? computedData.comparisonRows : [],
    disaggregation: computedData.disaggregation || {},
    oecdEvaluations: Array.isArray(computedData.oecdEvaluations) ? computedData.oecdEvaluations : [],
    beneficiariesAnonymized: beneficiaries,
    evidenceSummary: Array.isArray(computedData.evidence)
      ? (computedData.evidence as Array<Record<string, unknown>>).slice(0, 20).map((e) => ({
          title: e.title,
          type: e.evidenceType,
          village: e.village,
          verified: e.verificationStatus === 'verified',
          consentVerified: Boolean(e.consentVerified),
        }))
      : [],
  };
}

/**
 * Generates strictly grounded, audit-safe NGO impact assessment narrative via server-side Google Gemini API.
 * Never fabricates statistics; propagates real upstream API errors transparently.
 */
export async function generateGroundedImpactNarrative(params: {
  organizationId: string;
  reportRunId: string;
  userId: string;
  reportTitle: string;
  reportType: string;
  computedData: Record<string, unknown>;
}): Promise<StructuredAiImpactNarrative> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey.trim().length < 10) {
    throw new Error(
      'GEMINI_API_KEY is not configured on the server. Configure GEMINI_API_KEY in the server environment to enable AI-assisted report drafting.'
    );
  }

  const anonymizedPayload = buildAnonymizedGeminiPayload(params.computedData);
  const promptSummary = `Grounded ${params.reportType} impact narrative for "${params.reportTitle}"`;

  const [jobRow] = await db
    .insert(impactAiJobs)
    .values({
      organizationId: params.organizationId,
      reportRunId: params.reportRunId,
      modelName: GEMINI_MODEL,
      promptSummary,
      status: 'running',
      createdBy: params.userId,
    })
    .returning();

  try {
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });

    const systemInstruction = `You are a senior NGO Monitoring, Evaluation, and Learning (MEL) Specialist preparing a formal, evidence-based Impact Assessment narrative for donors, CSR boards, and government auditors.

STRICT GROUNDING & INTEGRITY RULES (MANDATORY):
1. Use ONLY the verified numbers, indicators, villages, OECD-DAC findings, and anonymized beneficiary profiles provided in the JSON input.
2. NEVER invent statistics, percentages, beneficiary counts, grant figures, quotes, villages, or case studies that are not present in the JSON input.
3. Clearly distinguish percentage-point (pp) changes from percentage (%) growth when discussing rate/percentage indicators.
4. Clearly separate Outputs, Outcomes, and Longer-Term Impacts. Do NOT claim sole causal attribution when no counterfactual or experimental control group is present in the data.
5. If a metric, baseline, endline, or financial figure is null/missing, explicitly note the data gap in dataCompletenessNotes rather than estimating.
6. Only draft caseStudyDrafts from anonymized beneficiary entries where consentGiven is true. Keep participant references anonymized (e.g., "A woman farmer in Lavharde village (P-001)").
7. Keep tone objective, crisp, board-ready, and free of exaggerated marketing hype.`;

    const response = await ai.models.generateContent({
      model: GEMINI_MODEL,
      contents: `Analyze the following verified NGO MIS dataset for report "${params.reportTitle}" (type: ${params.reportType}) and return a structured JSON narrative strictly grounded in this data:\n\n${JSON.stringify(anonymizedPayload)}`,
      config: {
        systemInstruction,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            executiveSummary: {
              type: Type.STRING,
              description: 'Concise 2-3 paragraph executive summary grounded strictly in supplied figures.',
            },
            keyAchievements: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
              description: 'Bullet list of verified achievements with exact numbers from the data.',
            },
            trendsAndPatterns: {
              type: Type.STRING,
              description: 'Analytical synthesis of baseline-to-endline shifts, village/gender patterns, and result levels.',
            },
            indicatorCommentary: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  indicatorCode: { type: Type.STRING },
                  indicatorName: { type: Type.STRING },
                  interpretation: { type: Type.STRING },
                },
                required: ['indicatorCode', 'indicatorName', 'interpretation'],
              },
            },
            oecdSynthesis: {
              type: Type.STRING,
              description: 'Objective synthesis of OECD-DAC evaluation criteria scores and findings.',
            },
            gapsAndChallenges: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
            recommendations: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
            donorHighlights: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
            caseStudyDrafts: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  title: { type: Type.STRING },
                  narrative: { type: Type.STRING },
                  consentNote: { type: Type.STRING },
                },
                required: ['title', 'narrative', 'consentNote'],
              },
            },
            dataCompletenessNotes: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
            attributionDisclaimer: {
              type: Type.STRING,
              description: 'Methodological caveat clarifying contribution vs causal attribution.',
            },
          },
          required: [
            'executiveSummary',
            'keyAchievements',
            'trendsAndPatterns',
            'indicatorCommentary',
            'oecdSynthesis',
            'gapsAndChallenges',
            'recommendations',
            'donorHighlights',
            'caseStudyDrafts',
            'dataCompletenessNotes',
            'attributionDisclaimer',
          ],
        },
      },
    });

    const rawText = response.text;
    if (!rawText) {
      throw new Error('Gemini API returned an empty response.');
    }

    const parsed = JSON.parse(rawText) as Omit<StructuredAiImpactNarrative, 'generatedByModel' | 'generatedAt'>;
    const narrative: StructuredAiImpactNarrative = {
      ...parsed,
      generatedByModel: GEMINI_MODEL,
      generatedAt: new Date().toISOString(),
    };

    await db
      .update(impactAiJobs)
      .set({
        status: 'completed',
        responseJson: narrative as unknown as Record<string, unknown>,
      })
      .where(eq(impactAiJobs.id, jobRow.id));

    await db
      .update(impactReportRuns)
      .set({
        aiNarrativeJson: narrative as unknown as Record<string, unknown>,
        approvalStatus: 'in_review',
        updatedAt: new Date(),
      })
      .where(eq(impactReportRuns.id, params.reportRunId));

    return narrative;
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Gemini AI generation failed';
    await db
      .update(impactAiJobs)
      .set({
        status: 'failed',
        errorMessage: message.slice(0, 500),
      })
      .where(eq(impactAiJobs.id, jobRow.id));
    throw new Error(`AI report drafting failed: ${message}`);
  }
}
