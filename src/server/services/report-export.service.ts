import ExcelJS from 'exceljs';
import {
  AlignmentType,
  BorderStyle,
  Document,
  Footer,
  Header,
  HeadingLevel,
  Packer,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';

export interface ExportableReportRun {
  id: string;
  reportType: string;
  title: string;
  reportingPeriod: string;
  approvalStatus: string;
  approvedAt?: Date | string | null;
  customizationJson: Record<string, unknown>;
  computedDataJson: Record<string, unknown>;
  aiNarrativeJson: Record<string, unknown> | null;
  createdAt: Date | string;
}

function fmtNum(v: unknown): string {
  if (v === null || v === undefined || v === '') return '—';
  if (typeof v === 'number' && Number.isFinite(v)) {
    return v.toLocaleString('en-IN');
  }
  return String(v);
}

function fmtPct(v: unknown): string {
  if (typeof v === 'number' && Number.isFinite(v)) {
    return `${v.toFixed(1)}%`;
  }
  return '—';
}

/**
 * Generates a formatted multi-sheet Excel (.xlsx) workbook for an Impact Assessment Report.
 */
export async function buildImpactReportExcelBuffer(report: ExportableReportRun): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'SEVA MIS';
  wb.created = new Date();

  const data = report.computedDataJson || {};
  const org = (data.organization as Record<string, unknown>) || {};
  const donor = (data.donor as Record<string, unknown>) || null;
  const summary = (data.summary as Record<string, unknown>) || {};
  const custom = report.customizationJson || {};
  const comparisonRows = (Array.isArray(data.comparisonRows) ? data.comparisonRows : []) as Array<Record<string, unknown>>;
  const oecdList = (Array.isArray(data.oecdEvaluations) ? data.oecdEvaluations : []) as Array<Record<string, unknown>>;
  const beneficiaries = (Array.isArray(data.beneficiaries) ? data.beneficiaries : []) as Array<Record<string, unknown>>;
  const evidence = (Array.isArray(data.evidence) ? data.evidence : []) as Array<Record<string, unknown>>;
  const ai = report.aiNarrativeJson || null;

  const headerStyle = {
    font: { bold: true, color: { argb: 'FFFFFFFF' }, size: 10 },
    fill: { type: 'pattern' as const, pattern: 'solid' as const, fgColor: { argb: 'FF14532D' } },
  };

  // Sheet 1: Executive Overview
  const s1 = wb.addWorksheet('Executive Summary');
  s1.columns = [{ width: 34 }, { width: 58 }];
  s1.addRow(['SEVA MIS — Impact Assessment Report', report.title]).font = { bold: true, size: 13 };
  s1.addRow(['Organization', String(custom.orgName || org.name || '—')]);
  s1.addRow(['Report Type', report.reportType.toUpperCase().replace(/_/g, ' ')]);
  s1.addRow(['Reporting Period', report.reportingPeriod]);
  s1.addRow(['Donor / CSR Partner', donor ? String(donor.name) : String(custom.donorName || 'All / Organization-wide')]);
  s1.addRow(['Approval Status', report.approvalStatus.toUpperCase()]);
  s1.addRow(['Prepared By', String(custom.preparedBy || 'SEVA MIS MEL Team')]);
  s1.addRow(['Approved By', String(custom.approvedByName || 'Pending Sign-off')]);
  s1.addRow(['Anonymized Reporting', data.anonymized ? 'Yes (PII Masked)' : 'Standard (Consent-Verified Only)']);
  s1.addRow([]);

  const kpiHeader = s1.addRow(['Verified MIS Metric', 'Value']);
  kpiHeader.eachCell((c) => Object.assign(c, headerStyle));
  s1.addRow(['Total Assessments', fmtNum(summary.totalAssessments)]);
  s1.addRow(['Completed / Verified Assessments', fmtNum(summary.completedAssessments)]);
  s1.addRow(['Target Beneficiaries', fmtNum(summary.targetBeneficiaries)]);
  s1.addRow(['Actual Beneficiaries Reached', fmtNum(summary.actualBeneficiaries)]);
  s1.addRow(['Beneficiary Coverage (%)', fmtPct(summary.beneficiaryCoveragePct)]);
  s1.addRow(['Indicators Tracked', fmtNum(summary.totalIndicators)]);
  s1.addRow(['Average Target Achievement (%)', fmtPct(summary.avgTargetAchievementPct)]);
  s1.addRow(['OECD-DAC Average Score (out of 5)', fmtNum(summary.oecdAverageScore)]);
  s1.addRow(['Verified Evidence Items', `${fmtNum(summary.verifiedEvidence)} / ${fmtNum(summary.totalEvidence)}`]);
  s1.addRow(['Data Quality Audit Score', `${fmtNum(summary.dataQualityScore)} / 100`]);
  if (summary.avgHouseholdBaselineIncome !== null && summary.avgHouseholdCurrentIncome !== null) {
    s1.addRow(['Avg Household Baseline Income (INR)', fmtNum(summary.avgHouseholdBaselineIncome)]);
    s1.addRow(['Avg Household Current Income (INR)', fmtNum(summary.avgHouseholdCurrentIncome)]);
    s1.addRow(['Avg Household Income Change (%)', fmtPct(summary.avgIncomeChangePct)]);
  }

  // Sheet 2: Baseline-Midline-Endline Comparison
  const s2 = wb.addWorksheet('B-M-E Comparison');
  const s2Head = s2.addRow([
    'Code',
    'Indicator',
    'Project',
    'Theme',
    'Level',
    'Unit',
    'Baseline',
    'Midline',
    'Endline',
    'Target',
    'Change',
    'Target Achievement %',
    'Status Note',
  ]);
  s2Head.eachCell((c) => Object.assign(c, headerStyle));
  for (const r of comparisonRows) {
    s2.addRow([
      String(r.indicatorCode || ''),
      String(r.name || ''),
      String(r.projectName || ''),
      String(r.theme || ''),
      String(r.resultLevel || '').toUpperCase(),
      String(r.unit || ''),
      r.baseline ?? '—',
      r.midline ?? '—',
      r.endline ?? '—',
      r.target ?? '—',
      String(r.changeLabel || '—'),
      fmtPct(r.targetAchievementPct),
      String(r.statusNote || ''),
    ]);
  }
  s2.columns.forEach((col) => {
    col.width = 18;
  });
  s2.getColumn(2).width = 36;
  s2.getColumn(3).width = 28;

  // Sheet 3: OECD-DAC Evaluation
  const s3 = wb.addWorksheet('OECD-DAC Evaluation');
  const s3Head = s3.addRow([
    'Criterion',
    'Score',
    'Scale Max',
    'Findings',
    'Evidence Sources',
    'Strengths',
    'Challenges',
    'Recommendations',
  ]);
  s3Head.eachCell((c) => Object.assign(c, headerStyle));
  for (const o of oecdList) {
    s3.addRow([
      String(o.criterion || ''),
      o.ratingScore ?? '—',
      o.ratingScaleMax ?? 5,
      String(o.findings || ''),
      String(o.evidenceSources || ''),
      String(o.strengths || ''),
      String(o.challenges || ''),
      String(o.recommendations || ''),
    ]);
  }
  s3.columns.forEach((col, i) => {
    col.width = i < 3 ? 16 : 34;
  });

  // Sheet 4: Beneficiaries (honoring anonymization)
  const s4 = wb.addWorksheet('Beneficiaries');
  const s4Head = s4.addRow([
    'Beneficiary Code',
    'Name / Participant Ref',
    'Gender',
    'Age Group',
    'Social Category',
    'Village',
    'District',
    'Baseline Income (INR)',
    'Current Income (INR)',
    'Income Change %',
    'Consent Given',
    'Verified',
  ]);
  s4Head.eachCell((c) => Object.assign(c, headerStyle));
  for (const b of beneficiaries) {
    s4.addRow([
      String(b.code || ''),
      String(b.displayName || ''),
      String(b.gender || ''),
      String(b.ageGroup || ''),
      String(b.socialCategory || ''),
      String(b.village || ''),
      String(b.district || ''),
      b.baselineIncomeInr ?? '—',
      b.currentIncomeInr ?? '—',
      fmtPct(b.incomeChangePct),
      b.consentGiven ? 'Yes' : 'No',
      b.verified ? 'Verified' : 'Pending',
    ]);
  }
  s4.columns.forEach((col) => {
    col.width = 19;
  });

  // Sheet 5: Evidence Register
  const s5 = wb.addWorksheet('Evidence Register');
  const s5Head = s5.addRow(['Title', 'Type', 'Village', 'District', 'Consent Verified', 'Privacy Level', 'Verification Status']);
  s5Head.eachCell((c) => Object.assign(c, headerStyle));
  for (const e of evidence) {
    s5.addRow([
      String(e.title || ''),
      String(e.evidenceType || ''),
      String(e.village || '—'),
      String(e.district || '—'),
      e.consentVerified ? 'Yes' : 'No',
      String(e.privacyLevel || ''),
      String(e.verificationStatus || ''),
    ]);
  }
  s5.columns.forEach((col) => {
    col.width = 22;
  });
  s5.getColumn(1).width = 36;

  // Sheet 6: AI-Assisted Interpretation (Explicitly separated from verified data)
  if (ai) {
    const s6 = wb.addWorksheet('AI Interpretation');
    s6.columns = [{ width: 28 }, { width: 82 }];
    const s6Head = s6.addRow(['Section', `AI-Assisted Interpretation (Review Status: ${report.approvalStatus.toUpperCase()})`]);
    s6Head.eachCell((c) => Object.assign(c, headerStyle));
    s6.addRow(['Executive Summary', String(ai.executiveSummary || '')]);
    s6.addRow(['Trends & Patterns', String(ai.trendsAndPatterns || '')]);
    s6.addRow(['OECD-DAC Synthesis', String(ai.oecdSynthesis || '')]);
    s6.addRow(['Key Achievements', Array.isArray(ai.keyAchievements) ? ai.keyAchievements.join('\n• ') : '']);
    s6.addRow(['Gaps & Challenges', Array.isArray(ai.gapsAndChallenges) ? ai.gapsAndChallenges.join('\n• ') : '']);
    s6.addRow(['Recommendations', Array.isArray(ai.recommendations) ? ai.recommendations.join('\n• ') : '']);
    s6.addRow(['Data Completeness Notes', Array.isArray(ai.dataCompletenessNotes) ? ai.dataCompletenessNotes.join('\n• ') : '']);
    s6.addRow(['Attribution Disclaimer', String(ai.attributionDisclaimer || '')]);
    s6.eachRow((row) => {
      row.alignment = { wrapText: true, vertical: 'top' };
    });
  }

  const out = await wb.xlsx.writeBuffer();
  return Buffer.from(out);
}

