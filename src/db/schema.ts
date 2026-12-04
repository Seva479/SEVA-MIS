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
  type:
    | 'text'
    | 'textarea'
    | 'number'
    | 'decimal'
    | 'date'
    | 'time'
    | 'email'
    | 'mobile'
    | 'select'
    | 'multiselect'
    | 'checkbox'
    | 'radio'
    | 'yes_no'
    | 'rating'
    | 'percentage'
    | 'currency'
    | 'gps'
    | 'photo'
    | 'document'
    | 'signature'
    | 'calculated'
    | 'section_heading'
    | 'info_text';
  section?: string;
  description?: string;
  required?: boolean;
  options?: string[];
  defaultValue?: string;
  min?: number;
  max?: number;
  validationRule?: string;
  displayOrder?: number;
  dataCategory?: string;
  formula?: string;
  placeholder?: string;
  sourceColumnName?: string;
  aiLabel?: string;
  labelMode?: 'original' | 'ai' | 'manual';
  allowOther?: boolean;
  confidence?: 'high' | 'medium' | 'low';
  warnings?: string[];
  sourceSubColumns?: Array<{ optionLabel: string; columnName: string }>;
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
  email: text('email'),
  phone: text('phone'),
  contactPerson: text('contact_person'),
  address: text('address'),
  state: text('state'),
  district: text('district'),
  logoUrl: text('logo_url'),
  plan: text('plan').notNull().default('starter'),
  status: text('status').notNull().default('active'), // active | inactive | suspended | blocked
  subscriptionStatus: text('subscription_status').notNull().default('active'), // active | trial | expired | suspended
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
    username: text('username'),
    email: text('email').notNull().unique(),
    phone: text('phone'),
    phoneNormalized: text('phone_normalized'),
    passwordHash: text('password_hash').notNull(),
    role: text('role').notNull(), // SUPER_ADMIN | NGO_ADMIN | NGO_STAFF | PROJECT_MANAGER | FIELD_COORDINATOR | FIELD_USER | ME_OFFICER | DATA_ENTRY_OPERATOR | REPORT_VIEWER
    designation: text('designation'),
    department: text('department'),
    assignedDistrict: text('assigned_district'),
    assignedTaluka: text('assigned_taluka'),
    assignedVillages: jsonb('assigned_villages').$type<string[]>().notNull().default([]),
    status: text('status').notNull().default('active'), // active | inactive | suspended | invited
    mustChangePassword: boolean('must_change_password').notNull().default(false),
    failedLoginAttempts: integer('failed_login_attempts').notNull().default(0),
    lockedUntil: timestamp('locked_until', { withTimezone: true }),
    passwordChangedAt: timestamp('password_changed_at', { withTimezone: true }),
    passwordResetTokenHash: text('password_reset_token_hash'),
    passwordResetExpiresAt: timestamp('password_reset_expires_at', { withTimezone: true }),
    mfaEnabled: boolean('mfa_enabled').notNull().default(false),
    mfaSecret: text('mfa_secret'),
    lastLoginAt: timestamp('last_login_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_users_org_role').on(table.organizationId, table.role),
    index('idx_users_phone_norm').on(table.phoneNormalized),
    index('idx_users_username').on(table.username),
  ]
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
    sourceType: text('source_type').notNull().default('manual'), // manual | excel_template | universal_excel
    sourceImportJobId: uuid('source_import_job_id'),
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
    status: text('status').notNull().default('submitted'), // submitted | verified | flagged | rejected | needs_correction
    reviewNotes: text('review_notes'),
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

/* ==========================================================================
 * IMPACT ASSESSMENT, MEL & AUTOMATED REPORTING TABLES (ADDITIVE)
 * ========================================================================== */

export const MEL_THEMES = [
  'Agriculture and Sustainable Farming',
  'Livelihood Development',
  'Women Empowerment',
  'Education',
  'Health and Nutrition',
  'Natural Resource Management',
  'Water Conservation',
  'Forest and Biodiversity Conservation',
  'Tribal Development',
  'Financial Inclusion',
  'Entrepreneurship Development',
  'Climate Resilience',
  'Community Institution Development',
  'Rights and Entitlements',
] as const;

