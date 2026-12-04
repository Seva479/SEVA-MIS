import crypto from 'node:crypto';
import { GoogleGenAI, Type } from '@google/genai';
import type { FormFieldDef } from '../../db/schema.ts';
import type {
  ColumnMappingAction,
  ColumnProfile,
  UniversalIssue,
  WorksheetProfileResult,
} from './universal-excel.service.ts';
import { extractSheetRecordsForImport } from './universal-excel.service.ts';

const GEMINI_MODEL = 'gemini-4-hydrogen';

const ALLOWED_FIELD_TYPES = new Set<FormFieldDef['type']>([
  'text',
  'textarea',
  'number',
  'decimal',
  'date',
  'time',
  'email',
  'mobile',
  'select',
  'multiselect',
  'checkbox',
  'radio',
  'yes_no',
  'rating',
  'percentage',
  'currency',
  'gps',
  'photo',
  'document',
  'signature',
  'calculated',
  'section_heading',
  'info_text',
]);

const ALLOWED_MAPPING_ACTIONS = new Set<ColumnMappingAction>([
  'question',
  'merge_parent',
  'sub_question',
  'dropdown_option',
  'exclude',
  'response_only',
  'system_metadata',
]);

export interface ColumnMappingItem {
  colIndex: number;
  originalHeader: string;
  normalizedKey: string;
  action: ColumnMappingAction;
  parentGroupName?: string;
  childOptionLabel?: string;
  section: string;
  dataCategory: string;
  fieldType: FormFieldDef['type'];
  aiLabel: string;
  manualLabel?: string;
  labelMode: 'original' | 'ai' | 'manual';
  required: boolean;
  options: string[];
  allowOther: boolean;
  min?: number;
  max?: number;
  validationRule?: string;
  confidence: 'high' | 'medium' | 'low';
  warnings: string[];
  isPii: boolean;
  isSystemMetadata: boolean;
  nonEmptyPct: number;
  distinctCount: number;
}

export interface UniversalAnalysisResult {
  sheetName: string;
  headerRowNumber: number;
  totalDataRows: number;
  totalColumns: number;
  suggestedFormTitle: string;
  suggestedFormDescription: string;
  aiUsed: boolean;
  aiModel: string | null;
  columnMappings: ColumnMappingItem[];
  fields: FormFieldDef[];
  sections: string[];
  issues: UniversalIssue[];
  stats: {
    questionFields: number;
    mergedChildColumns: number;
    systemMetadataColumns: number;
    excludedColumns: number;
    piiProtectedColumns: number;
    criticalErrors: number;
    warnings: number;
    suggestions: number;
  };
}

/* ============================================================================
 * DETERMINISTIC HUMAN QUESTION PHRASING (FALLBACK WHEN AI DISABLED)
 * ============================================================================ */
function humanizeHeaderDeterministically(header: string, fieldType: FormFieldDef['type']): string {
  const clean = header.replace(/\s+/g, ' ').trim();
  if (!clean) return 'Untitled Question';
  if (clean.endsWith('?')) return clean;

  const lower = clean.toLowerCase();
  if (fieldType === 'yes_no' && !/^(are|do|does|did|is|have|has|whether)/i.test(lower)) {
    return `Is ${clean} applicable?`;
  }
  if (/^total\s+family\s+members$/i.test(lower)) return 'How many members are there in your household?';
  if (/^primary\s+occupation$/i.test(lower)) return 'What is the primary occupation of your household?';
  if (/^secondary\s+occupation$/i.test(lower)) return 'What is the secondary occupation of your household?';
  if (/^monthly\s+income$/i.test(lower)) return "What is your household's monthly income?";
  if (/^annual\s+income$/i.test(lower)) return "What is your household's annual income?";
  if (/^land\s+ownership$/i.test(lower)) return 'Does your household own agricultural land?';
  return clean;
}

/* ============================================================================
 * PII-SAFE ANONYMIZED PAYLOAD BUILDER FOR GEMINI
 * ============================================================================ */
