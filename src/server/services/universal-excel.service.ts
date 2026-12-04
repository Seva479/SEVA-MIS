import * as XLSX from 'xlsx';
import ExcelJS from 'exceljs';
import type { FormFieldDef } from '../../db/schema.ts';

export type SupportedSpreadsheetFormat = 'xlsx' | 'xls' | 'csv';
export type IssueSeverity = 'error' | 'warning' | 'suggestion';
export type ColumnMappingAction =
  | 'question'
  | 'merge_parent'
  | 'sub_question'
  | 'dropdown_option'
  | 'exclude'
  | 'response_only'
  | 'system_metadata';

export interface UniversalIssue {
  worksheetName: string;
  rowNumber: number;
  columnName: string;
  severity: IssueSeverity;
  errorDescription: string;
  suggestedCorrection: string;
}

export interface WorksheetSummary {
  sheetName: string;
  sheetIndex: number;
  totalRows: number;
  totalCols: number;
  dataRowCount: number;
  headerRowNumber: number; // 1-based Excel row index
  hasMultiRowHeader: boolean;
  classification: 'survey_data' | 'summary_pivot' | 'empty';
  classificationReason: string;
  recommendationScore: number;
  isRecommended: boolean;
  excludedByDefault: boolean;
  previewHeaders: string[];
  previewRows: string[][];
}

export interface WorkbookInspectionResult {
  fileName: string;
  fileFormat: SupportedSpreadsheetFormat;
  fileSizeBytes: number;
  worksheets: WorksheetSummary[];
  recommendedSheetName: string | null;
  issues: UniversalIssue[];
}

export interface ColumnProfile {
  colIndex: number; // 0-based
  originalHeader: string;
  normalizedKey: string;
  isBlankHeader: boolean;
  isDuplicateHeader: boolean;
  duplicateOf?: string;
  isCompletelyBlank: boolean;
  isSystemMetadata: boolean;
  isPii: boolean;
  piiReason?: string;
  maskedPattern?: string;
  nonEmptyCount: number;
  totalRowsEvaluated: number;
  nonEmptyPct: number;
  distinctCount: number;
  distinctRatio: number;
  avgLength: number;
  maxLength: number;
  numericMin?: number;
  numericMax?: number;
  inferredType: FormFieldDef['type'];
  inferredSection: string;
  inferredCategory: string;
  suggestedOptions: string[];
  topValueSummary: Array<{ value: string; count: number }>; // strictly empty if isPii
  isBinaryIndicator: boolean;
  isYesNo: boolean;
  isMixedType: boolean;
  mixedTypeDetail?: string;
  parentGroupName?: string;
  childOptionLabel?: string;
  hierarchyRole: 'standalone' | 'parent_summary' | 'child_option' | 'child_subquestion';
  defaultMappingAction: ColumnMappingAction;
  confidence: 'high' | 'medium' | 'low';
  warnings: string[];
}

export interface HierarchyGroup {
  groupId: string;
  parentLabel: string;
  parentSummaryColIndex: number | null;
  childColIndices: number[];
  childLabels: string[];
  relationship: 'multiselect_options' | 'separate_subquestions' | 'ambiguous';
  confidence: 'high' | 'medium' | 'low';
  reason: string;
}

export interface WorksheetProfileResult {
  sheetName: string;
  headerRowNumber: number;
  hasMultiRowHeader: boolean;
  totalDataRows: number;
  totalColumns: number;
  columns: ColumnProfile[];
  hierarchyGroups: HierarchyGroup[];
  issues: UniversalIssue[];
}

/* ============================================================================
 * EPHEMERAL ORG-SCOPED WORKBOOK STORE (30-MINUTE TTL + MANUAL DELETE)
 * ============================================================================ */
interface StoredWorkbookEntry {
  jobId: string;
  organizationId: string;
  fileName: string;
  fileFormat: SupportedSpreadsheetFormat;
  buffer: Buffer;
  uploadedAt: number;
  expiresAt: number;
}

const WORKBOOK_TTL_MS = 30 * 60 * 1000;
const MAX_UPLOAD_BYTES = 15 * 1024 * 1024;
const MAX_PREVIEW_ROWS = 8;
const MAX_PROFILE_ROWS = 2000;
const MAX_IMPORT_DATA_ROWS = 25000;

const workbookStore = new Map<string, StoredWorkbookEntry>();

function evictExpiredWorkbooks() {
  const now = Date.now();
  for (const [id, entry] of workbookStore.entries()) {
    if (entry.expiresAt <= now) {
      workbookStore.delete(id);
    }
  }
}

export function storeUploadedWorkbook(params: {
  jobId: string;
  organizationId: string;
  fileName: string;
  fileFormat: SupportedSpreadsheetFormat;
  buffer: Buffer;
}): void {
  evictExpiredWorkbooks();
  const now = Date.now();
  workbookStore.set(params.jobId, {
    ...params,
    uploadedAt: now,
    expiresAt: now + WORKBOOK_TTL_MS,
  });
}

export function getStoredWorkbook(jobId: string, organizationId: string): StoredWorkbookEntry | null {
  evictExpiredWorkbooks();
  const entry = workbookStore.get(jobId);
  if (!entry || entry.organizationId !== organizationId) return null;
  return entry;
}

export function purgeStoredWorkbook(jobId: string, organizationId: string): boolean {
  const entry = workbookStore.get(jobId);
  if (!entry || entry.organizationId !== organizationId) return false;
  workbookStore.delete(jobId);
  return true;
}

/* ============================================================================
 * FILE VALIDATION & SAFE WORKBOOK READER
 * ============================================================================ */