export const ASSESSMENT_TYPES = [
  'Baseline Assessment',
  'Midline Assessment',
  'Endline Assessment',
  'Annual Impact Assessment',
  'Outcome Assessment',
  'Social Impact Assessment',
  'Thematic Assessment',
  'External Evaluation',
] as const;

export const OECD_CRITERIA = [
  'Relevance',
  'Coherence',
  'Effectiveness',
  'Efficiency',
  'Impact',
  'Sustainability',
] as const;

export const EVIDENCE_TYPES = [
  'beneficiary_photo',
  'before_after_photo',
  'survey_record',
  'attendance_sheet',
  'training_report',
  'meeting_record',
  'case_study',
  'success_story',
  'govt_document',
  'video',
  'supporting_doc',
] as const;

export const impactDonors = pgTable(
  'impact_donors',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    donorType: text('donor_type').notNull().default('CSR Partner'), // CSR Partner | Foundation | Government | Bilateral | Individual
    contactPerson: text('contact_person'),
    contactEmail: text('contact_email'),
    logoUrl: text('logo_url'),
    grantAmountInr: doublePrecision('grant_amount_inr').notNull().default(0),
    utilizedAmountInr: doublePrecision('utilized_amount_inr').notNull().default(0),
    focusThemes: jsonb('focus_themes').$type<string[]>().notNull().default([]),
    status: text('status').notNull().default('active'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('idx_impact_donors_org').on(table.organizationId)]
);

export const impactAssessments = pgTable(
  'impact_assessments',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    donorId: uuid('donor_id').references(() => impactDonors.id, { onDelete: 'set null' }),
    title: text('title').notNull(),
    donorName: text('donor_name'),
    projectLocation: text('project_location'),
    district: text('district'),
    blockTaluka: text('block_taluka'),
    village: text('village'),
    assessmentType: text('assessment_type').notNull().default('Baseline Assessment'),
    financialYear: text('financial_year').notNull().default('FY 2025-26'),
    assessmentPeriod: text('assessment_period'),
    startDate: date('start_date').notNull(),
    endDate: date('end_date'),
    objectives: text('objectives'),
    targetBeneficiaries: integer('target_beneficiaries').notNull().default(0),
    actualBeneficiaries: integer('actual_beneficiaries').notNull().default(0),
    status: text('status').notNull().default('in_progress'), // planned | in_progress | completed | verified | archived
    assessmentTeam: text('assessment_team'),
    remarks: text('remarks'),
    isTestData: boolean('is_test_data').notNull().default(false),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_impact_assessments_org_proj').on(table.organizationId, table.projectId),
    index('idx_impact_assessments_org_type').on(table.organizationId, table.assessmentType),
  ]
);

export const impactIndicators = pgTable(
  'impact_indicators',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    projectId: uuid('project_id').references(() => projects.id, { onDelete: 'set null' }),
    indicatorCode: text('indicator_code').notNull(),
    name: text('name').notNull(),
    sector: text('sector').notNull().default('Rural Development'),
    theme: text('theme').notNull().default('Livelihood Development'),
    resultLevel: text('result_level').notNull().default('outcome'), // output | outcome | impact
    definition: text('definition'),
    unit: text('unit').notNull().default('Count'), // INR | Acres | Count | % | Households | Days | Litres
    isPercentageUnit: boolean('is_percentage_unit').notNull().default(false),
    direction: text('direction').notNull().default('higher_is_better'), // higher_is_better | lower_is_better
    baselineValue: doublePrecision('baseline_value'),
    targetValue: doublePrecision('target_value'),
    currentAchievement: doublePrecision('current_achievement'),
    dataSource: text('data_source'),
    collectionMethod: text('collection_method'),
    frequency: text('frequency').notNull().default('Quarterly'),
    disaggGender: boolean('disagg_gender').notNull().default(true),
    disaggSocialCategory: boolean('disagg_social_category').notNull().default(false),
    disaggAgeGroup: boolean('disagg_age_group').notNull().default(false),
    disaggGeographic: boolean('disagg_geographic').notNull().default(true),
    verificationMethod: text('verification_method'),
    mappedFormId: uuid('mapped_form_id').references(() => forms.id, { onDelete: 'set null' }),
    mappedFieldKey: text('mapped_field_key'),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('uq_impact_indicators_org_code').on(table.organizationId, table.indicatorCode),
    index('idx_impact_indicators_org_proj').on(table.organizationId, table.projectId),
    index('idx_impact_indicators_org_theme').on(table.organizationId, table.theme),
  ]
);