function buildAnonymizedColumnDescriptors(columns: ColumnProfile[]) {
  return columns.map((c) => ({
    colIndex: c.colIndex,
    originalHeader: c.originalHeader,
    localType: c.inferredType,
    localSection: c.inferredSection,
    localCategory: c.inferredCategory,
    localAction: c.defaultMappingAction,
    isSystemMetadata: c.isSystemMetadata,
    isCompletelyBlank: c.isCompletelyBlank,
    isPii: c.isPii,
    maskedPattern: c.maskedPattern || null,
    nonEmptyPct: c.nonEmptyPct,
    distinctCount: c.distinctCount,
    avgLength: c.avgLength,
    numericRange:
      c.numericMin !== undefined && c.numericMax !== undefined
        ? `${c.numericMin} to ${c.numericMax}`
        : null,
    isBinaryIndicator: c.isBinaryIndicator,
    isYesNo: c.isYesNo,
    isMixedType: c.isMixedType,
    hierarchyRole: c.hierarchyRole,
    parentGroupName: c.parentGroupName || null,
    childOptionLabel: c.childOptionLabel || null,
    // STRICT PII GUARD: Never transmit sample values for PII columns
    safeObservedValues: c.isPii ? [] : c.topValueSummary.slice(0, 8).map((t) => t.value),
  }));
}

/**
 * Partition wide sheets (~40 columns per batch) while keeping sibling hierarchy columns in the same batch.
 */
function chunkColumnsPreservingGroups(columns: ColumnProfile[], maxChunkSize = 42): ColumnProfile[][] {
  const chunks: ColumnProfile[][] = [];
  let current: ColumnProfile[] = [];

  for (let i = 0; i < columns.length; i++) {
    const col = columns[i];
    const prev = current[current.length - 1];
    const sameGroup =
      prev &&
      col.parentGroupName &&
      prev.parentGroupName &&
      col.parentGroupName.toLowerCase() === prev.parentGroupName.toLowerCase();

    if (current.length >= maxChunkSize && !sameGroup) {
      chunks.push(current);
      current = [];
    }
    current.push(col);
  }
  if (current.length > 0) chunks.push(current);
  return chunks;
}

interface GeminiBatchOutput {
  suggestedFormTitle?: string;
  suggestedFormDescription?: string;
  columns: Array<{
    colIndex: number;
    section: string;
    dataCategory: string;
    fieldType: string;
    aiQuestionLabel: string;
    required: boolean;
    validationRule?: string;
    mappingAction: string;
    confidence: string;
    warning?: string;
  }>;
  suggestions?: Array<{
    columnName: string;
    description: string;
    suggestedCorrection: string;
  }>;
}

