import { relations } from 'drizzle-orm';
import {
  bigint,
  boolean,
  date,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

export interface FormFieldDef {
  key: string;
  label: string;
  type: 'text' | 'number' | 'select' | 'date' | 'gps' | 'photo' | 'signature' | 'checkbox' | 'textarea';
  required?: boolean;
  options?: string[];
  min?: number;
  max?: number;
  placeholder?: string;
  showIf?: {
    field: string;
    equals: string;
  };
}

export interface FormSchemaJson {
  fields: FormFieldDef[];
}

export interface DriveSyncPreferences {
  forms: boolean;
  submissions: boolean;
  reports: boolean;
  attachments: boolean;
  nightly_backup: boolean;
}

export const organizations = pgTable('organizations', {
  id: uuid('id').defaultRandom().primaryKey(),
  name: text('name').notNull(),
  regNo: text('reg_no').notNull().unique(),
  type: text('type').notNull(),
  address: text('address'),
  logoUrl: text('logo_url'),
  plan: text('plan').notNull().default('starter'),
  status: text('status').notNull().default('active'),
  driveBackupEnabled: boolean('drive_backup_enabled').notNull().default(true),
  storageQuotaMb: integer('storage_quota_mb').notNull().default(5120),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const systemSettings = pgTable('system_settings', {
  key: text('key').primaryKey(),
  valueJson: jsonb('value_json').$type<Record<string, unknown>>().notNull(),
  updatedBy: uuid('updated_by'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const users = pgTable(
  'users',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    firebaseUid: text('firebase_uid').unique(),
    organizationId: uuid('organization_id').references(() => organizations.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    email: text('email').notNull().unique(),
    phone: text('phone'),
    passwordHash: text('password_hash').notNull(),
    role: text('role').notNull(), // SUPER_ADMIN | NGO_ADMIN | FIELD_USER
    status: text('status').notNull().default('active'), // active | inactive | suspended | invited
    mfaEnabled: boolean('mfa_enabled').notNull().default(false),
    mfaSecret: text('mfa_secret'),
    lastLoginAt: timestamp('last_login_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('idx_users_org_role').on(table.organizationId, table.role)]
);

export const projects = pgTable(
  'projects',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    description: text('description'),
    region: text('region'),
    startDate: date('start_date').notNull(),
    endDate: date('end_date'),
    status: text('status').notNull().default('active'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('idx_projects_org').on(table.organizationId, table.status)]
);

export const projectMembers = pgTable(
  'project_members',
  {
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    roleInProject: text('role_in_project').notNull().default('collector'),
    assignedAt: timestamp('assigned_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.projectId, table.userId] }),
    index('idx_project_members_user').on(table.userId, table.organizationId),
  ]
);

export const forms = pgTable(
  'forms',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    description: text('description'),
    schemaJson: jsonb('schema_json').$type<FormSchemaJson>().notNull(),
    version: integer('version').notNull().default(1),
    status: text('status').notNull().default('published'),
    driveFileId: text('drive_file_id'),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('idx_forms_org_project').on(table.organizationId, table.projectId)]
);

export const submissions = pgTable(
  'submissions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    formId: uuid('form_id')
      .notNull()
      .references(() => forms.id, { onDelete: 'cascade' }),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    payloadJson: jsonb('payload_json').$type<Record<string, unknown>>().notNull(),
    gpsLat: doublePrecision('gps_lat'),
    gpsLng: doublePrecision('gps_lng'),
    status: text('status').notNull().default('submitted'), // submitted | verified | flagged | rejected
    clientUuid: uuid('client_uuid').notNull(),
    syncedAt: timestamp('synced_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('uq_submissions_org_client_uuid').on(table.organizationId, table.clientUuid),
    index('idx_submissions_org_proj_created').on(table.organizationId, table.projectId, table.createdAt),
    index('idx_submissions_created_by').on(table.createdBy, table.createdAt),
  ]
);

export const submissionFiles = pgTable(
  'submission_files',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    submissionId: uuid('submission_id')
      .notNull()
      .references(() => submissions.id, { onDelete: 'cascade' }),
    fileName: text('file_name').notNull(),
    fileUrl: text('file_url').notNull(),
    fileType: text('file_type').notNull(),
    sizeBytes: bigint('size_bytes', { mode: 'number' }).notNull(),
    driveFileId: text('drive_file_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('idx_submission_files_sub').on(table.submissionId)]
);

export const reports = pgTable(
  'reports',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    projectId: uuid('project_id').references(() => projects.id, { onDelete: 'set null' }),
    name: text('name').notNull(),
    type: text('type').notNull(), // pdf | xlsx | summary
    paramsJson: jsonb('params_json').$type<Record<string, unknown>>().notNull().default({}),
    fileUrl: text('file_url'),
    scheduledCron: text('scheduled_cron'),
    driveFileId: text('drive_file_id'),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('idx_reports_org_proj').on(table.organizationId, table.projectId, table.createdAt)]
);

export const auditLogs = pgTable(
  'audit_logs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id').references(() => organizations.id, { onDelete: 'set null' }),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
    action: text('action').notNull(),
    entity: text('entity').notNull(),
    entityId: text('entity_id'),
    ip: text('ip'),
    metaJson: jsonb('meta_json').$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('idx_audit_logs_org_created').on(table.organizationId, table.createdAt)]
);

export const driveConnections = pgTable('drive_connections', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .notNull()
    .unique()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'restrict' }),
  googleAccountEmail: text('google_account_email').notNull(),
  accessTokenEncrypted: text('access_token_encrypted').notNull(),
  refreshTokenEncrypted: text('refresh_token_encrypted'),
  tokenExpiresAt: timestamp('token_expires_at', { withTimezone: true }).notNull(),
  scopes: jsonb('scopes').$type<string[]>().notNull().default(['https://www.googleapis.com/auth/drive.file']),
  rootFolderId: text('root_folder_id'),
  rootFolderName: text('root_folder_name'),
  status: text('status').notNull().default('connected'), // connected | revoked | error
  syncPreferences: jsonb('sync_preferences')
    .$type<DriveSyncPreferences>()
    .notNull()
    .default({
      forms: true,
      submissions: true,
      reports: true,
      attachments: true,
      nightly_backup: true,
    }),
  storageWarning80pct: boolean('storage_warning_80pct').notNull().default(false),
  lastSyncAt: timestamp('last_sync_at', { withTimezone: true }),
  lastError: text('last_error'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const driveFolders = pgTable(
  'drive_folders',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    projectId: uuid('project_id').references(() => projects.id, { onDelete: 'cascade' }),
    folderName: text('folder_name').notNull(),
    folderType: text('folder_type').notNull(), // root | project | submissions | reports | forms | attachments | backups
    parentDriveFolderId: text('parent_drive_folder_id'),
    driveFolderId: text('drive_folder_id').notNull().unique(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('idx_drive_folders_org_type').on(table.organizationId, table.folderType, table.projectId)]
);

export const driveSyncQueue = pgTable(
  'drive_sync_queue',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    projectId: uuid('project_id').references(() => projects.id, { onDelete: 'set null' }),
    entityType: text('entity_type').notNull(), // submission | report | form | attachment | backup
    entityId: uuid('entity_id').notNull(),
    fileName: text('file_name').notNull(),
    fileMime: text('file_mime').notNull(),
    localPath: text('local_path'),
    targetFolderId: text('target_folder_id').notNull(),
    status: text('status').notNull().default('pending'), // pending | uploading | uploaded | failed
    attempts: integer('attempts').notNull().default(0),
    maxAttempts: integer('max_attempts').notNull().default(5),
    nextRetryAt: timestamp('next_retry_at', { withTimezone: true }),
    errorMessage: text('error_message'),
    driveFileId: text('drive_file_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('idx_drive_queue_org_status').on(table.organizationId, table.status, table.createdAt)]
);

// Relations
export const organizationsRelations = relations(organizations, ({ many, one }) => ({
  users: many(users),
  projects: many(projects),
  forms: many(forms),
  submissions: many(submissions),
  reports: many(reports),
  driveConnection: one(driveConnections, {
    fields: [organizations.id],
    references: [driveConnections.organizationId],
  }),
}));

export const projectsRelations = relations(projects, ({ one, many }) => ({
  organization: one(organizations, {
    fields: [projects.organizationId],
    references: [organizations.id],
  }),
  forms: many(forms),
  submissions: many(submissions),
  members: many(projectMembers),
}));
