import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Calendar,
  Check,
  Download,
  Edit3,
  Eye,
  FileCode2,
  FileSpreadsheet,
  MapPin,
  Plus,
  Save,
  Send,
  Sparkles,
  Trash2,
  Upload,
  UserCheck,
  X,
} from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { evaluateFormula } from '../../lib/formulaEval';
import type { FormFieldDef, FormSchemaJson } from '../../db/schema';
import { ConfirmModal } from '../../components/ui/ConfirmModal';
import { UniversalExcelFormStudio } from '../../components/forms/UniversalExcelFormStudio';

export interface ProjectItem {
  id: string;
  name: string;
  description: string | null;
  region: string | null;
  startDate: string;
  endDate: string | null;
  status: string;
  formCount: number;
  submissionCount: number;
  members: Array<{ userId: string; name: string; email: string | null; roleInProject: string }>;
}

interface OrgUserItem {
  id: string;
  name: string;
  email: string | null;
  phone?: string | null;
  role: string;
  status: string;
  assignedDistrict?: string | null;
  assignedTaluka?: string | null;
}

export interface FormItem {
  id: string;
  projectId: string;
  projectName: string;
  name: string;
  description: string | null;
  version: number;
  status: string;
  sourceType?: string;
  driveFileId: string | null;
  schemaJson: FormSchemaJson;
  assignmentCount?: number;
  updatedAt: string;
}

interface ExcelValidationError {
  rowNumber: number;
  columnName: string;
  errorDescription: string;
  suggestedCorrection: string;
}

interface ExcelImportResponse {
  jobId: string;
  fileName: string;
  valid: boolean;
  totalRows: number;
  validRows: number;
  errorCount: number;
  errors: ExcelValidationError[];
  sections: string[];
  schemaJson: FormSchemaJson;
}

interface FormAssignmentRow {
  id: string;
  formId: string;
  projectId: string;
  projectName: string;
  assignedUserId: string | null;
  assignedUserName: string | null;
  assignedUserRole: string | null;
  targetRole: string | null;
  district: string | null;
  taluka: string | null;
  village: string | null;
  submissionDeadline: string | null;
  availableFrom: string | null;
  availableUntil: string | null;
  maxSubmissions: number | null;
  isActive: boolean;
}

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

/* ============================================================================
 * 1. PROJECTS LIST + CREATE / EDIT VIEW
 * ============================================================================ */