async function runGeminiClassificationBatch(params: {
  ai: GoogleGenAI;
  fileName: string;
  sheetName: string;
  totalDataRows: number;
  batchIndex: number;
  totalBatches: number;
  columns: ColumnProfile[];
}): Promise<GeminiBatchOutput> {
  const descriptors = buildAnonymizedColumnDescriptors(params.columns);

  const systemInstruction = `You are a senior NGO Survey Architect and MEL Data Engineer for SEVA MIS.
You are analyzing column metadata from an ordinary NGO Excel/CSV survey sheet to convert its structure into a clean, blank digital mobile survey form.

STRICT GROUNDING & PRIVACY RULES (MANDATORY):
1. Return an entry for EVERY colIndex provided in the input array. Do NOT invent new columns or omit any column.
2. NEVER invent answer options, beneficiary data, or survey questions not grounded in the column metadata.
3. Preserve system metadata columns (e.g. _id, _uuid, _submission_time, _status, _notes, _index, serial numbers) with mappingAction="system_metadata".
4. Preserve detected binary hierarchical option columns (hierarchyRole="child_option") with mappingAction="merge_parent" so they cleanly collapse into a single Multiple Choice parent question. If child columns carry independent non-binary answers (numbers/dates/text), keep them as mappingAction="sub_question" or "question".
5. Choose fieldType STRICTLY from: text, textarea, number, decimal, date, time, email, mobile, select, multiselect, checkbox, radio, yes_no, rating, percentage, currency, gps, photo, document, signature, calculated, section_heading, info_text.
6. Respect observed data patterns over column name alone (e.g., if Monthly Income contains income range text strings like "Below 5000", choose "select"; if numeric amounts, choose "currency").
7. Never classify PII columns (isPii=true such as respondent names, contact numbers, emails, ID numbers) as "select", "radio", or "multiselect".
8. Write clear, natural, respectful field-interview aiQuestionLabel wording while preserving exact original meaning.
9. Organize questions into clean thematic NGO sections (e.g., "Beneficiary & Personal Information", "Household Information", "Agriculture & Land", "Livelihood & Income", "Government Schemes & Entitlements", "ID Cards & Documentation", "NTFP & Forest Livelihoods", "Education & Skills", "Health & Nutrition", "Challenges & Suggestions").
10. Flag ambiguous, blank, duplicate, or mixed-type columns with confidence="low" or "medium" and a brief warning.`;

  const response = await params.ai.models.generateContent({
    model: GEMINI_MODEL,
    contents: `Analyze batch ${params.batchIndex + 1}/${params.totalBatches} of NGO spreadsheet "${params.fileName}" (worksheet: "${params.sheetName}", ${params.totalDataRows} respondent rows).\n\nAnonymized column profiles:\n${JSON.stringify(descriptors)}`,
    config: {
      systemInstruction,
      maxOutputTokens: 8192,
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          suggestedFormTitle: {
            type: Type.STRING,
            description: 'Clean NGO survey form title inferred from the sheet name and columns.',
          },
          suggestedFormDescription: {
            type: Type.STRING,
            description: 'One-sentence purpose of this digital survey form.',
          },
          columns: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                colIndex: { type: Type.INTEGER },
                section: { type: Type.STRING },
                dataCategory: { type: Type.STRING },
                fieldType: { type: Type.STRING },
                aiQuestionLabel: { type: Type.STRING },
                required: { type: Type.BOOLEAN },
                validationRule: { type: Type.STRING },
                mappingAction: { type: Type.STRING },
                confidence: { type: Type.STRING },
                warning: { type: Type.STRING },
              },
              required: [
                'colIndex',
                'section',
                'dataCategory',
                'fieldType',
                'aiQuestionLabel',
                'required',
                'mappingAction',
                'confidence',
              ],
            },
          },
          suggestions: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                columnName: { type: Type.STRING },
                description: { type: Type.STRING },
                suggestedCorrection: { type: Type.STRING },
              },
              required: ['columnName', 'description', 'suggestedCorrection'],
            },
          },
        },
        required: ['columns'],
      },
    },
  });

  const rawText = (response.text || '').trim();
  if (!rawText) {
    throw new Error('Gemini returned an empty response while analyzing worksheet columns.');
  }
  const cleaned = rawText.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  try {
    return JSON.parse(cleaned) as GeminiBatchOutput;
  } catch (parseErr) {
    throw new Error(
      `Gemini returned malformed JSON for batch ${params.batchIndex + 1}/${params.totalBatches}: ${
        parseErr instanceof Error ? parseErr.message : 'parse error'
      }`
    );
  }
}

/* ============================================================================
 * FORM FIELD ASSEMBLER (CONVERTS COLUMN MAPPINGS -> CANONICAL FormFieldDef[])
 * ============================================================================ */