export function detectAndValidateFileFormat(
  fileName: string,
  buffer: Buffer
): { ok: true; format: SupportedSpreadsheetFormat } | { ok: false; issue: UniversalIssue } {
  if (buffer.byteLength === 0) {
    return {
      ok: false,
      issue: {
        worksheetName: 'Workbook',
        rowNumber: 1,
        columnName: 'File',
        severity: 'error',
        errorDescription: 'Uploaded file is empty (0 bytes).',
        suggestedCorrection: 'Upload a valid .xlsx, .xls, or .csv spreadsheet containing survey data.',
      },
    };
  }
  if (buffer.byteLength > MAX_UPLOAD_BYTES) {
    return {
      ok: false,
      issue: {
        worksheetName: 'Workbook',
        rowNumber: 1,
        columnName: 'File Size',
        severity: 'error',
        errorDescription: `File size (${(buffer.byteLength / (1024 * 1024)).toFixed(1)} MB) exceeds the 15 MB upload limit.`,
        suggestedCorrection: 'Remove embedded images or split very large workbooks under 15 MB before uploading.',
      },
    };
  }

  const lower = fileName.toLowerCase().trim();
  let format: SupportedSpreadsheetFormat | null = null;
  if (lower.endsWith('.xlsx')) format = 'xlsx';
  else if (lower.endsWith('.xls')) format = 'xls';
  else if (lower.endsWith('.csv')) format = 'csv';

  if (!format) {
    return {
      ok: false,
      issue: {
        worksheetName: 'Workbook',
        rowNumber: 1,
        columnName: 'File Format',
        severity: 'error',
        errorDescription: `Unsupported file format "${fileName}".`,
        suggestedCorrection: 'Upload an Excel workbook (.xlsx or .xls) or CSV (.csv) spreadsheet.',
      },
    };
  }

  // Magic-byte signature check
  if (format === 'xlsx') {
    const isZip = buffer.length >= 4 && buffer[0] === 0x50 && buffer[1] === 0x4b;
    if (!isZip) {
      return {
        ok: false,
        issue: {
          worksheetName: 'Workbook',
          rowNumber: 1,
          columnName: 'File Signature',
          severity: 'error',
          errorDescription: 'File extension is .xlsx, but file contents are not a valid OpenXML (.xlsx) archive.',
          suggestedCorrection: 'Re-save the file from Excel or Google Sheets as a standard .xlsx workbook.',
        },
      };
    }
  } else if (format === 'xls') {
    const isOle =
      buffer.length >= 4 &&
      buffer[0] === 0xd0 &&
      buffer[1] === 0xcf &&
      buffer[2] === 0x11 &&
      buffer[3] === 0xe0;
    const isXmlOrHtmlText = buffer.slice(0, 128).toString('utf8').trimStart().startsWith('<');
    if (!isOle && !isXmlOrHtmlText) {
      return {
        ok: false,
        issue: {
          worksheetName: 'Workbook',
          rowNumber: 1,
          columnName: 'File Signature',
          severity: 'error',
          errorDescription: 'File extension is .xls, but contents do not match a valid legacy Excel file.',
          suggestedCorrection: 'Open the file in Excel and save it as .xlsx or .xls.',
        },
      };
    }
  } else if (format === 'csv') {
    // Reject obvious binary executables disguised as .csv
    const sample = buffer.slice(0, Math.min(buffer.length, 512));
    if (sample.includes(0x00)) {
      return {
        ok: false,
        issue: {
          worksheetName: 'Workbook',
          rowNumber: 1,
          columnName: 'File Signature',
          severity: 'error',
          errorDescription: 'CSV file appears to contain binary content rather than UTF-8 text.',
          suggestedCorrection: 'Export the spreadsheet as UTF-8 Comma Separated Values (.csv) or .xlsx.',
        },
      };
    }
  }

  return { ok: true, format };
}

function readWorkbookSafe(buffer: Buffer, maxRows: number): XLSX.WorkBook {
  return XLSX.read(buffer, {
    type: 'buffer',
    cellFormula: false,
    cellHTML: false,
    cellDates: true,
    dense: false,
    sheetRows: maxRows,
  });
}

function stringifyCell(val: unknown): string {
  if (val === null || val === undefined) return '';
  if (val instanceof Date) {
    if (Number.isNaN(val.getTime())) return '';
    return val.toISOString().slice(0, 10);
  }
  if (typeof val === 'boolean') return val ? 'Yes' : 'No';
  if (typeof val === 'number') return Number.isFinite(val) ? String(val) : '';
  return String(val).replace(/\r\n/g, '\n').trim();
}

function extractSheetGrid(ws: XLSX.WorkSheet): {
  grid: string[][];
  merges: XLSX.Range[];
  maxCols: number;
} {
  const rawRows = XLSX.utils.sheet_to_json<unknown[]>(ws, {
    header: 1,
    raw: true,
    defval: '',
    blankrows: true,
  });
  const merges: XLSX.Range[] = Array.isArray(ws['!merges']) ? (ws['!merges'] as XLSX.Range[]) : [];
  let maxCols = 0;
  const grid: string[][] = rawRows.map((row) => {
    const arr = Array.isArray(row) ? row.map(stringifyCell) : [];
    if (arr.length > maxCols) maxCols = arr.length;
    return arr;
  });

  // Pad rows to uniform width
  for (const row of grid) {
    while (row.length < maxCols) row.push('');
  }
  return { grid, merges, maxCols };
}

/* ============================================================================
 * INTELLIGENT HEADER ROW & MULTI-ROW MERGED HEADER DETECTOR
 * ============================================================================ */
function detectHeaders(
  grid: string[][],
  merges: XLSX.Range[],
  maxCols: number
): {
  headerRowIdx: number; // 0-based
  dataStartRowIdx: number; // 0-based
  hasMultiRowHeader: boolean;
  headers: string[];
  ambiguousHeader: boolean;
} {
  if (grid.length === 0 || maxCols === 0) {
    return {
      headerRowIdx: 0,
      dataStartRowIdx: 1,
      hasMultiRowHeader: false,
      headers: [],
      ambiguousHeader: true,
    };
  }

  const scanLimit = Math.min(grid.length, 15);
  let bestIdx = 0;
  let bestScore = -1e9;

  for (let r = 0; r < scanLimit; r++) {
    const row = grid[r];
    const nonEmpty = row.filter((c) => c.length > 0);
    if (nonEmpty.length === 0) continue;

    // Count how many cells are purely numeric vs header-like strings
    let stringLike = 0;
    let pureNumeric = 0;
    let veryLong = 0;
    const distinctSet = new Set<string>();

    for (const cell of nonEmpty) {
      distinctSet.add(cell.toLowerCase());
      if (/^-?\d+(\.\d+)?$/.test(cell)) {
        pureNumeric++;
      } else {
        stringLike++;
      }
      if (cell.length > 140) veryLong++;
    }

    const fillRatio = nonEmpty.length / Math.max(1, maxCols);
    const stringRatio = stringLike / nonEmpty.length;
    const uniqueRatio = distinctSet.size / nonEmpty.length;

    // Penalize single-cell title banners (e.g. "Tribal Community Survey 2026")
    const bannerPenalty = nonEmpty.length <= 2 && maxCols >= 4 ? -40 : 0;

    // Bonus if the row immediately below looks like data (has numbers/dates/repeated categorical values)
    let belowBonus = 0;
    if (r + 1 < grid.length) {
      const nextNonEmpty = grid[r + 1].filter((c) => c.length > 0);
      if (nextNonEmpty.length >= Math.max(2, nonEmpty.length * 0.4)) {
        belowBonus += 10;
      }
    }

    const score =
      nonEmpty.length * 2.2 +
      fillRatio * 25 +
      stringRatio * 30 +
      uniqueRatio * 20 -
      pureNumeric * 2.5 -
      veryLong * 6 +
      bannerPenalty +
      belowBonus -
      r * 0.6;

    if (score > bestScore) {
      bestScore = score;
      bestIdx = r;
    }
  }

  // Check for 2-row merged parent/sub-header structure
  let hasMultiRowHeader = false;
  let dataStartRowIdx = bestIdx + 1;
  let headers = [...(grid[bestIdx] || [])];

  // Expand horizontal merges on bestIdx into a propagated array
  const horizontalMergesOnHeader = merges.filter(
    (m) => m.s.r === bestIdx && m.e.r === bestIdx && m.e.c > m.s.c
  );

  if (horizontalMergesOnHeader.length > 0 && bestIdx + 1 < grid.length) {
    const nextRow = grid[bestIdx + 1];
    const nextNonEmpty = nextRow.filter((c) => c.length > 0);
    const nextNumericCount = nextNonEmpty.filter((c) => /^-?\d+(\.\d+)?$/.test(c)).length;
    const nextLooksLikeSubHeaders =
      nextNonEmpty.length >= 2 && nextNumericCount / Math.max(1, nextNonEmpty.length) < 0.25;

    if (nextLooksLikeSubHeaders) {
      hasMultiRowHeader = true;
      dataStartRowIdx = bestIdx + 2;
      const propagatedTop = [...headers];
      for (const m of horizontalMergesOnHeader) {
        const parentVal = grid[m.s.r]?.[m.s.c] || '';
        for (let c = m.s.c; c <= m.e.c && c < maxCols; c++) {
          propagatedTop[c] = parentVal;
        }
      }
      headers = propagatedTop.map((topVal, c) => {
        const subVal = nextRow[c] || '';
        if (topVal && subVal && topVal.toLowerCase() !== subVal.toLowerCase()) {
          return `${topVal}/${subVal}`;
        }
        return subVal || topVal || '';
      });
    }
  } else if (bestIdx > 0) {
    // Also handle case where row bestIdx-1 had merged group headers above bestIdx!
    const prevHorizontalMerges = merges.filter(
      (m) => m.s.r === bestIdx - 1 && m.e.r === bestIdx - 1 && m.e.c > m.s.c
    );
    if (prevHorizontalMerges.length >= 2) {
      hasMultiRowHeader = true;
      const propagatedParent = new Array<string>(maxCols).fill('');
      for (const m of prevHorizontalMerges) {
        const parentVal = grid[m.s.r]?.[m.s.c] || '';
        for (let c = m.s.c; c <= m.e.c && c < maxCols; c++) {
          propagatedParent[c] = parentVal;
        }
      }
      headers = headers.map((subVal, c) => {
        const topVal = propagatedParent[c];
        if (topVal && subVal && topVal.toLowerCase() !== subVal.toLowerCase()) {
          return `${topVal}/${subVal}`;
        }
        return subVal || topVal || '';
      });
    }
  }

  // Trim trailing completely empty columns (both header and all data rows empty)
  let effectiveCols = maxCols;
  while (effectiveCols > 0) {
    const colIdx = effectiveCols - 1;
    const hasHeader = (headers[colIdx] || '').length > 0;
    let hasAnyData = false;
    for (let r = dataStartRowIdx; r < Math.min(grid.length, dataStartRowIdx + 200); r++) {
      if ((grid[r]?.[colIdx] || '').length > 0) {
        hasAnyData = true;
        break;
      }
    }
    if (!hasHeader && !hasAnyData) {
      effectiveCols--;
    } else {
      break;
    }
  }

  headers = headers.slice(0, effectiveCols);
  const nonEmptyHeaders = headers.filter((h) => h.length > 0);
  const ambiguousHeader = nonEmptyHeaders.length < Math.max(1, headers.length * 0.4);

  return {
    headerRowIdx: bestIdx,
    dataStartRowIdx,
    hasMultiRowHeader,
    headers,
    ambiguousHeader,
  };
}

