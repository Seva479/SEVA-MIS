import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Check,
  Database,
  Download,
  Eye,
  FileSpreadsheet,
  Layers,
  ListChecks,
  Plus,
  RefreshCw,
  Save,
  Send,
  ShieldCheck,
  Sparkles,
  Table2,
  Trash2,
  Upload,
  Wrench,
  X,
} from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { evaluateFormula } from '../../lib/formulaEval';
import type { FormFieldDef } from '../../db/schema';
import { ConfirmModal } from '../ui/ConfirmModal';

type IssueSeverity = 'error' | 'warning' | 'suggestion';
type ColumnMappingAction =
  | 'question'
  | 'merge_parent'
  | 'sub_question'
  | 'dropdown_option'
  | 'exclude'
  | 'response_only'
  | 'system_metadata';

interface UniversalIssue {
  worksheetName: string;
  rowNumber: number;
  columnName: string;
  severity: IssueSeverity;
  errorDescription: string;
  suggestedCorrection: string;
}

interface WorksheetSummary {
  sheetName: string;
  sheetIndex: number;
  totalRows: number;
  totalCols: number;
  dataRowCount: number;
  headerRowNumber: number;
  hasMultiRowHeader: boolean;
  classification: 'survey_data' | 'summary_pivot' | 'empty';
  classificationReason: string;
  recommendationScore: number;
  isRecommended: boolean;
  excludedByDefault: boolean;
  previewHeaders: string[];
  previewRows: string[][];
}

interface InspectResponse {
  jobId: string;
  hasTempFile: boolean;
  fileName: string;
  fileFormat: 'xlsx' | 'xls' | 'csv';
  fileSizeBytes: number;
  worksheets: WorksheetSummary[];
  recommendedSheetName: string | null;
  issues: UniversalIssue[];
}