export function assembleFormFieldsFromMappings(
  mappings: ColumnMappingItem[],
  sheetName: string
): {
  fields: FormFieldDef[];
  sections: string[];
  extraIssues: UniversalIssue[];
} {
  const fields: FormFieldDef[] = [];
  const usedKeys = new Set<string>();
  const extraIssues: UniversalIssue[] = [];

  const uniqueKey = (raw: string): string => {
    const base =
      raw
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 56) || 'field';
    let candidate = base;
    let i = 2;
    while (usedKeys.has(candidate)) {
      candidate = `${base}_${i++}`;
    }
    usedKeys.add(candidate);
    return candidate;
  };

  // Group child columns marked merge_parent or dropdown_option by normalized parentGroupName
  const mergedChildrenByParent = new Map<string, ColumnMappingItem[]>();
  for (const m of mappings) {
    if ((m.action === 'merge_parent' || m.action === 'dropdown_option') && m.parentGroupName) {
      const pk = m.parentGroupName.toLowerCase().replace(/\s+/g, ' ').trim();
      const list = mergedChildrenByParent.get(pk) || [];
      list.push(m);
      mergedChildrenByParent.set(pk, list);
    }
  }

  const emittedParents = new Set<string>();
  let orderCounter = 0;

  for (const m of mappings) {
    if (m.action === 'exclude' || m.action === 'system_metadata' || m.action === 'response_only') {
      continue;
    }

    // If this column is merged into a parent group, check if the parent had NO standalone summary column.
    // When no companion parent column exists, synthesize the parent multiselect question at the first child's position!
    if (m.action === 'merge_parent' || m.action === 'dropdown_option') {
      if (!m.parentGroupName) continue;
      const pk = m.parentGroupName.toLowerCase().replace(/\s+/g, ' ').trim();
      const hasExplicitParentColumn = mappings.some(
        (other) =>
          (other.action === 'question' || other.action === 'sub_question') &&
          other.originalHeader.toLowerCase().replace(/\s+/g, ' ').trim() === pk
      );

      if (hasExplicitParentColumn || emittedParents.has(pk)) {
        continue;
      }

      // Synthesize parent question from grouped child option columns
      emittedParents.add(pk);
      const siblings = mergedChildrenByParent.get(pk) || [m];
      const options = siblings.map((s) => s.childOptionLabel || s.originalHeader);
      const sourceSubColumns = siblings.map((s) => ({
        optionLabel: s.childOptionLabel || s.originalHeader,
        columnName: s.originalHeader,
      }));
      orderCounter++;
      const parentAiLabel = m.parentGroupName.endsWith('?') ? m.parentGroupName : m.parentGroupName;

      fields.push({
        key: uniqueKey(m.parentGroupName),
        label: parentAiLabel,
        sourceColumnName: m.parentGroupName,
        aiLabel: parentAiLabel,
        labelMode: 'original',
        type: m.action === 'dropdown_option' ? 'select' : 'multiselect',
        section: m.section || 'General Survey Information',
        dataCategory: m.dataCategory,
        required: false,
        options,
        allowOther: m.allowOther,
        confidence: m.confidence,
        warnings: m.warnings.length > 0 ? m.warnings : undefined,
        displayOrder: orderCounter,
        sourceSubColumns,
      });
      continue;
    }

    // Standalone question or explicit parent summary question
    const pk = m.originalHeader.toLowerCase().replace(/\s+/g, ' ').trim();
    const attachedChildren = mergedChildrenByParent.get(pk);
    let fieldType: FormFieldDef['type'] = m.fieldType;
    let options = [...m.options];
    let sourceSubColumns: Array<{ optionLabel: string; columnName: string }> | undefined;

    if (attachedChildren && attachedChildren.length > 0) {
      emittedParents.add(pk);
      const allDropdown = attachedChildren.every((c) => c.action === 'dropdown_option');
      fieldType = allDropdown ? 'select' : 'multiselect';
      options = attachedChildren.map((c) => c.childOptionLabel || c.originalHeader);
      sourceSubColumns = attachedChildren.map((c) => ({
        optionLabel: c.childOptionLabel || c.originalHeader,
        columnName: c.originalHeader,
      }));
    }

    // Guard PII columns from carrying respondent options
    if (m.isPii && (fieldType === 'select' || fieldType === 'radio' || fieldType === 'multiselect')) {
      fieldType = 'text';
      options = [];
      extraIssues.push({
        worksheetName: sheetName,
        rowNumber: 1,
        columnName: m.originalHeader,
        severity: 'suggestion',
        errorDescription: `Personal identifier column "${m.originalHeader}" was kept as a text input rather than a dropdown to protect beneficiary privacy.`,
        suggestedCorrection: 'No action needed — personal names and contacts should remain text/mobile inputs.',
      });
    }

    const activeLabel =
      m.labelMode === 'manual' && m.manualLabel?.trim()
        ? m.manualLabel.trim()
        : m.labelMode === 'original'
          ? m.originalHeader
          : m.aiLabel || m.originalHeader;

    orderCounter++;
    fields.push({
      key: uniqueKey(m.normalizedKey || m.originalHeader),
      label: activeLabel,
      sourceColumnName: m.originalHeader,
      aiLabel: m.aiLabel || m.originalHeader,
      labelMode: m.labelMode,
      type: fieldType,
      section: m.section || 'General Survey Information',
      dataCategory: m.dataCategory,
      required: m.required,
      options:
        fieldType === 'select' || fieldType === 'radio' || fieldType === 'multiselect'
          ? options
          : undefined,
      allowOther:
        fieldType === 'select' || fieldType === 'radio' || fieldType === 'multiselect'
          ? Boolean(m.allowOther)
          : undefined,
      min: m.min,
      max: m.max,
      validationRule: m.validationRule || undefined,
      confidence: m.confidence,
      warnings: m.warnings.length > 0 ? m.warnings : undefined,
      displayOrder: orderCounter,
      sourceSubColumns,
    });
  }

  const sections = Array.from(new Set(fields.map((f) => f.section || 'General Survey Information')));
  return { fields, sections, extraIssues };
}

