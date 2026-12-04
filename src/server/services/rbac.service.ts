import { and, eq, isNull } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import { rolePermissions } from '../../db/schema.ts';

export type AppRole =
  | 'SUPER_ADMIN'
  | 'NGO_ADMIN'
  | 'NGO_STAFF'
  | 'PROJECT_MANAGER'
  | 'FIELD_COORDINATOR'
  | 'FIELD_USER'
  | 'ME_OFFICER'
  | 'DATA_ENTRY_OPERATOR'
  | 'DATA_ENUMERATOR'
  | 'REPORT_VIEWER'
  | 'REPORT_REVIEWER'
  | 'DONOR_VIEWER';

export const CANONICAL_ROLES: Array<{
  role: AppRole;
  label: string;
  description: string;
  isSystemOnly?: boolean;
}> = [
  {
    role: 'SUPER_ADMIN',
    label: 'Super Admin',
    description: 'Full platform control, NGO account onboarding, credentials & global audit logs',
    isSystemOnly: true,
  },
  {
    role: 'NGO_ADMIN',
    label: 'NGO Admin',
    description: 'Manage own NGO profile, staff & field accounts, projects, forms, reports & permissions',
  },
  {
    role: 'PROJECT_MANAGER',
    label: 'Project Manager',
    description: 'Monitor assigned projects, manage activities, forms & project-level impact reports',
  },
  {
    role: 'NGO_STAFF',
    label: 'NGO Staff',
    description: 'Access assigned operational modules, enter/update authorized data & view reports',
  },
  {
    role: 'FIELD_COORDINATOR',
    label: 'Field Coordinator',
    description: 'Supervise field staff, monitor survey completion & verify field-level submissions',
  },
  {
    role: 'FIELD_USER',
    label: 'Field Staff',
    description: 'Access assigned projects/villages, fill offline forms, upload media & track own submissions',
  },
  {
    role: 'ME_OFFICER',
    label: 'Monitoring & Evaluation Officer',
    description: 'Manage indicators, verify data quality, run OECD/B-M-E analysis & generate impact reports',
  },
  {
    role: 'DATA_ENTRY_OPERATOR',
    label: 'Data Entry Operator',
    description: 'Enter data through authorized forms, bulk import sheets & edit permitted records',
  },
  {
    role: 'REPORT_VIEWER',
    label: 'Report Viewer',
    description: 'Read-only access to view and download authorized project & donor reports',
  },
];

export const ORG_ASSIGNABLE_ROLES: AppRole[] = [
  'NGO_ADMIN',
  'NGO_STAFF',
  'PROJECT_MANAGER',
  'FIELD_COORDINATOR',
  'FIELD_USER',
  'ME_OFFICER',
  'DATA_ENTRY_OPERATOR',
  'REPORT_VIEWER',
  // Legacy aliases retained for backwards compatibility
  'DATA_ENUMERATOR',
  'REPORT_REVIEWER',
  'DONOR_VIEWER',
];

export type SystemPermission =
  | 'manage_ngos'
  | 'view_system_audit'
  | 'manage_org_profile'
  | 'manage_staff'
  | 'manage_permissions'
  | 'manage_projects'
  | 'view_projects'
  | 'create_forms'
  | 'assign_forms'
  | 'fill_forms'
  | 'verify_submissions'
  | 'view_all_submissions'
  | 'import_data'
  | 'manage_impact_mel'
  | 'view_reports'
  | 'generate_reports'
  | 'manage_drive'
  | 'view_org_audit';