export const ProjectsView: React.FC<{ onProjectsChanged?: () => void }> = ({ onProjectsChanged }) => {
  const [projects, setProjects] = useState<ProjectItem[]>([]);
  const [users, setUsers] = useState<OrgUserItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ProjectItem | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ProjectItem | null>(null);
  const [formState, setFormState] = useState({
    name: '',
    description: '',
    region: '',
    startDate: new Date().toISOString().slice(0, 10),
    endDate: '',
    status: 'active',
    memberIds: [] as string[],
  });
  const [message, setMessage] = useState<string | null>(null);

  const loadData = async () => {
    setLoading(true);
    try {
      const [projData, userData] = await Promise.all([
        apiFetch<ProjectItem[]>('/api/projects'),
        apiFetch<OrgUserItem[]>('/api/users').catch(() => [] as OrgUserItem[]),
      ]);
      setProjects(projData);
      setUsers(
        userData.filter(
          (u) =>
            u.role === 'FIELD_USER' ||
            u.role === 'DATA_ENUMERATOR' ||
            u.role === 'FIELD_COORDINATOR' ||
            u.role === 'DATA_ENTRY_OPERATOR'
        )
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
  }, []);

  const openCreate = () => {
    setEditing(null);
    setFormState({
      name: '',
      description: '',
      region: '',
      startDate: new Date().toISOString().slice(0, 10),
      endDate: '',
      status: 'active',
      memberIds: [],
    });
    setModalOpen(true);
  };

  const openEdit = (p: ProjectItem) => {
    setEditing(p);
    setFormState({
      name: p.name,
      description: p.description || '',
      region: p.region || '',
      startDate: p.startDate,
      endDate: p.endDate || '',
      status: p.status,
      memberIds: p.members.map((m) => m.userId),
    });
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (editing) {
      await apiFetch(`/api/projects/${editing.id}`, {
        method: 'PATCH',
        body: JSON.stringify(formState),
      });
      setMessage(`Updated project "${formState.name}".`);
    } else {
      await apiFetch('/api/projects', {
        method: 'POST',
        body: JSON.stringify(formState),
      });
      setMessage(`Created project "${formState.name}".`);
    }
    setModalOpen(false);
    await loadData();
    onProjectsChanged?.();
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    await apiFetch(`/api/projects/${deleteTarget.id}`, { method: 'DELETE' });
    setMessage(`Deleted project "${deleteTarget.name}".`);
    setDeleteTarget(null);
    await loadData();
    onProjectsChanged?.();
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Projects</h1>
          <p className="text-sm text-slate-500">
            Organize field operations, assign collectors, and isolate project-level forms and Drive folders
          </p>
        </div>
        <button
          type="button"
          onClick={openCreate}
          className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800"
        >
          <Plus className="h-4 w-4" />
          New Project
        </button>
      </div>

      {message && (
        <div className="flex items-center justify-between rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-900">
          <span>{message}</span>
          <button type="button" onClick={() => setMessage(null)}>
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {[1, 2].map((i) => (
            <div key={i} className="h-44 rounded-xl border border-slate-200 bg-white animate-pulse" />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {projects.map((p) => (
            <div key={p.id} className="rounded-xl border border-slate-200 bg-white p-5 flex flex-col justify-between">
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h2 className="text-base font-semibold text-slate-900">{p.name}</h2>
                    <div className="mt-0.5 text-xs text-slate-500">
                      {p.region || 'General Region'} · {p.startDate}
                      {p.endDate ? ` to ${p.endDate}` : ''} ·{' '}
                      <span className={p.status === 'active' ? 'text-emerald-700 font-medium' : 'text-slate-500'}>
                        {p.status}
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => openEdit(p)}
                      className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                      aria-label="Edit project"
                    >
                      <Edit3 className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(p)}
                      className="rounded-lg p-1.5 text-slate-500 hover:bg-red-50 hover:text-red-600"
                      aria-label="Delete project"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
                <p className="mt-3 text-sm text-slate-600 leading-relaxed">
                  {p.description || 'No project description provided.'}
                </p>
              </div>

              <div className="mt-4 pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                <span className="tabular-nums font-medium text-slate-800">
                  {p.formCount} forms · {p.submissionCount} submissions
                </span>
                <span>
                  Collectors:{' '}
                  {p.members.length > 0 ? p.members.map((m) => m.name).join(', ') : 'Unassigned'}
                </span>
              </div>
            </div>
          ))}
        </div>
      )}

      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-lg rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-semibold text-slate-900">
                {editing ? 'Edit Project' : 'Create Project'}
              </h3>
              <button type="button" onClick={() => setModalOpen(false)}>
                <X className="h-4 w-4 text-slate-400" />
              </button>
            </div>
            <form onSubmit={handleSave} className="mt-4 space-y-4 text-sm">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Project Name *</label>
                <input
                  required
                  value={formState.name}
                  onChange={(e) => setFormState({ ...formState, name: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Description</label>
                <textarea
                  rows={2}
                  value={formState.description}
                  onChange={(e) => setFormState({ ...formState, description: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Region</label>
                  <input
                    value={formState.region}
                    onChange={(e) => setFormState({ ...formState, region: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Start Date *</label>
                  <input
                    type="date"
                    required
                    value={formState.startDate}
                    onChange={(e) => setFormState({ ...formState, startDate: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">End Date</label>
                  <input
                    type="date"
                    value={formState.endDate}
                    onChange={(e) => setFormState({ ...formState, endDate: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2"
                  />
                </div>
              </div>

              <div>
                <div className="text-xs font-medium text-slate-700 mb-1.5">Assign Field Collectors</div>
                <div className="space-y-1.5 max-h-36 overflow-y-auto rounded-lg border border-slate-200 p-2.5">
                  {users.length === 0 ? (
                    <div className="text-xs text-slate-400">No field staff accounts found yet. Add staff under Staff Management.</div>
                  ) : (
                    users.map((u) => {
                      const checked = formState.memberIds.includes(u.id);
                      return (
                        <label key={u.id} className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) => {
                              const next = e.target.checked
                                ? [...formState.memberIds, u.id]
                                : formState.memberIds.filter((id) => id !== u.id);
                              setFormState({ ...formState, memberIds: next });
                            }}
                            className="h-4 w-4 rounded border-slate-300 text-teal-700"
                          />
                          <span>
                            {u.name} ({u.email || u.phone || 'Mobile login'}) ·{' '}
                            <span className="text-slate-400">{u.role.replace(/_/g, ' ')}</span>
                          </span>
                        </label>
                      );
                    })
                  )}
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-medium text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-medium text-white hover:bg-teal-800"
                >
                  Save Project
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmModal
        open={!!deleteTarget}
        danger
        title={`Delete project "${deleteTarget?.name}"?`}
        description="Deleting this project removes its forms and submissions from the database."
        confirmLabel="Delete Project"
        onConfirm={() => void handleDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
};

/* ============================================================================
 * 2. UNIFIED FORM BUILDER (MANUAL + EXCEL UPLOAD + 23 FIELD TYPES + ASSIGNMENTS)
 * ============================================================================ */
const FIELD_TYPES: Array<{ type: FormFieldDef['type']; label: string }> = [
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

const OPTION_FIELD_TYPES = new Set<FormFieldDef['type']>(['select', 'multiselect', 'radio']);
const NUMERIC_FIELD_TYPES = new Set<FormFieldDef['type']>(['number', 'decimal', 'percentage', 'currency', 'rating']);
const NON_INPUT_FIELD_TYPES = new Set<FormFieldDef['type']>(['section_heading', 'info_text']);

const MEL_SURVEY_TEMPLATES: Array<{
  id: string;
  name: string;
  description: string;
  fields: FormFieldDef[];
}> = [
  {
    id: 'household_baseline',
    name: 'Household Baseline Survey',
    description: 'Pre-intervention household demographics, income, assets, and consent baseline',
    fields: [
      { key: 'beneficiary_code', label: 'Unique Beneficiary ID', type: 'text', required: true, placeholder: 'e.g. BEN-2026-001', section: 'Identification' },
      { key: 'village', label: 'Village Name', type: 'text', required: true, section: 'Identification' },
      { key: 'household_head_gender', label: 'Respondent Gender', type: 'radio', required: true, options: ['Female', 'Male', 'Other'], section: 'Demographics' },
      { key: 'social_category', label: 'Social Category', type: 'select', required: true, options: ['ST', 'SC', 'OBC', 'General', 'Minority', 'NT/DNT'], section: 'Demographics' },
      { key: 'annual_income_inr', label: 'Annual Household Income (INR)', type: 'currency', required: true, min: 0, section: 'Livelihood' },
      { key: 'informed_consent', label: 'Informed Consent Obtained?', type: 'yes_no', required: true, section: 'Verification' },
      { key: 'gps_location', label: 'Household GPS', type: 'gps', required: false, section: 'Verification' },
      { key: 'respondent_signature', label: 'Respondent / Enumerator Signature', type: 'signature', required: false, section: 'Verification' },
    ],
  },
  {
    id: 'beneficiary_survey',
    name: 'Beneficiary Progress Survey',
    description: 'Individual beneficiary status, skills, services received, and satisfaction',
    fields: [
      { key: 'beneficiary_code', label: 'Unique Beneficiary ID', type: 'text', required: true },
      { key: 'village', label: 'Village', type: 'text', required: true },
      { key: 'services_received', label: 'Program Services Received', type: 'multiselect', required: true, options: ['Training', 'Inputs/Seeds', 'Credit/SHG', 'Health/Nutrition', 'Asset Support'] },
      { key: 'monthly_income_inr', label: 'Current Monthly Income (INR)', type: 'currency', required: true, min: 0 },
      { key: 'satisfaction_rating', label: 'Program Satisfaction (1-5)', type: 'rating', required: true },
      { key: 'field_photo', label: 'Verification Photo', type: 'photo', required: false },
    ],
  },
  {
    id: 'farmer_survey',
    name: 'Farmer Livelihood & Crop Survey',
    description: 'Acreage, irrigation, organic adoption, harvest yield, and net farm revenue',
    fields: [
      { key: 'beneficiary_code', label: 'Farmer Beneficiary ID', type: 'text', required: true },
      { key: 'village', label: 'Village', type: 'text', required: true },
      { key: 'irrigated_acres', label: 'Irrigated Land (Acres)', type: 'decimal', required: true, min: 0 },
      { key: 'organic_adoption_pct', label: 'Organic Practice Adoption (%)', type: 'percentage', required: true, min: 0, max: 100 },
      { key: 'primary_crop', label: 'Primary Crop Grown', type: 'select', required: true, options: ['Paddy', 'Millets', 'Vegetables', 'Pulses', 'Horticulture', 'Oilseeds'] },
      { key: 'annual_farm_income', label: 'Net Annual Farm Income (INR)', type: 'currency', required: true, min: 0 },
      { key: 'plot_gps', label: 'Farm Plot GPS', type: 'gps', required: false },
    ],
  },
  {
    id: 'women_empowerment',
    name: "Women's Empowerment & SHG Survey",
    description: 'SHG membership, savings, enterprise income, and household decision-making',
    fields: [
      { key: 'beneficiary_code', label: 'SHG Member ID', type: 'text', required: true },
      { key: 'village', label: 'Village', type: 'text', required: true },
      { key: 'active_shg_member', label: 'Active SHG Member?', type: 'yes_no', required: true },
      { key: 'monthly_savings_inr', label: 'Monthly Savings (INR)', type: 'currency', required: true, min: 0 },
      { key: 'decision_agency', label: 'Household Financial Decision Agency (1-5)', type: 'rating', required: true },
      { key: 'enterprise_activities', label: 'Livelihood Activities', type: 'multiselect', options: ['Nursery', 'Dairy/Goatry', 'Food Processing', 'Tailoring', 'Agri-Inputs'] },
    ],
  },
  {
    id: 'livelihood_assessment',
    name: 'Livelihood & Income Assessment',
    description: 'Multi-source household livelihood diversification and market linkages',
    fields: [
      { key: 'beneficiary_code', label: 'Beneficiary Code', type: 'text', required: true },
      { key: 'village', label: 'Village', type: 'text', required: true },
      { key: 'income_sources', label: 'Active Income Sources', type: 'multiselect', required: true, options: ['Agriculture', 'Allied Livestock', 'Micro-Enterprise', 'Skilled Wage', 'Forest Produce'] },
      { key: 'annual_income_inr', label: 'Total Annual Income (INR)', type: 'currency', required: true, min: 0 },
      { key: 'market_linkage_doc', label: 'Supporting Passbook / Receipt', type: 'document', required: false },
    ],
  },
  {
    id: 'education_assessment',
    name: 'Education & Learning Assessment',
    description: 'School attendance, foundational literacy/numeracy, and learning outcomes',
    fields: [
      { key: 'beneficiary_code', label: 'Student / Learner ID', type: 'text', required: true },
      { key: 'village', label: 'Village / School Cluster', type: 'text', required: true },
      { key: 'attendance_pct', label: 'Monthly Attendance (%)', type: 'percentage', required: true, min: 0, max: 100 },
      { key: 'reading_level', label: 'Foundational Reading Level', type: 'radio', required: true, options: ['Beginner', 'Letter', 'Word', 'Paragraph', 'Story'] },
      { key: 'parent_engagement', label: 'Parent Engagement Rating (1-5)', type: 'rating', required: true },
    ],
  },
  {
    id: 'community_institution',
    name: 'Community Institution Assessment',
    description: 'Gram Sabha, Water Committee, FPO, and SHG Federation governance maturity',
    fields: [
      { key: 'institution_code', label: 'Institution / Group ID', type: 'text', required: true },
      { key: 'village', label: 'Village', type: 'text', required: true },
      { key: 'institution_type', label: 'Institution Type', type: 'select', required: true, options: ['Water User Committee', 'SHG Federation', 'FPO', 'Village Health Committee', 'Youth Club'] },
      { key: 'active_members', label: 'Active Members Count', type: 'number', required: true, min: 0 },
      { key: 'maintenance_fund_inr', label: 'Corpus / Maintenance Fund (INR)', type: 'currency', min: 0 },
      { key: 'governance_score', label: 'Governance Maturity (1-5)', type: 'rating', required: true },
      { key: 'minutes_doc', label: 'Meeting Minutes Attachment', type: 'document', required: false },
    ],
  },
  {
    id: 'endline_survey',
    name: 'Endline Impact Evaluation Survey',
    description: 'Endline outcome comparison, sustainability readiness, and community feedback',
    fields: [
      { key: 'beneficiary_code', label: 'Unique Beneficiary ID', type: 'text', required: true },
      { key: 'village', label: 'Village', type: 'text', required: true },
      { key: 'endline_income_inr', label: 'Endline Annual Income (INR)', type: 'currency', required: true, min: 0 },
      { key: 'practices_sustained', label: 'Still Practicing Project Interventions?', type: 'yes_no', required: true },
      { key: 'overall_impact_rating', label: 'Perceived Household Improvement (1-5)', type: 'rating', required: true },
      { key: 'community_feedback', label: 'Key Changes & Feedback', type: 'textarea', required: false },
      { key: 'verified_signature', label: 'Verification Signature', type: 'signature', required: false },
    ],
  },
  {
    id: 'feedback_satisfaction',
    name: 'Beneficiary Feedback & Satisfaction Survey',
    description: 'Service quality, accessibility, grievance redressal, and community suggestions',
    fields: [
      { key: 'beneficiary_code', label: 'Beneficiary ID (Optional)', type: 'text', required: false },
      { key: 'village', label: 'Village', type: 'text', required: true },
      { key: 'service_timeliness', label: 'Timeliness of Support (1-5)', type: 'rating', required: true },
      { key: 'staff_responsiveness', label: 'Field Team Responsiveness (1-5)', type: 'rating', required: true },
      { key: 'would_recommend', label: 'Would Recommend Program to Neighbors?', type: 'yes_no', required: true },
      { key: 'suggestions', label: 'Suggestions for Improvement', type: 'textarea', required: false },
    ],
  },
];

export const FormBuilderView: React.FC<{
  selectedProjectId: string;
  projects: ProjectItem[];
}> = ({ selectedProjectId, projects }) => {
  const [formsList, setFormsList] = useState<FormItem[]>([]);
  const [activeFormId, setActiveFormId] = useState<string | null>(null);
  const [activeStatus, setActiveStatus] = useState<string>('draft');
  const [formName, setFormName] = useState('');
  const [formDesc, setFormDesc] = useState('');
  const [projectId, setProjectId] = useState(selectedProjectId !== 'all' ? selectedProjectId : projects[0]?.id || '');
  const [fields, setFields] = useState<FormFieldDef[]>([]);
  const [builderMode, setBuilderMode] = useState<'manual' | 'universal_excel' | 'excel_template'>('manual');
  const [formSourceType, setFormSourceType] = useState<'manual' | 'excel_template' | 'universal_excel'>('manual');
  const [previewMode, setPreviewMode] = useState(false);
  const [previewValues, setPreviewValues] = useState<Record<string, string | number | boolean>>({});
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Excel upload state
  const [importJobId, setImportJobId] = useState<string | null>(null);
  const [excelUploading, setExcelUploading] = useState(false);
  const [downloadingTemplate, setDownloadingTemplate] = useState(false);
  const [excelResult, setExcelResult] = useState<ExcelImportResponse | null>(null);

  // Form Assignment Modal state
  const [assignModalForm, setAssignModalForm] = useState<FormItem | null>(null);
  const [orgUsers, setOrgUsers] = useState<OrgUserItem[]>([]);
  const [assignments, setAssignments] = useState<FormAssignmentRow[]>([]);
  const [assignLoading, setAssignLoading] = useState(false);
  const [assignSaving, setAssignSaving] = useState(false);
  const [assignDraft, setAssignDraft] = useState({
    projectId: '',
    assignedUserIds: [] as string[],
    targetRole: '',
    district: '',
    taluka: '',
    village: '',
    submissionDeadline: '',
    availableFrom: '',
    availableUntil: '',
    maxSubmissions: '',
  });

  const loadForms = async (preserveActiveId?: string | null) => {
    const q = selectedProjectId !== 'all' ? `?projectId=${selectedProjectId}` : '';
    const data = await apiFetch<FormItem[]>(`/api/forms${q}`);
    setFormsList(data);
    const targetId = preserveActiveId !== undefined ? preserveActiveId : activeFormId;
    if (!targetId && data.length > 0) {
      selectForm(data[0]);
    } else if (targetId) {
      const updated = data.find((d) => d.id === targetId);
      if (updated) {
        setActiveStatus(updated.status);
      }
    }
  };

  useEffect(() => {
    void loadForms();
  }, [selectedProjectId]);

  useEffect(() => {
    if (!projectId && projects.length > 0) {
      setProjectId(selectedProjectId !== 'all' ? selectedProjectId : projects[0].id);
    }
  }, [projects, selectedProjectId, projectId]);

  const selectForm = (f: FormItem) => {
    setActiveFormId(f.id);
    setActiveStatus(f.status);
    setFormName(f.name);
    setFormDesc(f.description || '');
    setProjectId(f.projectId);
    setFields(f.schemaJson?.fields || []);
    setImportJobId(null);
    setExcelResult(null);
    setFormSourceType(
      f.sourceType === 'universal_excel'
        ? 'universal_excel'
        : f.sourceType === 'excel_template'
          ? 'excel_template'
          : 'manual'
    );
    setBuilderMode('manual');
    setPreviewMode(false);
    setErrorMsg(null);
  };

  const startNewForm = (mode: 'manual' | 'universal_excel' | 'excel_template' = 'manual') => {
    setActiveFormId(null);
    setActiveStatus('draft');
    setFormName(mode === 'manual' ? 'New Field Survey' : '');
    setFormDesc('Offline-ready mobile collection form');
    setProjectId(selectedProjectId !== 'all' ? selectedProjectId : projects[0]?.id || '');
    setFields(
      mode === 'manual'
        ? [
            { key: 'beneficiary_code', label: 'Unique Beneficiary ID', type: 'text', required: true, section: 'General' },
            { key: 'village', label: 'Village / Site Name', type: 'text', required: true, section: 'General' },
            { key: 'beneficiaries_reached', label: 'Beneficiaries Reached', type: 'number', required: true, min: 0, section: 'Impact Metrics' },
          ]
        : []
    );
    setImportJobId(null);
    setExcelResult(null);
    setFormSourceType(mode === 'manual' ? 'manual' : mode);
    setBuilderMode(mode);
    setPreviewMode(false);
    setErrorMsg(null);
  };

  const applyMelTemplate = (templateId: string) => {
    const tpl = MEL_SURVEY_TEMPLATES.find((t) => t.id === templateId);
    if (!tpl) return;
    setActiveFormId(null);
    setActiveStatus('draft');
    setFormName(tpl.name);
    setFormDesc(tpl.description);
    setProjectId(selectedProjectId !== 'all' ? selectedProjectId : projects[0]?.id || '');
    setFields(tpl.fields.map((f) => ({ ...f })));
    setImportJobId(null);
    setBuilderMode('manual');
    setPreviewMode(false);
    setErrorMsg(null);
    setNotice(`Loaded "${tpl.name}" template (${tpl.fields.length} fields). Edit as needed, then Save Draft or Publish.`);
  };

  const addField = (type: FormFieldDef['type']) => {
    const idx = fields.length + 1;
    const needsOptions = OPTION_FIELD_TYPES.has(type);
    const isNonInput = NON_INPUT_FIELD_TYPES.has(type);
    const lastSection = fields.length > 0 ? fields[fields.length - 1].section : undefined;
    const newField: FormFieldDef = {
      key: `field_${type}_${idx}`,
      label:
        type === 'section_heading'
          ? `Section ${idx}`
          : type === 'info_text'
            ? 'Enumerator Guidance Note'
            : `New ${type.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())} Field`,
      type,
      required: false,
      section: lastSection,
      ...(needsOptions ? { options: ['Option A', 'Option B', 'Option C'] } : {}),
      ...(type === 'percentage' ? { min: 0, max: 100 } : {}),
      ...(type === 'rating' ? { min: 1, max: 5 } : {}),
      ...(type === 'calculated' ? { formula: '' } : {}),
      ...(isNonInput ? { required: false } : {}),
    };
    setFields((prev) => [...prev, newField]);
    setBuilderMode('manual');
    setPreviewMode(false);
  };

  const updateField = (index: number, patch: Partial<FormFieldDef>) => {
    setFields((prev) => prev.map((f, i) => (i === index ? { ...f, ...patch } : f)));
  };

  const moveField = (index: number, delta: number) => {
    const target = index + delta;
    if (target < 0 || target >= fields.length) return;
    const next = [...fields];
    const [removed] = next.splice(index, 1);
    next.splice(target, 0, removed);
    setFields(next);
  };

  const removeField = (index: number) => {
    setFields((prev) => prev.filter((_, i) => i !== index));
  };

  const handleSaveForm = async (targetStatus: 'draft' | 'published') => {
    setErrorMsg(null);
    setNotice(null);
    if (!projectId) {
      setErrorMsg('Please select a target project before saving this form.');
      return;
    }
    if (!formName.trim()) {
      setErrorMsg('Please enter a Form Title.');
      return;
    }
    if (fields.length === 0) {
      setErrorMsg('Add at least one question field (manually or via Excel Upload) before saving.');
      return;
    }

    // Check duplicate field keys before saving
    const seenKeys = new Set<string>();
    for (const f of fields) {
      const k = f.key.trim().toLowerCase();
      if (!k) {
        setErrorMsg(`Field "${f.label}" is missing a unique field key.`);
        return;
      }
      if (seenKeys.has(k)) {
        setErrorMsg(`Duplicate field key "${f.key}". Every question must have a unique Field Key.`);
        return;
      }
      seenKeys.add(k);
    }

    setSaving(true);
    try {
      const orderedFields = fields.map((f, idx) => ({ ...f, displayOrder: idx + 1 }));
      if (activeFormId) {
        const updated = await apiFetch<FormItem>(`/api/forms/${activeFormId}`, {
          method: 'PATCH',
          body: JSON.stringify({
            name: formName,
            description: formDesc,
            status: targetStatus,
            schemaJson: { fields: orderedFields },
          }),
        });
        setActiveStatus(updated.status);
        setNotice(
          targetStatus === 'published'
            ? `Published "${updated.name}" (v${updated.version}). Ready for field assignment and offline collection.`
            : `Saved "${updated.name}" (v${updated.version}) as Draft.`
        );
        await loadForms(updated.id);
      } else {
        const created = await apiFetch<FormItem>('/api/forms', {
          method: 'POST',
          body: JSON.stringify({
            projectId,
            name: formName,
            description: formDesc,
            status: targetStatus,
            sourceType: formSourceType,
            schemaJson: { fields: orderedFields },
            importJobId: importJobId || undefined,
          }),
        });
        setActiveFormId(created.id);
        setActiveStatus(created.status);
        setImportJobId(null);
        setNotice(
          targetStatus === 'published'
            ? `Created & published "${created.name}" (v1). You can now assign it to field staff.`
            : `Saved "${created.name}" (v1) as Draft. Review, edit, and publish when ready.`
        );
        await loadForms(created.id);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save form.');
    } finally {
      setSaving(false);
    }
  };

  /* -------------------- EXCEL FORM TEMPLATE & UPLOAD -------------------- */
  const handleDownloadExcelTemplate = async () => {
    setDownloadingTemplate(true);
    setErrorMsg(null);
    try {
      const blob = await apiFetch<Blob>('/api/forms/excel-template');
      triggerBlobDownload(blob, 'SEVA_MIS_Form_Template.xlsx');
      setNotice('Downloaded SEVA_MIS_Form_Template.xlsx (includes Form Template, 23 Field Types Reference & Instructions).');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to download Excel Form Template.');
    } finally {
      setDownloadingTemplate(false);
    }
  };

  const handleUploadExcelForm = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (!file.name.toLowerCase().endsWith('.xlsx')) {
      setErrorMsg('Please upload a valid .xlsx Excel workbook downloaded from the Form Template.');
      return;
    }

    setExcelUploading(true);
    setErrorMsg(null);
    setNotice(null);
    setExcelResult(null);

    try {
      const buf = await file.arrayBuffer();
      const base64Content = arrayBufferToBase64(buf);

      const res = await apiFetch<ExcelImportResponse>('/api/forms/import-excel', {
        method: 'POST',
        body: JSON.stringify({
          fileName: file.name,
          base64Content,
          projectId: projectId || undefined,
        }),
      });

      setExcelResult(res);

      if (res.valid && res.schemaJson?.fields?.length > 0) {
        setImportJobId(res.jobId);
        setFormSourceType('excel_template');
        setFields(res.schemaJson.fields);
        if (!formName.trim()) {
          setFormName(
            file.name
              .replace(/\.xlsx$/i, '')
              .replace(/[_-]+/g, ' ')
              .trim()
          );
        }
        setBuilderMode('manual');
        setPreviewMode(false);
        setNotice(
          `Validated ${res.validRows} questions across ${Math.max(1, res.sections.length)} section(s) from "${res.fileName}". Loaded into the Form Builder below — you can add, edit, reorder, preview, then Save as Draft or Publish.`
        );
      } else {
        setErrorMsg(
          `Validation failed with ${res.errorCount} error(s) in "${res.fileName}". No invalid rows were skipped — review the error table below or download the Excel Validation Report.`
        );
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to validate uploaded Excel file.');
    } finally {
      setExcelUploading(false);
    }
  };

  const handleDownloadValidationErrors = async (jobId: string) => {
    try {
      const blob = await apiFetch<Blob>(`/api/forms/import-jobs/${jobId}/errors-excel`);
      triggerBlobDownload(blob, `SEVA_MIS_Validation_Errors_${jobId.slice(0, 8)}.xlsx`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to download validation error report.');
    }
  };

  /* -------------------- LEGACY XLSFORM CSV EXPORT/IMPORT -------------------- */
  const exportXlsFormCsv = () => {
    const rows = [
      ['type', 'name', 'label', 'required', 'relevant', 'choices'],
      ...fields.map((f) => [
        f.type === 'select' ? 'select_one' : f.type,
        f.key,
        f.label,
        f.required ? 'yes' : 'no',
        f.showIf ? `\${${f.showIf.field}} = '${f.showIf.equals}'` : '',
        f.options ? f.options.join('|') : '',
      ]),
    ];
    const csv = rows.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
    triggerBlobDownload(new Blob([csv], { type: 'text/csv;charset=utf-8;' }), `${(formName || 'form').replace(/[^a-z0-9]+/gi, '_')}_xlsform.csv`);
  };

  const handleImportXlsFormCsv = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const lines = text.split(/\r?\n/).filter((l) => l.trim());
    if (lines.length < 2) return;
    const imported: FormFieldDef[] = [];
    for (let i = 1; i < lines.length; i++) {
      const cols = lines[i].split(',').map((c) => c.replace(/^"|"$/g, '').trim());
      if (cols.length < 3) continue;
      const rawType = cols[0].toLowerCase();
      const type: FormFieldDef['type'] = rawType.includes('select')
        ? 'select'
        : rawType.includes('num') || rawType.includes('int')
          ? 'number'
          : rawType.includes('date')
            ? 'date'
            : rawType.includes('photo') || rawType.includes('image')
              ? 'photo'
              : 'text';
      imported.push({
        type,
        key: cols[1] || `q_${i}`,
        label: cols[2] || `Question ${i}`,
        required: cols[3]?.toLowerCase() === 'yes',
        ...(type === 'select' ? { options: (cols[5] || 'Yes|No').split('|') } : {}),
      });
    }
    if (imported.length > 0) {
      setFields(imported);
      setBuilderMode('manual');
      setNotice(`Imported ${imported.length} XLSForm CSV fields from ${file.name}.`);
    }
    e.target.value = '';
  };

  /* -------------------- FORM ASSIGNMENTS MODAL -------------------- */
  const openAssignModal = async (form: FormItem) => {
    setAssignModalForm(form);
    setAssignDraft({
      projectId: form.projectId,
      assignedUserIds: [],
      targetRole: '',
      district: '',
      taluka: '',
      village: '',
      submissionDeadline: '',
      availableFrom: '',
      availableUntil: '',
      maxSubmissions: '',
    });
    setAssignLoading(true);
    try {
      const [rows, usersData] = await Promise.all([
        apiFetch<FormAssignmentRow[]>(`/api/forms/${form.id}/assignments`),
        apiFetch<OrgUserItem[]>('/api/users').catch(() => [] as OrgUserItem[]),
      ]);
      setAssignments(rows);
      setOrgUsers(usersData);
    } finally {
      setAssignLoading(false);
    }
  };

  const handleCreateAssignment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!assignModalForm) return;
    setAssignSaving(true);
    setErrorMsg(null);
    try {
      await apiFetch(`/api/forms/${assignModalForm.id}/assignments`, {
        method: 'POST',
        body: JSON.stringify({
          projectId: assignDraft.projectId || assignModalForm.projectId,
          assignedUserIds: assignDraft.assignedUserIds,
          targetRole: assignDraft.targetRole || undefined,
          district: assignDraft.district.trim() || undefined,
          taluka: assignDraft.taluka.trim() || undefined,
          village: assignDraft.village.trim() || undefined,
          submissionDeadline: assignDraft.submissionDeadline || undefined,
          availableFrom: assignDraft.availableFrom || undefined,
          availableUntil: assignDraft.availableUntil || undefined,
          maxSubmissions: assignDraft.maxSubmissions ? Number(assignDraft.maxSubmissions) : undefined,
        }),
      });
      const refreshed = await apiFetch<FormAssignmentRow[]>(`/api/forms/${assignModalForm.id}/assignments`);
      setAssignments(refreshed);
      setAssignDraft((prev) => ({
        ...prev,
        assignedUserIds: [],
        district: '',
        taluka: '',
        village: '',
        submissionDeadline: '',
        availableFrom: '',
        availableUntil: '',
        maxSubmissions: '',
      }));
      await loadForms(activeFormId);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to assign form.');
    } finally {
      setAssignSaving(false);
    }
  };

  const handleRemoveAssignment = async (assignmentId: string) => {
    if (!assignModalForm) return;
    await apiFetch(`/api/forms/${assignModalForm.id}/assignments/${assignmentId}`, { method: 'DELETE' });
    setAssignments((prev) => prev.filter((a) => a.id !== assignmentId));
    await loadForms(activeFormId);
  };

  const activeFormObj = activeFormId ? formsList.find((f) => f.id === activeFormId) || null : null;

  return (
    <div className="space-y-5">
      {/* Header Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Dynamic Form Builder</h1>
          <p className="text-sm text-slate-500">
            Generate digital forms automatically from any NGO Excel/CSV survey using AI, build manually with 23 field types, or use the structured Excel template
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setBuilderMode('universal_excel');
              setPreviewMode(false);
            }}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
              builderMode === 'universal_excel'
                ? 'bg-teal-800 text-white'
                : 'border border-teal-300 bg-teal-50 text-teal-900 hover:bg-teal-100'
            }`}
          >
            <Sparkles className="h-3.5 w-3.5" />
            Create Form from Excel (AI)
          </button>
          <button
            type="button"
            disabled={downloadingTemplate}
            onClick={() => void handleDownloadExcelTemplate()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-900 hover:bg-emerald-100 disabled:opacity-50"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            {downloadingTemplate ? 'Preparing...' : 'Download Template (.xlsx)'}
          </button>
          <button
            type="button"
            onClick={() => startNewForm('manual')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <Plus className="h-3.5 w-3.5" />
            New Form
          </button>
          {builderMode !== 'universal_excel' && (
            <>
              {activeFormObj && (
                <button
                  type="button"
                  onClick={() => void openAssignModal(activeFormObj)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-teal-300 bg-teal-50 px-3 py-2 text-xs font-semibold text-teal-900 hover:bg-teal-100"
                >
                  <UserCheck className="h-3.5 w-3.5" />
                  Assign Form ({activeFormObj.assignmentCount || 0})
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setBuilderMode('manual');
                  setPreviewMode((p) => !p);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <Eye className="h-3.5 w-3.5" />
                {previewMode ? 'Edit Schema' : 'Live Preview'}
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSaveForm('draft')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
              >
                <Save className="h-3.5 w-3.5" />
                Save Draft
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSaveForm('published')}
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
              >
                <Send className="h-3.5 w-3.5" />
                {saving ? 'Saving...' : 'Publish Form'}
              </button>
            </>
          )}
        </div>
      </div>

      {notice && (
        <div className="flex items-center justify-between rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-900">
          <span className="flex items-center gap-2">
            <Check className="h-4 w-4 shrink-0" />
            {notice}
          </span>
          <button type="button" onClick={() => setNotice(null)}>
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {errorMsg && (
        <div className="flex items-center justify-between rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-900">
          <span className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            {errorMsg}
          </span>
          <button type="button" onClick={() => setErrorMsg(null)}>
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {builderMode === 'universal_excel' ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-1">
              <button
                type="button"
                onClick={() => {
                  setBuilderMode('manual');
                  setPreviewMode(false);
                }}
                className="rounded-md px-3 py-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900"
              >
                Manual Builder ({fields.length})
              </button>
              <button
                type="button"
                onClick={() => setBuilderMode('universal_excel')}
                className="inline-flex items-center gap-1.5 rounded-md bg-white px-3 py-1.5 text-xs font-semibold text-teal-800 shadow-xs"
              >
                <Sparkles className="h-3.5 w-3.5" />
                Universal Excel AI Studio
              </button>
              <button
                type="button"
                onClick={() => {
                  setBuilderMode('excel_template');
                  setPreviewMode(false);
                }}
                className="inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900"
              >
                <FileSpreadsheet className="h-3.5 w-3.5" />
                Excel Template (.xlsx)
              </button>
            </div>
          </div>

          <UniversalExcelFormStudio
            projects={projects.map((p) => ({ id: p.id, name: p.name }))}
            selectedProjectId={selectedProjectId}
            onLoadIntoBuilder={(payload) => {
              setActiveFormId(null);
              setActiveStatus('draft');
              setFormName(payload.name);
              setFormDesc(payload.description);
              setProjectId(payload.projectId);
              setFields(payload.fields);
              setImportJobId(payload.importJobId);
              setFormSourceType(payload.sourceType);
              setBuilderMode('manual');
              setPreviewMode(false);
              setNotice(
                `Loaded ${payload.fields.length} generated questions for "${payload.name}" into the Form Builder. Edit any field, add manual questions, then Save Draft or Publish.`
              );
            }}
            onSavedForm={(formId, status) => {
              void loadForms(formId);
              setActiveFormId(formId);
              setActiveStatus(status);
            }}
          />
        </div>
      ) : (
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left Rail: Forms List + Templates + 23-Type Field Palette */}
        <div className="lg:col-span-4 space-y-4">
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="flex items-center justify-between mb-2.5">
              <h2 className="text-xs font-semibold text-slate-700">Organization Forms ({formsList.length})</h2>
              <div className="flex items-center gap-1.5">
                <label className="text-[11px] font-medium text-slate-500 hover:text-teal-700 cursor-pointer">
                  CSV
                  <input type="file" accept=".csv" onChange={handleImportXlsFormCsv} className="hidden" />
                </label>
                <span className="text-slate-300">·</span>
                <button
                  type="button"
                  onClick={exportXlsFormCsv}
                  className="text-[11px] font-medium text-slate-500 hover:text-teal-700"
                >
                  Export CSV
                </button>
              </div>
            </div>
            <div className="space-y-1.5 max-h-64 overflow-y-auto pr-1">
              {formsList.map((f) => (
                <div
                  key={f.id}
                  className={`rounded-lg border px-3 py-2.5 transition ${
                    activeFormId === f.id
                      ? 'border-teal-600 bg-teal-50/70'
                      : 'border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => selectForm(f)}
                      className="text-left flex-1 min-w-0"
                    >
                      <div className="text-xs font-semibold text-slate-900 truncate">{f.name}</div>
                      <div className="mt-0.5 text-[11px] text-slate-500">
                        {f.projectName} · v{f.version} · {f.schemaJson?.fields?.length || 0} fields
                        {f.sourceType === 'universal_excel'
                          ? ' · Universal Excel'
                          : f.sourceType === 'excel_template'
                            ? ' · Excel Template'
                            : ''}
                      </div>
                    </button>
                    <span
                      className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${
                        f.status === 'published'
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      {f.status}
                    </span>
                  </div>
                  <div className="mt-1.5 flex items-center justify-between text-[11px] text-slate-500">
                    <span className="tabular-nums">{f.assignmentCount || 0} assignment rule(s)</span>
                    <button
                      type="button"
                      onClick={() => void openAssignModal(f)}
                      className="font-semibold text-teal-700 hover:underline"
                    >
                      Assign
                    </button>
                  </div>
                </div>
              ))}
              {formsList.length === 0 && (
                <div className="text-xs text-slate-400 py-2">No forms saved yet. Build manually or create from any Excel/CSV file.</div>
              )}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <h2 className="text-xs font-semibold text-slate-700 mb-2">MEL Survey Templates (1-Click)</h2>
            <p className="text-[11px] text-slate-500 mb-2.5">
              Load standardized baseline, endline, SHG, farmer, or feedback questionnaires
            </p>
            <select
              defaultValue=""
              onChange={(e) => {
                if (e.target.value) {
                  applyMelTemplate(e.target.value);
                  e.target.value = '';
                }
              }}
              className="w-full rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-2 text-xs font-medium text-slate-800"
            >
              <option value="">Choose an Impact Survey Template...</option>
              {MEL_SURVEY_TEMPLATES.map((tpl) => (
                <option key={tpl.id} value={tpl.id}>
                  {tpl.name} ({tpl.fields.length} fields)
                </option>
              ))}
            </select>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <h2 className="text-xs font-semibold text-slate-700 mb-2.5">
              Add Question Field ({FIELD_TYPES.length} Types)
            </h2>
            <div className="grid grid-cols-2 gap-1.5">
              {FIELD_TYPES.map((ft) => (
                <button
                  key={ft.type}
                  type="button"
                  onClick={() => addField(ft.type)}
                  className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-left text-[11px] font-medium text-slate-700 hover:border-teal-500 hover:bg-teal-50 hover:text-teal-900 transition truncate"
                >
                  + {ft.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Main Canvas */}
        <div className="lg:col-span-8 rounded-xl border border-slate-200 bg-white p-5 space-y-5">
          {/* Creation Method Tabs + Form Status */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3.5">
            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-1">
              <button
                type="button"
                onClick={() => {
                  setBuilderMode('manual');
                  setPreviewMode(false);
                }}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold transition ${
                  builderMode === 'manual' && !previewMode
                    ? 'bg-white text-teal-800 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Manual Builder ({fields.length})
              </button>
              <button
                type="button"
                onClick={() => {
                  setBuilderMode('universal_excel');
                  setPreviewMode(false);
                }}
                className="inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold text-slate-600 hover:text-teal-800 transition"
              >
                <Sparkles className="h-3.5 w-3.5" />
                Universal Excel AI
              </button>
              <button
                type="button"
                onClick={() => {
                  setBuilderMode('excel_template');
                  setPreviewMode(false);
                }}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition ${
                  builderMode === 'excel_template'
                    ? 'bg-white text-emerald-800 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <FileSpreadsheet className="h-3.5 w-3.5" />
                Excel Template (.xlsx)
              </button>
              <button
                type="button"
                onClick={() => {
                  setBuilderMode('manual');
                  setPreviewMode(true);
                }}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition ${
                  previewMode
                    ? 'bg-white text-teal-800 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Eye className="h-3.5 w-3.5" />
                Preview
              </button>
            </div>

            <div className="flex items-center gap-2 text-xs text-slate-500">
              <span>Status:</span>
              <span
                className={`rounded px-2 py-0.5 text-[11px] font-semibold uppercase ${
                  activeStatus === 'published'
                    ? 'bg-emerald-100 text-emerald-800'
                    : 'bg-amber-100 text-amber-800'
                }`}
              >
                {activeFormId ? activeStatus : 'unsaved draft'}
              </span>
            </div>
          </div>

          {/* Form Metadata Row */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pb-4 border-b border-slate-100">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Form Title *</label>
              <input
                value={formName}
                onChange={(e) => setFormName(e.target.value)}
                placeholder="e.g. Household Baseline Survey 2026"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Target Project *</label>
              <select
                value={projectId}
                onChange={(e) => setProjectId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">Form Description</label>
              <input
                value={formDesc}
                onChange={(e) => setFormDesc(e.target.value)}
                placeholder="Brief instructions shown to field staff"
                className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
              />
            </div>
          </div>

          {/* MODE A: EXCEL TEMPLATE UPLOAD FORM GENERATOR */}
          {builderMode === 'excel_template' ? (
            <div className="space-y-5">
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="space-y-1">
                    <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                      <FileSpreadsheet className="h-4 w-4 text-emerald-700" />
                      Excel Upload-Based Automatic Form Generation
                    </h3>
                    <p className="text-xs text-slate-600 max-w-xl leading-relaxed">
                      Upload a filled SEVA MIS Excel workbook (.xlsx) to generate a complete structured form automatically.
                      Every row is validated before loading — invalid rows are never skipped silently, and generated forms
                      open directly in the Form Builder for manual editing before you Save as Draft or Publish.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={downloadingTemplate}
                    onClick={() => void handleDownloadExcelTemplate()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-white border border-emerald-300 px-3.5 py-2 text-xs font-semibold text-emerald-900 hover:bg-emerald-50 shrink-0"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Download Template (.xlsx)
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                  <div className="rounded-lg bg-white border border-emerald-100 p-3">
                    <div className="font-semibold text-slate-900">1. Download Template</div>
                    <p className="mt-1 text-slate-500">
                      Includes 14 columns, a 17-question sample form, all 23 supported field types, and instructions.
                    </p>
                  </div>
                  <div className="rounded-lg bg-white border border-emerald-100 p-3">
                    <div className="font-semibold text-slate-900">2. Upload &amp; Validate</div>
                    <p className="mt-1 text-slate-500">
                      Checks required columns, field types, duplicate codes, options, min/max, conditional logic &amp; formulas.
                    </p>
                  </div>
                  <div className="rounded-lg bg-white border border-emerald-100 p-3">
                    <div className="font-semibold text-slate-900">3. Edit, Preview &amp; Publish</div>
                    <p className="mt-1 text-slate-500">
                      Combine Excel questions with manual edits in the unified builder. Forms are never auto-published.
                    </p>
                  </div>
                </div>

                <label className="flex flex-col items-center justify-center rounded-xl border-2 border-dashed border-emerald-300 bg-white px-6 py-8 text-center cursor-pointer hover:border-emerald-500 hover:bg-emerald-50/30 transition">
                  <Upload className="h-7 w-7 text-emerald-700 mb-2" />
                  <span className="text-sm font-semibold text-slate-900">
                    {excelUploading ? 'Validating Excel workbook...' : 'Click to Upload Excel Form Template (.xlsx)'}
                  </span>
                  <span className="mt-1 text-xs text-slate-500">
                    Maximum file size: 5 MB · Supports .xlsx format only
                  </span>
                  <input
                    type="file"
                    accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                    disabled={excelUploading}
                    onChange={handleUploadExcelForm}
                    className="hidden"
                  />
                </label>
              </div>

              {/* Validation Summary & Error Table */}
              {excelResult && (
                <div className="space-y-4">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                      <div className="text-[11px] text-slate-500">Total Rows</div>
                      <div className="mt-0.5 text-lg font-bold text-slate-900 tabular-nums">{excelResult.totalRows}</div>
                    </div>
                    <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3">
                      <div className="text-[11px] text-emerald-700">Valid Questions</div>
                      <div className="mt-0.5 text-lg font-bold text-emerald-900 tabular-nums">{excelResult.validRows}</div>
                    </div>
                    <div
                      className={`rounded-lg border p-3 ${
                        excelResult.errorCount > 0
                          ? 'border-red-200 bg-red-50'
                          : 'border-slate-200 bg-slate-50'
                      }`}
                    >
                      <div className={`text-[11px] ${excelResult.errorCount > 0 ? 'text-red-700' : 'text-slate-500'}`}>
                        Validation Errors
                      </div>
                      <div
                        className={`mt-0.5 text-lg font-bold tabular-nums ${
                          excelResult.errorCount > 0 ? 'text-red-900' : 'text-slate-900'
                        }`}
                      >
                        {excelResult.errorCount}
                      </div>
                    </div>
                    <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                      <div className="text-[11px] text-slate-500">Sections Found</div>
                      <div className="mt-0.5 text-lg font-bold text-slate-900 tabular-nums">
                        {excelResult.sections.length}
                      </div>
                    </div>
                  </div>

                  {excelResult.errors.length > 0 && (
                    <div className="rounded-xl border border-red-200 bg-white overflow-hidden">
                      <div className="flex flex-wrap items-center justify-between gap-3 bg-red-50 px-4 py-3 border-b border-red-200">
                        <div className="flex items-center gap-2 text-xs font-bold text-red-900">
                          <AlertTriangle className="h-4 w-4" />
                          Validation Errors in {excelResult.fileName} ({excelResult.errors.length})
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleDownloadValidationErrors(excelResult.jobId)}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-red-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-800"
                        >
                          <Download className="h-3.5 w-3.5" />
                          Download Validation Report (.xlsx)
                        </button>
                      </div>
                      <div className="overflow-x-auto max-h-80">
                        <table className="w-full text-left text-xs">
                          <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                            <tr>
                              <th className="px-3 py-2 font-semibold w-20">Row</th>
                              <th className="px-3 py-2 font-semibold w-36">Column</th>
                              <th className="px-3 py-2 font-semibold">Error Description</th>
                              <th className="px-3 py-2 font-semibold">Suggested Correction</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {excelResult.errors.map((err, idx) => (
                              <tr key={idx} className="hover:bg-red-50/40">
                                <td className="px-3 py-2 font-mono font-semibold text-red-800 tabular-nums">
                                  Row {err.rowNumber}
                                </td>
                                <td className="px-3 py-2 font-medium text-slate-800">{err.columnName}</td>
                                <td className="px-3 py-2 text-red-800">{err.errorDescription}</td>
                                <td className="px-3 py-2 text-slate-600">{err.suggestedCorrection}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          ) : previewMode ? (
            /* MODE B: INTERACTIVE LIVE PREVIEW FOR ALL 23 FIELD TYPES */
            <div className="space-y-4 max-w-xl mx-auto py-2">
              <div className="text-xs font-medium text-teal-800 flex items-center gap-1.5">
                <FileCode2 className="h-3.5 w-3.5" />
                Mobile PWA Field Preview ({fields.length} items · Interactive formulas &amp; skip logic)
              </div>
              {fields.map((f, idx) => {
                const prevSection = idx > 0 ? fields[idx - 1].section : undefined;
                const showSectionHeader = f.section && f.section !== prevSection && f.type !== 'section_heading';
                const hiddenBySkip = f.showIf && String(previewValues[f.showIf.field] ?? '') !== f.showIf.equals;

                return (
                  <React.Fragment key={`${f.key}-${idx}`}>
                    {showSectionHeader && (
                      <div className="pt-3 border-t border-slate-200">
                        <h4 className="text-xs font-bold uppercase tracking-wider text-teal-800">{f.section}</h4>
                      </div>
                    )}

                    {f.type === 'section_heading' ? (
                      <div className="pt-3 border-t border-slate-200">
                        <h3 className="text-base font-bold text-slate-900">{f.label}</h3>
                        {f.description && <p className="text-xs text-slate-500 mt-0.5">{f.description}</p>}
                      </div>
                    ) : f.type === 'info_text' ? (
                      <div className="rounded-lg border border-sky-200 bg-sky-50 px-3.5 py-2.5 text-xs text-sky-900">
                        <div className="font-semibold">{f.label}</div>
                        {f.description && <div className="mt-0.5 text-sky-800">{f.description}</div>}
                      </div>
                    ) : (
                      <div className={`space-y-1 ${hiddenBySkip ? 'opacity-45' : ''}`}>
                        <label className="block text-sm font-medium text-slate-800">
                          {f.label} {f.required && <span className="text-red-600">*</span>}
                        </label>
                        {f.description && <p className="text-xs text-slate-500">{f.description}</p>}
                        {f.showIf && (
                          <div className="text-[11px] text-amber-700">
                            Visible only when {f.showIf.field} = &quot;{f.showIf.equals}&quot;
                          </div>
                        )}

                        {f.type === 'select' ? (
                          <div className="space-y-1.5">
                            <select
                              value={String(previewValues[f.key] ?? f.defaultValue ?? '')}
                              onChange={(e) => setPreviewValues({ ...previewValues, [f.key]: e.target.value })}
                              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
                            >
                              <option value="">Select...</option>
                              {(f.allowOther && !(f.options || []).some((o) => /^other/i.test(o))
                                ? [...(f.options || []), 'Other']
                                : f.options || []
                              ).map((o) => (
                                <option key={o} value={o}>
                                  {o}
                                </option>
                              ))}
                            </select>
                            {f.allowOther && /^other/i.test(String(previewValues[f.key] ?? '')) && (
                              <input
                                value={String(previewValues[`${f.key}_other`] ?? '')}
                                onChange={(e) =>
                                  setPreviewValues({ ...previewValues, [`${f.key}_other`]: e.target.value })
                                }
                                placeholder="Please specify..."
                                className="w-full rounded-lg border border-teal-300 px-3 py-1.5 text-xs bg-white"
                              />
                            )}
                          </div>
                        ) : f.type === 'radio' || f.type === 'yes_no' ? (
                          <div className="space-y-1.5">
                            <div className="flex flex-wrap gap-2">
                              {(f.type === 'yes_no'
                                ? ['Yes', 'No']
                                : f.allowOther && !(f.options || []).some((o) => /^other/i.test(o))
                                  ? [...(f.options || []), 'Other']
                                  : f.options || []
                              ).map((o) => (
                                <button
                                  key={o}
                                  type="button"
                                  onClick={() => setPreviewValues({ ...previewValues, [f.key]: o })}
                                  className={`rounded-lg border px-3 py-1.5 text-xs font-medium ${
                                    previewValues[f.key] === o
                                      ? 'border-teal-700 bg-teal-50 text-teal-900'
                                      : 'border-slate-300 bg-white text-slate-700'
                                  }`}
                                >
                                  {o}
                                </button>
                              ))}
                            </div>
                            {f.type === 'radio' &&
                              f.allowOther &&
                              /^other/i.test(String(previewValues[f.key] ?? '')) && (
                                <input
                                  value={String(previewValues[`${f.key}_other`] ?? '')}
                                  onChange={(e) =>
                                    setPreviewValues({ ...previewValues, [`${f.key}_other`]: e.target.value })
                                  }
                                  placeholder="Please specify..."
                                  className="w-full rounded-lg border border-teal-300 px-3 py-1.5 text-xs bg-white"
                                />
                              )}
                          </div>
                        ) : f.type === 'multiselect' ? (
                          <div className="flex flex-wrap gap-2">
                            {(f.allowOther && !(f.options || []).some((o) => /^other/i.test(o))
                              ? [...(f.options || []), 'Other']
                              : f.options || []
                            ).map((o) => (
                              <span key={o} className="rounded border border-slate-300 bg-slate-50 px-2.5 py-1 text-xs text-slate-700">
                                ☐ {o}
                              </span>
                            ))}
                          </div>
                        ) : f.type === 'textarea' ? (
                          <textarea
                            rows={2}
                            value={String(previewValues[f.key] ?? f.defaultValue ?? '')}
                            onChange={(e) => setPreviewValues({ ...previewValues, [f.key]: e.target.value })}
                            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                          />
                        ) : f.type === 'calculated' ? (
                          <div className="rounded-lg border border-teal-200 bg-teal-50/70 px-3 py-2 text-sm font-mono font-semibold text-teal-900 tabular-nums">
                            {(() => {
                              const calc = evaluateFormula(f.formula, previewValues);
                              return calc !== null ? calc : `Formula: ${f.formula || '(not set)'}`;
                            })()}
                          </div>
                        ) : f.type === 'rating' ? (
                          <div className="flex gap-1.5">
                            {[1, 2, 3, 4, 5].map((n) => (
                              <button
                                key={n}
                                type="button"
                                onClick={() => setPreviewValues({ ...previewValues, [f.key]: n })}
                                className={`h-9 w-9 rounded-lg border text-xs font-bold ${
                                  Number(previewValues[f.key]) === n
                                    ? 'border-teal-700 bg-teal-700 text-white'
                                    : 'border-slate-300 bg-white text-slate-700'
                                }`}
                              >
                                {n}
                              </button>
                            ))}
                          </div>
                        ) : f.type === 'checkbox' ? (
                          <label className="inline-flex items-center gap-2 text-xs text-slate-700">
                            <input
                              type="checkbox"
                              checked={Boolean(previewValues[f.key])}
                              onChange={(e) => setPreviewValues({ ...previewValues, [f.key]: e.target.checked })}
                            />
                            Confirmed / Yes
                          </label>
                        ) : (
                          <div className="relative">
                            {f.type === 'currency' && (
                              <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs font-semibold text-slate-500">
                                ₹
                              </span>
                            )}
                            <input
                              type={
                                f.type === 'number' || f.type === 'decimal' || f.type === 'percentage' || f.type === 'currency'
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
                              step={f.type === 'decimal' || f.type === 'currency' ? '0.01' : 'any'}
                              disabled={f.type === 'photo' || f.type === 'document' || f.type === 'signature' || f.type === 'gps'}
                              value={String(previewValues[f.key] ?? f.defaultValue ?? '')}
                              onChange={(e) => setPreviewValues({ ...previewValues, [f.key]: e.target.value })}
                              placeholder={
                                f.type === 'photo'
                                  ? 'Camera capture in Field PWA'
                                  : f.type === 'document'
                                    ? 'PDF / Document upload in Field PWA'
                                    : f.type === 'signature'
                                      ? 'Touch signature canvas in Field PWA'
                                      : f.type === 'gps'
                                        ? 'Automatic GPS location capture'
                                        : f.placeholder || ''
                              }
                              className={`w-full rounded-lg border border-slate-300 py-2 text-sm bg-white disabled:bg-slate-50 ${
                                f.type === 'currency' ? 'pl-7 pr-3' : 'px-3'
                              }`}
                            />
                          </div>
                        )}
                      </div>
                    )}
                  </React.Fragment>
                );
              })}
            </div>
          ) : (
            /* MODE C: UNIFIED MANUAL SCHEMA EDITOR */
            <div className="space-y-3">
              {fields.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/70 p-8 text-center space-y-2">
                  <p className="text-sm font-semibold text-slate-800">No questions added yet</p>
                  <p className="text-xs text-slate-500">
                    Click any field type on the left palette, choose a 1-click MEL template, or switch to the Excel Upload tab.
                  </p>
                </div>
              ) : (
                fields.map((field, index) => (
                  <div
                    key={`${field.key}-${index}`}
                    className="rounded-lg border border-slate-200 bg-slate-50/60 p-4 space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-mono font-semibold text-teal-800">
                          {index + 1}. {field.type.toUpperCase()} ({field.key})
                        </span>
                        {field.section && (
                          <span className="rounded bg-slate-200/80 px-1.5 py-0.5 text-[10px] font-medium text-slate-700">
                            {field.section}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => moveField(index, -1)}
                          className="rounded p-1 text-slate-500 hover:bg-white"
                          aria-label="Move field up"
                        >
                          <ArrowUp className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => moveField(index, 1)}
                          className="rounded p-1 text-slate-500 hover:bg-white"
                          aria-label="Move field down"
                        >
                          <ArrowDown className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => removeField(index)}
                          className="rounded p-1 text-red-600 hover:bg-red-50"
                          aria-label="Remove field"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs">
                      <div className="sm:col-span-2">
                        <label className="block text-slate-600 mb-1">Question Label *</label>
                        <input
                          value={field.label}
                          onChange={(e) => updateField(index, { label: e.target.value })}
                          className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
                        />
                      </div>
                      <div>
                        <label className="block text-slate-600 mb-1">Field Key *</label>
                        <input
                          value={field.key}
                          onChange={(e) =>
                            updateField(index, { key: e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, '_') })
                          }
                          className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 font-mono"
                        />
                      </div>
                      <div>
                        <label className="block text-slate-600 mb-1">Field Type</label>
                        <select
                          value={field.type}
                          onChange={(e) => {
                            const nextType = e.target.value as FormFieldDef['type'];
                            updateField(index, {
                              type: nextType,
                              ...(OPTION_FIELD_TYPES.has(nextType) && !field.options?.length
                                ? { options: ['Option A', 'Option B'] }
                                : {}),
                              ...(NON_INPUT_FIELD_TYPES.has(nextType) ? { required: false } : {}),
                            });
                          }}
                          className="w-full rounded border border-slate-300 bg-white px-2 py-1.5"
                        >
                          {FIELD_TYPES.map((ft) => (
                            <option key={ft.type} value={ft.type}>
                              {ft.label}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs">
                      <div>
                        <label className="block text-slate-600 mb-1">Section Name</label>
                        <input
                          value={field.section || ''}
                          onChange={(e) => updateField(index, { section: e.target.value || undefined })}
                          placeholder="e.g. Demographics"
                          className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="block text-slate-600 mb-1">Help Text / Description</label>
                        <input
                          value={field.description || ''}
                          onChange={(e) => updateField(index, { description: e.target.value || undefined })}
                          placeholder="Optional hint for field enumerator"
                          className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
                        />
                      </div>
                      {!NON_INPUT_FIELD_TYPES.has(field.type) && (
                        <div className="flex items-end pb-1.5">
                          <label className="inline-flex items-center gap-2 cursor-pointer text-slate-700">
                            <input
                              type="checkbox"
                              checked={Boolean(field.required)}
                              onChange={(e) => updateField(index, { required: e.target.checked })}
                              className="h-4 w-4 rounded border-slate-300 text-teal-700"
                            />
                            Required field
                          </label>
                        </div>
                      )}
                    </div>

                    {OPTION_FIELD_TYPES.has(field.type) && (
                      <div className="space-y-2 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <label className="block text-slate-600">Options (comma separated)</label>
                          <label className="inline-flex items-center gap-1.5 cursor-pointer text-slate-700">
                            <input
                              type="checkbox"
                              checked={Boolean(field.allowOther)}
                              onChange={(e) => updateField(index, { allowOther: e.target.checked })}
                              className="h-3.5 w-3.5 rounded border-slate-300 text-teal-700"
                            />
                            Enable &quot;Other / Specify&quot;
                          </label>
                        </div>
                        <input
                          value={(field.options || []).join(', ')}
                          onChange={(e) =>
                            updateField(index, {
                              options: e.target.value
                                .split(',')
                                .map((s) => s.trim())
                                .filter(Boolean),
                            })
                          }
                          className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
                        />
                      </div>
                    )}

                    {NUMERIC_FIELD_TYPES.has(field.type) && (
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
                        <div>
                          <label className="block text-slate-600 mb-1">Min Value</label>
                          <input
                            type="number"
                            step="any"
                            value={field.min ?? ''}
                            onChange={(e) =>
                              updateField(index, { min: e.target.value === '' ? undefined : Number(e.target.value) })
                            }
                            className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 tabular-nums"
                          />
                        </div>
                        <div>
                          <label className="block text-slate-600 mb-1">Max Value</label>
                          <input
                            type="number"
                            step="any"
                            value={field.max ?? ''}
                            onChange={(e) =>
                              updateField(index, { max: e.target.value === '' ? undefined : Number(e.target.value) })
                            }
                            className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 tabular-nums"
                          />
                        </div>
                        <div>
                          <label className="block text-slate-600 mb-1">Default Value</label>
                          <input
                            value={field.defaultValue || ''}
                            onChange={(e) => updateField(index, { defaultValue: e.target.value || undefined })}
                            className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
                          />
                        </div>
                      </div>
                    )}

                    {field.type === 'calculated' && (
                      <div className="text-xs">
                        <label className="block text-slate-600 mb-1">
                          Calculation Formula (use field keys &amp; + - * / operators, e.g.{' '}
                          <span className="font-mono">male_members + female_members</span>)
                        </label>
                        <input
                          value={field.formula || ''}
                          onChange={(e) => updateField(index, { formula: e.target.value })}
                          placeholder="e.g. farm_income + allied_income"
                          className="w-full rounded border border-teal-300 bg-white px-2.5 py-1.5 font-mono"
                        />
                      </div>
                    )}

                    {/* Skip Logic Editor */}
                    {index > 0 && !NON_INPUT_FIELD_TYPES.has(field.type) && (
                      <div className="flex flex-wrap items-center gap-2 pt-1 text-xs text-slate-600">
                        <span className="font-medium">Conditional Logic (Show if):</span>
                        <select
                          value={field.showIf?.field || ''}
                          onChange={(e) => {
                            const dep = e.target.value;
                            updateField(index, {
                              showIf: dep ? { field: dep, equals: field.showIf?.equals || 'Yes' } : undefined,
                            });
                          }}
                          className="rounded border border-slate-300 bg-white px-2 py-1"
                        >
                          <option value="">Always visible</option>
                          {fields
                            .slice(0, index)
                            .filter((pf) => !NON_INPUT_FIELD_TYPES.has(pf.type))
                            .map((prevF) => (
                              <option key={prevF.key} value={prevF.key}>
                                {prevF.label} ({prevF.key})
                              </option>
                            ))}
                        </select>
                        {field.showIf && (
                          <>
                            <span>equals</span>
                            <input
                              value={field.showIf.equals}
                              onChange={(e) =>
                                updateField(index, {
                                  showIf: { field: field.showIf!.field, equals: e.target.value },
                                })
                              }
                              className="w-32 rounded border border-slate-300 bg-white px-2 py-1"
                            />
                          </>
                        )}
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      </div>
      )}

      {/* FORM ASSIGNMENT MODAL */}
      {assignModalForm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 overflow-y-auto">
          <div className="w-full max-w-2xl rounded-2xl border border-slate-200 bg-white p-6 shadow-xl my-8 space-y-5">
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">Assign Form: {assignModalForm.name}</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Control which field staff, roles, and geographies can access this form, plus submission deadlines and limits
                </p>
              </div>
              <button type="button" onClick={() => setAssignModalForm(null)}>
                <X className="h-4 w-4 text-slate-400" />
              </button>
            </div>

            {assignModalForm.status !== 'published' && (
              <div className="rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
                Note: This form is currently in <strong>{assignModalForm.status}</strong> status. Field staff will only see
                assigned forms once published.
              </div>
            )}

            <form onSubmit={handleCreateAssignment} className="space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Project</label>
                  <select
                    value={assignDraft.projectId}
                    onChange={(e) => setAssignDraft({ ...assignDraft, projectId: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2"
                  >
                    {projects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    Target Role (if assigning to a group)
                  </label>
                  <select
                    value={assignDraft.targetRole}
                    onChange={(e) => setAssignDraft({ ...assignDraft, targetRole: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2"
                  >
                    <option value="">All Matching Field Roles</option>
                    <option value="FIELD_USER">Field Staff (FIELD_USER)</option>
                    <option value="FIELD_COORDINATOR">Field Coordinator</option>
                    <option value="DATA_ENTRY_OPERATOR">Data Entry Operator</option>
                    <option value="NGO_STAFF">NGO Staff</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block font-medium text-slate-700 mb-1">
                  Assign to Specific Staff / Field Staff (optional — leave unchecked for geographic/role assignment)
                </label>
                <div className="max-h-32 overflow-y-auto rounded-lg border border-slate-200 p-2.5 space-y-1.5 bg-slate-50/50">
                  {orgUsers.map((u) => {
                    const checked = assignDraft.assignedUserIds.includes(u.id);
                    return (
                      <label key={u.id} className="flex items-center gap-2 cursor-pointer text-slate-700">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) => {
                            const next = e.target.checked
                              ? [...assignDraft.assignedUserIds, u.id]
                              : assignDraft.assignedUserIds.filter((id) => id !== u.id);
                            setAssignDraft({ ...assignDraft, assignedUserIds: next });
                          }}
                          className="h-4 w-4 rounded border-slate-300 text-teal-700"
                        />
                        <span className="font-medium text-slate-900">{u.name}</span>
                        <span className="text-slate-500">({u.role.replace(/_/g, ' ')})</span>
                        {u.assignedDistrict && (
                          <span className="text-slate-400">· {u.assignedDistrict}</span>
                        )}
                      </label>
                    );
                  })}
                  {orgUsers.length === 0 && (
                    <div className="text-slate-400">No staff users found in this organization.</div>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">District</label>
                  <input
                    value={assignDraft.district}
                    onChange={(e) => setAssignDraft({ ...assignDraft, district: e.target.value })}
                    placeholder="Optional"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Taluka / Block</label>
                  <input
                    value={assignDraft.taluka}
                    onChange={(e) => setAssignDraft({ ...assignDraft, taluka: e.target.value })}
                    placeholder="Optional"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Village</label>
                  <input
                    value={assignDraft.village}
                    onChange={(e) => setAssignDraft({ ...assignDraft, village: e.target.value })}
                    placeholder="Optional"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Submission Deadline</label>
                  <input
                    type="datetime-local"
                    value={assignDraft.submissionDeadline}
                    onChange={(e) => setAssignDraft({ ...assignDraft, submissionDeadline: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-2"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Available From</label>
                  <input
                    type="datetime-local"
                    value={assignDraft.availableFrom}
                    onChange={(e) => setAssignDraft({ ...assignDraft, availableFrom: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-2"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Available Until</label>
                  <input
                    type="datetime-local"
                    value={assignDraft.availableUntil}
                    onChange={(e) => setAssignDraft({ ...assignDraft, availableUntil: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-2"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Max Submissions</label>
                  <input
                    type="number"
                    min={1}
                    value={assignDraft.maxSubmissions}
                    onChange={(e) => setAssignDraft({ ...assignDraft, maxSubmissions: e.target.value })}
                    placeholder="Unlimited"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 tabular-nums"
                  />
                </div>
              </div>

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={assignSaving}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
                >
                  <UserCheck className="h-3.5 w-3.5" />
                  {assignSaving ? 'Assigning...' : 'Add Assignment Rule'}
                </button>
              </div>
            </form>

            {/* Active Assignment Rules */}
            <div className="border-t border-slate-100 pt-4 space-y-2">
              <div className="text-xs font-semibold text-slate-800">
                Active Assignment Rules ({assignments.length})
              </div>
              {assignLoading ? (
                <div className="text-xs text-slate-400">Loading assignments...</div>
              ) : assignments.length === 0 ? (
                <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-3 text-xs text-slate-500">
                  No explicit assignment rules set yet. By default, field staff assigned to the project can access this form once published.
                </div>
              ) : (
                <div className="space-y-2 max-h-52 overflow-y-auto">
                  {assignments.map((a) => (
                    <div
                      key={a.id}
                      className="flex items-start justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-xs"
                    >
                      <div className="space-y-1">
                        <div className="font-semibold text-slate-900">
                          {a.assignedUserName
                            ? `${a.assignedUserName} (${(a.assignedUserRole || '').replace(/_/g, ' ')})`
                            : a.targetRole
                              ? `Role: ${a.targetRole.replace(/_/g, ' ')}`
                              : 'All Project Field Staff'}
                        </div>
                        <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-600">
                          <span>Project: {a.projectName}</span>
                          {(a.district || a.taluka || a.village) && (
                            <span className="inline-flex items-center gap-1">
                              <MapPin className="h-3 w-3 text-teal-700" />
                              {[a.district, a.taluka, a.village].filter(Boolean).join(' / ')}
                            </span>
                          )}
                          {a.submissionDeadline && (
                            <span className="inline-flex items-center gap-1 text-amber-800 font-medium">
                              <Calendar className="h-3 w-3" />
                              Due {new Date(a.submissionDeadline).toLocaleDateString()}
                            </span>
                          )}
                          {a.maxSubmissions && (
                            <span className="tabular-nums font-medium text-slate-700">
                              Max {a.maxSubmissions} submission(s)
                            </span>
                          )}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleRemoveAssignment(a.id)}
                        className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                        aria-label="Remove assignment"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