/* ============================================================================
 * MAIN ANALYSIS ORCHESTRATOR (DETERMINISTIC PROFILE + GEMINI AI ENRICHMENT)
 * ============================================================================ */
export async function analyzeWorksheetWithAi(params: {
  fileName: string;
  profile: WorksheetProfileResult;
  useAi: boolean;
}): Promise<UniversalAnalysisResult> {
  const { fileName, profile, useAi } = params;
  const issues: UniversalIssue[] = [...profile.issues];

  let aiUsed = false;
  let aiModel: string | null = null;
  let suggestedFormTitle =
    profile.sheetName && !/^sheet\d*$/i.test(profile.sheetName)
      ? `${profile.sheetName} Survey Form`
      : fileName.replace(/\.(xlsx|xls|csv)$/i, '').replace(/[_-]+/g, ' ').trim();
  let suggestedFormDescription = `Digital field survey generated from "${profile.sheetName}" (${profile.totalColumns} source columns).`;

  const aiByColIndex = new Map<number, GeminiBatchOutput['columns'][number]>();

  if (useAi) {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey || apiKey.trim().length < 10) {
      throw new Error(
        'GEMINI_API_KEY is not configured on the server. Add GEMINI_API_KEY in Settings > Secrets, or run Deterministic Structure Analysis without AI.'
      );
    }

    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });

    // Skip system metadata & already-resolved binary child option columns so Gemini focuses
    // cleanly on real survey questions and finishes fast without hitting timeouts or token limits.
    const aiCandidateColumns = profile.columns.filter(
      (c) =>
        !c.isSystemMetadata &&
        !(c.hierarchyRole === 'child_option' && c.defaultMappingAction === 'merge_parent')
    );

    const batches = chunkColumnsPreservingGroups(aiCandidateColumns, 20);
    const batchResults = await Promise.all(
      batches.map((batchCols, bIdx) =>
        runGeminiClassificationBatch({
          ai,
          fileName,
          sheetName: profile.sheetName,
          totalDataRows: profile.totalDataRows,
          batchIndex: bIdx,
          totalBatches: batches.length,
          columns: batchCols,
        })
      )
    );

    for (let bIdx = 0; bIdx < batchResults.length; bIdx++) {
      const batchOut = batchResults[bIdx];
      if (bIdx === 0) {
        if (batchOut.suggestedFormTitle?.trim()) {
          suggestedFormTitle = batchOut.suggestedFormTitle.trim().slice(0, 120);
        }
        if (batchOut.suggestedFormDescription?.trim()) {
          suggestedFormDescription = batchOut.suggestedFormDescription.trim().slice(0, 260);
        }
      }

      for (const item of batchOut.columns || []) {
        aiByColIndex.set(item.colIndex, item);
      }

      for (const sug of batchOut.suggestions || []) {
        if (sug.columnName && sug.description) {
          issues.push({
            worksheetName: profile.sheetName,
            rowNumber: profile.headerRowNumber,
            columnName: sug.columnName,
            severity: 'suggestion',
            errorDescription: sug.description,
            suggestedCorrection: sug.suggestedCorrection || 'Review in Field Settings.',
          });
        }
      }
    }

    aiUsed = true;
    aiModel = GEMINI_MODEL;
  }

  // Merge deterministic profile + validated AI enrichment
  const columnMappings: ColumnMappingItem[] = profile.columns.map((col) => {
    const aiCol = aiByColIndex.get(col.colIndex);

    // Validate AI fieldType against 23 supported SEVA MIS types + enforce PII guard
    let resolvedType: FormFieldDef['type'] = col.inferredType;
    if (aiCol && ALLOWED_FIELD_TYPES.has(aiCol.fieldType as FormFieldDef['type'])) {
      const candidateType = aiCol.fieldType as FormFieldDef['type'];
      const violatesPii =
        col.isPii && (candidateType === 'select' || candidateType === 'radio' || candidateType === 'multiselect');
      const violatesMissingOptions =
        (candidateType === 'select' || candidateType === 'radio') &&
        col.suggestedOptions.length === 0 &&
        col.hierarchyRole === 'standalone';
      if (!violatesPii && !violatesMissingOptions) {
        resolvedType = candidateType;
      }
    }

    // Validate AI mappingAction while preserving deterministic system_metadata and high-confidence merges
    let resolvedAction: ColumnMappingAction = col.defaultMappingAction;
    if (aiCol && ALLOWED_MAPPING_ACTIONS.has(aiCol.mappingAction as ColumnMappingAction)) {
      const candAction = aiCol.mappingAction as ColumnMappingAction;
      if (col.isSystemMetadata) {
        resolvedAction = 'system_metadata';
      } else if (col.hierarchyRole === 'child_option' && col.defaultMappingAction === 'merge_parent') {
        resolvedAction = candAction === 'exclude' || candAction === 'sub_question' ? candAction : 'merge_parent';
      } else {
        resolvedAction = candAction;
      }
    }

    const aiLabel =
      aiCol?.aiQuestionLabel?.trim() || humanizeHeaderDeterministically(col.originalHeader, resolvedType);

    const confidence: 'high' | 'medium' | 'low' =
      aiCol?.confidence === 'high' || aiCol?.confidence === 'medium' || aiCol?.confidence === 'low'
        ? aiCol.confidence
        : col.confidence;

    const warnings = [...col.warnings];
    if (aiCol?.warning?.trim() && !warnings.includes(aiCol.warning.trim())) {
      warnings.push(aiCol.warning.trim());
    }

    const required =
      col.isSystemMetadata || col.isCompletelyBlank
        ? false
        : aiCol !== undefined
          ? Boolean(aiCol.required)
          : col.nonEmptyPct >= 90 && !col.isMixedType;

    // Numeric bounds
    const isNumericType =
      resolvedType === 'number' ||
      resolvedType === 'decimal' ||
      resolvedType === 'currency' ||
      resolvedType === 'percentage' ||
      resolvedType === 'rating';
    const min =
      resolvedType === 'percentage'
        ? 0
        : resolvedType === 'rating'
          ? 1
          : isNumericType && col.numericMin !== undefined && col.numericMin >= 0
            ? 0
            : undefined;
    const max = resolvedType === 'percentage' ? 100 : resolvedType === 'rating' ? 5 : undefined;

    return {
      colIndex: col.colIndex,
      originalHeader: col.originalHeader,
      normalizedKey: col.normalizedKey,
      action: resolvedAction,
      parentGroupName: col.parentGroupName,
      childOptionLabel: col.childOptionLabel,
      section: aiCol?.section?.trim() || col.inferredSection,
      dataCategory: aiCol?.dataCategory?.trim() || col.inferredCategory,
      fieldType: resolvedType,
      aiLabel,
      labelMode: aiUsed ? 'ai' : 'original',
      required,
      options: col.isPii ? [] : col.suggestedOptions,
      allowOther:
        (resolvedType === 'select' || resolvedType === 'multiselect') &&
        col.suggestedOptions.some((o) => /^other/i.test(o)),
      min,
      max,
      validationRule: aiCol?.validationRule?.trim() || undefined,
      confidence,
      warnings,
      isPii: col.isPii,
      isSystemMetadata: col.isSystemMetadata,
      nonEmptyPct: col.nonEmptyPct,
      distinctCount: col.distinctCount,
    };
  });

  const assembled = assembleFormFieldsFromMappings(columnMappings, profile.sheetName);
  const allIssues = [...issues, ...assembled.extraIssues];

  return {
    sheetName: profile.sheetName,
    headerRowNumber: profile.headerRowNumber,
    totalDataRows: profile.totalDataRows,
    totalColumns: profile.totalColumns,
    suggestedFormTitle,
    suggestedFormDescription,
    aiUsed,
    aiModel,
    columnMappings,
    fields: assembled.fields,
    sections: assembled.sections,
    issues: allIssues,
    stats: {
      questionFields: assembled.fields.length,
      mergedChildColumns: columnMappings.filter(
        (m) => m.action === 'merge_parent' || m.action === 'dropdown_option'
      ).length,
      systemMetadataColumns: columnMappings.filter((m) => m.action === 'system_metadata').length,
      excludedColumns: columnMappings.filter((m) => m.action === 'exclude').length,
      piiProtectedColumns: columnMappings.filter((m) => m.isPii).length,
      criticalErrors: allIssues.filter((i) => i.severity === 'error').length,
      warnings: allIssues.filter((i) => i.severity === 'warning').length,
      suggestions: allIssues.filter((i) => i.severity === 'suggestion').length,
    },
  };
}