/* ============================================================================
 * STEP 1: WORKBOOK INSPECTION (MULTI-SHEET CLASSIFICATION & PREVIEW)
 * ============================================================================ */
const SUMMARY_SHEET_NAME_RE =
  /(summary|report|pivot|dashboard|chart|overview|abstract|analysis|findings|baseline report|table\s*\d+|sheet\s*\d*$)/i;
const PIVOT_CELL_MARKER_RE =
  /^(row labels|column labels|grand total|sum of |count of |average of |% of total|total respondents|summary table|baseline report)/i;

export function inspectWorkbook(
  buffer: Buffer,
  fileName: string
): { ok: true; result: WorkbookInspectionResult } | { ok: false; issues: UniversalIssue[] } {
  const formatCheck = detectAndValidateFileFormat(fileName, buffer);
  if (!formatCheck.ok) {
    return { ok: false, issues: [formatCheck.issue] };
  }

  let wb: XLSX.WorkBook;
  try {
    wb = readWorkbookSafe(buffer, MAX_PROFILE_ROWS);
  } catch {
    return {
      ok: false,
      issues: [
        {
          worksheetName: 'Workbook',
          rowNumber: 1,
          columnName: 'Workbook',
          severity: 'error',
          errorDescription: 'Could not read spreadsheet file. It may be corrupted or password-protected.',
          suggestedCorrection: 'Open the file in Excel or LibreOffice, remove password protection, and re-save as .xlsx.',
        },
      ],
    };
  }

  const issues: UniversalIssue[] = [];
  const worksheets: WorksheetSummary[] = [];

  for (let sIdx = 0; sIdx < wb.SheetNames.length; sIdx++) {
    const sheetName = wb.SheetNames[sIdx];
    const ws = wb.Sheets[sheetName];
    if (!ws) continue;

    const { grid, merges, maxCols } = extractSheetGrid(ws);
    const nonEmptyRows = grid.filter((r) => r.some((c) => c.length > 0));

    if (nonEmptyRows.length < 2 || maxCols < 1) {
      worksheets.push({
        sheetName,
        sheetIndex: sIdx,
        totalRows: grid.length,
        totalCols: maxCols,
        dataRowCount: 0,
        headerRowNumber: 1,
        hasMultiRowHeader: false,
        classification: 'empty',
        classificationReason: 'Empty or contains fewer than 2 populated rows.',
        recommendationScore: -100,
        isRecommended: false,
        excludedByDefault: true,
        previewHeaders: [],
        previewRows: [],
      });
      issues.push({
        worksheetName: sheetName,
        rowNumber: 1,
        columnName: 'Worksheet',
        severity: 'warning',
        errorDescription: `Worksheet "${sheetName}" is empty or has insufficient rows for form generation.`,
        suggestedCorrection: 'Excluded automatically. Select a populated survey worksheet instead.',
      });
      continue;
    }

    const headerInfo = detectHeaders(grid, merges, maxCols);
    const dataRows = grid
      .slice(headerInfo.dataStartRowIdx)
      .filter((r) => r.some((c) => c.length > 0));

    // Check for pivot / summary table characteristics
    let pivotMarkerHits = 0;
    const sampleRowsToScan = grid.slice(0, Math.min(grid.length, 40));
    for (const row of sampleRowsToScan) {
      for (const cell of row.slice(0, 8)) {
        if (PIVOT_CELL_MARKER_RE.test(cell)) pivotMarkerHits++;
      }
    }

    // Measure rectangular consistency of data rows
    const headerColCount = Math.max(1, headerInfo.headers.length);
    let consistentRows = 0;
    const checkCount = Math.min(dataRows.length, 50);
    for (let i = 0; i < checkCount; i++) {
      const filled = dataRows[i].slice(0, headerColCount).filter((c) => c.length > 0).length;
      if (filled >= Math.max(2, headerColCount * 0.25)) consistentRows++;
    }
    const rectangularity = checkCount > 0 ? consistentRows / checkCount : 0;

    const looksLikePivotOrReport =
      pivotMarkerHits >= 2 ||
      (SUMMARY_SHEET_NAME_RE.test(sheetName) &&
        (headerColCount <= 6 || dataRows.length <= 25 || pivotMarkerHits >= 1 || merges.length >= 6)) ||
      (headerColCount <= 3 && dataRows.length <= 15 && merges.length >= 4);

    let classification: WorksheetSummary['classification'] = 'survey_data';
    let classificationReason = `${dataRows.length} data rows × ${headerColCount} columns with tabular survey layout.`;

    if (dataRows.length === 0) {
      classification = 'empty';
      classificationReason = 'Contains headers only without data rows (can still be used as blank header list).';
    } else if (looksLikePivotOrReport) {
      classification = 'summary_pivot';
      classificationReason =
        pivotMarkerHits >= 1
          ? 'Detected pivot/summary report markers (totals, aggregated counts, or report layout).'
          : 'Summary/report layout detected (low tabular column density or merged report blocks).';
    }

    // Score to recommend the best survey worksheet
    let score = 0;
    if (classification === 'survey_data') {
      score += 100;
      score += Math.min(80, headerColCount * 1.5);
      score += Math.min(60, Math.log10(Math.max(1, dataRows.length)) * 22);
      score += rectangularity * 30;
      if (SUMMARY_SHEET_NAME_RE.test(sheetName)) score -= 25;
      if (headerInfo.ambiguousHeader) score -= 20;
    } else if (classification === 'summary_pivot') {
      score = 10;
    } else {
      score = -50;
    }

    const previewHeaders = headerInfo.headers.map((h, i) => h || `Column_${i + 1}`);
    const previewRows = dataRows
      .slice(0, MAX_PREVIEW_ROWS)
      .map((r) => r.slice(0, headerColCount));

    worksheets.push({
      sheetName,
      sheetIndex: sIdx,
      totalRows: grid.length,
      totalCols: headerColCount,
      dataRowCount: dataRows.length,
      headerRowNumber: headerInfo.headerRowIdx + 1,
      hasMultiRowHeader: headerInfo.hasMultiRowHeader,
      classification,
      classificationReason,
      recommendationScore: Math.round(score),
      isRecommended: false,
      excludedByDefault: classification !== 'survey_data',
      previewHeaders,
      previewRows,
    });
  }

  if (worksheets.length === 0) {
    return {
      ok: false,
      issues: [
        {
          worksheetName: 'Workbook',
          rowNumber: 1,
          columnName: 'Workbook',
          severity: 'error',
          errorDescription: 'No worksheets found inside the uploaded workbook.',
          suggestedCorrection: 'Verify that the Excel file has at least one populated worksheet.',
        },
      ],
    };
  }

  // Pick top-scoring worksheet (prefer survey_data)
  const sorted = [...worksheets].sort((a, b) => b.recommendationScore - a.recommendationScore);
  const best = sorted[0];
  let recommendedSheetName: string | null = null;
  if (best && best.classification !== 'empty') {
    best.isRecommended = true;
    best.excludedByDefault = false;
    recommendedSheetName = best.sheetName;
  }

  return {
    ok: true,
    result: {
      fileName,
      fileFormat: formatCheck.format,
      fileSizeBytes: buffer.byteLength,
      worksheets,
      recommendedSheetName,
      issues,
    },
  };
}

