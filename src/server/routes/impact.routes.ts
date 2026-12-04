import { Router } from 'express';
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
  impactReportRuns,
  projects,
} from '../../db/schema.ts';
import { hasMelPermission, type AuthRequest, type MelPermission } from '../middleware/auth.ts';
import { logAudit } from '../middleware/audit.ts';
import {
  buildMelDashboard,
  buildStructuredReportSnapshot,
  runDataQualityAudit,
  type ReportGenerationRequest,
} from '../services/mel-analytics.service.ts';
import { generateGroundedImpactNarrative } from '../services/gemini-report.service.ts';
import {
  buildImpactReportDocxBuffer,
  buildImpactReportExcelBuffer,
} from '../services/report-export.service.ts';
import { uploadReportBufferToDrive } from '../services/drive.service.ts';

const router = Router();

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isUuid(v: unknown): v is string {
  return typeof v === 'string' && UUID_RE.test(v.trim());
}

function sanitizeHttpUrl(url: unknown): string | null {
  if (typeof url !== 'string' || !url.trim()) return null;
  const trimmed = url.trim();
  if (/^https?:\/\//i.test(trimmed)) return trimmed.slice(0, 1000);
  return null;
}

function getOrgId(req: AuthRequest): string | null {
  return req.effectiveUser?.organizationId || null;
}

function requireMelPerm(perm: MelPermission) {
  return (req: AuthRequest, res: import('express').Response, next: import('express').NextFunction) => {
    const role = req.effectiveUser?.role;
    if (!hasMelPermission(role, perm)) {
      return res.status(403).json({ error: `Permission denied for action: ${perm}` });
    }
    if (!getOrgId(req)) {
      return res.status(400).json({ error: 'Select an NGO workspace to access Impact Assessment data.' });
    }
    return next();
  };
}

/* ==========================================================================
 * 1. MULTI-FILTER IMPACT ASSESSMENT DASHBOARD
 * ========================================================================== */
router.get('/dashboard', requireMelPerm('view_impact'), async (req: AuthRequest, res) => {
  try {
    const orgId = getOrgId(req)!;
    const q = req.query;
    const data = await buildMelDashboard(orgId, {
      financialYear: typeof q.financialYear === 'string' ? q.financialYear : undefined,
      projectId: typeof q.projectId === 'string' ? q.projectId : undefined,
      donorId: typeof q.donorId === 'string' ? q.donorId : undefined,
      district: typeof q.district === 'string' ? q.district : undefined,
      blockTaluka: typeof q.blockTaluka === 'string' ? q.blockTaluka : undefined,
      village: typeof q.village === 'string' ? q.village : undefined,
      theme: typeof q.theme === 'string' ? q.theme : undefined,
      assessmentType: typeof q.assessmentType === 'string' ? q.assessmentType : undefined,
      indicatorId: typeof q.indicatorId === 'string' ? q.indicatorId : undefined,
      includeTestData: q.includeTestData === 'true',
    });
    res.json(data);
  } catch (err) {
    console.error('MEL dashboard error:', err);
    res.status(500).json({ error: 'Failed to load Impact Assessment dashboard.' });
  }
});

/* ==========================================================================
 * 2. DONORS / CSR PARTNERS CRUD
 * ========================================================================== */
router.get('/donors', requireMelPerm('view_impact'), async (req: AuthRequest, res) => {
  try {
    const rows = await db
      .select()
      .from(impactDonors)
      .where(eq(impactDonors.organizationId, getOrgId(req)!))
      .orderBy(desc(impactDonors.createdAt));
    res.json(rows);
  } catch (err) {
    console.error('List donors error:', err);
    res.status(500).json({ error: 'Failed to load donors.' });
  }
});

router.post('/donors', requireMelPerm('manage_assessments'), async (req: AuthRequest, res) => {
  try {
    const orgId = getOrgId(req)!;
    const b = req.body || {};
    const name = String(b.name || '').trim();
    if (!name) return res.status(400).json({ error: 'Donor / CSR Partner name is required.' });

    const grantAmount = Number(b.grantAmountInr || 0);
    const utilizedAmount = Number(b.utilizedAmountInr || 0);
    if (!Number.isFinite(grantAmount) || grantAmount < 0 || !Number.isFinite(utilizedAmount) || utilizedAmount < 0) {
      return res.status(400).json({ error: 'Grant and utilized amounts must be non-negative numbers.' });
    }

    const [created] = await db
      .insert(impactDonors)
      .values({
        organizationId: orgId,
        name: name.slice(0, 180),
        donorType: String(b.donorType || 'CSR Partner').slice(0, 60),
        contactPerson: b.contactPerson ? String(b.contactPerson).slice(0, 120) : null,
        contactEmail: b.contactEmail ? String(b.contactEmail).slice(0, 160) : null,
        logoUrl: sanitizeHttpUrl(b.logoUrl),
        grantAmountInr: grantAmount,
        utilizedAmountInr: utilizedAmount,
        focusThemes: Array.isArray(b.focusThemes) ? b.focusThemes.map(String).slice(0, 15) : [],
        status: 'active',
      })
      .returning();

    await logAudit({
      organizationId: orgId,
      userId: req.effectiveUser?.id ?? null,
      action: 'impact.donor.create',
      entity: 'impact_donor',
      entityId: created.id,
      ip: req.ip,
      meta: { name: created.name },
    });

    res.status(201).json(created);
  } catch (err) {
    console.error('Create donor error:', err);
    res.status(500).json({ error: 'Failed to create donor partner.' });
  }
});

router.delete('/donors/:id', requireMelPerm('manage_assessments'), async (req: AuthRequest, res) => {
  try {
    if (!isUuid(req.params.id)) return res.status(400).json({ error: 'Invalid donor ID.' });
    await db
      .delete(impactDonors)
      .where(and(eq(impactDonors.id, req.params.id), eq(impactDonors.organizationId, getOrgId(req)!)));
    res.json({ deleted: true });
  } catch (err) {
    console.error('Delete donor error:', err);
    res.status(500).json({ error: 'Failed to delete donor.' });
  }
});

/* ==========================================================================
 * 3. ASSESSMENTS CRUD
 * ========================================================================== */
router.get('/assessments', requireMelPerm('view_impact'), async (req: AuthRequest, res) => {
  try {
    const rows = await db
      .select()
      .from(impactAssessments)
      .where(eq(impactAssessments.organizationId, getOrgId(req)!))
      .orderBy(desc(impactAssessments.startDate));
    res.json(rows);
  } catch (err) {
    console.error('List assessments error:', err);
    res.status(500).json({ error: 'Failed to load assessments.' });
  }
});

router.post('/assessments', requireMelPerm('manage_assessments'), async (req: AuthRequest, res) => {
  try {
    const orgId = getOrgId(req)!;
    const b = req.body || {};
    const title = String(b.title || '').trim();
    if (!title || !isUuid(b.projectId) || !b.startDate) {
      return res.status(400).json({ error: 'Assessment title, project, and start date are required.' });
    }

    // Verify project belongs to tenant
    const [proj] = await db
      .select({ id: projects.id })
      .from(projects)
      .where(and(eq(projects.id, b.projectId), eq(projects.organizationId, orgId)))
      .limit(1);
    if (!proj) return res.status(404).json({ error: 'Selected project does not belong to your organization.' });

    if (b.endDate && String(b.endDate) < String(b.startDate)) {
      return res.status(400).json({ error: 'Assessment end date cannot precede start date.' });
    }

    const [created] = await db
      .insert(impactAssessments)
      .values({
        organizationId: orgId,
        projectId: b.projectId,
        donorId: isUuid(b.donorId) ? b.donorId : null,
        title: title.slice(0, 220),
        donorName: b.donorName ? String(b.donorName).slice(0, 160) : null,
        projectLocation: b.projectLocation ? String(b.projectLocation).slice(0, 200) : null,
        district: b.district ? String(b.district).slice(0, 100) : null,
        blockTaluka: b.blockTaluka ? String(b.blockTaluka).slice(0, 100) : null,
        village: b.village ? String(b.village).slice(0, 100) : null,
        assessmentType: String(b.assessmentType || 'Baseline Assessment').slice(0, 80),
        financialYear: String(b.financialYear || 'FY 2025-26').slice(0, 30),
        assessmentPeriod: b.assessmentPeriod ? String(b.assessmentPeriod).slice(0, 80) : null,
        startDate: String(b.startDate),
        endDate: b.endDate ? String(b.endDate) : null,
        objectives: b.objectives ? String(b.objectives).slice(0, 2000) : null,
        targetBeneficiaries: Math.max(0, Math.round(Number(b.targetBeneficiaries || 0))),
        actualBeneficiaries: Math.max(0, Math.round(Number(b.actualBeneficiaries || 0))),
        status: String(b.status || 'in_progress').slice(0, 40),
        assessmentTeam: b.assessmentTeam ? String(b.assessmentTeam).slice(0, 400) : null,
        remarks: b.remarks ? String(b.remarks).slice(0, 1000) : null,
        isTestData: Boolean(b.isTestData),
        createdBy: req.effectiveUser?.id || null,
      })
      .returning();

    await logAudit({
      organizationId: orgId,
      userId: req.effectiveUser?.id ?? null,
      action: 'impact.assessment.create',
      entity: 'impact_assessment',
      entityId: created.id,
      ip: req.ip,
      meta: { title: created.title, assessmentType: created.assessmentType },
    });

    res.status(201).json(created);
  } catch (err) {
    console.error('Create assessment error:', err);
    res.status(500).json({ error: 'Failed to create assessment.' });
  }
});

router.patch('/assessments/:id', requireMelPerm('manage_assessments'), async (req: AuthRequest, res) => {
  try {
    const orgId = getOrgId(req)!;
    if (!isUuid(req.params.id)) return res.status(400).json({ error: 'Invalid assessment ID.' });
    const b = req.body || {};

    const [updated] = await db
      .update(impactAssessments)
      .set({
        status: typeof b.status === 'string' ? b.status.slice(0, 40) : undefined,
        actualBeneficiaries:
          b.actualBeneficiaries !== undefined ? Math.max(0, Math.round(Number(b.actualBeneficiaries))) : undefined,
        remarks: typeof b.remarks === 'string' ? b.remarks.slice(0, 1000) : undefined,
        updatedAt: new Date(),
      })
      .where(and(eq(impactAssessments.id, req.params.id), eq(impactAssessments.organizationId, orgId)))
      .returning();

    if (!updated) return res.status(404).json({ error: 'Assessment not found.' });
    res.json(updated);
  } catch (err) {
    console.error('Update assessment error:', err);
    res.status(500).json({ error: 'Failed to update assessment.' });
  }
});

router.delete('/assessments/:id', requireMelPerm('manage_assessments'), async (req: AuthRequest, res) => {
  try {
    if (!isUuid(req.params.id)) return res.status(400).json({ error: 'Invalid assessment ID.' });
    await db
      .delete(impactAssessments)
      .where(and(eq(impactAssessments.id, req.params.id), eq(impactAssessments.organizationId, getOrgId(req)!)));
    res.json({ deleted: true });
  } catch (err) {
    console.error('Delete assessment error:', err);
    res.status(500).json({ error: 'Failed to delete assessment.' });
  }
});

/* ==========================================================================
 * 4. DYNAMIC INDICATOR MANAGEMENT & OBSERVATIONS
 * ========================================================================== */
router.get('/indicators', requireMelPerm('view_impact'), async (req: AuthRequest, res) => {
  try {
    const rows = await db
      .select()
      .from(impactIndicators)
      .where(eq(impactIndicators.organizationId, getOrgId(req)!))
      .orderBy(desc(impactIndicators.createdAt));
    res.json(rows);
  } catch (err) {
    console.error('List indicators error:', err);
    res.status(500).json({ error: 'Failed to load indicators.' });
  }
});

router.post('/indicators', requireMelPerm('manage_indicators'), async (req: AuthRequest, res) => {
  try {
    const orgId = getOrgId(req)!;
    const b = req.body || {};
    const name = String(b.name || '').trim();
    const indicatorCode = String(b.indicatorCode || '').trim().toUpperCase();
    if (!name || !indicatorCode) {
      return res.status(400).json({ error: 'Indicator Name and Indicator Code are required.' });
    }

    const toOptNum = (v: unknown) => (v === '' || v === null || v === undefined ? null : Number.isFinite(Number(v)) ? Number(v) : null);

    const [created] = await db
      .insert(impactIndicators)
      .values({
        organizationId: orgId,
        projectId: isUuid(b.projectId) ? b.projectId : null,
        indicatorCode: indicatorCode.slice(0, 40),
        name: name.slice(0, 220),
        sector: String(b.sector || 'Rural Development').slice(0, 100),
        theme: String(b.theme || 'Livelihood Development').slice(0, 120),
        resultLevel: ['output', 'outcome', 'impact'].includes(b.resultLevel) ? b.resultLevel : 'outcome',
        definition: b.definition ? String(b.definition).slice(0, 1000) : null,
        unit: String(b.unit || 'Count').slice(0, 40),
        isPercentageUnit: Boolean(b.isPercentageUnit || String(b.unit || '').trim() === '%'),
        direction: b.direction === 'lower_is_better' ? 'lower_is_better' : 'higher_is_better',
        baselineValue: toOptNum(b.baselineValue),
        targetValue: toOptNum(b.targetValue),
        currentAchievement: toOptNum(b.currentAchievement),
        dataSource: b.dataSource ? String(b.dataSource).slice(0, 200) : null,
        collectionMethod: b.collectionMethod ? String(b.collectionMethod).slice(0, 200) : null,
        frequency: String(b.frequency || 'Quarterly').slice(0, 60),
        disaggGender: b.disaggGender !== false,
        disaggSocialCategory: Boolean(b.disaggSocialCategory),
        disaggAgeGroup: Boolean(b.disaggAgeGroup),
        disaggGeographic: b.disaggGeographic !== false,
        verificationMethod: b.verificationMethod ? String(b.verificationMethod).slice(0, 300) : null,
        mappedFormId: isUuid(b.mappedFormId) ? b.mappedFormId : null,
        mappedFieldKey: b.mappedFieldKey ? String(b.mappedFieldKey).slice(0, 80) : null,
        createdBy: req.effectiveUser?.id || null,
      })
      .returning();

    res.status(201).json(created);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : '';
    if (msg.includes('uq_impact_indicators_org_code')) {
      return res.status(409).json({ error: 'An indicator with this code already exists in your organization.' });
    }
    console.error('Create indicator error:', err);
    res.status(500).json({ error: 'Failed to create indicator.' });
  }
});

router.delete('/indicators/:id', requireMelPerm('manage_indicators'), async (req: AuthRequest, res) => {
  try {
    if (!isUuid(req.params.id)) return res.status(400).json({ error: 'Invalid indicator ID.' });
    await db
      .delete(impactIndicators)
      .where(and(eq(impactIndicators.id, req.params.id), eq(impactIndicators.organizationId, getOrgId(req)!)));
    res.json({ deleted: true });
  } catch (err) {
    console.error('Delete indicator error:', err);
    res.status(500).json({ error: 'Failed to delete indicator.' });
  }
});

router.get('/observations', requireMelPerm('view_impact'), async (req: AuthRequest, res) => {
  try {
    const rows = await db
      .select()
      .from(impactIndicatorObservations)
      .where(eq(impactIndicatorObservations.organizationId, getOrgId(req)!))
      .orderBy(desc(impactIndicatorObservations.observationDate));
    res.json(rows);
  } catch (err) {
    console.error('List observations error:', err);
    res.status(500).json({ error: 'Failed to load observations.' });
  }
});

router.post('/observations', requireMelPerm('record_observations'), async (req: AuthRequest, res) => {
  try {
    const orgId = getOrgId(req)!;
    const b = req.body || {};
    if (!isUuid(b.indicatorId) || !b.observationDate || b.value === undefined || b.value === '') {
      return res.status(400).json({ error: 'Indicator, date, and numeric value are required.' });
    }
    const numVal = Number(b.value);
    if (!Number.isFinite(numVal)) {
      return res.status(400).json({ error: 'Observation value must be a valid number.' });
    }

    const [ind] = await db
      .select()
      .from(impactIndicators)
      .where(and(eq(impactIndicators.id, b.indicatorId), eq(impactIndicators.organizationId, orgId)))
      .limit(1);
    if (!ind) return res.status(404).json({ error: 'Indicator not found.' });

    const phase = ['baseline', 'midline', 'endline', 'monitoring'].includes(b.phase) ? b.phase : 'monitoring';

    const [created] = await db
      .insert(impactIndicatorObservations)
      .values({
        organizationId: orgId,
        indicatorId: ind.id,
        assessmentId: isUuid(b.assessmentId) ? b.assessmentId : null,
        projectId: isUuid(b.projectId) ? b.projectId : ind.projectId,
        phase,
        observationDate: String(b.observationDate),
        value: numVal,
        district: b.district ? String(b.district).slice(0, 100) : null,
        blockTaluka: b.blockTaluka ? String(b.blockTaluka).slice(0, 100) : null,
        village: b.village ? String(b.village).slice(0, 100) : null,
        sampleSize: Math.max(0, Math.round(Number(b.sampleSize || 0))),
        verified: Boolean(b.verified) && hasMelPermission(req.effectiveUser?.role, 'verify_data'),
        verifiedBy: Boolean(b.verified) && hasMelPermission(req.effectiveUser?.role, 'verify_data') ? req.effectiveUser?.id || null : null,
        sourceNotes: b.sourceNotes ? String(b.sourceNotes).slice(0, 800) : null,
        isTestData: Boolean(b.isTestData),
        createdBy: req.effectiveUser?.id || null,
      })
      .returning();

    // Update indicator baseline/current summary fields cleanly
    if (phase === 'baseline') {
      await db
        .update(impactIndicators)
        .set({ baselineValue: numVal, updatedAt: new Date() })
        .where(eq(impactIndicators.id, ind.id));
    } else {
      await db
        .update(impactIndicators)
        .set({ currentAchievement: numVal, updatedAt: new Date() })
        .where(eq(impactIndicators.id, ind.id));
    }

    res.status(201).json(created);
  } catch (err) {
    console.error('Create observation error:', err);
    res.status(500).json({ error: 'Failed to record indicator observation.' });
  }
});

router.patch('/observations/:id/verify', requireMelPerm('verify_data'), async (req: AuthRequest, res) => {
  try {
    if (!isUuid(req.params.id)) return res.status(400).json({ error: 'Invalid observation ID.' });
    const [updated] = await db
      .update(impactIndicatorObservations)
      .set({ verified: true, verifiedBy: req.effectiveUser?.id || null })
      .where(
        and(
          eq(impactIndicatorObservations.id, req.params.id),
          eq(impactIndicatorObservations.organizationId, getOrgId(req)!)
        )
      )
      .returning();
    if (!updated) return res.status(404).json({ error: 'Observation not found.' });
    res.json(updated);
  } catch (err) {
    console.error('Verify observation error:', err);
    res.status(500).json({ error: 'Failed to verify observation.' });
  }
});

/* ==========================================================================
 * 5. BENEFICIARIES REGISTER (PRIVACY & CONSENT-AWARE)
 * ========================================================================== */
router.get('/beneficiaries', requireMelPerm('view_impact'), async (req: AuthRequest, res) => {
  try {
    const rows = await db
      .select()
      .from(impactBeneficiaries)
      .where(eq(impactBeneficiaries.organizationId, getOrgId(req)!))
      .orderBy(desc(impactBeneficiaries.createdAt));

    // Donor viewers only see anonymized participant references unless consent is verified
    if (req.effectiveUser?.role === 'DONOR_VIEWER') {
      return res.json(
        rows.map((r, i) => ({
          ...r,
          fullName: r.consentGiven ? r.fullName : `Participant ${String(i + 1).padStart(3, '0')} (Anonymized)`,
        }))
      );
    }
    res.json(rows);
  } catch (err) {
    console.error('List beneficiaries error:', err);
    res.status(500).json({ error: 'Failed to load beneficiaries.' });
  }
});

router.post('/beneficiaries', requireMelPerm('record_observations'), async (req: AuthRequest, res) => {
  try {
    const orgId = getOrgId(req)!;
    const b = req.body || {};
    const code = String(b.beneficiaryCode || '').trim().toUpperCase();
    const fullName = String(b.fullName || '').trim();
    if (!code || !fullName) {
      return res.status(400).json({ error: 'Unique Beneficiary Code and Full Name are required.' });
    }

    const optNum = (v: unknown) => (v === '' || v === null || v === undefined ? null : Number.isFinite(Number(v)) ? Number(v) : null);

    const [created] = await db
      .insert(impactBeneficiaries)
      .values({
        organizationId: orgId,
        projectId: isUuid(b.projectId) ? b.projectId : null,
        beneficiaryCode: code.slice(0, 50),
        fullName: fullName.slice(0, 160),
        gender: ['Female', 'Male', 'Other'].includes(b.gender) ? b.gender : 'Female',
        ageGroup: String(b.ageGroup || '26-45').slice(0, 20),
        socialCategory: String(b.socialCategory || 'General').slice(0, 40),
        district: b.district ? String(b.district).slice(0, 100) : null,
        blockTaluka: b.blockTaluka ? String(b.blockTaluka).slice(0, 100) : null,
        village: b.village ? String(b.village).slice(0, 100) : null,
        householdSize: Math.max(1, Math.min(30, Math.round(Number(b.householdSize || 4)))),
        baselineIncomeInr: optNum(b.baselineIncomeInr),
        currentIncomeInr: optNum(b.currentIncomeInr),
        baselineSummary: b.baselineSummary ? String(b.baselineSummary).slice(0, 600) : null,
        currentSummary: b.currentSummary ? String(b.currentSummary).slice(0, 600) : null,
        skillsAcquired: b.skillsAcquired ? String(b.skillsAcquired).slice(0, 400) : null,
        communityFeedback: b.communityFeedback ? String(b.communityFeedback).slice(0, 600) : null,
        consentGiven: Boolean(b.consentGiven),
        consentDate: b.consentGiven ? String(b.consentDate || new Date().toISOString().slice(0, 10)) : null,
        verified: Boolean(b.verified) && hasMelPermission(req.effectiveUser?.role, 'verify_data'),
        isTestData: Boolean(b.isTestData),
      })
      .returning();

    res.status(201).json(created);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : '';
    if (msg.includes('uq_impact_beneficiaries_org_code')) {
      return res.status(409).json({ error: 'Duplicate Beneficiary Code detected in your organization.' });
    }
    console.error('Create beneficiary error:', err);
    res.status(500).json({ error: 'Failed to register beneficiary.' });
  }
});

/* ==========================================================================
 * 6. OECD-DAC EVALUATION FRAMEWORK
 * ========================================================================== */
router.get('/oecd', requireMelPerm('view_impact'), async (req: AuthRequest, res) => {
  try {
    const rows = await db
      .select()
      .from(impactOecdEvaluations)
      .where(eq(impactOecdEvaluations.organizationId, getOrgId(req)!))
      .orderBy(desc(impactOecdEvaluations.updatedAt));
    res.json(rows);
  } catch (err) {
    console.error('List OECD error:', err);
    res.status(500).json({ error: 'Failed to load OECD-DAC evaluations.' });
  }
});

router.post('/oecd', requireMelPerm('manage_oecd'), async (req: AuthRequest, res) => {
  try {
    const orgId = getOrgId(req)!;
    const b = req.body || {};
    if (!isUuid(b.projectId) || !b.criterion) {
      return res.status(400).json({ error: 'Project and OECD-DAC criterion are required.' });
    }
    const ratingScore = Math.max(0, Math.min(5, Number(b.ratingScore || 3)));

    const [created] = await db
      .insert(impactOecdEvaluations)
      .values({
        organizationId: orgId,
        assessmentId: isUuid(b.assessmentId) ? b.assessmentId : null,
        projectId: b.projectId,
        criterion: String(b.criterion).slice(0, 40),
        evaluationQuestions: b.evaluationQuestions ? String(b.evaluationQuestions).slice(0, 1500) : null,
        indicatorsText: b.indicatorsText ? String(b.indicatorsText).slice(0, 800) : null,
        evidenceSources: b.evidenceSources ? String(b.evidenceSources).slice(0, 800) : null,
        findings: b.findings ? String(b.findings).slice(0, 2000) : null,
        ratingScore,
        ratingScaleMax: 5,
        strengths: b.strengths ? String(b.strengths).slice(0, 1000) : null,
        challenges: b.challenges ? String(b.challenges).slice(0, 1000) : null,
        recommendations: b.recommendations ? String(b.recommendations).slice(0, 1200) : null,
        evaluatedBy: req.effectiveUser?.id || null,
      })
      .returning();

    res.status(201).json(created);
  } catch (err) {
    console.error('Save OECD error:', err);
    res.status(500).json({ error: 'Failed to save OECD-DAC evaluation.' });
  }
});

router.delete('/oecd/:id', requireMelPerm('manage_oecd'), async (req: AuthRequest, res) => {
  try {
    if (!isUuid(req.params.id)) return res.status(400).json({ error: 'Invalid evaluation ID.' });
    await db
      .delete(impactOecdEvaluations)
      .where(and(eq(impactOecdEvaluations.id, req.params.id), eq(impactOecdEvaluations.organizationId, getOrgId(req)!)));
    res.json({ deleted: true });
  } catch (err) {
    console.error('Delete OECD error:', err);
    res.status(500).json({ error: 'Failed to delete OECD evaluation.' });
  }
});

/* ==========================================================================
 * 7. EVIDENCE & DOCUMENTATION MANAGER
 * ========================================================================== */
router.get('/evidence', requireMelPerm('view_impact'), async (req: AuthRequest, res) => {
  try {
    const rows = await db
      .select()
      .from(impactEvidence)
      .where(eq(impactEvidence.organizationId, getOrgId(req)!))
      .orderBy(desc(impactEvidence.createdAt));
    res.json(rows);
  } catch (err) {
    console.error('List evidence error:', err);
    res.status(500).json({ error: 'Failed to load evidence records.' });
  }
});

router.post('/evidence', requireMelPerm('manage_evidence'), async (req: AuthRequest, res) => {
  try {
    const orgId = getOrgId(req)!;
    const b = req.body || {};
    const title = String(b.title || '').trim();
    if (!title) return res.status(400).json({ error: 'Evidence title is required.' });

    const privacyLevel = ['public', 'donor_shareable', 'internal', 'confidential'].includes(b.privacyLevel)
      ? b.privacyLevel
      : 'internal';

    const [created] = await db
      .insert(impactEvidence)
      .values({
        organizationId: orgId,
        projectId: isUuid(b.projectId) ? b.projectId : null,
        assessmentId: isUuid(b.assessmentId) ? b.assessmentId : null,
        indicatorId: isUuid(b.indicatorId) ? b.indicatorId : null,
        beneficiaryId: isUuid(b.beneficiaryId) ? b.beneficiaryId : null,
        evidenceType: String(b.evidenceType || 'supporting_doc').slice(0, 60),
        title: title.slice(0, 220),
        description: b.description ? String(b.description).slice(0, 1500) : null,
        village: b.village ? String(b.village).slice(0, 100) : null,
        district: b.district ? String(b.district).slice(0, 100) : null,
        fileUrl: sanitizeHttpUrl(b.fileUrl),
        fileName: b.fileName ? String(b.fileName).slice(0, 200) : null,
        fileMime: b.fileMime ? String(b.fileMime).slice(0, 100) : null,
        gpsLat: Number.isFinite(Number(b.gpsLat)) && b.gpsLat !== '' ? Number(b.gpsLat) : null,
        gpsLng: Number.isFinite(Number(b.gpsLng)) && b.gpsLng !== '' ? Number(b.gpsLng) : null,
        consentVerified: Boolean(b.consentVerified),
        privacyLevel,
        verificationStatus: 'pending',
        uploadedBy: req.effectiveUser?.id || null,
      })
      .returning();

    res.status(201).json(created);
  } catch (err) {
    console.error('Create evidence error:', err);
    res.status(500).json({ error: 'Failed to save evidence record.' });
  }
});

router.patch('/evidence/:id/verify', requireMelPerm('verify_data'), async (req: AuthRequest, res) => {
  try {
    if (!isUuid(req.params.id)) return res.status(400).json({ error: 'Invalid evidence ID.' });
    const status = ['verified', 'flagged', 'pending'].includes(req.body?.verificationStatus)
      ? req.body.verificationStatus
      : 'verified';
    const [updated] = await db
      .update(impactEvidence)
      .set({
        verificationStatus: status,
        consentVerified: req.body?.consentVerified !== undefined ? Boolean(req.body.consentVerified) : undefined,
      })
      .where(and(eq(impactEvidence.id, req.params.id), eq(impactEvidence.organizationId, getOrgId(req)!)))
      .returning();
    if (!updated) return res.status(404).json({ error: 'Evidence item not found.' });
    res.json(updated);
  } catch (err) {
    console.error('Verify evidence error:', err);
    res.status(500).json({ error: 'Failed to update evidence verification.' });
  }
});

router.delete('/evidence/:id', requireMelPerm('manage_evidence'), async (req: AuthRequest, res) => {
  try {
    if (!isUuid(req.params.id)) return res.status(400).json({ error: 'Invalid evidence ID.' });
    await db
      .delete(impactEvidence)
      .where(and(eq(impactEvidence.id, req.params.id), eq(impactEvidence.organizationId, getOrgId(req)!)));
    res.json({ deleted: true });
  } catch (err) {
    console.error('Delete evidence error:', err);
    res.status(500).json({ error: 'Failed to delete evidence.' });
  }
});

/* ==========================================================================
 * 8. DATA QUALITY AUDIT ENGINE
 * ========================================================================== */
router.get('/data-quality', requireMelPerm('view_impact'), async (req: AuthRequest, res) => {
  try {
    const projectId = typeof req.query.projectId === 'string' && req.query.projectId !== 'all' ? req.query.projectId : undefined;
    const audit = await runDataQualityAudit(getOrgId(req)!, projectId);
    res.json(audit);
  } catch (err) {
    console.error('Data quality audit error:', err);
    res.status(500).json({ error: 'Failed to run data quality audit.' });
  }
});

/* ==========================================================================
 * 9. AUTOMATED IMPACT REPORT GENERATOR, GEMINI AI DRAFT, APPROVAL & EXPORTS
 * ========================================================================== */
router.get('/reports', requireMelPerm('view_impact'), async (req: AuthRequest, res) => {
  try {
    const rows = await db
      .select()
      .from(impactReportRuns)
      .where(eq(impactReportRuns.organizationId, getOrgId(req)!))
      .orderBy(desc(impactReportRuns.createdAt))
      .limit(30);
    res.json(rows);
  } catch (err) {
    console.error('List impact reports error:', err);
    res.status(500).json({ error: 'Failed to load impact reports.' });
  }
});

router.post('/reports/generate', requireMelPerm('generate_reports'), async (req: AuthRequest, res) => {
  try {
    const orgId = getOrgId(req)!;
    const b = req.body || {};
    const validTypes = ['project', 'csr_donor', 'org_annual', 'village', 'beneficiary', 'thematic'] as const;
    const reportType = validTypes.includes(b.reportType) ? b.reportType : 'project';

    const defaultTitles: Record<typeof reportType, string> = {
      project: 'Project-Wise Impact Assessment Report',
      csr_donor: 'CSR & Donor Impact Report',
      org_annual: 'Organization Annual Impact Report',
      village: 'Village-Wise Impact Assessment Report',
      beneficiary: 'Beneficiary-Wise Impact Report',
      thematic: 'Thematic Impact Assessment Report',
    };

    const genReq: ReportGenerationRequest = {
      reportType,
      title: String(b.title || defaultTitles[reportType]).trim().slice(0, 220),
      reportingPeriod: String(b.reportingPeriod || 'FY 2025-26').slice(0, 60),
      projectId: isUuid(b.projectId) ? b.projectId : undefined,
      donorId: isUuid(b.donorId) ? b.donorId : undefined,
      village: typeof b.village === 'string' && b.village !== 'all' ? b.village : undefined,
      theme: typeof b.theme === 'string' && b.theme !== 'all' ? b.theme : undefined,
      anonymize: Boolean(b.anonymize),
      customization: {
        orgName: b.customization?.orgName ? String(b.customization.orgName).slice(0, 180) : undefined,
        orgAddress: b.customization?.orgAddress ? String(b.customization.orgAddress).slice(0, 260) : undefined,
        orgWebsite: sanitizeHttpUrl(b.customization?.orgWebsite) || undefined,
        orgLogoUrl: sanitizeHttpUrl(b.customization?.orgLogoUrl) || undefined,
        donorName: b.customization?.donorName ? String(b.customization.donorName).slice(0, 160) : undefined,
        donorLogoUrl: sanitizeHttpUrl(b.customization?.donorLogoUrl) || undefined,
        preparedBy: b.customization?.preparedBy ? String(b.customization.preparedBy).slice(0, 120) : req.effectiveUser?.name,
        approvedByName: b.customization?.approvedByName ? String(b.customization.approvedByName).slice(0, 120) : undefined,
        includeCharts: b.customization?.includeCharts !== false,
        includePhotos: b.customization?.includePhotos !== false,
        includeAnnexures: b.customization?.includeAnnexures !== false,
      },
    };

    const snapshot = await buildStructuredReportSnapshot(orgId, genReq);

    const [saved] = await db
      .insert(impactReportRuns)
      .values({
        organizationId: orgId,
        projectId: genReq.projectId || null,
        donorId: genReq.donorId || null,
        reportType: genReq.reportType,
        title: genReq.title!,
        reportingPeriod: genReq.reportingPeriod!,
        scopeParamsJson: {
          projectId: genReq.projectId || 'all',
          donorId: genReq.donorId || 'all',
          village: genReq.village || 'all',
          theme: genReq.theme || 'all',
          anonymize: genReq.anonymize,
        },
        customizationJson: (genReq.customization || {}) as Record<string, unknown>,
        computedDataJson: snapshot as unknown as Record<string, unknown>,
        aiNarrativeJson: null,
        approvalStatus: 'draft',
        createdBy: req.effectiveUser?.id || null,
      })
      .returning();

    await logAudit({
      organizationId: orgId,
      userId: req.effectiveUser?.id ?? null,
      action: 'impact.report.generate',
      entity: 'impact_report_run',
      entityId: saved.id,
      ip: req.ip,
      meta: { reportType: saved.reportType, title: saved.title, anonymized: genReq.anonymize },
    });

    res.status(201).json(saved);
  } catch (err) {
    console.error('Generate impact report error:', err);
    res.status(500).json({ error: 'Failed to generate impact report.' });
  }
});

router.post('/reports/:id/ai-draft', requireMelPerm('generate_reports'), async (req: AuthRequest, res) => {
  try {
    const orgId = getOrgId(req)!;
    if (!isUuid(req.params.id)) return res.status(400).json({ error: 'Invalid report ID.' });

    const [report] = await db
      .select()
      .from(impactReportRuns)
      .where(and(eq(impactReportRuns.id, req.params.id), eq(impactReportRuns.organizationId, orgId)))
      .limit(1);

    if (!report) return res.status(404).json({ error: 'Impact report not found.' });

    const narrative = await generateGroundedImpactNarrative({
      organizationId: orgId,
      reportRunId: report.id,
      userId: req.effectiveUser!.id,
      reportTitle: report.title,
      reportType: report.reportType,
      computedData: report.computedDataJson || {},
    });

    await logAudit({
      organizationId: orgId,
      userId: req.effectiveUser?.id ?? null,
      action: 'impact.report.ai_draft',
      entity: 'impact_report_run',
      entityId: report.id,
      ip: req.ip,
      meta: { model: narrative.generatedByModel },
    });

    const [refreshed] = await db
      .select()
      .from(impactReportRuns)
      .where(eq(impactReportRuns.id, report.id))
      .limit(1);

    res.json({ report: refreshed, narrative });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'AI narrative generation failed.';
    console.error('Gemini AI draft error:', err);
    res.status(502).json({ error: msg });
  }
});

router.patch('/reports/:id/approval', requireMelPerm('approve_reports'), async (req: AuthRequest, res) => {
  try {
    const orgId = getOrgId(req)!;
    if (!isUuid(req.params.id)) return res.status(400).json({ error: 'Invalid report ID.' });

    const status = ['draft', 'in_review', 'approved', 'published'].includes(req.body?.approvalStatus)
      ? req.body.approvalStatus
      : 'approved';

    const [updated] = await db
      .update(impactReportRuns)
      .set({
        approvalStatus: status,
        reviewNotes: typeof req.body?.reviewNotes === 'string' ? req.body.reviewNotes.slice(0, 1000) : undefined,
        approvedBy: status === 'approved' || status === 'published' ? req.effectiveUser?.id || null : null,
        approvedAt: status === 'approved' || status === 'published' ? new Date() : null,
        updatedAt: new Date(),
      })
      .where(and(eq(impactReportRuns.id, req.params.id), eq(impactReportRuns.organizationId, orgId)))
      .returning();

    if (!updated) return res.status(404).json({ error: 'Report not found.' });

    await logAudit({
      organizationId: orgId,
      userId: req.effectiveUser?.id ?? null,
      action: 'impact.report.approval',
      entity: 'impact_report_run',
      entityId: updated.id,
      ip: req.ip,
      meta: { approvalStatus: status },
    });

    res.json(updated);
  } catch (err) {
    console.error('Report approval error:', err);
    res.status(500).json({ error: 'Failed to update report approval status.' });
  }
});

router.get('/reports/:id/export', requireMelPerm('view_impact'), async (req: AuthRequest, res) => {
  try {
    const orgId = getOrgId(req)!;
    if (!isUuid(req.params.id)) return res.status(400).json({ error: 'Invalid report ID.' });

    const [report] = await db
      .select()
      .from(impactReportRuns)
      .where(and(eq(impactReportRuns.id, req.params.id), eq(impactReportRuns.organizationId, orgId)))
      .limit(1);

    if (!report) return res.status(404).json({ error: 'Report not found.' });

    const format = req.query.format === 'docx' ? 'docx' : 'xlsx';
    const safeName = report.title.replace(/[^a-z0-9]+/gi, '_').slice(0, 60);

    if (format === 'docx') {
      const buf = await buildImpactReportDocxBuffer(report);
      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      );
      res.setHeader('Content-Disposition', `attachment; filename="${safeName}.docx"`);
      return res.send(buf);
    }

    const buf = await buildImpactReportExcelBuffer(report);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${safeName}.xlsx"`);
    return res.send(buf);
  } catch (err) {
    console.error('Report export error:', err);
    res.status(500).json({ error: 'Failed to export report.' });
  }
});