export const impactIndicatorObservations = pgTable(
  'impact_indicator_observations',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    indicatorId: uuid('indicator_id')
      .notNull()
      .references(() => impactIndicators.id, { onDelete: 'cascade' }),
    assessmentId: uuid('assessment_id').references(() => impactAssessments.id, { onDelete: 'set null' }),
    projectId: uuid('project_id').references(() => projects.id, { onDelete: 'set null' }),
    phase: text('phase').notNull().default('baseline'), // baseline | midline | endline | monitoring
    observationDate: date('observation_date').notNull(),
    value: doublePrecision('value').notNull(),
    district: text('district'),
    blockTaluka: text('block_taluka'),
    village: text('village'),
    sampleSize: integer('sample_size').notNull().default(0),
    genderBreakdownJson: jsonb('gender_breakdown_json').$type<Record<string, number>>().notNull().default({}),
    ageBreakdownJson: jsonb('age_breakdown_json').$type<Record<string, number>>().notNull().default({}),
    socialCategoryJson: jsonb('social_category_json').$type<Record<string, number>>().notNull().default({}),
    verified: boolean('verified').notNull().default(false),
    verifiedBy: uuid('verified_by').references(() => users.id, { onDelete: 'set null' }),
    sourceNotes: text('source_notes'),
    isTestData: boolean('is_test_data').notNull().default(false),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_impact_obs_org_ind').on(table.organizationId, table.indicatorId, table.phase),
    index('idx_impact_obs_org_proj').on(table.organizationId, table.projectId),
  ]
);

export const impactBeneficiaries = pgTable(
  'impact_beneficiaries',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    projectId: uuid('project_id').references(() => projects.id, { onDelete: 'set null' }),
    beneficiaryCode: text('beneficiary_code').notNull(),
    fullName: text('full_name').notNull(),
    gender: text('gender').notNull().default('Female'), // Female | Male | Other
    ageGroup: text('age_group').notNull().default('26-45'), // 0-17 | 18-25 | 26-45 | 46-60 | 60+
    socialCategory: text('social_category').notNull().default('General'), // ST | SC | OBC | General | Minority | NT/DNT
    district: text('district'),
    blockTaluka: text('block_taluka'),
    village: text('village'),
    householdSize: integer('household_size').notNull().default(4),
    baselineIncomeInr: doublePrecision('baseline_income_inr'),
    currentIncomeInr: doublePrecision('current_income_inr'),
    baselineSummary: text('baseline_summary'),
    currentSummary: text('current_summary'),
    skillsAcquired: text('skills_acquired'),
    communityFeedback: text('community_feedback'),
    consentGiven: boolean('consent_given').notNull().default(false),
    consentDate: date('consent_date'),
    verified: boolean('verified').notNull().default(false),
    isTestData: boolean('is_test_data').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('uq_impact_beneficiaries_org_code').on(table.organizationId, table.beneficiaryCode),
    index('idx_impact_beneficiaries_org_proj').on(table.organizationId, table.projectId),
    index('idx_impact_beneficiaries_org_village').on(table.organizationId, table.village),
  ]
);

export const impactOecdEvaluations = pgTable(
  'impact_oecd_evaluations',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    assessmentId: uuid('assessment_id').references(() => impactAssessments.id, { onDelete: 'cascade' }),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    criterion: text('criterion').notNull(), // Relevance | Coherence | Effectiveness | Efficiency | Impact | Sustainability
    evaluationQuestions: text('evaluation_questions'),
    indicatorsText: text('indicators_text'),
    evidenceSources: text('evidence_sources'),
    findings: text('findings'),
    ratingScore: doublePrecision('rating_score').notNull().default(3),
    ratingScaleMax: integer('rating_scale_max').notNull().default(5),
    strengths: text('strengths'),
    challenges: text('challenges'),
    recommendations: text('recommendations'),
    evaluatedBy: uuid('evaluated_by').references(() => users.id, { onDelete: 'set null' }),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('idx_impact_oecd_org_proj').on(table.organizationId, table.projectId, table.criterion)]
);