interface ColumnMappingItem {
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

interface HierarchyGroup {
  groupId: string;
  parentLabel: string;
  parentSummaryColIndex: number | null;
  childColIndices: number[];
  childLabels: string[];
  relationship: 'multiselect_options' | 'separate_subquestions' | 'ambiguous';
  confidence: 'high' | 'medium' | 'low';
  reason: string;
}

interface AnalyzeResponse {
  jobId: string;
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
  hierarchyGroups: HierarchyGroup[];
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

interface ImportDataPreviewResponse {
  formId: string;
  formName: string;
  sheetName: string;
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

interface ImportDataConfirmResponse {
  importedCount: number;
  flaggedCount: number;
  formId: string;
  formName: string;
}

export interface UniversalExcelFormStudioProps {
  projects: Array<{ id: string; name: string }>;
  selectedProjectId: string;
  onLoadIntoBuilder: (payload: {
    name: string;
    description: string;
    projectId: string;
    fields: FormFieldDef[];
    importJobId: string;
    sourceType: 'universal_excel';
  }) => void;
  onSavedForm: (
    formId: string,
    status: 'draft' | 'published',
    meta?: { jobId: string; sheetName: string }
  ) => void;
}

const ALL_FIELD_TYPES: Array<{ type: FormFieldDef['type']; label: string }> = [
  { type: 'text', label: 'Short Text' },
  { type: 'textarea', label: 'Long Text' },
  { type: 'number', label: 'Number' },
  { type: 'decimal', label: 'Decimal' },
  { type: 'currency', label: 'Currency (INR)' },
  { type: 'percentage', label: 'Percentage (%)' },
  { type: 'date', label: 'Date' },
  { type: 'time', label: 'Time' },
  { type: 'email', label: 'Email' },
  { type: 'mobile', label: 'Mobile Number' },
  { type: 'select', label: 'Dropdown' },
  { type: 'radio', label: 'Radio Button' },
  { type: 'multiselect', label: 'Multiple Choice' },
  { type: 'yes_no', label: 'Yes / No' },
  { type: 'checkbox', label: 'Checkbox' },
  { type: 'rating', label: 'Rating (1-5)' },
  { type: 'gps', label: 'GPS Coordinate' },
  { type: 'photo', label: 'Photo Upload' },
  { type: 'document', label: 'Document Upload' },
  { type: 'signature', label: 'Signature Pad' },
  { type: 'calculated', label: 'Calculated Field' },
  { type: 'section_heading', label: 'Section Heading' },
  { type: 'info_text', label: 'Info / Note Text' },
];

const MAPPING_ACTIONS: Array<{ value: ColumnMappingAction; label: string }> = [
  { value: 'question', label: 'Generate as Question' },
  { value: 'merge_parent', label: 'Merge with Parent Question' },
  { value: 'sub_question', label: 'Treat as Sub-question' },
  { value: 'dropdown_option', label: 'Treat as Dropdown Options' },
  { value: 'exclude', label: 'Exclude from Form' },
  { value: 'response_only', label: 'Import as Existing Response Field' },
  { value: 'system_metadata', label: 'Treat as System Metadata' },
];

const OPTION_FIELD_TYPES = new Set<FormFieldDef['type']>(['select', 'multiselect', 'radio']);
const NUMERIC_FIELD_TYPES = new Set<FormFieldDef['type']>(['number', 'decimal', 'percentage', 'currency', 'rating']);
const NON_INPUT_FIELD_TYPES = new Set<FormFieldDef['type']>(['section_heading', 'info_text']);

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const UniversalExcelFormStudio: React.FC<UniversalExcelFormStudioProps> = ({
  projects,
  selectedProjectId,
  onLoadIntoBuilder,
  onSavedForm,
}) => {
  const [stage, setStage] = useState<'upload' | 'sheets' | 'studio'>('upload');
  const [projectId, setProjectId] = useState<string>(
    selectedProjectId !== 'all' ? selectedProjectId : projects[0]?.id || ''
  );

  // Stage 1 & 2 state
  const [inspecting, setInspecting] = useState(false);
  const [inspection, setInspection] = useState<InspectResponse | null>(null);
  const [selectedSheetName, setSelectedSheetName] = useState<string>('');
  const [hasTempFile, setHasTempFile] = useState(false);
  const [isDragging, setIsDragging] = useState(false);

  // Stage 3 Studio state
  const [analyzing, setAnalyzing] = useState(false);
  const [analysis, setAnalysis] = useState<AnalyzeResponse | null>(null);
  const [formTitle, setFormTitle] = useState('');
  const [formDesc, setFormDesc] = useState('');
  const [fields, setFields] = useState<FormFieldDef[]>([]);
  const [columnMappings, setColumnMappings] = useState<ColumnMappingItem[]>([]);
  const [mappingsDirty, setMappingsDirty] = useState(false);
  const [rebuilding, setRebuilding] = useState(false);
  const [studioTab, setStudioTab] = useState<'preview' | 'mapping' | 'issues'>('preview');
  const [selectedFieldIdx, setSelectedFieldIdx] = useState<number>(0);
  const [activeSectionFilter, setActiveSectionFilter] = useState<string>('all');
  const [issueSeverityFilter, setIssueSeverityFilter] = useState<'all' | IssueSeverity>('all');
  const [previewAnswers, setPreviewAnswers] = useState<Record<string, string | number | boolean>>({});
  const [newOptionText, setNewOptionText] = useState('');

  // Save / Publish / Optional Response Import state
  const [saving, setSaving] = useState(false);
  const [publishConfirmOpen, setPublishConfirmOpen] = useState(false);
  const [deleteFileConfirmOpen, setDeleteFileConfirmOpen] = useState(false);
  const [savedForm, setSavedForm] = useState<{ id: string; name: string; status: 'draft' | 'published' } | null>(
    null
  );
  const [importPreviewLoading, setImportPreviewLoading] = useState(false);
  const [importPreview, setImportPreview] = useState<ImportDataPreviewResponse | null>(null);
  const [importConfirmedCheck, setImportConfirmedCheck] = useState(false);
  const [importingResponses, setImportingResponses] = useState(false);
  const [importDoneResult, setImportDoneResult] = useState<ImportDataConfirmResponse | null>(null);

  // Feedback
  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const selectedWorksheet = useMemo(
    () => inspection?.worksheets.find((w) => w.sheetName === selectedSheetName) || null,
    [inspection, selectedSheetName]
  );

  const sections = useMemo(() => {
    const seen = new Set<string>();
    const list: string[] = [];
    for (const f of fields) {
      const sec = f.section?.trim() || 'General';
      if (!seen.has(sec)) {
        seen.add(sec);
        list.push(sec);
      }
    }
    return list;
  }, [fields]);

  const allIssues = useMemo(() => {
    return analysis?.issues || inspection?.issues || [];
  }, [analysis, inspection]);

  const issueCounts = useMemo(() => {
    let error = 0;
    let warning = 0;
    let suggestion = 0;
    for (const iss of allIssues) {
      if (iss.severity === 'error') error++;
      else if (iss.severity === 'warning') warning++;
      else suggestion++;
    }
    return { error, warning, suggestion, total: allIssues.length };
  }, [allIssues]);

  const filteredIssues = useMemo(() => {
    if (issueSeverityFilter === 'all') return allIssues;
    return allIssues.filter((i) => i.severity === issueSeverityFilter);
  }, [allIssues, issueSeverityFilter]);

  const selectedField = fields[selectedFieldIdx] || null;

  /* -------------------- STAGE 1: UPLOAD & INSPECT -------------------- */
  const processFileUpload = async (file: File) => {
    const ext = file.name.toLowerCase().split('.').pop() || '';
    if (!['xlsx', 'xls', 'csv'].includes(ext)) {
      setErrorMsg('Unsupported file type. Please upload an .xlsx, .xls, or .csv spreadsheet.');
      return;
    }
    if (file.size > 15 * 1024 * 1024) {
      setErrorMsg('File exceeds the 15 MB maximum upload limit.');
      return;
    }

    setInspecting(true);
    setErrorMsg(null);
    setNotice(null);
    setSavedForm(null);
    setImportPreview(null);
    setImportDoneResult(null);

    try {
      const buf = await file.arrayBuffer();
      const base64Content = arrayBufferToBase64(buf);
      const res = await apiFetch<InspectResponse>('/api/forms/universal/inspect', {
        method: 'POST',
        body: JSON.stringify({
          fileName: file.name,
          base64Content,
          projectId: projectId || undefined,
        }),
      });
      setInspection(res);
      setHasTempFile(res.hasTempFile);
      const defaultSheet =
        res.recommendedSheetName ||
        res.worksheets.find((w) => w.classification !== 'empty')?.sheetName ||
        res.worksheets[0]?.sheetName ||
        '';
      setSelectedSheetName(defaultSheet);
      setStage('sheets');
      setNotice(
        `Inspected "${res.fileName}" (${res.worksheets.length} worksheet${res.worksheets.length === 1 ? '' : 's'}). Review the recommended survey sheet below before analysing.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to inspect spreadsheet.');
    } finally {
      setInspecting(false);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) void processFileUpload(file);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) void processFileUpload(file);
  };

  /* -------------------- STAGE 2 -> 3: ANALYZE SELECTED WORKSHEET -------------------- */
  const runAnalysis = async (useAi: boolean) => {
    if (!inspection || !selectedSheetName) return;
    setAnalyzing(true);
    setErrorMsg(null);
    setNotice(null);
    setSavedForm(null);
    setImportPreview(null);
    setImportDoneResult(null);

    try {
      const res = await apiFetch<AnalyzeResponse>('/api/forms/universal/analyze', {
        method: 'POST',
        body: JSON.stringify({
          jobId: inspection.jobId,
          sheetName: selectedSheetName,
          useAi,
        }),
      });
      setAnalysis(res);
      setFormTitle(res.suggestedFormTitle);
      setFormDesc(res.suggestedFormDescription);
      setFields(res.fields);
      setColumnMappings(res.columnMappings);
      setMappingsDirty(false);
      setSelectedFieldIdx(0);
      setActiveSectionFilter('all');
      setStudioTab('preview');
      setStage('studio');
      setNotice(
        res.aiUsed
          ? `Analysed "${res.sheetName}" (${res.totalColumns} columns · ${res.totalDataRows.toLocaleString()} source rows) using ${res.aiModel || 'Gemini AI'}. Generated ${res.fields.length} structured questions across ${res.sections.length} section(s).`
          : `Analysed "${res.sheetName}" (${res.totalColumns} columns) using structural profiling. Generated ${res.fields.length} questions across ${res.sections.length} section(s).`
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Analysis failed. You can retry with Gemini AI or run Structural Profiling.'
      );
    } finally {
      setAnalyzing(false);
    }
  };

  /* -------------------- FIELD EDITING IN 3-PANEL STUDIO -------------------- */
  const updateFieldAt = (index: number, patch: Partial<FormFieldDef>) => {
    setFields((prev) => prev.map((f, idx) => (idx === index ? { ...f, ...patch } : f)));
  };

  const setGlobalLabelMode = (mode: 'original' | 'ai') => {
    setFields((prev) =>
      prev.map((f) => {
        if (NON_INPUT_FIELD_TYPES.has(f.type)) return f;
        const nextLabel =
          mode === 'original'
            ? f.sourceColumnName || f.label
            : f.aiLabel || f.label;
        return { ...f, label: nextLabel, labelMode: mode };
      })
    );
    setNotice(
      mode === 'original'
        ? 'Switched all questions to Original Excel Column Headers.'
        : 'Switched all questions to AI-Generated Natural Survey Questions.'
    );
  };

  const handleAddQuestion = () => {
    const nextIdx = fields.length + 1;
    const defaultSection = selectedField?.section || sections[sections.length - 1] || 'General';
    const newField: FormFieldDef = {
      key: `custom_question_${nextIdx}`,
      label: `New Question ${nextIdx}`,
      type: 'text',
      section: defaultSection,
      required: false,
      labelMode: 'manual',
      confidence: 'high',
    };
    setFields((prev) => [...prev, newField]);
    setSelectedFieldIdx(fields.length);
    setStudioTab('preview');
  };

  const moveFieldAt = (index: number, delta: number) => {
    const target = index + delta;
    if (target < 0 || target >= fields.length) return;
    setFields((prev) => {
      const next = [...prev];
      const [item] = next.splice(index, 1);
      next.splice(target, 0, item);
      return next;
    });
    setSelectedFieldIdx(target);
  };

  const removeFieldAt = (index: number) => {
    setFields((prev) => prev.filter((_, i) => i !== index));
    setSelectedFieldIdx((prev) => Math.max(0, Math.min(prev, fields.length - 2)));
  };

  /* -------------------- ADVANCED COLUMN MAPPING REBUILD -------------------- */
  const updateColumnMapping = (colIndex: number, patch: Partial<ColumnMappingItem>) => {
    setColumnMappings((prev) =>
      prev.map((m) => (m.colIndex === colIndex ? { ...m, ...patch } : m))
    );
    setMappingsDirty(true);
  };

  const applyMappingChanges = async () => {
    if (!inspection || !analysis) return;
    setRebuilding(true);
    setErrorMsg(null);
    try {
      const res = await apiFetch<{
        fields: FormFieldDef[];
        sections: string[];
        extraIssues: UniversalIssue[];
      }>('/api/forms/universal/rebuild-from-mappings', {
        method: 'POST',
        body: JSON.stringify({
          jobId: inspection.jobId,
          sheetName: analysis.sheetName,
          columnMappings,
        }),
      });
      setFields(res.fields);
      setMappingsDirty(false);
      setSelectedFieldIdx(0);
      setStudioTab('preview');
      setNotice(
        `Applied column mappings — regenerated ${res.fields.length} form questions across ${res.sections.length} section(s).`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to rebuild form from column mappings.');
    } finally {
      setRebuilding(false);
    }
  };

  /* -------------------- SAVE DRAFT / PUBLISH / LOAD INTO FORM BUILDER -------------------- */
  const validateBeforeSave = (): boolean => {
    if (!projectId) {
      setErrorMsg('Please select a target Project before saving or generating this form.');
      return false;
    }
    if (!formTitle.trim()) {
      setErrorMsg('Please enter a Form Title.');
      return false;
    }
    if (fields.length === 0) {
      setErrorMsg('Your form needs at least one question before saving.');
      return false;
    }
    const seenKeys = new Set<string>();
    for (const f of fields) {
      const k = f.key.trim().toLowerCase();
      if (!k) {
        setErrorMsg(`Question "${f.label}" is missing a Field Key.`);
        return false;
      }
      if (seenKeys.has(k)) {
        setErrorMsg(`Duplicate Field Key "${f.key}". Update one of the duplicate keys before saving.`);
        return false;
      }
      seenKeys.add(k);
    }
    return true;
  };

  const handleSaveOrPublish = async (targetStatus: 'draft' | 'published') => {
    setErrorMsg(null);
    setNotice(null);
    if (!validateBeforeSave()) return;

    setSaving(true);
    try {
      const orderedFields = fields.map((f, idx) => ({ ...f, displayOrder: idx + 1 }));
      const created = await apiFetch<{ id: string; name: string; status: string }>('/api/forms', {
        method: 'POST',
        body: JSON.stringify({
          projectId,
          name: formTitle.trim(),
          description: formDesc.trim(),
          status: targetStatus,
          sourceType: 'universal_excel',
          importJobId: inspection?.jobId || undefined,
          schemaJson: { fields: orderedFields },
        }),
      });
      setSavedForm({
        id: created.id,
        name: created.name,
        status: targetStatus,
      });
      setNotice(
        targetStatus === 'published'
          ? `Published "${created.name}" (${orderedFields.length} questions). You can assign it to field staff or optionally import existing Excel rows below.`
          : `Saved "${created.name}" as Draft (${orderedFields.length} questions). You can edit further in the Form Builder or optionally import existing Excel rows below.`
      );
      onSavedForm(
        created.id,
        targetStatus,
        inspection && analysis ? { jobId: inspection.jobId, sheetName: analysis.sheetName } : undefined
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save form.');
    } finally {
      setSaving(false);
      setPublishConfirmOpen(false);
    }
  };

  const handleLoadIntoFormBuilder = () => {
    setErrorMsg(null);
    if (!validateBeforeSave() || !inspection) return;
    onLoadIntoBuilder({
      name: formTitle.trim(),
      description: formDesc.trim(),
      projectId,
      fields: fields.map((f, idx) => ({ ...f, displayOrder: idx + 1 })),
      importJobId: inspection.jobId,
      sourceType: 'universal_excel',
    });
  };

  /* -------------------- DOWNLOAD ISSUES REPORT & DELETE TEMP FILE -------------------- */
  const handleDownloadIssuesExcel = async () => {
    if (!inspection) return;
    try {
      const blob = await apiFetch<Blob>(`/api/forms/universal/jobs/${inspection.jobId}/issues-excel`);
      triggerBlobDownload(blob, `SEVA_MIS_Excel_Issues_${inspection.jobId.slice(0, 8)}.xlsx`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to download issues report.');
    }
  };

  const handleDeleteUploadedFile = async () => {
    if (!inspection) return;
    try {
      await apiFetch(`/api/forms/universal/jobs/${inspection.jobId}/file`, { method: 'DELETE' });
      setHasTempFile(false);
      setImportPreview(null);
      setDeleteFileConfirmOpen(false);
      setNotice(
        'Deleted the temporary uploaded Excel file from server memory. Your generated form structure remains editable.'
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to delete uploaded file.');
    }
  };

  /* -------------------- OPTIONAL EXISTING DATA IMPORT -------------------- */
  const handlePreviewResponseImport = async () => {
    if (!inspection || !savedForm || !analysis) return;
    setImportPreviewLoading(true);
    setErrorMsg(null);
    setImportConfirmedCheck(false);
    try {
      const res = await apiFetch<ImportDataPreviewResponse>('/api/forms/universal/import-data/preview', {
        method: 'POST',
        body: JSON.stringify({
          jobId: inspection.jobId,
          formId: savedForm.id,
          sheetName: analysis.sheetName,
        }),
      });
      setImportPreview(res);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to preview existing Excel rows.');
    } finally {
      setImportPreviewLoading(false);
    }
  };

  const handleConfirmResponseImport = async () => {
    if (!inspection || !savedForm || !analysis || !importConfirmedCheck) return;
    setImportingResponses(true);
    setErrorMsg(null);
    try {
      const res = await apiFetch<ImportDataConfirmResponse>('/api/forms/universal/import-data/confirm', {
        method: 'POST',
        body: JSON.stringify({
          jobId: inspection.jobId,
          formId: savedForm.id,
          sheetName: analysis.sheetName,
          confirmed: true,
        }),
      });
      setImportDoneResult(res);
      setNotice(
        `Imported ${res.importedCount.toLocaleString()} existing Excel rows into "${res.formName}" submissions (${res.flaggedCount} flagged for review).`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to import existing Excel responses.');
    } finally {
      setImportingResponses(false);
    }
  };

  /* -------------------- RENDER -------------------- */
  return (
    <div className="space-y-5">
      {/* Stepper Indicator */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {[
            { id: 'upload', step: 1, label: 'Upload Any Excel / CSV' },
            { id: 'sheets', step: 2, label: 'Select Worksheet' },
            { id: 'studio', step: 3, label: 'Preview, Map & Generate Form' },
          ].map((item, idx) => {
            const active = stage === item.id;
            const completed =
              (stage === 'sheets' && idx === 0) || (stage === 'studio' && idx < 2);
            return (
              <React.Fragment key={item.id}>
                <span
                  className={`inline-flex items-center gap-1.5 font-semibold ${
                    active
                      ? 'text-teal-800'
                      : completed
                        ? 'text-emerald-700'
                        : 'text-slate-400'
                  }`}
                >
                  <span
                    className={`flex h-5 w-5 items-center justify-center rounded-full text-[11px] tabular-nums ${
                      active
                        ? 'bg-teal-700 text-white'
                        : completed
                          ? 'bg-emerald-600 text-white'
                          : 'bg-slate-200 text-slate-600'
                    }`}
                  >
                    {completed ? '✓' : item.step}
                  </span>
                  {item.label}
                </span>
                {idx < 2 && <span className="text-slate-300">/</span>}
              </React.Fragment>
            );
          })}
        </div>

        <div className="flex items-center gap-2 text-xs text-slate-500">
          <ShieldCheck className="h-4 w-4 text-emerald-700 shrink-0" />
          <span>PII masked before AI · Draft-first · Zero template required</span>
        </div>
      </div>

      {notice && (
        <div className="flex items-center justify-between gap-3 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-950">
          <span className="flex items-center gap-2">
            <Check className="h-4 w-4 shrink-0 text-emerald-700" />
            {notice}
          </span>
          <button type="button" onClick={() => setNotice(null)} aria-label="Dismiss notice">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {errorMsg && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-950">
          <span className="flex items-center gap-2 flex-1 min-w-0">
            <AlertTriangle className="h-4 w-4 shrink-0 text-red-700" />
            <span className="break-words">{errorMsg}</span>
          </span>
          <div className="flex items-center gap-2 shrink-0">
            {stage === 'sheets' && hasTempFile && selectedWorksheet && selectedWorksheet.classification !== 'empty' && (
              <button
                type="button"
                disabled={analyzing}
                onClick={() => void runAnalysis(false)}
                className="rounded-md border border-red-300 bg-white px-2.5 py-1 text-xs font-semibold text-red-900 hover:bg-red-100 disabled:opacity-50"
              >
                Run Structure-Only Analysis (Instant)
              </button>
            )}
            <button type="button" onClick={() => setErrorMsg(null)} aria-label="Dismiss error">
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {/* =====================================================================
       * STAGE 1: UNIVERSAL SPREADSHEET UPLOAD
       * ===================================================================== */}
      {stage === 'upload' && (
        <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1 max-w-2xl">
              <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal-800">
                <Sparkles className="h-3.5 w-3.5" />
                Universal AI Excel-to-Dynamic-Form Generator
              </div>
              <h2 className="text-lg font-bold text-slate-900">
                Convert Any NGO Excel Survey or Beneficiary Sheet into a Digital Form
              </h2>
              <p className="text-sm text-slate-600 leading-relaxed">
                Upload any existing baseline survey, household register, entitlement assessment, Kobo/ODK export,
                or monitoring sheet (.xlsx, .xls, or .csv). No fixed headers or predefined template needed —
                SEVA MIS inspects every worksheet, groups hierarchical columns, masks beneficiary PII, and
                generates an editable, offline-ready form.
              </p>
            </div>
            <div className="w-full sm:w-64">
              <label className="block text-xs font-medium text-slate-700 mb-1">Target Project *</label>
              <select
                value={projectId}
                onChange={(e) => setProjectId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
              >
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <label
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={handleDrop}
            className={`flex flex-col items-center justify-center rounded-xl border-2 border-dashed px-6 py-12 text-center cursor-pointer transition ${
              isDragging
                ? 'border-teal-600 bg-teal-50/50'
                : 'border-slate-300 bg-slate-50/60 hover:border-teal-500 hover:bg-teal-50/30'
            }`}
          >
            <Upload className="h-8 w-8 text-teal-700 mb-3" />
            <span className="text-base font-semibold text-slate-900">
              {inspecting
                ? 'Inspecting workbook sheets & structure...'
                : 'Drop your Excel or CSV survey file here, or click to browse'}
            </span>
            <span className="mt-1.5 text-xs text-slate-500">
              Supports .xlsx, .xls, and .csv up to 15 MB · Multi-sheet workbooks supported
            </span>
            <input
              type="file"
              accept=".xlsx,.xls,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv"
              disabled={inspecting}
              onChange={handleFileChange}
              className="hidden"
            />
          </label>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2 border-t border-slate-100 text-xs text-slate-600">
            <div>
              <div className="font-semibold text-slate-900">Multi-Sheet &amp; Multi-Row Headers</div>
              <p className="mt-1 leading-relaxed">
                Automatically detects the primary survey sheet, ignores summary/pivot tabs by default, and handles
                title rows or 2-row merged headers.
              </p>
            </div>
            <div>
              <div className="font-semibold text-slate-900">Hierarchical Parent-Child Grouping</div>
              <p className="mt-1 leading-relaxed">
                Detects split checkbox columns (e.g. <span className="font-mono">Schemes/PMAY</span> or{' '}
                <span className="font-mono">ID Cards/Aadhaar</span>) and merges binary options cleanly into
                multi-select questions.
              </p>
            </div>
            <div>
              <div className="font-semibold text-slate-900">PII Privacy &amp; Optional Data Import</div>
              <p className="mt-1 leading-relaxed">
                Names, phone numbers, and IDs are masked locally before Gemini AI analysis. Existing survey rows
                are never mixed into questions — you choose later if you want to import them as submissions.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
       * STAGE 2: WORKSHEET SELECTOR & LIVE DATA PREVIEW
       * ===================================================================== */}
      {stage === 'sheets' && inspection && (
        <div className="space-y-4">
          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
              <div>
                <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                  <FileSpreadsheet className="h-4 w-4 text-teal-700" />
                  {inspection.fileName}
                </h2>
                <div className="mt-0.5 text-xs text-slate-500 tabular-nums">
                  {inspection.fileFormat.toUpperCase()} · {formatFileSize(inspection.fileSizeBytes)} ·{' '}
                  {inspection.worksheets.length} worksheet(s) detected
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setStage('upload');
                    setErrorMsg(null);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  Upload Different File
                </button>
                {hasTempFile && (
                  <button
                    type="button"
                    onClick={() => setDeleteFileConfirmOpen(true)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3 py-2 text-xs font-medium text-red-700 hover:bg-red-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Delete Uploaded File
                  </button>
                )}
              </div>
            </div>

            {/* Worksheet List */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {inspection.worksheets.map((ws) => {
                const isSelected = ws.sheetName === selectedSheetName;
                const badgeText = ws.isRecommended
                  ? 'Survey Data · Recommended'
                  : ws.classification === 'survey_data'
                    ? 'Survey Data'
                    : ws.classification === 'summary_pivot'
                      ? 'Summary / Pivot · Excluded by default'
                      : 'Empty Sheet · Excluded';
                const badgeClass = ws.isRecommended
                  ? 'text-emerald-800 bg-emerald-50 border-emerald-200'
                  : ws.classification === 'summary_pivot'
                    ? 'text-amber-800 bg-amber-50 border-amber-200'
                    : ws.classification === 'empty'
                      ? 'text-slate-500 bg-slate-100 border-slate-200'
                      : 'text-teal-800 bg-teal-50 border-teal-200';

                return (
                  <button
                    key={ws.sheetName}
                    type="button"
                    onClick={() => setSelectedSheetName(ws.sheetName)}
                    className={`rounded-xl border p-4 text-left transition ${
                      isSelected
                        ? 'border-teal-700 bg-teal-50/40 ring-1 ring-teal-700'
                        : 'border-slate-200 bg-white hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-sm font-bold text-slate-900 break-words">{ws.sheetName}</span>
                      {isSelected && <Check className="h-4 w-4 text-teal-700 shrink-0" />}
                    </div>
                    <div className="mt-1.5">
                      <span
                        className={`inline-block rounded border px-1.5 py-0.5 text-[10px] font-semibold ${badgeClass}`}
                      >
                        {badgeText}
                      </span>
                    </div>
                    <div className="mt-2.5 text-xs text-slate-600 tabular-nums">
                      {ws.dataRowCount.toLocaleString()} data rows · {ws.totalCols} columns · Header row{' '}
                      {ws.headerRowNumber}
                      {ws.hasMultiRowHeader ? ' (2-row merged header)' : ''}
                    </div>
                    <p className="mt-1.5 text-[11px] text-slate-500 leading-snug">{ws.classificationReason}</p>
                  </button>
                );
              })}
            </div>

            {/* Selected Sheet 8-Row Preview Table */}
            {selectedWorksheet && (
              <div className="space-y-3 pt-2">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-xs font-bold text-slate-900">
                      Worksheet Preview: {selectedWorksheet.sheetName}
                    </h3>
                    <p className="text-[11px] text-slate-500">
                      Showing first {selectedWorksheet.previewRows.length} rows × first{' '}
                      {selectedWorksheet.previewHeaders.length} columns (out of {selectedWorksheet.totalCols})
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={analyzing || selectedWorksheet.classification === 'empty' || !hasTempFile}
                      onClick={() => void runAnalysis(false)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
                    >
                      <Wrench className="h-3.5 w-3.5" />
                      {analyzing ? 'Analysing...' : 'Analyse Structure Only'}
                    </button>
                    <button
                      type="button"
                      disabled={analyzing || selectedWorksheet.classification === 'empty' || !hasTempFile}
                      onClick={() => void runAnalysis(true)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      {analyzing ? 'Running Gemini AI Analysis...' : 'Analyse Selected Sheet with Gemini AI'}
                    </button>
                  </div>
                </div>

                {selectedWorksheet.previewHeaders.length > 0 ? (
                  <div className="overflow-x-auto rounded-lg border border-slate-200">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 border-b border-slate-200 text-slate-700">
                        <tr>
                          <th className="px-2.5 py-2 font-semibold w-10 text-slate-400">#</th>
                          {selectedWorksheet.previewHeaders.map((h, i) => (
                            <th key={i} className="px-2.5 py-2 font-semibold whitespace-nowrap max-w-[200px] truncate">
                              {h || `(Blank Col ${i + 1})`}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {selectedWorksheet.previewRows.map((row, rIdx) => (
                          <tr key={rIdx} className="hover:bg-slate-50/70">
                            <td className="px-2.5 py-1.5 text-slate-400 tabular-nums">{rIdx + 1}</td>
                            {selectedWorksheet.previewHeaders.map((_, cIdx) => (
                              <td
                                key={cIdx}
                                className="px-2.5 py-1.5 text-slate-700 max-w-[200px] truncate"
                                title={row[cIdx] || ''}
                              >
                                {row[cIdx] || <span className="text-slate-300">—</span>}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-6 text-center text-xs text-slate-500">
                    This worksheet contains no tabular columns. Please choose another worksheet above.
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* =====================================================================
       * STAGE 3: 3-PANEL INTERACTIVE PREVIEW, MAPPING & ISSUES STUDIO
       * ===================================================================== */}
      {stage === 'studio' && analysis && (
        <div className="space-y-4">
          {/* Action Bar */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setStage('sheets')}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  Back
                </button>
                <button
                  type="button"
                  disabled={analyzing || !hasTempFile}
                  onClick={() => void runAnalysis(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${analyzing ? 'animate-spin' : ''}`} />
                  Reanalyse Excel
                </button>
                <button
                  type="button"
                  onClick={handleAddQuestion}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add Question
                </button>
                {hasTempFile && (
                  <button
                    type="button"
                    onClick={() => setDeleteFileConfirmOpen(true)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Delete Uploaded File
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleSaveOrPublish('draft')}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
                >
                  <Save className="h-3.5 w-3.5" />
                  Save Draft
                </button>
                <button
                  type="button"
                  onClick={handleLoadIntoFormBuilder}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-teal-700 bg-teal-50 px-3.5 py-1.5 text-xs font-semibold text-teal-900 hover:bg-teal-100"
                >
                  <Layers className="h-3.5 w-3.5" />
                  Generate Digital Form
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => setPublishConfirmOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
                >
                  <Send className="h-3.5 w-3.5" />
                  Publish Form
                </button>
              </div>
            </div>

            {/* Form Title, Description & Target Project */}
            <div className="grid grid-cols-1 md:grid-cols-12 gap-3 text-xs">
              <div className="md:col-span-4">
                <label className="block font-medium text-slate-700 mb-1">Form Title *</label>
                <input
                  value={formTitle}
                  onChange={(e) => setFormTitle(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-900"
                />
              </div>
              <div className="md:col-span-3">
                <label className="block font-medium text-slate-700 mb-1">Target Project *</label>
                <select
                  value={projectId}
                  onChange={(e) => setProjectId(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 bg-white"
                >
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="md:col-span-5">
                <label className="block font-medium text-slate-700 mb-1">Form Description</label>
                <input
                  value={formDesc}
                  onChange={(e) => setFormDesc(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-700"
                />
              </div>
            </div>

            {/* Quiet Unboxed Summary Strip */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100 text-xs text-slate-600 tabular-nums">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span>
                  Sheet: <strong className="text-slate-900">{analysis.sheetName}</strong>
                </span>
                <span className="text-slate-300">·</span>
                <span>
                  <strong className="text-slate-900">{fields.length}</strong> Questions
                </span>
                <span className="text-slate-300">·</span>
                <span>
                  <strong className="text-slate-900">{sections.length}</strong> Sections
                </span>
                <span className="text-slate-300">·</span>
                <span>
                  <strong className="text-slate-900">{analysis.stats.mergedChildColumns}</strong> Merged Hierarchy Cols
                </span>
                <span className="text-slate-300">·</span>
                <span>
                  <strong className="text-slate-900">{analysis.stats.systemMetadataColumns}</strong> Metadata Excluded
                </span>
                <span className="text-slate-300">·</span>
                <span className="text-emerald-800 font-medium">
                  {analysis.stats.piiProtectedColumns} PII Masked
                </span>
                <span className="text-slate-300">·</span>
                <span>{analysis.totalDataRows.toLocaleString()} Source Rows (not converted to questions)</span>
              </div>

              <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-1">
                <button
                  type="button"
                  onClick={() => setStudioTab('preview')}
                  className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-semibold ${
                    studioTab === 'preview' ? 'bg-white text-teal-800 shadow-xs' : 'text-slate-600'
                  }`}
                >
                  <Eye className="h-3.5 w-3.5" />
                  3-Panel Preview
                </button>
                <button
                  type="button"
                  onClick={() => setStudioTab('mapping')}
                  className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-semibold ${
                    studioTab === 'mapping' ? 'bg-white text-teal-800 shadow-xs' : 'text-slate-600'
                  }`}
                >
                  <Table2 className="h-3.5 w-3.5" />
                  Column Mapping ({columnMappings.length})
                </button>
                <button
                  type="button"
                  onClick={() => setStudioTab('issues')}
                  className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-semibold ${
                    studioTab === 'issues' ? 'bg-white text-teal-800 shadow-xs' : 'text-slate-600'
                  }`}
                >
                  <AlertTriangle className="h-3.5 w-3.5" />
                  Issues ({issueCounts.total})
                </button>
              </div>
            </div>
          </div>

          {/* =================================================================
           * OPTIONAL POST-SAVE WORKFLOW: IMPORT EXISTING EXCEL DATA
           * ================================================================= */}
          {savedForm && hasTempFile && analysis.totalDataRows > 0 && (
            <div className="rounded-xl border border-teal-200 bg-teal-50/40 p-5 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <div className="text-xs font-bold text-teal-900 flex items-center gap-1.5">
                    <Database className="h-4 w-4" />
                    Optional Step — Import Existing Excel Data as Form Submissions
                  </div>
                  <p className="mt-1 text-xs text-slate-700 max-w-2xl leading-relaxed">
                    Your blank digital form <strong>{savedForm.name}</strong> ({savedForm.status}) is saved. If you
                    also want to bring the{' '}
                    <strong className="tabular-nums">{analysis.totalDataRows.toLocaleString()}</strong> existing
                    beneficiary rows from &quot;{analysis.sheetName}&quot; into SEVA MIS submissions, preview the
                    mapped records first and confirm explicitly.
                  </p>
                </div>
                {!importDoneResult && (
                  <button
                    type="button"
                    disabled={importPreviewLoading}
                    onClick={() => void handlePreviewResponseImport()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50 shrink-0"
                  >
                    <ListChecks className="h-3.5 w-3.5" />
                    {importPreviewLoading
                      ? 'Preparing Mapping Preview...'
                      : importPreview
                        ? 'Refresh Import Preview'
                        : 'Preview Existing Excel Data for Import'}
                  </button>
                )}
              </div>

              {importPreview && !importDoneResult && (
                <div className="rounded-lg border border-slate-200 bg-white p-4 space-y-4">
                  <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs tabular-nums">
                    <span>
                      Source Rows: <strong className="text-slate-900">{importPreview.totalSourceRows.toLocaleString()}</strong>
                    </span>
                    <span className="text-emerald-800">
                      Valid Rows: <strong>{importPreview.validRows.toLocaleString()}</strong>
                    </span>
                    <span className="text-amber-800">
                      Rows with Warnings: <strong>{importPreview.rowsWithWarnings.toLocaleString()}</strong>
                    </span>
                    <span>
                      Mapped Fields: <strong className="text-slate-900">{importPreview.mappedFieldCount}</strong>
                    </span>
                  </div>

                  {importPreview.sampleRows.length > 0 && (
                    <div className="overflow-x-auto rounded-lg border border-slate-200">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                          <tr>
                            <th className="px-2.5 py-2 font-semibold">Row</th>
                            {fields
                              .filter((f) => !NON_INPUT_FIELD_TYPES.has(f.type))
                              .slice(0, 6)
                              .map((f) => (
                                <th key={f.key} className="px-2.5 py-2 font-semibold max-w-[170px] truncate">
                                  {f.label}
                                </th>
                              ))}
                            <th className="px-2.5 py-2 font-semibold">Status</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {importPreview.sampleRows.map((sr) => (
                            <tr key={sr.rowNumber}>
                              <td className="px-2.5 py-1.5 font-mono text-slate-500 tabular-nums">
                                #{sr.rowNumber}
                              </td>
                              {fields
                                .filter((f) => !NON_INPUT_FIELD_TYPES.has(f.type))
                                .slice(0, 6)
                                .map((f) => (
                                  <td
                                    key={f.key}
                                    className="px-2.5 py-1.5 text-slate-800 max-w-[170px] truncate"
                                    title={String(sr.payload[f.key] ?? '')}
                                  >
                                    {sr.payload[f.key] !== undefined && sr.payload[f.key] !== ''
                                      ? String(sr.payload[f.key])
                                      : '—'}
                                  </td>
                                ))}
                              <td className="px-2.5 py-1.5 text-[11px]">
                                {sr.warnings.length > 0 ? (
                                  <span className="text-amber-800 font-medium">{sr.warnings[0]}</span>
                                ) : (
                                  <span className="text-emerald-700 font-medium">Ready</span>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
                    <label className="inline-flex items-center gap-2 text-xs text-slate-800 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={importConfirmedCheck}
                        onChange={(e) => setImportConfirmedCheck(e.target.checked)}
                        className="h-4 w-4 rounded border-slate-300 text-teal-700"
                      />
                      <span>
                        I have reviewed the sample mapping above and confirm importing{' '}
                        <strong className="tabular-nums">
                          {importPreview.totalSourceRows.toLocaleString()}
                        </strong>{' '}
                        records into &quot;{savedForm.name}&quot; submissions.
                      </span>
                    </label>
                    <button
                      type="button"
                      disabled={!importConfirmedCheck || importingResponses}
                      onClick={() => void handleConfirmResponseImport()}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
                    >
                      <Check className="h-3.5 w-3.5" />
                      {importingResponses ? 'Importing Submissions...' : 'Confirm & Import Existing Submissions'}
                    </button>
                  </div>
                </div>
              )}

              {importDoneResult && (
                <div className="rounded-lg border border-emerald-200 bg-white px-4 py-3 text-xs text-emerald-900 flex items-center gap-2">
                  <Check className="h-4 w-4 text-emerald-700 shrink-0" />
                  <span>
                    Successfully imported{' '}
                    <strong className="tabular-nums">{importDoneResult.importedCount.toLocaleString()}</strong>{' '}
                    submissions into <strong>{importDoneResult.formName}</strong> ({importDoneResult.flaggedCount}{' '}
                    flagged for verification). They are now available in Submissions, Analytics &amp; Impact Reports.
                  </span>
                </div>
              )}
            </div>
          )}

          {/* =================================================================
           * TAB A: 3-PANEL INTERACTIVE PREVIEW & FIELD SETTINGS
           * ================================================================= */}
          {studioTab === 'preview' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
              {/* LEFT PANEL: SECTIONS & QUESTION OUTLINE */}
              <div className="lg:col-span-3 rounded-xl border border-slate-200 bg-white p-3.5 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold text-slate-900">Sections &amp; Questions</h3>
                  <select
                    value={activeSectionFilter}
                    onChange={(e) => setActiveSectionFilter(e.target.value)}
                    className="rounded border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] text-slate-700 max-w-[140px]"
                  >
                    <option value="all">All ({fields.length})</option>
                    {sections.map((sec) => (
                      <option key={sec} value={sec}>
                        {sec}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1 max-h-[640px] overflow-y-auto pr-1">
                  {fields.map((f, idx) => {
                    const sec = f.section?.trim() || 'General';
                    if (activeSectionFilter !== 'all' && sec !== activeSectionFilter) return null;
                    const isSelected = idx === selectedFieldIdx;
                    const warnCount = f.warnings?.length || 0;
                    const confTone =
                      f.confidence === 'low'
                        ? 'text-red-700'
                        : f.confidence === 'medium'
                          ? 'text-amber-700'
                          : 'text-emerald-700';

                    return (
                      <button
                        key={`${f.key}-${idx}`}
                        type="button"
                        onClick={() => setSelectedFieldIdx(idx)}
                        className={`w-full rounded-lg border px-2.5 py-2 text-left transition ${
                          isSelected
                            ? 'border-teal-700 bg-teal-50/70'
                            : 'border-transparent hover:border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="text-xs font-semibold text-slate-900 line-clamp-2">
                            <span className="text-slate-400 mr-1 tabular-nums">{idx + 1}.</span>
                            {f.label}
                          </span>
                          {warnCount > 0 && (
                            <span className="shrink-0 text-[10px] font-bold text-amber-700 tabular-nums">
                              !{warnCount}
                            </span>
                          )}
                        </div>
                        <div className="mt-1 flex items-center justify-between text-[10px] text-slate-500">
                          <span className="truncate">
                            {f.type} · {sec}
                          </span>
                          {f.confidence && <span className={`font-semibold ${confTone}`}>{f.confidence}</span>}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* MAIN PANEL: LIVE INTERACTIVE FORM PREVIEW */}
              <div className="lg:col-span-5 rounded-xl border border-slate-200 bg-white p-4 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                  <div>
                    <h3 className="text-xs font-bold text-slate-900">Interactive Form Preview</h3>
                    <p className="text-[11px] text-slate-500">Click any question to customize its settings</p>
                  </div>
                  <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-[11px]">
                    <button
                      type="button"
                      onClick={() => setGlobalLabelMode('ai')}
                      className="rounded px-2 py-1 font-medium text-slate-700 hover:bg-white hover:text-teal-800"
                    >
                      AI Questions
                    </button>
                    <button
                      type="button"
                      onClick={() => setGlobalLabelMode('original')}
                      className="rounded px-2 py-1 font-medium text-slate-700 hover:bg-white hover:text-teal-800"
                    >
                      Original Headers
                    </button>
                  </div>
                </div>

                <div className="space-y-3 max-h-[620px] overflow-y-auto pr-1">
                  {fields.map((f, idx) => {
                    const sec = f.section?.trim() || 'General';
                    if (activeSectionFilter !== 'all' && sec !== activeSectionFilter) return null;
                    const prevSec = idx > 0 ? fields[idx - 1].section?.trim() || 'General' : null;
                    const showSection = sec !== prevSec && f.type !== 'section_heading';
                    const isSelected = idx === selectedFieldIdx;
                    const opts = f.options || [];
                    const effectiveOpts =
                      f.allowOther && !opts.some((o) => /^other/i.test(o)) ? [...opts, 'Other'] : opts;
                    const valStr = String(previewAnswers[f.key] ?? '');
                    const multiSelected = valStr
                      .split(',')
                      .map((s) => s.trim())
                      .filter(Boolean);
                    const showOtherBox =
                      f.allowOther &&
                      ((f.type === 'multiselect' && multiSelected.some((v) => /^other/i.test(v))) ||
                        ((f.type === 'select' || f.type === 'radio') && /^other/i.test(valStr)));

                    return (
                      <React.Fragment key={`${f.key}-${idx}`}>
                        {showSection && (
                          <div className="pt-2 border-t border-slate-100 first:border-t-0 first:pt-0">
                            <div className="text-[11px] font-bold uppercase tracking-wider text-teal-800">
                              {sec}
                            </div>
                          </div>
                        )}

                        <div
                          onClick={() => setSelectedFieldIdx(idx)}
                          className={`rounded-lg border p-3 cursor-pointer transition space-y-1.5 ${
                            isSelected
                              ? 'border-teal-700 bg-teal-50/30'
                              : 'border-slate-200 bg-white hover:border-slate-300'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <label className="text-xs font-semibold text-slate-900">
                              {idx + 1}. {f.label} {f.required && <span className="text-red-600">*</span>}
                            </label>
                            <span className="text-[10px] font-mono text-slate-400 shrink-0">{f.type}</span>
                          </div>

                          {f.sourceColumnName && f.sourceColumnName !== f.label && (
                            <div className="text-[10px] text-slate-400">
                              Excel Header: {f.sourceColumnName}
                              {f.sourceSubColumns && f.sourceSubColumns.length > 0
                                ? ` · ${f.sourceSubColumns.length} merged columns`
                                : ''}
                            </div>
                          )}

                          {f.type === 'select' ? (
                            <select
                              value={valStr}
                              onClick={(e) => e.stopPropagation()}
                              onChange={(e) =>
                                setPreviewAnswers((prev) => ({ ...prev, [f.key]: e.target.value }))
                              }
                              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                            >
                              <option value="">Select an option...</option>
                              {effectiveOpts.map((o) => (
                                <option key={o} value={o}>
                                  {o}
                                </option>
                              ))}
                            </select>
                          ) : f.type === 'radio' || f.type === 'yes_no' ? (
                            <div className="flex flex-wrap gap-1.5">
                              {(f.type === 'yes_no' ? ['Yes', 'No'] : effectiveOpts).map((o) => (
                                <button
                                  key={o}
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setPreviewAnswers((prev) => ({ ...prev, [f.key]: o }));
                                  }}
                                  className={`rounded-md border px-2.5 py-1 text-xs ${
                                    valStr === o
                                      ? 'border-teal-700 bg-teal-700 text-white'
                                      : 'border-slate-300 bg-white text-slate-700'
                                  }`}
                                >
                                  {o}
                                </button>
                              ))}
                            </div>
                          ) : f.type === 'multiselect' ? (
                            <div className="flex flex-wrap gap-1.5">
                              {effectiveOpts.map((o) => {
                                const checked = multiSelected.includes(o);
                                return (
                                  <button
                                    key={o}
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      const next = checked
                                        ? multiSelected.filter((x) => x !== o)
                                        : [...multiSelected, o];
                                      setPreviewAnswers((prev) => ({ ...prev, [f.key]: next.join(', ') }));
                                    }}
                                    className={`rounded-md border px-2 py-1 text-xs ${
                                      checked
                                        ? 'border-teal-700 bg-teal-50 text-teal-900 font-medium'
                                        : 'border-slate-300 bg-slate-50 text-slate-700'
                                    }`}
                                  >
                                    {checked ? '☑' : '☐'} {o}
                                  </button>
                                );
                              })}
                            </div>
                          ) : f.type === 'textarea' ? (
                            <textarea
                              rows={2}
                              onClick={(e) => e.stopPropagation()}
                              value={valStr}
                              onChange={(e) =>
                                setPreviewAnswers((prev) => ({ ...prev, [f.key]: e.target.value }))
                              }
                              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                            />
                          ) : f.type === 'rating' ? (
                            <div className="flex gap-1">
                              {[1, 2, 3, 4, 5].map((n) => (
                                <button
                                  key={n}
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setPreviewAnswers((prev) => ({ ...prev, [f.key]: n }));
                                  }}
                                  className={`h-8 w-8 rounded border text-xs font-bold tabular-nums ${
                                    Number(previewAnswers[f.key]) === n
                                      ? 'border-teal-700 bg-teal-700 text-white'
                                      : 'border-slate-300 bg-white text-slate-700'
                                  }`}
                                >
                                  {n}
                                </button>
                              ))}
                            </div>
                          ) : f.type === 'checkbox' ? (
                            <label
                              onClick={(e) => e.stopPropagation()}
                              className="inline-flex items-center gap-2 text-xs text-slate-700"
                            >
                              <input
                                type="checkbox"
                                checked={Boolean(previewAnswers[f.key])}
                                onChange={(e) =>
                                  setPreviewAnswers((prev) => ({ ...prev, [f.key]: e.target.checked }))
                                }
                              />
                              Confirmed / Yes
                            </label>
                          ) : f.type === 'calculated' ? (
                            <div className="rounded border border-teal-200 bg-teal-50 px-2.5 py-1.5 text-xs font-mono text-teal-900 tabular-nums">
                              {evaluateFormula(f.formula, previewAnswers) ?? `Formula: ${f.formula || '—'}`}
                            </div>
                          ) : (
                            <input
                              type={
                                NUMERIC_FIELD_TYPES.has(f.type)
                                  ? 'number'
                                  : f.type === 'date'
                                    ? 'date'
                                    : f.type === 'time'
                                      ? 'time'
                                      : f.type === 'email'
                                        ? 'email'
                                        : f.type === 'mobile'
                                          ? 'tel'
                                          : 'text'
                              }
                              onClick={(e) => e.stopPropagation()}
                              disabled={['photo', 'document', 'signature', 'gps'].includes(f.type)}
                              value={valStr}
                              onChange={(e) =>
                                setPreviewAnswers((prev) => ({ ...prev, [f.key]: e.target.value }))
                              }
                              placeholder={
                                f.type === 'currency'
                                  ? '₹ Amount'
                                  : f.type === 'mobile'
                                    ? '10-digit mobile number'
                                    : f.type === 'gps'
                                      ? 'Auto-captured GPS coordinate'
                                      : f.placeholder || ''
                              }
                              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs disabled:bg-slate-50"
                            />
                          )}

                          {showOtherBox && (
                            <input
                              type="text"
                              onClick={(e) => e.stopPropagation()}
                              value={String(previewAnswers[`${f.key}_other`] ?? '')}
                              onChange={(e) =>
                                setPreviewAnswers((prev) => ({
                                  ...prev,
                                  [`${f.key}_other`]: e.target.value,
                                }))
                              }
                              placeholder="Please specify Other..."
                              className="w-full rounded-lg border border-teal-300 bg-white px-2.5 py-1.5 text-xs"
                            />
                          )}
                        </div>
                      </React.Fragment>
                    );
                  })}
                </div>
              </div>

              {/* RIGHT PANEL: FIELD SETTINGS INSPECTOR */}
              <div className="lg:col-span-4 rounded-xl border border-slate-200 bg-white p-4 space-y-4">
                {selectedField ? (
                  <>
                    <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
                      <div>
                        <h3 className="text-xs font-bold text-slate-900">
                          Question #{selectedFieldIdx + 1} Settings
                        </h3>
                        {selectedField.sourceColumnName && (
                          <div className="text-[11px] text-slate-500 mt-0.5 break-all">
                            Original Column: <span className="font-mono">{selectedField.sourceColumnName}</span>
                          </div>
                        )}
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => moveFieldAt(selectedFieldIdx, -1)}
                          className="rounded p-1.5 text-slate-500 hover:bg-slate-100"
                          title="Move Up"
                        >
                          <ArrowUp className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => moveFieldAt(selectedFieldIdx, 1)}
                          className="rounded p-1.5 text-slate-500 hover:bg-slate-100"
                          title="Move Down"
                        >
                          <ArrowDown className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => removeFieldAt(selectedFieldIdx)}
                          className="rounded p-1.5 text-red-600 hover:bg-red-50"
                          title="Delete Question"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* Question Wording Mode Switcher */}
                    {(selectedField.sourceColumnName || selectedField.aiLabel) && (
                      <div className="space-y-1.5">
                        <div className="text-[11px] font-medium text-slate-600">Question Wording Mode</div>
                        <div className="grid grid-cols-3 gap-1 rounded-lg border border-slate-200 bg-slate-50 p-1 text-[11px]">
                          {(
                            [
                              { id: 'original', label: 'Original' },
                              { id: 'ai', label: 'AI Question' },
                              { id: 'manual', label: 'Manual' },
                            ] as const
                          ).map((mode) => (
                            <button
                              key={mode.id}
                              type="button"
                              onClick={() => {
                                if (mode.id === 'original') {
                                  updateFieldAt(selectedFieldIdx, {
                                    labelMode: 'original',
                                    label: selectedField.sourceColumnName || selectedField.label,
                                  });
                                } else if (mode.id === 'ai') {
                                  updateFieldAt(selectedFieldIdx, {
                                    labelMode: 'ai',
                                    label: selectedField.aiLabel || selectedField.label,
                                  });
                                } else {
                                  updateFieldAt(selectedFieldIdx, { labelMode: 'manual' });
                                }
                              }}
                              className={`rounded py-1 font-semibold ${
                                (selectedField.labelMode || 'ai') === mode.id
                                  ? 'bg-white text-teal-800 shadow-xs'
                                  : 'text-slate-600'
                              }`}
                            >
                              {mode.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    <div className="space-y-3 text-xs">
                      <div>
                        <label className="block font-medium text-slate-700 mb-1">Question Label *</label>
                        <input
                          value={selectedField.label}
                          onChange={(e) =>
                            updateFieldAt(selectedFieldIdx, {
                              label: e.target.value,
                              labelMode: 'manual',
                            })
                          }
                          className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs text-slate-900"
                        />
                      </div>

                      <div className="grid grid-cols-2 gap-2.5">
                        <div>
                          <label className="block font-medium text-slate-700 mb-1">Field Key *</label>
                          <input
                            value={selectedField.key}
                            onChange={(e) =>
                              updateFieldAt(selectedFieldIdx, {
                                key: e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, '_'),
                              })
                            }
                            className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono text-xs"
                          />
                        </div>
                        <div>
                          <label className="block font-medium text-slate-700 mb-1">Field Type</label>
                          <select
                            value={selectedField.type}
                            onChange={(e) => {
                              const nextType = e.target.value as FormFieldDef['type'];
                              updateFieldAt(selectedFieldIdx, {
                                type: nextType,
                                ...(OPTION_FIELD_TYPES.has(nextType) && !selectedField.options?.length
                                  ? { options: ['Option A', 'Option B'] }
                                  : {}),
                              });
                            }}
                            className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs"
                          >
                            {ALL_FIELD_TYPES.map((ft) => (
                              <option key={ft.type} value={ft.type}>
                                {ft.label}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2.5">
                        <div>
                          <label className="block font-medium text-slate-700 mb-1">Section</label>
                          <input
                            value={selectedField.section || ''}
                            onChange={(e) =>
                              updateFieldAt(selectedFieldIdx, { section: e.target.value || undefined })
                            }
                            className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                          />
                        </div>
                        {!NON_INPUT_FIELD_TYPES.has(selectedField.type) && (
                          <div className="flex items-end pb-1.5">
                            <label className="inline-flex items-center gap-2 cursor-pointer text-slate-800">
                              <input
                                type="checkbox"
                                checked={Boolean(selectedField.required)}
                                onChange={(e) =>
                                  updateFieldAt(selectedFieldIdx, { required: e.target.checked })
                                }
                                className="h-4 w-4 rounded border-slate-300 text-teal-700"
                              />
                              Required question
                            </label>
                          </div>
                        )}
                      </div>

                      {/* Options Editor for Select / Radio / Multiselect */}
                      {OPTION_FIELD_TYPES.has(selectedField.type) && (
                        <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50/70 p-3">
                          <div className="flex items-center justify-between">
                            <span className="font-semibold text-slate-800">
                              Options ({(selectedField.options || []).length})
                            </span>
                            <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-700 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={Boolean(selectedField.allowOther)}
                                onChange={(e) =>
                                  updateFieldAt(selectedFieldIdx, { allowOther: e.target.checked })
                                }
                                className="h-3.5 w-3.5 rounded border-slate-300 text-teal-700"
                              />
                              Enable &quot;Other / Specify&quot;
                            </label>
                          </div>

                          <div className="space-y-1.5 max-h-40 overflow-y-auto">
                            {(selectedField.options || []).map((opt, oIdx) => (
                              <div key={oIdx} className="flex items-center gap-1.5">
                                <input
                                  value={opt}
                                  onChange={(e) => {
                                    const nextOpts = [...(selectedField.options || [])];
                                    nextOpts[oIdx] = e.target.value;
                                    updateFieldAt(selectedFieldIdx, { options: nextOpts });
                                  }}
                                  className="flex-1 rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                                />
                                <button
                                  type="button"
                                  onClick={() => {
                                    const nextOpts = (selectedField.options || []).filter((_, i) => i !== oIdx);
                                    updateFieldAt(selectedFieldIdx, { options: nextOpts });
                                  }}
                                  className="rounded p-1 text-red-600 hover:bg-red-50"
                                  title="Delete option"
                                >
                                  <X className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            ))}
                          </div>

                          <div className="flex items-center gap-1.5 pt-1">
                            <input
                              value={newOptionText}
                              onChange={(e) => setNewOptionText(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' && newOptionText.trim()) {
                                  e.preventDefault();
                                  updateFieldAt(selectedFieldIdx, {
                                    options: [...(selectedField.options || []), newOptionText.trim()],
                                  });
                                  setNewOptionText('');
                                }
                              }}
                              placeholder="Add option..."
                              className="flex-1 rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                            />
                            <button
                              type="button"
                              onClick={() => {
                                if (!newOptionText.trim()) return;
                                updateFieldAt(selectedFieldIdx, {
                                  options: [...(selectedField.options || []), newOptionText.trim()],
                                });
                                setNewOptionText('');
                              }}
                              className="rounded bg-teal-700 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-teal-800"
                            >
                              Add
                            </button>
                          </div>
                        </div>
                      )}

                      {/* Numeric Constraints */}
                      {NUMERIC_FIELD_TYPES.has(selectedField.type) && (
                        <div className="grid grid-cols-2 gap-2.5">
                          <div>
                            <label className="block font-medium text-slate-700 mb-1">Min Value</label>
                            <input
                              type="number"
                              step="any"
                              value={selectedField.min ?? ''}
                              onChange={(e) =>
                                updateFieldAt(selectedFieldIdx, {
                                  min: e.target.value === '' ? undefined : Number(e.target.value),
                                })
                              }
                              className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 tabular-nums"
                            />
                          </div>
                          <div>
                            <label className="block font-medium text-slate-700 mb-1">Max Value</label>
                            <input
                              type="number"
                              step="any"
                              value={selectedField.max ?? ''}
                              onChange={(e) =>
                                updateFieldAt(selectedFieldIdx, {
                                  max: e.target.value === '' ? undefined : Number(e.target.value),
                                })
                              }
                              className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 tabular-nums"
                            />
                          </div>
                        </div>
                      )}

                      <div>
                        <label className="block font-medium text-slate-700 mb-1">Validation Rule / Note</label>
                        <input
                          value={selectedField.validationRule || ''}
                          onChange={(e) =>
                            updateFieldAt(selectedFieldIdx, {
                              validationRule: e.target.value || undefined,
                            })
                          }
                          placeholder="e.g. 10-digit Indian mobile number"
                          className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                        />
                      </div>

                      {/* Conditional Logic */}
                      {selectedFieldIdx > 0 && !NON_INPUT_FIELD_TYPES.has(selectedField.type) && (
                        <div className="space-y-1.5 rounded-lg border border-slate-200 bg-slate-50/70 p-2.5">
                          <div className="font-medium text-slate-700">Conditional Visibility (Show If)</div>
                          <select
                            value={selectedField.showIf?.field || ''}
                            onChange={(e) => {
                              const dep = e.target.value;
                              updateFieldAt(selectedFieldIdx, {
                                showIf: dep
                                  ? { field: dep, equals: selectedField.showIf?.equals || 'Yes' }
                                  : undefined,
                              });
                            }}
                            className="w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                          >
                            <option value="">Always visible</option>
                            {fields
                              .slice(0, selectedFieldIdx)
                              .filter((pf) => !NON_INPUT_FIELD_TYPES.has(pf.type))
                              .map((pf) => (
                                <option key={pf.key} value={pf.key}>
                                  {pf.label} ({pf.key})
                                </option>
                              ))}
                          </select>
                          {selectedField.showIf && (
                            <input
                              value={selectedField.showIf.equals}
                              onChange={(e) =>
                                updateFieldAt(selectedFieldIdx, {
                                  showIf: { field: selectedField.showIf!.field, equals: e.target.value },
                                })
                              }
                              placeholder="Equals value (e.g. Yes)"
                              className="w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                            />
                          )}
                        </div>
                      )}

                      {/* Merged Sub-Columns & Warnings */}
                      {selectedField.sourceSubColumns && selectedField.sourceSubColumns.length > 0 && (
                        <div className="rounded-lg border border-teal-200 bg-teal-50/50 p-2.5 space-y-1">
                          <div className="font-semibold text-teal-900">
                            Merged from {selectedField.sourceSubColumns.length} Excel Columns
                          </div>
                          <div className="text-[11px] text-teal-800 max-h-24 overflow-y-auto">
                            {selectedField.sourceSubColumns.map((s) => s.columnName).join(' · ')}
                          </div>
                        </div>
                      )}

                      {selectedField.warnings && selectedField.warnings.length > 0 && (
                        <div className="rounded-lg border border-amber-200 bg-amber-50 p-2.5 space-y-1">
                          <div className="font-semibold text-amber-900">Warnings</div>
                          {selectedField.warnings.map((w, i) => (
                            <div key={i} className="text-[11px] text-amber-800">
                              • {w}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </>
                ) : (
                  <div className="py-10 text-center text-xs text-slate-400">
                    Select any question on the left or center panel to edit its settings.
                  </div>
                )}
              </div>
            </div>
          )}

          {/* =================================================================
           * TAB B: ADVANCED COLUMN MAPPING TABLE
           * ================================================================= */}
          {studioTab === 'mapping' && (
            <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 px-4 py-3">
                <div>
                  <h3 className="text-xs font-bold text-slate-900">
                    Advanced Column Mapping ({columnMappings.length} Excel Columns)
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    Override how any source Excel column maps to your digital form, then apply changes to rebuild.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={!mappingsDirty || rebuilding}
                  onClick={() => void applyMappingChanges()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${rebuilding ? 'animate-spin' : ''}`} />
                  {rebuilding ? 'Rebuilding Form...' : 'Apply Mapping Changes'}
                </button>
              </div>

              <div className="overflow-x-auto max-h-[600px]">
                <table className="w-full text-left text-xs">
                  <thead className="sticky top-0 bg-white border-b border-slate-200 text-slate-600 z-10">
                    <tr>
                      <th className="px-3 py-2.5 font-semibold w-10">#</th>
                      <th className="px-3 py-2.5 font-semibold">Original Excel Column</th>
                      <th className="px-3 py-2.5 font-semibold">Data Profile</th>
                      <th className="px-3 py-2.5 font-semibold">Parent Group / Section</th>
                      <th className="px-3 py-2.5 font-semibold">Mapping Action</th>
                      <th className="px-3 py-2.5 font-semibold">Field Type</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {columnMappings.map((col) => (
                      <tr key={col.colIndex} className="hover:bg-slate-50/70">
                        <td className="px-3 py-2 text-slate-400 tabular-nums">{col.colIndex + 1}</td>
                        <td className="px-3 py-2 max-w-[260px]">
                          <div className="font-semibold text-slate-900 break-words">{col.originalHeader}</div>
                          <div className="text-[11px] text-slate-500 mt-0.5 flex flex-wrap gap-2">
                            {col.isPii && <span className="text-emerald-700 font-medium">PII Masked</span>}
                            {col.isSystemMetadata && (
                              <span className="text-slate-500 font-medium">System Metadata</span>
                            )}
                            {col.childOptionLabel && (
                              <span className="text-teal-700">Option: {col.childOptionLabel}</span>
                            )}
                          </div>
                        </td>
                        <td className="px-3 py-2 text-slate-600 tabular-nums whitespace-nowrap">
                          {col.nonEmptyPct}% filled · {col.distinctCount} distinct
                        </td>
                        <td className="px-3 py-2 text-slate-700 max-w-[180px] truncate">
                          {col.parentGroupName ? (
                            <span className="font-medium text-teal-800">{col.parentGroupName}</span>
                          ) : (
                            col.section
                          )}
                        </td>
                        <td className="px-3 py-2">
                          <select
                            value={col.action}
                            onChange={(e) =>
                              updateColumnMapping(col.colIndex, {
                                action: e.target.value as ColumnMappingAction,
                              })
                            }
                            className="rounded border border-slate-300 bg-white px-2 py-1 text-xs text-slate-800"
                          >
                            {MAPPING_ACTIONS.map((a) => (
                              <option key={a.value} value={a.value}>
                                {a.label}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="px-3 py-2">
                          <select
                            value={col.fieldType}
                            disabled={
                              col.action === 'exclude' ||
                              col.action === 'system_metadata' ||
                              col.action === 'merge_parent'
                            }
                            onChange={(e) =>
                              updateColumnMapping(col.colIndex, {
                                fieldType: e.target.value as FormFieldDef['type'],
                              })
                            }
                            className="rounded border border-slate-300 bg-white px-2 py-1 text-xs text-slate-800 disabled:bg-slate-100 disabled:text-slate-400"
                          >
                            {ALL_FIELD_TYPES.map((ft) => (
                              <option key={ft.type} value={ft.type}>
                                {ft.label}
                              </option>
                            ))}
                          </select>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* =================================================================
           * TAB C: ISSUES, WARNINGS & SUGGESTIONS PANEL
           * ================================================================= */}
          {studioTab === 'issues' && (
            <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 px-4 py-3">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  {(
                    [
                      { id: 'all', label: `All (${issueCounts.total})` },
                      { id: 'error', label: `Critical Errors (${issueCounts.error})` },
                      { id: 'warning', label: `Warnings (${issueCounts.warning})` },
                      { id: 'suggestion', label: `Suggestions (${issueCounts.suggestion})` },
                    ] as const
                  ).map((btn) => (
                    <button
                      key={btn.id}
                      type="button"
                      onClick={() => setIssueSeverityFilter(btn.id)}
                      className={`rounded-md border px-2.5 py-1 font-semibold tabular-nums ${
                        issueSeverityFilter === btn.id
                          ? 'border-teal-700 bg-teal-700 text-white'
                          : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      {btn.label}
                    </button>
                  ))}
                </div>

                {inspection && (
                  <button
                    type="button"
                    onClick={() => void handleDownloadIssuesExcel()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Download Issues Report (.xlsx)
                  </button>
                )}
              </div>

              {filteredIssues.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-500">
                  No issues found in this category.
                </div>
              ) : (
                <div className="overflow-x-auto max-h-[520px]">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                      <tr>
                        <th className="px-3 py-2 font-semibold w-24">Severity</th>
                        <th className="px-3 py-2 font-semibold w-36">Worksheet</th>
                        <th className="px-3 py-2 font-semibold w-16">Row</th>
                        <th className="px-3 py-2 font-semibold w-44">Column</th>
                        <th className="px-3 py-2 font-semibold">Issue</th>
                        <th className="px-3 py-2 font-semibold">Suggested Correction</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredIssues.map((iss, idx) => (
                        <tr key={idx} className="hover:bg-slate-50/70">
                          <td className="px-3 py-2 font-semibold">
                            <span
                              className={
                                iss.severity === 'error'
                                  ? 'text-red-700'
                                  : iss.severity === 'warning'
                                    ? 'text-amber-700'
                                    : 'text-sky-700'
                              }
                            >
                              {iss.severity === 'error'
                                ? 'Critical Error'
                                : iss.severity === 'warning'
                                  ? 'Warning'
                                  : 'Suggestion'}
                            </span>
                          </td>
                          <td className="px-3 py-2 text-slate-700">{iss.worksheetName}</td>
                          <td className="px-3 py-2 font-mono text-slate-600 tabular-nums">
                            {iss.rowNumber > 0 ? iss.rowNumber : '—'}
                          </td>
                          <td className="px-3 py-2 font-medium text-slate-900">{iss.columnName}</td>
                          <td className="px-3 py-2 text-slate-800">{iss.errorDescription}</td>
                          <td className="px-3 py-2 text-slate-600">{iss.suggestedCorrection}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Explicit Confirmation Modal for Publishing */}
      <ConfirmModal
        open={publishConfirmOpen}
        title={`Publish "${formTitle || 'Untitled Form'}"?`}
        description="Publishing makes this form live and assignable to field enumerators. You can also save as a Draft first or load it into the main Form Builder."
        confirmLabel={saving ? 'Publishing...' : 'Confirm & Publish Form'}
        onConfirm={() => void handleSaveOrPublish('published')}
        onCancel={() => setPublishConfirmOpen(false)}
      />

      {/* Explicit Confirmation Modal for Deleting Temporary Uploaded File */}
      <ConfirmModal
        open={deleteFileConfirmOpen}
        danger
        title="Delete temporary uploaded Excel file?"
        description="This immediately purges the uploaded spreadsheet from temporary server memory. Your generated form structure will remain available, but you will need to re-upload if you later want to reanalyse or import existing rows."
        confirmLabel="Delete Uploaded File"
        onConfirm={() => void handleDeleteUploadedFile()}
        onCancel={() => setDeleteFileConfirmOpen(false)}
      />
    </div>
  );
};