export const ALL_PERMISSIONS: Array<{
  key: SystemPermission;
  label: string;
  category: 'Platform' | 'Organization' | 'Projects & Forms' | 'Data & MEL' | 'Reports';
}> = [
  { key: 'manage_ngos', label: 'Create & Manage NGO Accounts', category: 'Platform' },
  { key: 'view_system_audit', label: 'View System-Wide Audit & Login Logs', category: 'Platform' },
  { key: 'manage_org_profile', label: 'Manage NGO Profile & Settings', category: 'Organization' },
  { key: 'manage_staff', label: 'Create & Manage Staff / Field Accounts', category: 'Organization' },
  { key: 'manage_permissions', label: 'Configure Role Permission Matrix', category: 'Organization' },
  { key: 'view_org_audit', label: 'View Organization Audit & Login History', category: 'Organization' },
  { key: 'manage_drive', label: 'Manage Google Drive Backup Sync', category: 'Organization' },
  { key: 'manage_projects', label: 'Create & Edit Projects', category: 'Projects & Forms' },
  { key: 'view_projects', label: 'View Assigned Projects', category: 'Projects & Forms' },
  { key: 'create_forms', label: 'Build & Import Dynamic Forms (Manual & Excel)', category: 'Projects & Forms' },
  { key: 'assign_forms', label: 'Assign Forms to Projects, Villages & Staff', category: 'Projects & Forms' },
  { key: 'fill_forms', label: 'Fill Forms & Submit Field Data (Offline PWA)', category: 'Projects & Forms' },
  { key: 'verify_submissions', label: 'Verify, Flag & Request Corrections on Submissions', category: 'Data & MEL' },
  { key: 'view_all_submissions', label: 'View & Export Organization Field Submissions', category: 'Data & MEL' },
  { key: 'import_data', label: 'Bulk Import Excel/CSV Field Data', category: 'Data & MEL' },
  { key: 'manage_impact_mel', label: 'Manage Indicators, B/M/E, OECD & MEL Engine', category: 'Data & MEL' },
  { key: 'view_reports', label: 'View & Download Authorized Reports', category: 'Reports' },
  { key: 'generate_reports', label: 'Generate & Approve Impact / Donor Reports', category: 'Reports' },
];

export const DEFAULT_ROLE_PERMISSIONS: Record<AppRole, SystemPermission[]> = {
  SUPER_ADMIN: ALL_PERMISSIONS.map((p) => p.key),
  NGO_ADMIN: [
    'manage_org_profile',
    'manage_staff',
    'manage_permissions',
    'view_org_audit',
    'manage_drive',
    'manage_projects',
    'view_projects',
    'create_forms',
    'assign_forms',
    'fill_forms',
    'verify_submissions',
    'view_all_submissions',
    'import_data',
    'manage_impact_mel',
    'view_reports',
    'generate_reports',
  ],
  PROJECT_MANAGER: [
    'view_projects',
    'manage_projects',
    'create_forms',
    'assign_forms',
    'verify_submissions',
    'view_all_submissions',
    'import_data',
    'manage_impact_mel',
    'view_reports',
    'generate_reports',
  ],
  NGO_STAFF: [
    'view_projects',
    'fill_forms',
    'view_all_submissions',
    'import_data',
    'view_reports',
  ],
  FIELD_COORDINATOR: [
    'view_projects',
    'assign_forms',
    'fill_forms',
    'verify_submissions',
    'view_all_submissions',
    'view_reports',
    'generate_reports',
  ],
  FIELD_USER: ['view_projects', 'fill_forms'],
  ME_OFFICER: [
    'view_projects',
    'create_forms',
    'verify_submissions',
    'view_all_submissions',
    'manage_impact_mel',
    'view_reports',
    'generate_reports',
  ],
  DATA_ENTRY_OPERATOR: ['view_projects', 'fill_forms', 'import_data', 'view_all_submissions'],
  DATA_ENUMERATOR: ['view_projects', 'fill_forms'],
  REPORT_VIEWER: ['view_projects', 'view_reports'],
  REPORT_REVIEWER: ['view_projects', 'verify_submissions', 'view_reports', 'generate_reports'],
  DONOR_VIEWER: ['view_projects', 'view_reports'],
};

/**
 * Resolves the effective permissions for a role in an organization:
 * 1. Start with Super Admin's system-level role ceiling (DB override where organizationId IS NULL, else DEFAULT_ROLE_PERMISSIONS).
 * 2. If organizationId is provided and an org-level override exists, intersect it with the Super Admin ceiling so an NGO Admin can never escalate beyond Super Admin limits.
 */