/* ============================================================================
 * STEP 2: DETERMINISTIC COLUMN PROFILER, PII MASKER & HIERARCHY DETECTOR
 * ============================================================================ */
const SYSTEM_METADATA_KEYS = new Set([
  '_id',
  '_uuid',
  '_submission_time',
  '_validation_status',
  '_notes',
  '_status',
  '_submitted_by',
  '__version__',
  '_tags',
  '_index',
  '_parent_index',
  '_parent_table_name',
  '_xform_id_string',
  'meta/instanceid',
  'meta/rootuuid',
  'formhub/uuid',
  'instanceid',
  'start',
  'end',
  'deviceid',
  'subscriberid',
  'simserial',
  'phonenumber',
  'audit',
  'timestamp',
  'submission_time',
  'submission id',
  'submission_id',
  'sr no',
  'sr. no',
  'sr. no.',
  's.no',
  's. no.',
  'sl no',
  'sl. no.',
  'serial no',
  'serial number',
]);

const PII_HEADER_RE =
  /(name of respondent|respondent name|beneficiary name|farmer name|household head|head of household|full name|father'?s? name|husband'?s? name|mother'?s? name|spouse name|contact|mobile|phone|whatsapp|email|e-mail|aadhaa?r|pan\s*no|voter\s*id|ration\s*card\s*no|bank\s*account|account\s*no|ifsc|address|house\s*no)/i;

const GEO_DROPDOWN_HEADER_RE =
  /(village|hamlet|panchayat|gram panchayat|taluka|block|tehsil|district|state|cluster|ward|habitation)/i;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PHONE_RE = /^(\+?\d{1,3}[\s-]?)?[6-9]\d{9}$/;
const AADHAAR_RE = /^\d{4}[\s-]?\d{4}[\s-]?\d{4}$/;
const ISO_DATE_RE = /^(\d{4}[-/]\d{1,2}[-/]\d{1,2}|\d{1,2}[-/]\d{1,2}[-/]\d{2,4})$/;
const TIME_RE = /^\d{1,2}:\d{2}(:\d{2})?(\s*(am|pm))?$/i;
const GPS_RE = /^-?\d{1,2}\.\d{3,}[\s,]+-?\d{1,3}\.\d{3,}/;
const YES_NO_SET = new Set(['yes', 'no', 'y', 'n', 'true', 'false', 'हाँ', 'नहीं', 'होय', 'नाही']);
const BINARY_SET = new Set(['0', '1', 'yes', 'no', 'y', 'n', 'true', 'false', 'checked', 'unchecked', 'x', '✓']);

function slugifyKey(raw: string, fallbackIndex: number): string {
  const cleaned = raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 56);
  return cleaned || `field_${fallbackIndex + 1}`;
}

function classifySectionAndCategory(header: string): { section: string; category: string } {
  const h = header.toLowerCase();
  if (/(ntfp|tendu|mahua|bamboo|honey|gum|chironji|forest produce|medicinal plant)/i.test(h)) {
    return { section: 'NTFP & Forest Livelihoods', category: 'NTFP Information' };
  }
  if (/(scheme|pmay|mgnrega|nrega|pds|ayushman|pension|entitlement|benefit|welfare|subsidy|ration)/i.test(h)) {
    return { section: 'Government Schemes & Entitlements', category: 'Government Scheme Information' };
  }
  if (/(id card|certificate|aadhaa?r|voter|caste cert|domicile|bank account|document|passbook|pan card)/i.test(h)) {
    return { section: 'ID Cards & Documentation', category: 'Entitlement Information' };
  }
  if (/(land|acre|hectare|irrigat|crop|farm|soil|seed|harvest|yield|livestock|agri)/i.test(h)) {
    return { section: 'Agriculture, Land & Irrigation', category: 'Agriculture Information' };
  }
  if (/(income|earning|salary|wage|saving|loan|credit|debt|expenditure|occupation|livelihood)/i.test(h)) {
    return { section: 'Livelihood & Income', category: 'Income Information' };
  }
  if (/(school|education|literacy|student|college|dropout|anganwadi|training|skill)/i.test(h)) {
    return { section: 'Education & Skills', category: 'Education Information' };
  }
  if (/(health|nutrition|hospital|clinic|immuniz|anemia|pregnant|maternal|sanitation|water|toilet)/i.test(h)) {
    return { section: 'Health & Nutrition', category: 'Health Information' };
  }
  if (/(shg|self help|gram sabha|committee|fpo|cooperative|institution|group member)/i.test(h)) {
    return { section: 'Community Institutions', category: 'Community Institution Information' };
  }
  if (/(village|block|taluka|district|state|panchayat|ward|gps|latitude|longitude|location)/i.test(h)) {
    return { section: 'Geographic Details', category: 'Geographic Information' };
  }
  if (/(household|family|member|dependent|house type|housing|dwelling)/i.test(h)) {
    return { section: 'Household Information', category: 'Household Information' };
  }
  if (/(challenge|issue|problem|suggestion|feedback|remark|comment|source of information|aware)/i.test(h)) {
    return { section: 'Awareness, Challenges & Feedback', category: 'Monitoring Indicators' };
  }
  if (/(name|age|gender|sex|category|caste|tribe|marital|contact|mobile|phone|email|dob|birth)/i.test(h)) {
    return { section: 'Beneficiary & Personal Information', category: 'Beneficiary Information' };
  }
  return { section: 'General Survey Information', category: 'Other Custom Information' };
}

