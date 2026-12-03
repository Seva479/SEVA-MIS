-- Reference PostgreSQL DDL + Row-Level Security (RLS) for standalone Docker Compose deployments.
-- Note: In AI Studio Cloud SQL, Drizzle ORM (src/db/schema.ts) manages table creation.

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

CREATE OR REPLACE FUNCTION app_current_org_id() RETURNS UUID AS $$
  SELECT NULLIF(current_setting('app.current_org_id', true), '')::UUID;
$$ LANGUAGE SQL STABLE;

CREATE OR REPLACE FUNCTION app_current_user_id() RETURNS UUID AS $$
  SELECT NULLIF(current_setting('app.current_user_id', true), '')::UUID;
$$ LANGUAGE SQL STABLE;

CREATE OR REPLACE FUNCTION app_current_role() RETURNS TEXT AS $$
  SELECT COALESCE(current_setting('app.current_role', true), '');
$$ LANGUAGE SQL STABLE;

CREATE OR REPLACE FUNCTION app_is_super_admin() RETURNS BOOLEAN AS $$
  SELECT app_current_role() = 'SUPER_ADMIN';
$$ LANGUAGE SQL STABLE;

-- Enable RLS on tenant tables when running standalone Postgres with non-superuser app role:
-- ALTER TABLE organizations ENABLE ROW LEVEL SECURITY;
-- ALTER TABLE users ENABLE ROW LEVEL SECURITY;
-- ALTER TABLE projects ENABLE ROW LEVEL SECURITY;
-- ALTER TABLE project_members ENABLE ROW LEVEL SECURITY;
-- ALTER TABLE forms ENABLE ROW LEVEL SECURITY;
-- ALTER TABLE submissions ENABLE ROW LEVEL SECURITY;
-- ALTER TABLE submission_files ENABLE ROW LEVEL SECURITY;
-- ALTER TABLE reports ENABLE ROW LEVEL SECURITY;
-- ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;
-- ALTER TABLE drive_connections ENABLE ROW LEVEL SECURITY;
-- ALTER TABLE drive_folders ENABLE ROW LEVEL SECURITY;
-- ALTER TABLE drive_sync_queue ENABLE ROW LEVEL SECURITY;