router.post('/reports/:id/backup-drive', requireMelPerm('generate_reports'), async (req: AuthRequest, res) => {
  try {
    const orgId = getOrgId(req)!;
    if (!isUuid(req.params.id)) return res.status(400).json({ error: 'Invalid report ID.' });

    const [report] = await db
      .select()
      .from(impactReportRuns)
      .where(and(eq(impactReportRuns.id, req.params.id), eq(impactReportRuns.organizationId, orgId)))
      .limit(1);

    if (!report) return res.status(404).json({ error: 'Report not found.' });

    const format = req.body?.format === 'xlsx' ? 'xlsx' : 'docx';
    const safeName = `${report.title.replace(/[^a-z0-9]+/gi, '_').slice(0, 50)}_${new Date().toISOString().slice(0, 10)}.${format}`;
    const buffer =
      format === 'xlsx' ? await buildImpactReportExcelBuffer(report) : await buildImpactReportDocxBuffer(report);
    const mimeType =
      format === 'xlsx'
        ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

    const uploaded = await uploadReportBufferToDrive({
      organizationId: orgId,
      userId: req.effectiveUser!.id,
      projectId: report.projectId,
      reportRunId: report.id,
      fileName: safeName,
      mimeType,
      buffer,
      liveAccessToken: req.googleAccessToken,
      ip: req.ip,
    });

    await db
      .update(impactReportRuns)
      .set({ driveFileId: uploaded.driveFileId, updatedAt: new Date() })
      .where(eq(impactReportRuns.id, report.id));

    res.json({ backedUp: true, fileName: safeName, ...uploaded });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Google Drive backup failed.';
    console.error('Report Drive backup error:', err);
    res.status(400).json({ error: msg });
  }
});

export default router;