/**
 * Splits a hierarchical header using Longest Common Prefix against companion headers or clean delimiters.
 */
function extractDelimiterCandidate(header: string): { parent: string; child: string } | null {
  // 1. Slash delimiter: handles both "Parent/Child" and nested "Availability of ID Cards/Certificates/Aadhaar Card"
  if (header.includes('/')) {
    const lastSlash = header.lastIndexOf('/');
    const left = header.slice(0, lastSlash).trim();
    const right = header.slice(lastSlash + 1).trim();
    if (left.length >= 3 && right.length >= 1) {
      return { parent: left, child: right };
    }
  }
  // 2. Bracket notation from Google Forms / SurveyCTO: "Question [Option]"
  const bracketMatch = header.match(/^(.{4,}?)\s*\[([^\]]{1,80})\]$/);
  if (bracketMatch) {
    return { parent: bracketMatch[1].trim(), child: bracketMatch[2].trim() };
  }
  return null;
}

export function profileWorksheet(
  buffer: Buffer,
  fileName: string,
  targetSheetName?: string
): { ok: true; result: WorksheetProfileResult } | { ok: false; issues: UniversalIssue[] } {
  const formatCheck = detectAndValidateFileFormat(fileName, buffer);
  if (!formatCheck.ok) {
    return { ok: false, issues: [formatCheck.issue] };
  }

  let wb: XLSX.WorkBook;
  try {
    wb = readWorkbookSafe(buffer, MAX_PROFILE_ROWS + 20);
  } catch {
    return {
      ok: false,
      issues: [
        {
          worksheetName: targetSheetName || 'Workbook',
          rowNumber: 1,
          columnName: 'Workbook',
          severity: 'error',
          errorDescription: 'Unable to parse workbook for column analysis.',
          suggestedCorrection: 'Re-save the file as an unencrypted .xlsx, .xls, or .csv file.',
        },
      ],
    };
  }

  const sheetName =
    targetSheetName && wb.Sheets[targetSheetName] ? targetSheetName : wb.SheetNames[0];
  const ws = wb.Sheets[sheetName];
  if (!ws) {
    return {
      ok: false,
      issues: [
        {
          worksheetName: targetSheetName || 'Worksheet',
          rowNumber: 1,
          columnName: 'Worksheet',
          severity: 'error',
          errorDescription: `Worksheet "${targetSheetName}" was not found in the uploaded file.`,
          suggestedCorrection: 'Select an existing worksheet from the workbook inspector.',
        },
      ],
    };
  }

  const { grid, merges, maxCols } = extractSheetGrid(ws);
  const headerInfo = detectHeaders(grid, merges, maxCols);
  const dataRows = grid
    .slice(headerInfo.dataStartRowIdx)
    .filter((r) => r.some((c) => c.length > 0))
    .slice(0, MAX_PROFILE_ROWS);

  const issues: UniversalIssue[] = [];
  if (headerInfo.ambiguousHeader) {
    issues.push({
      worksheetName: sheetName,
      rowNumber: headerInfo.headerRowIdx + 1,
      columnName: 'Header Row',
      severity: 'warning',
      errorDescription: `Row ${headerInfo.headerRowIdx + 1} was selected as the header row, but many header cells were blank.`,
      suggestedCorrection: 'Review the detected column names in the Column Mapping table and rename any unnamed columns.',
    });
  }

  const seenHeaders = new Map<string, string>();
  const usedKeys = new Set<string>();
  const columns: ColumnProfile[] = [];

  for (let c = 0; c < headerInfo.headers.length; c++) {
    const rawHeader = (headerInfo.headers[c] || '').replace(/\s+/g, ' ').trim();
    const isBlankHeader = rawHeader.length === 0;
    const originalHeader = isBlankHeader ? `Unnamed Column ${c + 1}` : rawHeader;
    const headerLower = originalHeader.toLowerCase();

    const isDuplicateHeader = !isBlankHeader && seenHeaders.has(headerLower);
    const duplicateOf = isDuplicateHeader ? seenHeaders.get(headerLower) : undefined;
    if (!isBlankHeader && !seenHeaders.has(headerLower)) {
      seenHeaders.set(headerLower, originalHeader);
    }

    if (isBlankHeader) {
      issues.push({
        worksheetName: sheetName,
        rowNumber: headerInfo.headerRowIdx + 1,
        columnName: originalHeader,
        severity: 'warning',
        errorDescription: `Column ${c + 1} has a blank header.`,
        suggestedCorrection: 'Give this column a meaningful question label or exclude it in Column Mapping.',
      });
    } else if (isDuplicateHeader) {
      issues.push({
        worksheetName: sheetName,
        rowNumber: headerInfo.headerRowIdx + 1,
        columnName: originalHeader,
        severity: 'warning',
        errorDescription: `Duplicate column header "${originalHeader}" found in Column ${c + 1}.`,
        suggestedCorrection: 'Verify whether this is a separate question (rename it) or a duplicate column to exclude.',
      });
    }

    let baseKey = slugifyKey(originalHeader, c);
    let normalizedKey = baseKey;
    let suffix = 2;
    while (usedKeys.has(normalizedKey)) {
      normalizedKey = `${baseKey}_${suffix++}`;
    }
    usedKeys.add(normalizedKey);

    const isSystemMetadata =
      SYSTEM_METADATA_KEYS.has(headerLower) ||
      /^_[a-z0-9_]+$/i.test(originalHeader) ||
      /^meta\//i.test(originalHeader);

    // Collect non-empty cell values
    const values: string[] = [];
    for (let r = 0; r < dataRows.length; r++) {
      const v = (dataRows[r]?.[c] || '').trim();
      if (v.length > 0) values.push(v);
    }

    const nonEmptyCount = values.length;
    const totalRowsEvaluated = dataRows.length;
    const nonEmptyPct = totalRowsEvaluated > 0 ? Math.round((nonEmptyCount / totalRowsEvaluated) * 100) : 0;
    const isCompletelyBlank = totalRowsEvaluated > 0 && nonEmptyCount === 0;

    if (isCompletelyBlank && !isSystemMetadata) {
      issues.push({
        worksheetName: sheetName,
        rowNumber: headerInfo.headerRowIdx + 1,
        columnName: originalHeader,
        severity: 'warning',
        errorDescription: `Column "${originalHeader}" has no recorded values in any row.`,
        suggestedCorrection: 'Confirm whether to keep it as an optional form field or exclude it.',
      });
    }

    const freq = new Map<string, number>();
    let numCount = 0;
    let intCount = 0;
    let currencyPrefixCount = 0;
    let pctSuffixCount = 0;
    let dateCount = 0;
    let timeCount = 0;
    let emailCount = 0;
    let phoneCount = 0;
    let aadhaarCount = 0;
    let gpsCount = 0;
    let yesNoCount = 0;
    let binaryCount = 0;
    let totalLen = 0;
    let maxLen = 0;
    let numMin: number | undefined;
    let numMax: number | undefined;

    for (const v of values) {
      freq.set(v, (freq.get(v) || 0) + 1);
      totalLen += v.length;
      if (v.length > maxLen) maxLen = v.length;

      const lowerV = v.toLowerCase();
      if (YES_NO_SET.has(lowerV)) yesNoCount++;
      if (BINARY_SET.has(lowerV)) binaryCount++;
      if (EMAIL_RE.test(v)) emailCount++;
      if (PHONE_RE.test(v.replace(/\s+/g, ''))) phoneCount++;
      if (AADHAAR_RE.test(v)) aadhaarCount++;
      if (GPS_RE.test(v)) gpsCount++;
      if (ISO_DATE_RE.test(v)) dateCount++;
      if (TIME_RE.test(v)) timeCount++;

      const strippedCurrency = v.replace(/^[₹$]|^rs\.?\s*/i, '').replace(/,/g, '').trim();
      if (/^[₹$]|^rs\.?\s*/i.test(v) && /^-?\d+(\.\d+)?$/.test(strippedCurrency)) {
        currencyPrefixCount++;
      }
      const strippedPct = v.replace(/%$/, '').trim();
      if (v.endsWith('%') && /^-?\d+(\.\d+)?$/.test(strippedPct)) {
        pctSuffixCount++;
      }
      if (/^-?\d+(\.\d+)?$/.test(strippedCurrency)) {
        const n = Number(strippedCurrency);
        if (Number.isFinite(n)) {
          numCount++;
          if (Number.isInteger(n)) intCount++;
          if (numMin === undefined || n < numMin) numMin = n;
          if (numMax === undefined || n > numMax) numMax = n;
        }
      }
    }

    const distinctCount = freq.size;
    const distinctRatio = nonEmptyCount > 0 ? distinctCount / nonEmptyCount : 0;
    const avgLength = nonEmptyCount > 0 ? Math.round(totalLen / nonEmptyCount) : 0;
    const denom = Math.max(1, nonEmptyCount);

    const numRate = numCount / denom;
    const intRate = intCount / denom;
    const dateRate = dateCount / denom;
    const timeRate = timeCount / denom;
    const emailRate = emailCount / denom;
    const phoneRate = phoneCount / denom;
    const aadhaarRate = aadhaarCount / denom;
    const gpsRate = gpsCount / denom;
    const yesNoRate = yesNoCount / denom;
    const binaryRate = binaryCount / denom;
    const pctRate = pctSuffixCount / denom;
    const currencyRate = currencyPrefixCount / denom;

    // PII Detection (never expose PII values as options or send them to Gemini)
    let isPii = false;
    let piiReason: string | undefined;
    let maskedPattern: string | undefined;

    if (phoneRate >= 0.5 || /(mobile|phone|contact\s*no|contact\s*number|whatsapp)/i.test(headerLower)) {
      isPii = true;
      piiReason = 'Phone / mobile number column';
      maskedPattern = '10-digit mobile number';
    } else if (emailRate >= 0.5 || /(e-?mail)/i.test(headerLower)) {
      isPii = true;
      piiReason = 'Email address column';
      maskedPattern = 'email@domain.org';
    } else if (aadhaarRate >= 0.4 || /(aadhaa?r|pan\s*no|bank\s*account|account\s*no)/i.test(headerLower)) {
      isPii = true;
      piiReason = 'Government ID or financial account number';
      maskedPattern = 'Masked sensitive ID number';
    } else if (
      PII_HEADER_RE.test(originalHeader) &&
      !/(village|district|block|taluka|scheme|crop|occupation|category)/i.test(headerLower)
    ) {
      isPii = true;
      piiReason = 'Personal identifier (respondent / household member name or address)';
      maskedPattern = `Free text (${distinctCount} unique values, avg ${avgLength} chars)`;
    } else if (
      distinctRatio > 0.7 &&
      nonEmptyCount >= 20 &&
      numRate < 0.2 &&
      dateRate < 0.2 &&
      !GEO_DROPDOWN_HEADER_RE.test(headerLower)
    ) {
      // High-cardinality free text or names: treat as non-categorical & mask samples
      maskedPattern = `High-cardinality text (${distinctCount} unique values, avg ${avgLength} chars)`;
    }

    // Mixed data type detection
    let isMixedType = false;
    let mixedTypeDetail: string | undefined;
    const colWarnings: string[] = [];
    if (nonEmptyCount >= 10 && numRate >= 0.35 && numRate <= 0.82 && !isPii) {
      isMixedType = true;
      mixedTypeDetail = `Mixed numeric (${Math.round(numRate * 100)}%) and text (${Math.round((1 - numRate) * 100)}%) values detected.`;
      colWarnings.push(mixedTypeDetail);
      issues.push({
        worksheetName: sheetName,
        rowNumber: headerInfo.headerRowIdx + 2,
        columnName: originalHeader,
        severity: 'warning',
        errorDescription: mixedTypeDetail,
        suggestedCorrection: 'Verify whether this field should be Numeric/Currency or a Categorical Dropdown (e.g., ranges).',
      });
    }

    // Dual-signal Field Type Inference (header meaning + actual observed data patterns!)
    let inferredType: FormFieldDef['type'] = 'text';
    let confidence: 'high' | 'medium' | 'low' = 'high';
    const isGeoDropdown = GEO_DROPDOWN_HEADER_RE.test(headerLower);

    if (isSystemMetadata) {
      inferredType = 'text';
    } else if (gpsRate >= 0.5 || /(^gps|gps\s|latitude|longitude|geopoint|coordinates)/i.test(headerLower)) {
      inferredType = 'gps';
    } else if (/(photo|image|picture|selfie|camera)/i.test(headerLower) && numRate < 0.2) {
      inferredType = 'photo';
    } else if (/(signature|sign\b)/i.test(headerLower) && numRate < 0.2) {
      inferredType = 'signature';
    } else if (/(upload|attachment|certificate file|scan|pdf|document file)/i.test(headerLower) && numRate < 0.2) {
      inferredType = 'document';
    } else if (emailRate >= 0.5 || /(e-?mail)/i.test(headerLower)) {
      inferredType = 'email';
    } else if (phoneRate >= 0.5 || /(mobile|phone|contact\s*no|contact\s*number|whatsapp)/i.test(headerLower)) {
      inferredType = 'mobile';
    } else if (dateRate >= 0.65 || (/\b(date|dob|birth\s*date)\b/i.test(headerLower) && nonEmptyCount === 0)) {
      inferredType = 'date';
    } else if (timeRate >= 0.65 || (/\btime\b/i.test(headerLower) && !/(times|timely)/i.test(headerLower) && nonEmptyCount === 0)) {
      inferredType = 'time';
    } else if (
      (nonEmptyCount > 0 && yesNoRate >= 0.8 && distinctCount <= 3) ||
      (/^(are you|do you|does your|did you|is there|have you|has your|whether)\b/i.test(headerLower) &&
        (nonEmptyCount === 0 || yesNoRate >= 0.65))
    ) {
      inferredType = 'yes_no';
    } else if (
      nonEmptyCount > 0 &&
      binaryRate >= 0.85 &&
      distinctCount <= 2 &&
      extractDelimiterCandidate(originalHeader) !== null
    ) {
      inferredType = 'checkbox';
    } else if (
      (pctRate >= 0.5 || (/(percent|percentage|%)/i.test(headerLower) && (nonEmptyCount === 0 || numRate >= 0.7))) &&
      (numMax === undefined || numMax <= 100)
    ) {
      inferredType = 'percentage';
    } else if (
      /(rating|score|satisfaction|likert)/i.test(headerLower) &&
      numRate >= 0.7 &&
      numMin !== undefined &&
      numMax !== undefined &&
      numMin >= 1 &&
      numMax <= 5 &&
      intRate >= 0.9
    ) {
      inferredType = 'rating';
    } else if (
      (currencyRate >= 0.5 ||
        /(income|salary|revenue|earning|amount|cost|price|expenditure|savings|loan|grant|fund|inr|rupee|rs\b)/i.test(
          headerLower
        )) &&
      (nonEmptyCount > 0 ? numRate >= 0.75 : true)
    ) {
      // Important: if header says "Monthly Income" but sample values are text brackets like "Below 5000",
      // numRate will be < 0.75, so it falls through to Dropdown below!
      inferredType = 'currency';
    } else if (nonEmptyCount > 0 && numRate >= 0.85) {
      inferredType = intRate >= 0.92 ? 'number' : 'decimal';
    } else if (
      nonEmptyCount === 0 &&
      /(^age\b|members|count|total\s|number of|years|acres|area|quantity|yield)/i.test(headerLower)
    ) {
      inferredType = /(acres|hectare|area|yield|weight|kg|litr)/i.test(headerLower) ? 'decimal' : 'number';
      confidence = 'medium';
    } else if (
      !isPii &&
      nonEmptyCount >= 3 &&
      ((distinctCount >= 2 && distinctCount <= 25 && distinctRatio <= 0.45 && avgLength <= 65) ||
        (isGeoDropdown && distinctCount >= 1 && distinctCount <= 80))
    ) {
      inferredType = distinctCount <= 4 && !isGeoDropdown && avgLength <= 24 ? 'radio' : 'select';
    } else if (
      avgLength >= 60 ||
      maxLen >= 140 ||
      /(suggestion|remark|comment|feedback|challenge|issue|problem|describe|explain|detail|reason|story|note)/i.test(
        headerLower
      )
    ) {
      inferredType = 'textarea';
    } else {
      inferredType = 'text';
      if (isMixedType || isBlankHeader || isCompletelyBlank) confidence = 'low';
    }

    // Safe non-PII options & top-value summaries
    const sortedEntries = Array.from(freq.entries()).sort((a, b) => b[1] - a[1]);
    let suggestedOptions: string[] = [];
    const optionBearingTypes = new Set<FormFieldDef['type']>(['select', 'radio', 'multiselect']);
    if (!isPii && !isSystemMetadata && optionBearingTypes.has(inferredType)) {
      const cap = isGeoDropdown ? 60 : 25;
      suggestedOptions = sortedEntries
        .map(([val]) => val)
        .filter((val) => val.length <= 85)
        .slice(0, cap);
    }

    const topValueSummary = isPii
      ? []
      : sortedEntries.slice(0, 8).map(([value, count]) => ({
          value: value.length > 60 ? `${value.slice(0, 57)}...` : value,
          count,
        }));

    const { section, category } = classifySectionAndCategory(originalHeader);

    columns.push({
      colIndex: c,
      originalHeader,
      normalizedKey,
      isBlankHeader,
      isDuplicateHeader,
      duplicateOf,
      isCompletelyBlank,
      isSystemMetadata,
      isPii,
      piiReason,
      maskedPattern,
      nonEmptyCount,
      totalRowsEvaluated,
      nonEmptyPct,
      distinctCount,
      distinctRatio: Number(distinctRatio.toFixed(3)),
      avgLength,
      maxLength: maxLen,
      numericMin: numMin,
      numericMax: numMax,
      inferredType,
      inferredSection: isSystemMetadata ? 'System Metadata' : section,
      inferredCategory: isSystemMetadata ? 'System Metadata' : category,
      suggestedOptions,
      topValueSummary,
      isBinaryIndicator: nonEmptyCount > 0 ? binaryRate >= 0.8 : false,
      isYesNo: nonEmptyCount > 0 ? yesNoRate >= 0.8 : false,
      isMixedType,
      mixedTypeDetail,
      hierarchyRole: 'standalone',
      defaultMappingAction: isSystemMetadata
        ? 'system_metadata'
        : isCompletelyBlank
          ? 'exclude'
          : 'question',
      confidence,
      warnings: colWarnings,
    });
  }

  /* ============================================================================
   * HIERARCHICAL PARENT-CHILD DETECTION (KoboToolbox / ODK / SurveyCTO / Google)
   * ============================================================================ */
  const headerIndexByNormalized = new Map<string, number>();
  for (const col of columns) {
    if (!col.isSystemMetadata) {
      headerIndexByNormalized.set(col.originalHeader.toLowerCase().replace(/\s+/g, ' ').trim(), col.colIndex);
    }
  }

  // Group candidate child columns by their parent prefix
  // Handles nested slashes like "Sources of Information/NGOs/Community Workers" by checking if an earlier prefix matches a real parent column!
  const candidateGroups = new Map<
    string,
    { parentLabel: string; parentSummaryColIndex: number | null; children: Array<{ colIndex: number; childLabel: string }> }
  >();

  for (const col of columns) {
    if (col.isSystemMetadata) continue;
    const raw = col.originalHeader;

    let matchedParent: string | null = null;
    let matchedChild: string | null = null;
    let parentSummaryIdx: number | null = null;

    // First check if any prefix before a '/' matches an existing summary parent column in the sheet
    if (raw.includes('/')) {
      const parts = raw.split('/').map((p) => p.trim());
      for (let cut = parts.length - 1; cut >= 1; cut--) {
        const prefixCandidate = parts.slice(0, cut).join('/').trim();
        const suffixCandidate = parts.slice(cut).join('/').trim();
        const normPrefix = prefixCandidate.toLowerCase().replace(/\s+/g, ' ');
        if (headerIndexByNormalized.has(normPrefix) && suffixCandidate.length > 0) {
          matchedParent = columns[headerIndexByNormalized.get(normPrefix)!].originalHeader;
          matchedChild = suffixCandidate;
          parentSummaryIdx = headerIndexByNormalized.get(normPrefix)!;
          break;
        }
      }
    }

    // Fallback to standard delimiter extraction ("Parent/Child" or "Parent [Child]")
    if (!matchedParent) {
      const cand = extractDelimiterCandidate(raw);
      if (cand) {
        matchedParent = cand.parent;
        matchedChild = cand.child;
        const normP = cand.parent.toLowerCase().replace(/\s+/g, ' ');
        if (headerIndexByNormalized.has(normP)) {
          parentSummaryIdx = headerIndexByNormalized.get(normP)!;
        }
      }
    }

    if (matchedParent && matchedChild) {
      const groupKey = matchedParent.toLowerCase().replace(/\s+/g, ' ');
      const existing = candidateGroups.get(groupKey);
      if (existing) {
        existing.children.push({ colIndex: col.colIndex, childLabel: matchedChild });
        if (existing.parentSummaryColIndex === null && parentSummaryIdx !== null) {
          existing.parentSummaryColIndex = parentSummaryIdx;
        }
      } else {
        candidateGroups.set(groupKey, {
          parentLabel: matchedParent,
          parentSummaryColIndex: parentSummaryIdx,
          children: [{ colIndex: col.colIndex, childLabel: matchedChild }],
        });
      }
    }
  }

  const hierarchyGroups: HierarchyGroup[] = [];
  let groupCounter = 0;

  for (const [, group] of candidateGroups.entries()) {
    // Conservative merge rule: need >= 2 child columns OR 1 child + explicit parent summary column
    if (group.children.length < 2 && group.parentSummaryColIndex === null) {
      continue;
    }

    groupCounter++;
    const childCols = group.children.map((ch) => columns[ch.colIndex]);
    const binaryLikeCount = childCols.filter(
      (c) =>
        c.isBinaryIndicator ||
        c.isYesNo ||
        c.nonEmptyCount === 0 ||
        (c.distinctCount <= 2 && c.avgLength <= 45)
    ).length;
    const binaryFraction = binaryLikeCount / Math.max(1, childCols.length);

    let relationship: HierarchyGroup['relationship'];
    let groupConfidence: 'high' | 'medium' | 'low';
    let reason: string;

    if (group.children.length >= 2 && binaryFraction >= 0.8) {
      relationship = 'multiselect_options';
      groupConfidence = 'high';
      reason = `${group.children.length} binary/indicator sub-columns share parent "${group.parentLabel}" — merged into one Multiple Choice question.`;
    } else if (binaryFraction < 0.4) {
      relationship = 'separate_subquestions';
      groupConfidence = 'medium';
      reason = `${group.children.length} sub-columns under "${group.parentLabel}" hold distinct non-binary values — preserved as separate sub-questions.`;
    } else {
      relationship = 'ambiguous';
      groupConfidence = 'low';
      reason = `Mixed binary and non-binary values across ${group.children.length} sub-columns under "${group.parentLabel}". Review mapping before generating.`;
      issues.push({
        worksheetName: sheetName,
        rowNumber: headerInfo.headerRowIdx + 1,
        columnName: group.parentLabel,
        severity: 'warning',
        errorDescription: `Ambiguous hierarchical column group "${group.parentLabel}" (${group.children.length} sub-columns).`,
        suggestedCorrection: 'Use Column Mapping to confirm whether to merge into Multiple Choice or keep as separate questions.',
      });
    }

    const groupId = `grp_${groupCounter}`;
    hierarchyGroups.push({
      groupId,
      parentLabel: group.parentLabel,
      parentSummaryColIndex: group.parentSummaryColIndex,
      childColIndices: group.children.map((c) => c.colIndex),
      childLabels: group.children.map((c) => c.childLabel),
      relationship,
      confidence: groupConfidence,
      reason,
    });

    if (relationship === 'multiselect_options') {
      if (group.parentSummaryColIndex !== null) {
        const parentCol = columns[group.parentSummaryColIndex];
        parentCol.hierarchyRole = 'parent_summary';
        parentCol.inferredType = 'multiselect';
        parentCol.suggestedOptions = group.children.map((c) => c.childLabel);
        parentCol.defaultMappingAction = 'question';
        parentCol.parentGroupName = group.parentLabel;
      }
      for (const ch of group.children) {
        const childCol = columns[ch.colIndex];
        childCol.parentGroupName = group.parentLabel;
        childCol.childOptionLabel = ch.childLabel;
        childCol.hierarchyRole = 'child_option';
        childCol.defaultMappingAction = 'merge_parent';
      }
    } else {
      for (const ch of group.children) {
        const childCol = columns[ch.colIndex];
        childCol.parentGroupName = group.parentLabel;
        childCol.childOptionLabel = ch.childLabel;
        childCol.hierarchyRole = 'child_subquestion';
        childCol.defaultMappingAction = relationship === 'separate_subquestions' ? 'sub_question' : 'question';
        if (relationship === 'ambiguous') {
          childCol.confidence = 'low';
          childCol.warnings.push('Part of an ambiguous hierarchical group — verify mapping.');
        }
      }
    }
  }

  return {
    ok: true,
    result: {
      sheetName,
      headerRowNumber: headerInfo.headerRowIdx + 1,
      hasMultiRowHeader: headerInfo.hasMultiRowHeader,
      totalDataRows: dataRows.length,
      totalColumns: columns.length,
      columns,
      hierarchyGroups,
      issues,
    },
  };
}

