# SevaMIS — Multi-Tenant NGO MIS & Per-Tenant Google Drive Backup PWA

Production-ready multi-tenant NGO Management Information System built with **React + Vite + TypeScript + Tailwind CSS**, **Express + Drizzle ORM + PostgreSQL (Cloud SQL)**, **Workbox PWA + Dexie.js IndexedDB**, **Recharts + Leaflet**, **ExcelJS + JSZip**, and **per-tenant Google Drive API v3** backup.

## Key Capabilities

- **Multi-Tenant Isolation**: Shared PostgreSQL schema with `organization_id` scoping on every tenant table, RBAC enforcement (`SUPER_ADMIN`, `NGO_ADMIN`, `FIELD_USER`), and PostgreSQL RLS reference policies (`sql/001_schema_rls.sql`).
- **Super Admin Console**: Global KPIs, 30-day activity trend, submissions-per-NGO bar chart, NGO onboarding (transactional NGO + first NGO Admin creation), NGO 5-tab inspector (`Info | Users | Projects | Usage | Drive`), audit log viewer, and global Drive feature flag.
- **NGO Admin Workspace**: Project-scoped dashboard with Recharts analytics, Leaflet GPS coverage map, workflow pipeline diagram, visual Form Builder with skip logic & XLSForm CSV import/export, 4-step CSV/Excel Import Wizard, Data Table with real `.xlsx` ExcelJS exports, printable PDF Reports with auto-insights, and Team Management.
- **Per-Tenant Google Drive Backup**: Each NGO Admin connects their own Google account (`drive.file` least-privilege scope), auto-creates `/NGO MIS - <Org Name>/` (`Submissions/`, `Reports/`, `Forms/`, `Attachments/`, `Backups/`), encrypts tokens at rest with **AES-256-GCM**, toggles entity preferences, runs **Backup Now**, inspects/retries the sync queue, and can disconnect cleanly without deleting Drive files.
- **Offline-First Field User PWA**: Installable PWA (`manifest.webmanifest` + Workbox service worker), offline form caching in Dexie.js IndexedDB, GPS capture, camera photo Blobs, touch signature pad, `client_uuid` idempotency on `/api/sync`, and automatic reconnect sync.

## Top 25 REST API Routes

| # | Method | Route | Role Scope | Purpose |
|---|--------|-------|------------|---------|
| 1 | `GET` | `/api/health` | Public | Liveness health check |
| 2 | `GET` | `/api/auth/me` | Authenticated | Hydrate user profile, role & org |
| 3 | `POST` | `/api/auth/mfa/toggle` | Authenticated | Toggle optional 2FA preference |
| 4 | `GET` | `/api/admin/overview` | `SUPER_ADMIN` | Global KPIs, 30d trend, per-NGO bar data |
| 5 | `GET` | `/api/admin/orgs` | `SUPER_ADMIN` | Searchable paginated NGO list |
| 6 | `POST` | `/api/admin/orgs` | `SUPER_ADMIN` | Create NGO + initial NGO Admin (tx) |
| 7 | `GET` | `/api/admin/orgs/:id` | `SUPER_ADMIN` | 5-tab NGO detail (Info/Users/Projects/Usage/Drive) |
| 8 | `PATCH` | `/api/admin/orgs/:id` | `SUPER_ADMIN` | Edit NGO, suspend, toggle Drive feature flag |
| 9 | `DELETE` | `/api/admin/orgs/:id` | `SUPER_ADMIN` | Delete NGO tenant |
| 10 | `GET/PATCH` | `/api/admin/settings` | `SUPER_ADMIN` | Plans, SMTP, global Drive kill switch |
| 11 | `GET` | `/api/admin/audit-logs` | `SUPER_ADMIN` | Global redacted audit log viewer |
| 12 | `GET` | `/api/dashboard` | `NGO_ADMIN`, `FIELD_USER` | Project-scoped KPIs, charts, GPS points, Last Drive Sync |
| 13 | `GET/POST` | `/api/projects` | `NGO_ADMIN`, `FIELD_USER` | List/create projects + assign field members |
| 14 | `PATCH/DELETE` | `/api/projects/:id` | `NGO_ADMIN` | Edit/delete project |
| 15 | `GET/POST/PATCH` | `/api/forms` | `NGO_ADMIN`, `FIELD_USER` | Form builder CRUD + auto-backup schema to Drive |
| 16 | `GET/PATCH/DELETE` | `/api/submissions` | `NGO_ADMIN`, `FIELD_USER` | Filterable data table & verification workflow |
| 17 | `POST` | `/api/submissions/import` | `NGO_ADMIN` | 4-step CSV/Excel bulk import |
| 18 | `GET` | `/api/submissions/export` | `NGO_ADMIN` | Download ExcelJS `.xlsx` workbook |
| 19 | `POST` | `/api/sync` | `FIELD_USER`, `NGO_ADMIN` | Idempotent offline batch sync (`client_uuid` ACK) |
| 20 | `GET/POST` | `/api/reports` | `NGO_ADMIN` | Generate & schedule PDF/Excel reports |
| 21 | `GET/POST/PATCH` | `/api/users` | `NGO_ADMIN` | Invite team members, assign projects, deactivate |
| 22 | `POST` | `/api/drive/connect` | `NGO_ADMIN` | Encrypt token (AES-256-GCM) & create Drive folder tree |
| 23 | `GET` | `/api/drive/status` | `NGO_ADMIN` | Connection state, folder URL, queue metrics |
| 24 | `POST` | `/api/drive/backup-now` | `NGO_ADMIN` | Upload Forms JSON, Submissions `.xlsx`, and Full `.zip` |
| 25 | `POST/GET/DELETE` | `/api/drive/preferences`, `/api/drive/queue`, `/api/drive/queue/:id/retry`, `/api/drive/disconnect` | `NGO_ADMIN` | Toggle preferences, manage/retry queue, revoke Drive |

## Running Locally & Docker Compose

```bash
# Development
npm install
npm run dev

# Production container stack
cp .env.example .env
# Set DRIVE_TOKEN_ENCRYPTION_KEY=$(openssl rand -base64 32)
docker compose up --build -d
```

## Next-Steps Production Roadmap

1. **Malware / Virus Scanning**: Wire the `validateAttachmentUpload` hook in `src/server/services/export.service.ts` to ClamAV (`clamdscan`) or Google Cloud Malware Scanning before persisting field photo attachments.
2. **Distributed Background Worker (BullMQ + Redis)**: Move `runTenantBackupNow` and nightly reconciliation cron jobs to dedicated BullMQ workers backed by the `redis` service in `docker-compose.yml` for horizontal scaling across hundreds of NGOs.
3. **Full-Drive Scope Hardening & File Permission Audits**: Add optional opt-in audit jobs verifying that files inside `/NGO MIS - <Org>/` have not been inadvertently shared publicly outside the NGO domain.
4. **Native Push Notifications & TOTP Enforcement**: Connect Web Push (VAPID) for Drive revocation alerts and enforce TOTP authenticator verification codes during admin sign-in.
