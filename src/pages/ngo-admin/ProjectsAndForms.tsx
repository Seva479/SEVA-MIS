import React, { useEffect, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  Download,
  Edit3,
  Eye,
  FileCode2,
  Plus,
  Save,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { apiFetch } from '../../lib/api';
import type { FormFieldDef, FormSchemaJson } from '../../db/schema';
import { ConfirmModal } from '../../components/ui/ConfirmModal';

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
  members: Array<{ userId: string; name: string; email: string; roleInProject: string }>;
}

interface OrgUserItem {
  id: string;
  name: string;
  email: string;
  role: string;
  status: string;
}

export interface FormItem {
  id: string;
  projectId: string;
  projectName: string;
  name: string;
  description: string | null;
  version: number;
  status: string;
  driveFileId: string | null;
  schemaJson: FormSchemaJson;
  updatedAt: string;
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
        apiFetch<OrgUserItem[]>('/api/users'),
      ]);
      setProjects(projData);
      setUsers(userData.filter((u) => u.role === 'FIELD_USER'));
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
                <div className="space-y-1.5 max-h-32 overflow-y-auto rounded-lg border border-slate-200 p-2.5">
                  {users.map((u) => {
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
                          {u.name} ({u.email})
                        </span>
                      </label>
                    );
                  })}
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
 * 2. VISUAL FORM BUILDER (DRAG/REORDER + SKIP LOGIC + XLSFORM IMPORT/EXPORT)
 * ============================================================================ */
const FIELD_TYPES: Array<{ type: FormFieldDef['type']; label: string }> = [
  { type: 'text', label: 'Short Text' },
  { type: 'textarea', label: 'Long Notes' },
  { type: 'number', label: 'Number' },
  { type: 'select', label: 'Dropdown Select' },
  { type: 'date', label: 'Date Picker' },
  { type: 'checkbox', label: 'Yes / No Check' },
  { type: 'photo', label: 'Camera Photo' },
  { type: 'signature', label: 'Signature Pad' },
  { type: 'gps', label: 'GPS Coordinate' },
];