export async function getEffectivePermissionsForRole(
  role: AppRole,
  organizationId: string | null
): Promise<SystemPermission[]> {
  if (role === 'SUPER_ADMIN') {
    return [...DEFAULT_ROLE_PERMISSIONS.SUPER_ADMIN];
  }

  const [systemRows, orgRows] = await Promise.all([
    db
      .select()
      .from(rolePermissions)
      .where(and(isNull(rolePermissions.organizationId), eq(rolePermissions.role, role)))
      .limit(1),
    organizationId
      ? db
          .select()
          .from(rolePermissions)
          .where(and(eq(rolePermissions.organizationId, organizationId), eq(rolePermissions.role, role)))
          .limit(1)
      : Promise.resolve([]),
  ]);

  const ceiling = (
    systemRows[0]?.permissionsJson && Array.isArray(systemRows[0].permissionsJson)
      ? systemRows[0].permissionsJson
      : DEFAULT_ROLE_PERMISSIONS[role] || []
  ) as SystemPermission[];

  if (orgRows[0]?.permissionsJson && Array.isArray(orgRows[0].permissionsJson)) {
    const ceilingSet = new Set<string>(ceiling);
    return (orgRows[0].permissionsJson as SystemPermission[]).filter((p) => ceilingSet.has(p));
  }

  return ceiling;
}

/**
 * Builds the full permission matrix for Super Admin (organizationId = null) or NGO Admin (scoped to orgId).
 */
export async function getPermissionMatrix(organizationId: string | null) {
  const systemRows = await db
    .select()
    .from(rolePermissions)
    .where(isNull(rolePermissions.organizationId));
  const systemMap = new Map<string, string[]>(
    systemRows.map((r) => [r.role, Array.isArray(r.permissionsJson) ? r.permissionsJson : []])
  );

  let orgMap = new Map<string, string[]>();
  if (organizationId) {
    const orgRows = await db
      .select()
      .from(rolePermissions)
      .where(eq(rolePermissions.organizationId, organizationId));
    orgMap = new Map(orgRows.map((r) => [r.role, Array.isArray(r.permissionsJson) ? r.permissionsJson : []]));
  }

  const roles = CANONICAL_ROLES.filter((r) => (organizationId ? !r.isSystemOnly : true)).map((r) => {
    const ceiling = (systemMap.get(r.role) || DEFAULT_ROLE_PERMISSIONS[r.role] || []) as SystemPermission[];
    const ceilingSet = new Set<string>(ceiling);
    const active =
      organizationId && orgMap.has(r.role)
        ? (orgMap.get(r.role) || []).filter((p) => ceilingSet.has(p))
        : ceiling;

    return {
      role: r.role,
      label: r.label,
      description: r.description,
      isSystemOnly: Boolean(r.isSystemOnly),
      ceiling,
      permissions: active,
    };
  });

  return {
    allPermissions: ALL_PERMISSIONS,
    roles,
  };
}

/**
 * Normalizes a mobile phone number to E.164 international format (defaults to +91 for 10-digit Indian numbers).
 */
export function normalizePhoneNumber(raw: string | null | undefined, defaultCountryCode = '+91'): string | null {
  if (!raw) return null;
  const trimmed = String(raw).trim();
  if (!trimmed) return null;

  // Strip spaces, dashes, parentheses
  const cleaned = trimmed.replace(/[\s\-().]/g, '');

  if (cleaned.startsWith('+')) {
    const digits = cleaned.slice(1).replace(/\D/g, '');
    if (digits.length < 8 || digits.length > 15) return null;
    return `+${digits}`;
  }

  const digits = cleaned.replace(/\D/g, '');
  if (digits.length === 10) {
    return `${defaultCountryCode}${digits}`;
  }
  if (digits.length === 11 && digits.startsWith('0')) {
    return `${defaultCountryCode}${digits.slice(1)}`;
  }
  if (digits.length >= 11 && digits.length <= 15) {
    return `+${digits}`;
  }
  return null;
}

/**
 * Validates password complexity for account creation & password changes.
 */
export function validatePasswordStrength(password: string): string | null {
  if (!password || password.length < 8) {
    return 'Password must be at least 8 characters long.';
  }
  if (password.length > 128) {
    return 'Password must not exceed 128 characters.';
  }
  const hasLetter = /[A-Za-z]/.test(password);
  const hasNumber = /\d/.test(password);
  if (!hasLetter || !hasNumber) {
    return 'Password must include at least one letter and one number.';
  }
  return null;
}

export function isFieldRole(role: string | undefined): boolean {
  return role === 'FIELD_USER' || role === 'DATA_ENUMERATOR';
}