/* ============================================================================
 * OPTIONAL WORKFLOW: PREVIEW & MAP EXISTING EXCEL RESPONSES TO FORM SUBMISSIONS
 * ============================================================================ */
function isTruthyBinaryCell(raw: string): boolean {
  const v = raw.trim().toLowerCase();
  if (!v || v === '0' || v === 'no' || v === 'n' || v === 'false' || v === 'unchecked' || v === 'na' || v === 'n/a') {
    return false;
  }
  return true;
}

export interface MappedResponseImportPreview {
  totalSourceRows: number;
  validRows: number;
  rowsWithWarnings: number;
  mappedFieldCount: number;
  sampleRows: Array<{
    rowNumber: number;
    payload: Record<string, unknown>;
    warnings: string[];
  }>;
  issues: UniversalIssue[];
}

export function buildMappedResponsesFromWorkbook(params: {
  buffer: Buffer;
  sheetName: string;
  fields: FormFieldDef[];
}): {
  records: Array<{
    rowNumber: number;
    clientUuid: string;
    payloadJson: Record<string, unknown>;
    gpsLat: number | null;
    gpsLng: number | null;
    warnings: string[];
  }>;
  preview: MappedResponseImportPreview;
} {
  const { rows } = extractSheetRecordsForImport(params.buffer, params.sheetName);
  const records: Array<{
    rowNumber: number;
    clientUuid: string;
    payloadJson: Record<string, unknown>;
    gpsLat: number | null;
    gpsLng: number | null;
    warnings: string[];
  }> = [];

  const issues: UniversalIssue[] = [];
  let validRows = 0;
  let rowsWithWarnings = 0;

  const mappedFieldCount = params.fields.filter(
    (f) => f.sourceColumnName || (f.sourceSubColumns && f.sourceSubColumns.length > 0)
  ).length;

  for (let i = 0; i < rows.length; i++) {
    const rawRow = rows[i];
    const rowNumber = i + 2;
    const payload: Record<string, unknown> = {};
    const rowWarnings: string[] = [];
    let gpsLat: number | null = null;
    let gpsLng: number | null = null;

    for (const field of params.fields) {
      if (field.type === 'section_heading' || field.type === 'info_text') continue;

      if (field.sourceSubColumns && field.sourceSubColumns.length > 0) {
        // Reconstruct multiselect selections from split Kobo/ODK child columns
        const chosen: string[] = [];
        for (const sub of field.sourceSubColumns) {
          const val = rawRow[sub.columnName] ?? '';
          if (isTruthyBinaryCell(val)) {
            chosen.push(sub.optionLabel);
          }
        }
        if (chosen.length > 0) {
          payload[field.key] = chosen.join(', ');
        } else if (field.sourceColumnName && rawRow[field.sourceColumnName]) {
          payload[field.key] = rawRow[field.sourceColumnName];
        }
        continue;
      }

      const srcCol = field.sourceColumnName;
      if (!srcCol) continue;
      const rawVal = (rawRow[srcCol] ?? '').trim();
      if (!rawVal) {
        if (field.required) {
          rowWarnings.push(`Missing required "${field.label}"`);
        }
        continue;
      }

      if (
        field.type === 'number' ||
        field.type === 'decimal' ||
        field.type === 'currency' ||
        field.type === 'percentage' ||
        field.type === 'rating'
      ) {
        const cleaned = rawVal.replace(/^[₹$]|^rs\.?\s*/i, '').replace(/[,%]/g, '').trim();
        const num = Number(cleaned);
        if (Number.isFinite(num)) {
          payload[field.key] = num;
        } else {
          payload[field.key] = rawVal;
          rowWarnings.push(`Non-numeric value "${rawVal.slice(0, 24)}" in numeric field "${field.label}"`);
        }
      } else if (field.type === 'gps') {
        payload[field.key] = rawVal;
        const m = rawVal.match(/(-?\d{1,2}\.\d+)[\s,]+(-?\d{1,3}\.\d+)/);
        if (m) {
          gpsLat = Number(m[1]);
          gpsLng = Number(m[2]);
        }
      } else if (field.type === 'checkbox') {
        payload[field.key] = isTruthyBinaryCell(rawVal);
      } else {
        payload[field.key] = rawVal;
      }
    }

    if (Object.keys(payload).length === 0) continue;

    if (rowWarnings.length > 0) {
      rowsWithWarnings++;
      if (issues.length < 30) {
        issues.push({
          worksheetName: params.sheetName,
          rowNumber,
          columnName: 'Row Validation',
          severity: 'warning',
          errorDescription: rowWarnings.slice(0, 2).join('; '),
          suggestedCorrection: 'Row will still import as flagged/submitted if you proceed, or fix in Excel first.',
        });
      }
    } else {
      validRows++;
    }

    records.push({
      rowNumber,
      clientUuid: crypto.randomUUID(),
      payloadJson: payload,
      gpsLat,
      gpsLng,
      warnings: rowWarnings,
    });
  }

  return {
    records,
    preview: {
      totalSourceRows: records.length,
      validRows,
      rowsWithWarnings,
      mappedFieldCount,
      sampleRows: records.slice(0, 10).map((r) => ({
        rowNumber: r.rowNumber,
        payload: r.payloadJson,
        warnings: r.warnings,
      })),
      issues,
    },
  };
}