/* ============================================================================
 * EXTRACT RAW ROWS FOR OPTIONAL "IMPORT EXISTING EXCEL DATA AS SUBMISSIONS"
 * ============================================================================ */
export function extractSheetRecordsForImport(
  buffer: Buffer,
  sheetName: string
): { headers: string[]; rows: Record<string, string>[] } {
  const wb = readWorkbookSafe(buffer, MAX_IMPORT_DATA_ROWS + 20);
  const ws = wb.Sheets[sheetName] || wb.Sheets[wb.SheetNames[0]];
  if (!ws) return { headers: [], rows: [] };

  const { grid, merges, maxCols } = extractSheetGrid(ws);
  const headerInfo = detectHeaders(grid, merges, maxCols);
  const headers = headerInfo.headers.map((h, i) => (h || `Unnamed Column ${i + 1}`).replace(/\s+/g, ' ').trim());

  const rows: Record<string, string>[] = [];
  for (let r = headerInfo.dataStartRowIdx; r < grid.length && rows.length < MAX_IMPORT_DATA_ROWS; r++) {
    const rawRow = grid[r];
    if (!rawRow || !rawRow.some((c) => c.length > 0)) continue;
    const obj: Record<string, string> = {};
    for (let c = 0; c < headers.length; c++) {
      obj[headers[c]] = rawRow[c] || '';
    }
    rows.push(obj);
  }
  return { headers, rows };
}