function makeCell(text: string, isHeader = false): TableCell {
  return new TableCell({
    shading: isHeader
      ? { type: ShadingType.CLEAR, color: 'auto', fill: '14532D' }
      : undefined,
    margins: { top: 80, bottom: 80, left: 100, right: 100 },
    children: [
      new Paragraph({
        children: [
          new TextRun({
            text: text || '—',
            bold: isHeader,
            size: isHeader ? 18 : 17,
            color: isHeader ? 'FFFFFF' : '1E293B',
            font: 'Calibri',
          }),
        ],
      }),
    ],
  });
}

function buildTable(headers: string[], rows: string[][]): Table {
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders: {
      top: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
      bottom: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
      left: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
      right: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
      insideHorizontal: { style: BorderStyle.SINGLE, size: 2, color: 'E2E8F0' },
      insideVertical: { style: BorderStyle.SINGLE, size: 2, color: 'E2E8F0' },
    },
    rows: [
      new TableRow({
        tableHeader: true,
        children: headers.map((h) => makeCell(h, true)),
      }),
      ...rows.map(
        (r) =>
          new TableRow({
            children: r.map((c) => makeCell(c, false)),
          })
      ),
    ],
  });
}

/**
 * Generates a board-ready Word (.docx) Impact Assessment Report with clearly separated
 * Verified Data tables and AI-Assisted Narrative sections.
 */