export const FormBuilderView: React.FC<{
  selectedProjectId: string;
  projects: ProjectItem[];
}> = ({ selectedProjectId, projects }) => {
  const [formsList, setFormsList] = useState<FormItem[]>([]);
  const [activeFormId, setActiveFormId] = useState<string | null>(null);
  const [formName, setFormName] = useState('');
  const [formDesc, setFormDesc] = useState('');
  const [projectId, setProjectId] = useState(selectedProjectId !== 'all' ? selectedProjectId : projects[0]?.id || '');
  const [fields, setFields] = useState<FormFieldDef[]>([]);
  const [previewMode, setPreviewMode] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const loadForms = async () => {
    const q = selectedProjectId !== 'all' ? `?projectId=${selectedProjectId}` : '';
    const data = await apiFetch<FormItem[]>(`/api/forms${q}`);
    setFormsList(data);
    if (!activeFormId && data.length > 0) {
      selectForm(data[0]);
    }
  };

  useEffect(() => {
    void loadForms();
  }, [selectedProjectId]);

  const selectForm = (f: FormItem) => {
    setActiveFormId(f.id);
    setFormName(f.name);
    setFormDesc(f.description || '');
    setProjectId(f.projectId);
    setFields(f.schemaJson?.fields || []);
    setPreviewMode(false);
  };

  const startNewForm = () => {
    setActiveFormId(null);
    setFormName('New Field Survey');
    setFormDesc('Offline-ready mobile collection form');
    setProjectId(selectedProjectId !== 'all' ? selectedProjectId : projects[0]?.id || '');
    setFields([
      { key: 'location_name', label: 'Village / Site Name', type: 'text', required: true },
      { key: 'beneficiaries_reached', label: 'Beneficiaries Reached', type: 'number', required: true, min: 0 },
    ]);
    setPreviewMode(false);
  };

  const addField = (type: FormFieldDef['type']) => {
    const idx = fields.length + 1;
    const newField: FormFieldDef = {
      key: `field_${type}_${idx}`,
      label: `New ${type.charAt(0).toUpperCase() + type.slice(1)} Field`,
      type,
      required: false,
      ...(type === 'select' ? { options: ['Option A', 'Option B', 'Option C'] } : {}),
    };
    setFields([...fields, newField]);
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

  const handleSaveForm = async () => {
    if (!projectId || !formName.trim()) return;
    setSaving(true);
    setNotice(null);
    try {
      if (activeFormId) {
        const updated = await apiFetch<FormItem>(`/api/forms/${activeFormId}`, {
          method: 'PATCH',
          body: JSON.stringify({
            name: formName,
            description: formDesc,
            status: 'published',
            schemaJson: { fields },
          }),
        });
        setNotice(`Published "${updated.name}" (v${updated.version}). Synced to Drive if connected.`);
        await loadForms();
      } else {
        const created = await apiFetch<FormItem>('/api/forms', {
          method: 'POST',
          body: JSON.stringify({
            projectId,
            name: formName,
            description: formDesc,
            status: 'published',
            schemaJson: { fields },
          }),
        });
        setActiveFormId(created.id);
        setNotice(`Created & published "${created.name}" (v1).`);
        await loadForms();
      }
    } finally {
      setSaving(false);
    }
  };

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
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${formName.replace(/[^a-z0-9]+/gi, '_')}_xlsform.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportXlsForm = async (e: React.ChangeEvent<HTMLInputElement>) => {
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
      setNotice(`Imported ${imported.length} XLSForm fields from ${file.name}.`);
    }
    e.target.value = '';
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Form Builder</h1>
          <p className="text-sm text-slate-500">
            Design offline mobile surveys with skip logic, validation rules, and XLSForm CSV import/export
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={startNewForm}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <Plus className="h-3.5 w-3.5" />
            New Form
          </button>
          <label className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer">
            <Upload className="h-3.5 w-3.5" />
            Import XLSForm
            <input type="file" accept=".csv" onChange={handleImportXlsForm} className="hidden" />
          </label>
          <button
            type="button"
            onClick={exportXlsFormCsv}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <Download className="h-3.5 w-3.5" />
            Export XLSForm
          </button>
          <button
            type="button"
            onClick={() => setPreviewMode((p) => !p)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <Eye className="h-3.5 w-3.5" />
            {previewMode ? 'Edit Schema' : 'Live Preview'}
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSaveForm()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-medium text-white hover:bg-teal-800 disabled:opacity-50"
          >
            <Save className="h-3.5 w-3.5" />
            {saving ? 'Publishing...' : 'Publish Form'}
          </button>
        </div>
      </div>

      {notice && (
        <div className="flex items-center justify-between rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-900">
          <span className="flex items-center gap-2">
            <Check className="h-4 w-4" />
            {notice}
          </span>
          <button type="button" onClick={() => setNotice(null)}>
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Saved Forms & Field Palette */}
        <div className="lg:col-span-4 space-y-4">
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <h2 className="text-xs font-semibold text-slate-700 mb-2.5">Organization Forms</h2>
            <div className="space-y-1.5">
              {formsList.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => selectForm(f)}
                  className={`w-full rounded-lg border px-3 py-2.5 text-left transition ${
                    activeFormId === f.id
                      ? 'border-teal-600 bg-teal-50/70'
                      : 'border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <div className="text-xs font-semibold text-slate-900">{f.name}</div>
                  <div className="mt-0.5 text-[11px] text-slate-500">
                    {f.projectName} · v{f.version} · {f.schemaJson?.fields?.length || 0} fields
                  </div>
                </button>
              ))}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <h2 className="text-xs font-semibold text-slate-700 mb-2.5">Add Question Field</h2>
            <div className="grid grid-cols-2 gap-2">
              {FIELD_TYPES.map((ft) => (
                <button
                  key={ft.type}
                  type="button"
                  onClick={() => addField(ft.type)}
                  className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-left text-xs font-medium text-slate-700 hover:border-teal-500 hover:bg-teal-50 hover:text-teal-900 transition"
                >
                  + {ft.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Canvas */}
        <div className="lg:col-span-8 rounded-xl border border-slate-200 bg-white p-5 space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pb-4 border-b border-slate-100">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Form Title</label>
              <input
                value={formName}
                onChange={(e) => setFormName(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Target Project</label>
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
          </div>

          {previewMode ? (
            <div className="space-y-4 max-w-lg mx-auto py-2">
              <div className="text-xs font-medium text-teal-800 flex items-center gap-1.5">
                <FileCode2 className="h-3.5 w-3.5" />
                Mobile PWA Field Preview ({fields.length} questions)
              </div>
              {fields.map((f) => (
                <div key={f.key} className="space-y-1">
                  <label className="block text-sm font-medium text-slate-800">
                    {f.label} {f.required && <span className="text-red-600">*</span>}
                  </label>
                  {f.showIf && (
                    <div className="text-[11px] text-amber-700">
                      Visible only when {f.showIf.field} = &quot;{f.showIf.equals}&quot;
                    </div>
                  )}
                  {f.type === 'select' ? (
                    <select className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm">
                      {(f.options || []).map((o) => (
                        <option key={o}>{o}</option>
                      ))}
                    </select>
                  ) : f.type === 'textarea' ? (
                    <textarea className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" rows={2} />
                  ) : (
                    <input
                      type={f.type === 'number' ? 'number' : f.type === 'date' ? 'date' : 'text'}
                      disabled={f.type === 'photo' || f.type === 'signature' || f.type === 'gps'}
                      placeholder={
                        f.type === 'photo'
                          ? 'Camera capture in Field PWA'
                          : f.type === 'signature'
                            ? 'Touch signature canvas in Field PWA'
                            : f.placeholder || ''
                      }
                      className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm bg-white disabled:bg-slate-50"
                    />
                  )}
                </div>
              ))}
            </div>
          ) : (
            <div className="space-y-3">
              {fields.map((field, index) => (
                <div key={`${field.key}-${index}`} className="rounded-lg border border-slate-200 bg-slate-50/60 p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-mono font-semibold text-teal-800">
                      {index + 1}. {field.type.toUpperCase()} ({field.key})
                    </span>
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

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                    <div>
                      <label className="block text-slate-600 mb-1">Question Label</label>
                      <input
                        value={field.label}
                        onChange={(e) => updateField(index, { label: e.target.value })}
                        className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
                      />
                    </div>
                    <div>
                      <label className="block text-slate-600 mb-1">Field Key</label>
                      <input
                        value={field.key}
                        onChange={(e) =>
                          updateField(index, { key: e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, '_') })
                        }
                        className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 font-mono"
                      />
                    </div>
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
                  </div>

                  {field.type === 'select' && (
                    <div className="text-xs">
                      <label className="block text-slate-600 mb-1">Options (comma separated)</label>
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

                  {/* Skip Logic Editor */}
                  {index > 0 && (
                    <div className="flex flex-wrap items-center gap-2 pt-1 text-xs text-slate-600">
                      <span className="font-medium">Skip Logic (Show if):</span>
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
                        {fields.slice(0, index).map((prevF) => (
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
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