export const impactEvidence = pgTable(
  'impact_evidence',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    projectId: uuid('project_id').references(() => projects.id, { onDelete: 'set null' }),
    assessmentId: uuid('assessment_id').references(() => impactAssessments.id, { onDelete: 'set null' }),
    indicatorId: uuid('indicator_id').references(() => impactIndicators.id, { onDelete: 'set null' }),
    beneficiaryId: uuid('beneficiary_id').references(() => impactBeneficiaries.id, { onDelete: 'set null' }),
    evidenceType: text('evidence_type').notNull().default('supporting_doc'),
    title: text('title').notNull(),
    description: text('description'),
    village: text('village'),
    district: text('district'),
    fileUrl: text('file_url'),
    fileName: text('file_name'),
    fileMime: text('file_mime'),
    gpsLat: doublePrecision('gps_lat'),
    gpsLng: doublePrecision('gps_lng'),
    consentVerified: boolean('consent_verified').notNull().default(false),
    privacyLevel: text('privacy_level').notNull().default('internal'), // public | donor_shareable | internal | confidential
    verificationStatus: text('verification_status').notNull().default('pending'), // pending | verified | flagged
    uploadedBy: uuid('uploaded_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('idx_impact_evidence_org_proj').on(table.organizationId, table.projectId)]
);

export const impactReportRuns = pgTable(
  'impact_report_runs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    projectId: uuid('project_id').references(() => projects.id, { onDelete: 'set null' }),
    donorId: uuid('donor_id').references(() => impactDonors.id, { onDelete: 'set null' }),
    reportType: text('report_type').notNull(), // project | csr_donor | org_annual | village | beneficiary | thematic
    title: text('title').notNull(),
    reportingPeriod: text('reporting_period').notNull().default('FY 2025-26'),
    scopeParamsJson: jsonb('scope_params_json').$type<Record<string, unknown>>().notNull().default({}),
    customizationJson: jsonb('customization_json').$type<Record<string, unknown>>().notNull().default({}),
    computedDataJson: jsonb('computed_data_json').$type<Record<string, unknown>>().notNull().default({}),
    aiNarrativeJson: jsonb('ai_narrative_json').$type<Record<string, unknown> | null>(),
    approvalStatus: text('approval_status').notNull().default('draft'), // draft | in_review | approved | published
    reviewNotes: text('review_notes'),
    approvedBy: uuid('approved_by').references(() => users.id, { onDelete: 'set null' }),
    approvedAt: timestamp('approved_at', { withTimezone: true }),
    driveFileId: text('drive_file_id'),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('idx_impact_reports_org_type').on(table.organizationId, table.reportType, table.createdAt)]
);

export const impactAiJobs = pgTable(
  'impact_ai_jobs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    reportRunId: uuid('report_run_id').references(() => impactReportRuns.id, { onDelete: 'cascade' }),
    modelName: text('model_name').notNull(),
    promptSummary: text('prompt_summary').notNull(),
    status: text('status').notNull().default('completed'), // running | completed | failed
    responseJson: jsonb('response_json').$type<Record<string, unknown> | null>(),
    errorMessage: text('error_message'),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('idx_impact_ai_jobs_org').on(table.organizationId, table.createdAt)]
);

/* ==========================================================================
 * ADVANCED AUTH, RBAC, FORM ASSIGNMENTS & EXCEL FORM IMPORT TABLES (ADDITIVE)
 * ========================================================================== */

export const userSessions = pgTable(
  'user_sessions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    organizationId: uuid('organization_id').references(() => organizations.id, { onDelete: 'cascade' }),
    tokenHash: text('token_hash').notNull().unique(),
    authMethod: text('auth_method').notNull().default('password_email'), // password_email | password_mobile | google
    ip: text('ip'),
    userAgent: text('user_agent'),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('idx_user_sessions_user').on(table.userId, table.expiresAt)]
);

