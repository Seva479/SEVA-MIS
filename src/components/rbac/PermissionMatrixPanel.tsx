import React, { useEffect, useState } from 'react';
import { Check, Lock, Save, ShieldCheck, X } from 'lucide-react';
import { apiFetch } from '../../lib/api';

interface PermissionDef {
  key: string;
  label: string;
  group: string;
}

interface RolePermissionEntry {
  role: string;
  label: string;
  description: string;
  isSystemOnly: boolean;
  ceiling: string[];
  permissions: string[];
}

interface PermissionMatrixResponse {
  allPermissions: PermissionDef[];
  roles: RolePermissionEntry[];
}

interface PermissionMatrixPanelProps {
  mode: 'super_admin' | 'ngo_admin';
}

export const PermissionMatrixPanel: React.FC<PermissionMatrixPanelProps> = ({ mode }) => {
  const endpoint = mode === 'super_admin' ? '/api/admin/permissions' : '/api/permissions';
  const [matrix, setMatrix] = useState<PermissionMatrixResponse | null>(null);
  const [selectedRole, setSelectedRole] = useState<string>('');
  const [draftPerms, setDraftPerms] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadMatrix = async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiFetch<PermissionMatrixResponse>(endpoint);
      setMatrix(data);
      const firstEditable =
        data.roles.find((r) =>
          mode === 'super_admin' ? r.role !== 'SUPER_ADMIN' : r.role !== 'NGO_ADMIN'
        ) || data.roles[0];
      if (firstEditable && !selectedRole) {
        setSelectedRole(firstEditable.role);
        setDraftPerms(firstEditable.permissions);
      } else if (selectedRole) {
        const cur = data.roles.find((r) => r.role === selectedRole);
        if (cur) setDraftPerms(cur.permissions);
      }
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Failed to load role permission matrix.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadMatrix();
  }, [endpoint]);

  const activeRoleEntry = matrix?.roles.find((r) => r.role === selectedRole) || null;
  const isLockedRole =
    (mode === 'super_admin' && activeRoleEntry?.role === 'SUPER_ADMIN') ||
    (mode === 'ngo_admin' && activeRoleEntry?.role === 'NGO_ADMIN');

  const handleSelectRole = (role: RolePermissionEntry) => {
    setSelectedRole(role.role);
    setDraftPerms([...role.permissions]);
    setBanner(null);
    setError(null);
  };

  const togglePerm = (permKey: string) => {
    if (isLockedRole) return;
    if (mode === 'ngo_admin' && activeRoleEntry && !activeRoleEntry.ceiling.includes(permKey)) {
      return;
    }
    setDraftPerms((prev) =>
      prev.includes(permKey) ? prev.filter((p) => p !== permKey) : [...prev, permKey]
    );
  };

  const handleSave = async () => {
    if (!activeRoleEntry || isLockedRole) return;
    setSaving(true);
    setError(null);
    setBanner(null);
    try {
      const updated = await apiFetch<PermissionMatrixResponse>(endpoint, {
        method: 'PUT',
        body: JSON.stringify({ role: activeRoleEntry.role, permissions: draftPerms }),
      });
      setMatrix(updated);
      const refreshed = updated.roles.find((r) => r.role === activeRoleEntry.role);
      if (refreshed) setDraftPerms(refreshed.permissions);
      setBanner(`Permissions saved for ${activeRoleEntry.label}. Changes apply immediately across active sessions.`);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Failed to save role permissions.');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
        Loading role permission matrix...
      </div>
    );
  }

  if (!matrix) {
    return (
      <div className="rounded-2xl border border-red-200 bg-red-50 p-5 text-sm text-red-700">
        {error || 'Unable to load role permissions.'}
      </div>
    );
  }

  // Group permissions by module group
  const groups = Array.from(new Set(matrix.allPermissions.map((p) => p.group)));

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
            <ShieldCheck className={`h-5 w-5 ${mode === 'super_admin' ? 'text-indigo-700' : 'text-emerald-700'}`} />
            {mode === 'super_admin'
              ? 'System-Level Role Permission Ceilings'
              : 'Organization Role Permission Matrix'}
          </h2>
          <p className="text-xs text-slate-500 mt-0.5 max-w-2xl">
            {mode === 'super_admin'
              ? 'Configure maximum permissions each role can hold across the SEVA MIS platform. NGO Admins can restrict permissions within these ceilings but cannot exceed them.'
              : 'Customize module access for each staff and field role inside your NGO. Permissions locked by the Super Admin ceiling cannot be escalated.'}
          </p>
        </div>
      </div>

      {banner && (
        <div className="flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs text-emerald-900">
          <span>{banner}</span>
          <button type="button" onClick={() => setBanner(null)}>
            <X className="h-4 w-4" />
          </button>
        </div>
      )}
      {error && (
        <div className="flex items-center justify-between rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-800">
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)}>
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Role List */}
        <div className="lg:col-span-4 rounded-2xl border border-slate-200 bg-white p-3 space-y-1.5 h-fit">
          <div className="px-2.5 py-1.5 text-[11px] font-semibold uppercase tracking-[0.1em] text-slate-500">
            Select Role ({matrix.roles.length})
          </div>
          {matrix.roles.map((r) => {
            const active = r.role === selectedRole;
            return (
              <button
                key={r.role}
                type="button"
                onClick={() => handleSelectRole(r)}
                className={`w-full text-left rounded-xl border px-3.5 py-2.5 transition ${
                  active
                    ? mode === 'super_admin'
                      ? 'border-indigo-600 bg-indigo-50/60'
                      : 'border-emerald-700 bg-emerald-50/60'
                    : 'border-transparent hover:bg-slate-50'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-slate-900">{r.label}</span>
                  <span className="text-[11px] font-semibold tabular-nums text-slate-500">
                    {r.permissions.length} perms
                  </span>
                </div>
                <div className="mt-0.5 text-[11px] text-slate-500 leading-snug">{r.description}</div>
              </button>
            );
          })}
        </div>

        {/* Permissions Editor */}
        {activeRoleEntry && (
          <div className="lg:col-span-8 rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-base font-bold text-slate-900">{activeRoleEntry.label}</h3>
                  <span className="font-mono text-[11px] text-slate-500">{activeRoleEntry.role}</span>
                </div>
                <p className="text-xs text-slate-500 mt-0.5">{activeRoleEntry.description}</p>
              </div>
              {!isLockedRole && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleSave()}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold text-white transition disabled:opacity-50 ${
                    mode === 'super_admin'
                      ? 'bg-indigo-700 hover:bg-indigo-800'
                      : 'bg-emerald-700 hover:bg-emerald-800'
                  }`}
                >
                  <Save className="h-3.5 w-3.5" />
                  {saving ? 'Saving...' : 'Save Permissions'}
                </button>
              )}
            </div>

            {isLockedRole && (
              <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-600">
                <Lock className="h-4 w-4 text-slate-500 shrink-0" />
                {mode === 'super_admin'
                  ? 'Super Admin always retains full system-level authority and cannot be locked out.'
                  : 'NGO Admin role boundaries are governed by the Super Admin ceiling.'}
              </div>
            )}

            <div className="space-y-5">
              {groups.map((grp) => {
                const grpPerms = matrix.allPermissions.filter((p) => p.group === grp);
                return (
                  <div key={grp} className="space-y-2.5">
                    <div className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500">
                      {grp}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {grpPerms.map((perm) => {
                        const checked = draftPerms.includes(perm.key);
                        const blockedByCeiling =
                          mode === 'ngo_admin' && !activeRoleEntry.ceiling.includes(perm.key);
                        const disabled = isLockedRole || blockedByCeiling;

                        return (
                          <button
                            key={perm.key}
                            type="button"
                            disabled={disabled}
                            onClick={() => togglePerm(perm.key)}
                            className={`flex items-start justify-between gap-3 rounded-xl border p-3 text-left transition ${
                              disabled
                                ? 'border-slate-100 bg-slate-50/70 opacity-60 cursor-not-allowed'
                                : checked
                                  ? mode === 'super_admin'
                                    ? 'border-indigo-300 bg-indigo-50/40'
                                    : 'border-emerald-300 bg-emerald-50/40'
                                  : 'border-slate-200 bg-white hover:border-slate-300'
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="text-xs font-semibold text-slate-900">{perm.label}</div>
                              <div className="text-[11px] font-mono text-slate-400 mt-0.5">{perm.key}</div>
                              {blockedByCeiling && (
                                <div className="text-[10px] text-amber-700 mt-0.5">
                                  Restricted by Super Admin ceiling
                                </div>
                              )}
                            </div>
                            <div
                              className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border mt-0.5 ${
                                checked
                                  ? mode === 'super_admin'
                                    ? 'border-indigo-700 bg-indigo-700 text-white'
                                    : 'border-emerald-700 bg-emerald-700 text-white'
                                  : 'border-slate-300 bg-white'
                              }`}
                            >
                              {checked && <Check className="h-3.5 w-3.5" />}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
