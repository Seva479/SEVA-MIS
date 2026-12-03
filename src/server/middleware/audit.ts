import { db } from '../../db/index.ts';
import { auditLogs } from '../../db/schema.ts';

interface AuditEntry {
  organizationId: string | null;
  userId: string | null;
  action: string;
  entity: string;
  entityId?: string | null;
  ip?: string | null;
  meta?: Record<string, unknown>;
}

const REDACTED_KEYS = new Set([
  'accessToken',
  'refreshToken',
  'access_token',
  'refresh_token',
  'password',
  'passwordHash',
  'token',
  'authorization',
  'mfaSecret',
  'payloadJson',
]);

function sanitizeMeta(meta?: Record<string, unknown>): Record<string, unknown> {
  if (!meta) return {};
  const clean: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(meta)) {
    if (REDACTED_KEYS.has(key)) {
      clean[key] = '[REDACTED]';
    } else if (typeof val === 'string' && val.length > 240) {
      clean[key] = `${val.slice(0, 240)}...`;
    } else {
      clean[key] = val;
    }
  }
  return clean;
}

/**
 * Records non-blocking audit log entries while redacting sensitive tokens and raw PII payloads.
 */
export async function logAudit(entry: AuditEntry): Promise<void> {
  try {
    await db.insert(auditLogs).values({
      organizationId: entry.organizationId,
      userId: entry.userId,
      action: entry.action,
      entity: entry.entity,
      entityId: entry.entityId ?? null,
      ip: entry.ip ?? null,
      metaJson: sanitizeMeta(entry.meta),
    });
  } catch (err) {
    console.error('Audit log write failed:', err);
  }
}