/* ============================================================================
 * EXPORT UNIVERSAL VALIDATION ISSUES TO EXCEL (.xlsx)
 * ============================================================================ */
export async function buildUniversalIssuesExcelBuffer(
  fileName: string,
  issues: UniversalIssue[]
): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Issues & Warnings');
  ws.columns = [
    { header: 'Worksheet Name', key: 'worksheetName', width: 28 },
    { header: 'Severity', key: 'severityLabel', width: 16 },
    { header: 'Row Number', key: 'rowNumber', width: 12 },
    { header: 'Column Name', key: 'columnName', width: 28 },
    { header: 'Error / Warning', key: 'errorDescription', width: 48 },
    { header: 'Suggested Correction', key: 'suggestedCorrection', width: 50 },
  ];
  const header = ws.getRow(1);
  header.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  header.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F766E' } };
  header.height = 24;

  for (const item of issues) {
    ws.addRow({
      ...item,
      severityLabel:
        item.severity === 'error'
          ? 'Critical Error'
          : item.severity === 'warning'
            ? 'Warning'
            : 'Suggestion',
    });
  }

  const meta = wb.addWorksheet('Summary');
  meta.columns = [
    { header: 'Property', key: 'k', width: 24 },
    { header: 'Value', key: 'v', width: 48 },
  ];
  meta.addRow({ k: 'Source File', v: fileName });
  meta.addRow({ k: 'Critical Errors', v: issues.filter((i) => i.severity === 'error').length });
  meta.addRow({ k: 'Warnings', v: issues.filter((i) => i.severity === 'warning').length });
  meta.addRow({ k: 'Suggestions', v: issues.filter((i) => i.severity === 'suggestion').length });
  meta.addRow({ k: 'Generated At', v: new Date().toISOString() });

  const buf = await wb.xlsx.writeBuffer();
  return Buffer.from(buf);
}