export async function buildImpactReportDocxBuffer(report: ExportableReportRun): Promise<Buffer> {
  const data = report.computedDataJson || {};
  const org = (data.organization as Record<string, unknown>) || {};
  const donor = (data.donor as Record<string, unknown>) || null;
  const summary = (data.summary as Record<string, unknown>) || {};
  const custom = report.customizationJson || {};
  const comparisonRows = (Array.isArray(data.comparisonRows) ? data.comparisonRows : []) as Array<Record<string, unknown>>;
  const oecdList = (Array.isArray(data.oecdEvaluations) ? data.oecdEvaluations : []) as Array<Record<string, unknown>>;
  const beneficiaries = (Array.isArray(data.beneficiaries) ? data.beneficiaries : []) as Array<Record<string, unknown>>;
  const evidence = (Array.isArray(data.evidence) ? data.evidence : []) as Array<Record<string, unknown>>;
  const ai = report.aiNarrativeJson || null;

  const orgName = String(custom.orgName || org.name || 'SEVA MIS Organization');
  const children: Array<Paragraph | Table> = [
    new Paragraph({
      alignment: AlignmentType.LEFT,
      spacing: { after: 100 },
      children: [
        new TextRun({
          text: `${orgName.toUpperCase()}  |  SEVA MIS IMPACT ASSESSMENT`,
          bold: true,
          size: 18,
          color: '15803D',
          font: 'Calibri',
        }),
      ],
    }),
    new Paragraph({
      heading: HeadingLevel.TITLE,
      spacing: { after: 140 },
      children: [new TextRun({ text: report.title, bold: true, color: '0F172A', font: 'Calibri' })],
    }),
    new Paragraph({
      spacing: { after: 240 },
      children: [
        new TextRun({
          text: `Report Type: ${report.reportType.toUpperCase().replace(/_/g, ' ')}   •   Period: ${report.reportingPeriod}   •   Approval Status: ${report.approvalStatus.toUpperCase()}`,
          size: 20,
          color: '475569',
          font: 'Calibri',
        }),
      ],
    }),
  ];

  // Metadata Table
  children.push(
    buildTable(
      ['Report Metadata', 'Details'],
      [
        ['Organization', orgName],
        ['Address / Website', [custom.orgAddress || org.address, custom.orgWebsite].filter(Boolean).join(' | ') || '—'],
        ['Donor / CSR Partner', donor ? String(donor.name) : String(custom.donorName || 'All Partners')],
        ['Prepared By', String(custom.preparedBy || 'MEL Team')],
        ['Approved By', String(custom.approvedByName || 'Pending Review')],
        ['Anonymized Reporting', data.anonymized ? 'Enabled (Participant identities masked)' : 'Consent-verified participants only'],
        ['Generated At', new Date(report.createdAt).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })],
      ]
    )
  );

  // Section 1: Verified MIS Metrics
  children.push(
    new Paragraph({
      heading: HeadingLevel.HEADING_1,
      spacing: { before: 320, after: 120 },
      children: [new TextRun({ text: '1. Verified Field Metrics & Coverage Summary', bold: true, color: '0F172A' })],
    }),
    buildTable(
      ['KPI', 'Verified Value', 'KPI', 'Verified Value'],
      [
        ['Assessments Conducted', fmtNum(summary.totalAssessments), 'Indicators Tracked', fmtNum(summary.totalIndicators)],
        ['Target Beneficiaries', fmtNum(summary.targetBeneficiaries), 'Actual Beneficiaries Reached', fmtNum(summary.actualBeneficiaries)],
        ['Beneficiary Coverage', fmtPct(summary.beneficiaryCoveragePct), 'Avg Target Achievement', fmtPct(summary.avgTargetAchievementPct)],
        ['OECD-DAC Avg Rating', `${fmtNum(summary.oecdAverageScore)} / 5`, 'Data Quality Score', `${fmtNum(summary.dataQualityScore)} / 100`],
        ['Verified Evidence', `${fmtNum(summary.verifiedEvidence)} / ${fmtNum(summary.totalEvidence)}`, 'Field Survey Records', fmtNum(summary.totalFieldSubmissions)],
      ]
    )
  );

  // Section 2: Baseline-Midline-Endline Comparison
  children.push(
    new Paragraph({
      heading: HeadingLevel.HEADING_1,
      spacing: { before: 320, after: 120 },
      children: [new TextRun({ text: '2. Baseline, Midline & Endline Indicator Comparison', bold: true, color: '0F172A' })],
    }),
    new Paragraph({
      spacing: { after: 120 },
      children: [
        new TextRun({
          text: 'Note: Percentage-point (pp) changes are explicitly distinguished from percentage (%) growth. All values are derived from verified PostgreSQL records.',
          italics: true,
          size: 18,
          color: '64748B',
        }),
      ],
    }),
    buildTable(
      ['Code', 'Indicator', 'Level', 'Baseline', 'Midline', 'Endline', 'Target', 'Change', 'Target %'],
      comparisonRows.length > 0
        ? comparisonRows.map((r) => [
            String(r.indicatorCode || ''),
            `${String(r.name || '')} (${String(r.unit || '')})`,
            String(r.resultLevel || '').toUpperCase(),
            fmtNum(r.baseline),
            fmtNum(r.midline),
            fmtNum(r.endline),
            fmtNum(r.target),
            String(r.changeLabel || '—'),
            fmtPct(r.targetAchievementPct),
          ])
        : [['—', 'No indicator comparison data in selected scope', '—', '—', '—', '—', '—', '—', '—']]
    )
  );

  // Section 3: OECD-DAC Evaluation
  if (oecdList.length > 0) {
    children.push(
      new Paragraph({
        heading: HeadingLevel.HEADING_1,
        spacing: { before: 320, after: 120 },
        children: [new TextRun({ text: '3. OECD-DAC Evaluation Framework', bold: true, color: '0F172A' })],
      }),
      buildTable(
        ['Criterion', 'Rating', 'Key Findings', 'Recommendations'],
        oecdList.map((o) => [
          String(o.criterion || ''),
          `${fmtNum(o.ratingScore)} / ${fmtNum(o.ratingScaleMax)}`,
          String(o.findings || '—'),
          String(o.recommendations || '—'),
        ])
      )
    );
  }

  // Section 4: AI-Assisted Interpretation (Clearly separated & review-gated)
  if (ai) {
    children.push(
      new Paragraph({
        heading: HeadingLevel.HEADING_1,
        spacing: { before: 320, after: 80 },
        children: [
          new TextRun({
            text: `4. AI-Assisted Analytical Narrative (${report.approvalStatus === 'approved' || report.approvalStatus === 'published' ? 'Human Reviewed & Approved' : 'Draft — Pending Human Approval'})`,
            bold: true,
            color: '0F172A',
          }),
        ],
      }),
      new Paragraph({
        spacing: { after: 140 },
        children: [new TextRun({ text: String(ai.executiveSummary || ''), size: 20 })],
      })
    );

    const addBullets = (heading: string, items: unknown) => {
      if (!Array.isArray(items) || items.length === 0) return;
      children.push(
        new Paragraph({
          heading: HeadingLevel.HEADING_2,
          spacing: { before: 180, after: 80 },
          children: [new TextRun({ text: heading, bold: true, color: '14532D' })],
        })
      );
      for (const item of items) {
        children.push(
          new Paragraph({
            bullet: { level: 0 },
            spacing: { after: 60 },
            children: [new TextRun({ text: String(item), size: 19 })],
          })
        );
      }
    };

    addBullets('Key Verified Achievements', ai.keyAchievements);
    if (ai.trendsAndPatterns) {
      children.push(
        new Paragraph({
          heading: HeadingLevel.HEADING_2,
          spacing: { before: 180, after: 80 },
          children: [new TextRun({ text: 'Trends & Patterns', bold: true, color: '14532D' })],
        }),
        new Paragraph({ spacing: { after: 100 }, children: [new TextRun({ text: String(ai.trendsAndPatterns), size: 19 })] })
      );
    }
    addBullets('Gaps & Challenges', ai.gapsAndChallenges);
    addBullets('Actionable Recommendations', ai.recommendations);
    addBullets('Data Completeness & Methodological Notes', ai.dataCompletenessNotes);
    if (ai.attributionDisclaimer) {
      children.push(
        new Paragraph({
          spacing: { before: 140, after: 100 },
          children: [
            new TextRun({ text: 'Attribution Disclaimer: ', bold: true, size: 18, color: '475569' }),
            new TextRun({ text: String(ai.attributionDisclaimer), italics: true, size: 18, color: '475569' }),
          ],
        })
      );
    }
  }

  // Section 5: Beneficiary & Evidence Annexures
  if (custom.includeAnnexures !== false && (beneficiaries.length > 0 || evidence.length > 0)) {
    children.push(
      new Paragraph({
        heading: HeadingLevel.HEADING_1,
        spacing: { before: 320, after: 120 },
        children: [new TextRun({ text: '5. Annexures: Beneficiaries & Verified Evidence', bold: true, color: '0F172A' })],
      })
    );
    if (beneficiaries.length > 0) {
      children.push(
        buildTable(
          ['Code', 'Participant', 'Gender / Age', 'Village', 'Baseline INR', 'Current INR', 'Change %'],
          beneficiaries.slice(0, 40).map((b) => [
            String(b.code || ''),
            String(b.displayName || ''),
            `${String(b.gender || '')} / ${String(b.ageGroup || '')}`,
            String(b.village || '—'),
            fmtNum(b.baselineIncomeInr),
            fmtNum(b.currentIncomeInr),
            fmtPct(b.incomeChangePct),
          ])
        )
      );
    }
    if (evidence.length > 0) {
      children.push(
        new Paragraph({ spacing: { before: 180, after: 80 }, children: [new TextRun({ text: 'Supporting Evidence Register', bold: true, size: 20 })] }),
        buildTable(
          ['Evidence Title', 'Category', 'Village', 'Consent', 'Verification'],
          evidence.slice(0, 30).map((e) => [
            String(e.title || ''),
            String(e.evidenceType || '').replace(/_/g, ' '),
            String(e.village || '—'),
            e.consentVerified ? 'Verified' : 'Pending',
            String(e.verificationStatus || ''),
          ])
        )
      );
    }
  }

  const doc = new Document({
    sections: [
      {
        headers: {
          default: new Header({
            children: [
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                children: [
                  new TextRun({
                    text: `${orgName} • ${report.title} (${report.reportingPeriod})`,
                    size: 16,
                    color: '64748B',
                  }),
                ],
              }),
            ],
          }),
        },
        footers: {
          default: new Footer({
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                children: [
                  new TextRun({
                    text: `Generated by SEVA MIS Impact Assessment System • Approval Status: ${report.approvalStatus.toUpperCase()}`,
                    size: 16,
                    color: '64748B',
                  }),
                ],
              }),
            ],
          }),
        },
        children,
      },
    ],
  });

  return await Packer.toBuffer(doc);
}