export const loginAuditLogs = pgTable(
  'login_audit_logs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id').references(() => organizations.id, { onDelete: 'set null' }),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
    identifier: text('identifier').notNull(),
    authMethod: text('auth_method').notNull().default('password_email'), // password_email | password_mobile | google
    success: boolean('success').notNull(),
    failureReason: text('failure_reason'),
    ip: text('ip'),
    userAgent: text('user_agent'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_login_audit_org_created').on(table.organizationId, table.createdAt),
    index('idx_login_audit_user_created').on(table.userId, table.createdAt),
  ]
);

export const rolePermissions = pgTable(
  'role_permissions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id').references(() => organizations.id, { onDelete: 'cascade' }), // NULL = system-wide default ceiling managed by Super Admin
    role: text('role').notNull(),
    permissionsJson: jsonb('permissions_json').$type<string[]>().notNull().default([]),
    updatedBy: uuid('updated_by').references(() => users.id, { onDelete: 'set null' }),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('idx_role_permissions_org_role').on(table.organizationId, table.role)]
);

export const formAssignments = pgTable(
  'form_assignments',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    formId: uuid('form_id')
      .notNull()
      .references(() => forms.id, { onDelete: 'cascade' }),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    assignedUserId: uuid('assigned_user_id').references(() => users.id, { onDelete: 'cascade' }),
    targetRole: text('target_role'), // optional role scope e.g. FIELD_USER | FIELD_COORDINATOR | DATA_ENTRY_OPERATOR
    district: text('district'),
    taluka: text('taluka'),
    village: text('village'),
    submissionDeadline: timestamp('submission_deadline', { withTimezone: true }),
    availableFrom: timestamp('available_from', { withTimezone: true }),
    availableUntil: timestamp('available_until', { withTimezone: true }),
    maxSubmissions: integer('max_submissions'),
    isActive: boolean('is_active').notNull().default(true),
    assignedBy: uuid('assigned_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_form_assignments_org_form').on(table.organizationId, table.formId),
    index('idx_form_assignments_user').on(table.assignedUserId, table.isActive),
  ]
);

export const formImportJobs = pgTable(
  'form_import_jobs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    projectId: uuid('project_id').references(() => projects.id, { onDelete: 'set null' }),
    formId: uuid('form_id').references(() => forms.id, { onDelete: 'set null' }),
    fileName: text('file_name').notNull(),
    importMode: text('import_mode').notNull().default('template'), // template | universal
    fileFormat: text('file_format').notNull().default('xlsx'), // xlsx | xls | csv
    selectedSheetName: text('selected_sheet_name'),
    workbookMetaJson: jsonb('workbook_meta_json').$type<Record<string, unknown> | null>(),
    columnMappingJson: jsonb('column_mapping_json').$type<Array<Record<string, unknown>> | null>(),
    aiAnalysisJson: jsonb('ai_analysis_json').$type<Record<string, unknown> | null>(),
    importedResponseCount: integer('imported_response_count').notNull().default(0),
    tempFileDeletedAt: timestamp('temp_file_deleted_at', { withTimezone: true }),
    totalRows: integer('total_rows').notNull().default(0),
    validRows: integer('valid_rows').notNull().default(0),
    errorCount: integer('error_count').notNull().default(0),
    status: text('status').notNull().default('validated'), // validated | inspected | analyzed | failed | saved_draft | published
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('idx_form_import_jobs_org').on(table.organizationId, table.createdAt)]
);

export const formImportErrors = pgTable(
  'form_import_errors',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    jobId: uuid('job_id')
      .notNull()
      .references(() => formImportJobs.id, { onDelete: 'cascade' }),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    worksheetName: text('worksheet_name'),
    severity: text('severity').notNull().default('error'), // error | warning | suggestion
    rowNumber: integer('row_number').notNull(),
    columnName: text('column_name').notNull(),
    errorDescription: text('error_description').notNull(),
    suggestedCorrection: text('suggested_correction').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('idx_form_import_errors_job').on(table.jobId)]
);


