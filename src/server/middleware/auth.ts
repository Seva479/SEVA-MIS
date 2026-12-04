import crypto from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';
import { and, eq, gt, isNull } from 'drizzle-orm';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { adminAuth } from '../../lib/firebase-admin.ts';
import { db } from '../../db/index.ts';
import { organizations, userSessions, users } from '../../db/schema.ts';
import {
  getEffectivePermissionsForRole,
  type AppRole,
  type SystemPermission,
} from '../services/rbac.service.ts';

export type { AppRole, SystemPermission };

export type MelPermission =
  | 'view_impact'
  | 'manage_assessments'
  | 'manage_indicators'
  | 'record_observations'
  | 'verify_data'
  | 'manage_oecd'
  | 'manage_evidence'
  | 'generate_reports'
  | 'approve_reports';

const MEL_ROLE_PERMISSIONS: Record<AppRole, MelPermission[]> = {
  SUPER_ADMIN: [
    'view_impact',
    'manage_assessments',
    'manage_indicators',
    'record_observations',
    'verify_data',
    'manage_oecd',
    'manage_evidence',
    'generate_reports',
    'approve_reports',
  ],
  NGO_ADMIN: [
    'view_impact',
    'manage_assessments',
    'manage_indicators',
    'record_observations',
    'verify_data',
    'manage_oecd',
    'manage_evidence',
    'generate_reports',
    'approve_reports',
  ],
  PROJECT_MANAGER: [
    'view_impact',
    'manage_assessments',
    'manage_indicators',
    'record_observations',
    'verify_data',
    'manage_oecd',
    'manage_evidence',
    'generate_reports',
  ],
  NGO_STAFF: ['view_impact', 'record_observations', 'manage_evidence'],
  ME_OFFICER: [
    'view_impact',
    'manage_assessments',
    'manage_indicators',
    'record_observations',
    'verify_data',
    'manage_oecd',
    'manage_evidence',
    'generate_reports',
    'approve_reports',
  ],
  FIELD_COORDINATOR: [
    'view_impact',
    'record_observations',
    'verify_data',
    'manage_evidence',
    'generate_reports',
  ],
  FIELD_USER: ['view_impact', 'record_observations', 'manage_evidence'],
  DATA_ENTRY_OPERATOR: ['view_impact', 'record_observations', 'manage_evidence'],
  DATA_ENUMERATOR: ['view_impact', 'record_observations', 'manage_evidence'],
  REPORT_VIEWER: ['view_impact'],
  REPORT_REVIEWER: ['view_impact', 'verify_data', 'generate_reports', 'approve_reports'],
  DONOR_VIEWER: ['view_impact'],
};

export function hasMelPermission(role: AppRole | undefined, perm: MelPermission): boolean {
  if (!role) return false;
  return (MEL_ROLE_PERMISSIONS[role] || []).includes(perm);
}

export interface DbUserProfile {
  id: string;
  firebaseUid: string | null;
  organizationId: string | null;
  organizationName: string | null;
  name: string;
  username: string | null;
  email: string;
  phone: string | null;
  phoneNormalized: string | null;
  role: AppRole;
  designation: string | null;
  department: string | null;
  assignedDistrict: string | null;
  assignedTaluka: string | null;
  assignedVillages: string[];
  status: string;
  mustChangePassword: boolean;
  mfaEnabled: boolean;
  lastLoginAt: string | null;
  permissions: SystemPermission[];
}

export interface AuthRequest extends Request {
  firebaseUser?: DecodedIdToken;
  authMethod?: 'google' | 'password_email' | 'password_mobile';
  authUser?: DbUserProfile; // Actual authenticated user
  effectiveUser?: DbUserProfile; // Effective user (same as authUser unless SUPER_ADMIN switches workspace view)
  googleAccessToken?: string;
}

const DEFAULT_ORG_ID = '11111111-1111-4111-8111-111111111101';

// Session token HMAC signing key (server-side env with secure in-memory random fallback)
const SESSION_SECRET =
  process.env.SESSION_SIGNING_SECRET && process.env.SESSION_SIGNING_SECRET.length >= 16
    ? process.env.SESSION_SIGNING_SECRET
    : crypto.randomBytes(32).toString('hex');

const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 days

function hashSessionToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function signTokenPayload(payloadB64: string): string {
  return crypto.createHmac('sha256', SESSION_SECRET).update(payloadB64).digest('base64url');
}

export async function createSessionTokenForUser(params: {
  userId: string;
  organizationId: string | null;
  authMethod: 'password_email' | 'password_mobile';
  ip?: string;
  userAgent?: string;
}): Promise<{ token: string; expiresAt: Date }> {
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
  const nonce = crypto.randomBytes(24).toString('base64url');
  const payloadB64 = Buffer.from(
    JSON.stringify({
      uid: params.userId,
      exp: expiresAt.getTime(),
      n: nonce,
    }),
    'utf8'
  ).toString('base64url');
  const sig = signTokenPayload(payloadB64);
  const token = `seva.${payloadB64}.${sig}`;
  const tokenHash = hashSessionToken(token);

  await db.insert(userSessions).values({
    userId: params.userId,
    organizationId: params.organizationId,
    tokenHash,
    authMethod: params.authMethod,
    ip: params.ip ?? null,
    userAgent: params.userAgent ? params.userAgent.slice(0, 240) : null,
    expiresAt,
  });

  return { token, expiresAt };
}

export async function revokeSessionByToken(token: string): Promise<void> {
  if (!token.startsWith('seva.')) return;
  const tokenHash = hashSessionToken(token);
  await db
    .update(userSessions)
    .set({ revokedAt: new Date() })
    .where(and(eq(userSessions.tokenHash, tokenHash), isNull(userSessions.revokedAt)));
}

export async function revokeAllSessionsForUser(userId: string): Promise<void> {
  await db
    .update(userSessions)
    .set({ revokedAt: new Date() })
    .where(and(eq(userSessions.userId, userId), isNull(userSessions.revokedAt)));
}

async function verifyCustomSessionToken(
  token: string
): Promise<{ userRow: typeof users.$inferSelect; authMethod: 'password_email' | 'password_mobile' } | null> {
  if (!token.startsWith('seva.')) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [, payloadB64, sig] = parts;
  const expectedSig = signTokenPayload(payloadB64);
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  let parsed: { uid?: string; exp?: number };
  try {
    parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
  if (!parsed.uid || !parsed.exp || parsed.exp < Date.now()) {
    return null;
  }

  const tokenHash = hashSessionToken(token);
  const [session] = await db
    .select()
    .from(userSessions)
    .where(
      and(
        eq(userSessions.tokenHash, tokenHash),
        isNull(userSessions.revokedAt),
        gt(userSessions.expiresAt, new Date())
      )
    )
    .limit(1);

  if (!session || session.userId !== parsed.uid) return null;

  const [userRow] = await db.select().from(users).where(eq(users.id, session.userId)).limit(1);
  if (!userRow) return null;

  return {
    userRow,
    authMethod: session.authMethod === 'password_mobile' ? 'password_mobile' : 'password_email',
  };
}

// Simple in-memory sliding window rate limiter for auth endpoints
const rateBuckets = new Map<string, { count: number; resetAt: number }>();

export function rateLimitAuth(maxRequests = 40, windowMs = 60_000) {
  return (req: Request, res: Response, next: NextFunction) => {
    const key = `${req.path}:${req.ip || 'unknown'}`;
    const now = Date.now();
    const bucket = rateBuckets.get(key);
    if (!bucket || now > bucket.resetAt) {
      rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
      return next();
    }
    if (bucket.count >= maxRequests) {
      return res.status(429).json({ error: 'Too many requests. Please wait a moment and try again.' });
    }
    bucket.count += 1;
    return next();
  };
}

async function hydrateUserProfile(userRow: typeof users.$inferSelect): Promise<DbUserProfile> {
  let organizationName: string | null = null;
  if (userRow.organizationId) {
    const orgRows = await db
      .select({ name: organizations.name })
      .from(organizations)
      .where(eq(organizations.id, userRow.organizationId))
      .limit(1);
    organizationName = orgRows[0]?.name ?? null;
  }

  const role = userRow.role as AppRole;
  const permissions = await getEffectivePermissionsForRole(role, userRow.organizationId);

  return {
    id: userRow.id,
    firebaseUid: userRow.firebaseUid,
    organizationId: userRow.organizationId,
    organizationName,
    name: userRow.name,
    username: userRow.username ?? null,
    email: userRow.email,
    phone: userRow.phone,
    phoneNormalized: userRow.phoneNormalized ?? null,
    role,
    designation: userRow.designation ?? null,
    department: userRow.department ?? null,
    assignedDistrict: userRow.assignedDistrict ?? null,
    assignedTaluka: userRow.assignedTaluka ?? null,
    assignedVillages: Array.isArray(userRow.assignedVillages) ? userRow.assignedVillages : [],
    status: userRow.status,
    mustChangePassword: Boolean(userRow.mustChangePassword),
    mfaEnabled: userRow.mfaEnabled,
    lastLoginAt: userRow.lastLoginAt ? new Date(userRow.lastLoginAt).toISOString() : null,
    permissions,
  };
}

async function resolveOrCreateDbUser(decoded: DecodedIdToken): Promise<DbUserProfile> {
  const email = (decoded.email || '').toLowerCase().trim();
  const displayName = decoded.name || email.split('@')[0] || 'NGO Member';

  // 1. Lookup by firebase_uid
  const byUid = await db
    .select()
    .from(users)
    .where(eq(users.firebaseUid, decoded.uid))
    .limit(1);

  if (byUid[0]) {
    await db.update(users).set({ lastLoginAt: new Date() }).where(eq(users.id, byUid[0].id));
    return hydrateUserProfile(byUid[0]);
  }

  // 2. Lookup by email (matches pre-seeded Super Admin, NGO Admins, or invited Staff)
  if (email) {
    const byEmail = await db.select().from(users).where(eq(users.email, email)).limit(1);
    if (byEmail[0]) {
      const updated = await db
        .update(users)
        .set({
          firebaseUid: decoded.uid,
          lastLoginAt: new Date(),
          status: byEmail[0].status === 'invited' ? 'active' : byEmail[0].status,
        })
        .where(eq(users.id, byEmail[0].id))
        .returning();
      return hydrateUserProfile(updated[0] ?? byEmail[0]);
    }
  }

  // 3. Fallback for newly authenticated Google users (only if default org exists; otherwise reject self-registration)
  const [defaultOrg] = await db
    .select({ id: organizations.id })
    .from(organizations)
    .where(eq(organizations.id, DEFAULT_ORG_ID))
    .limit(1);

  if (!defaultOrg) {
    throw new Error('NO_PROVISIONED_ACCOUNT');
  }

  const safeEmail = email || `${decoded.uid}@users.sevamis.org`;
  const inserted = await db
    .insert(users)
    .values({
      firebaseUid: decoded.uid,
      organizationId: DEFAULT_ORG_ID,
      name: displayName,
      email: safeEmail,
      passwordHash: '$2b$12$firebaseOAuthProvisionedAccount000000000000000000000000',
      role: 'NGO_ADMIN',
      status: 'active',
      lastLoginAt: new Date(),
    })
    .onConflictDoUpdate({
      target: users.email,
      set: {
        firebaseUid: decoded.uid,
        lastLoginAt: new Date(),
      },
    })
    .returning();

  return hydrateUserProfile(inserted[0]);
}

export async function requireAuth(req: AuthRequest, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Authentication required. Please sign in.' });
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    return res.status(401).json({ error: 'Missing authentication token.' });
  }

  try {
    let authUser: DbUserProfile;

    if (token.startsWith('seva.')) {
      const verified = await verifyCustomSessionToken(token);
      if (!verified) {
        return res.status(401).json({ error: 'Invalid or expired session. Please sign in again.' });
      }
      req.authMethod = verified.authMethod;
      authUser = await hydrateUserProfile(verified.userRow);
    } else {
      const decoded = await adminAuth.verifyIdToken(token);
      req.firebaseUser = decoded;
      req.authMethod = 'google';
      authUser = await resolveOrCreateDbUser(decoded);
    }

    if (authUser.status === 'suspended' || authUser.status === 'inactive') {
      return res.status(403).json({ error: 'Your account is currently inactive or suspended.' });
    }

    // Check tenant organization active status for non-Super Admins
    if (authUser.organizationId && authUser.role !== 'SUPER_ADMIN') {
      const [org] = await db
        .select({ status: organizations.status })
        .from(organizations)
        .where(eq(organizations.id, authUser.organizationId))
        .limit(1);
      if (!org || org.status !== 'active') {
        return res.status(403).json({
          error: 'Your NGO organization account is deactivated or suspended. Contact the Super Admin.',
        });
      }
    }

    // Enforce first-login password rotation on password sessions
    const allowedWhilePasswordLocked =
      req.originalUrl.startsWith('/api/auth/me') ||
      req.originalUrl.startsWith('/api/auth/change-password') ||
      req.originalUrl.startsWith('/api/auth/logout');

    if (req.authMethod !== 'google' && authUser.mustChangePassword && !allowedWhilePasswordLocked) {
      return res.status(403).json({
        error: 'Password change required before accessing workspace modules.',
        code: 'MUST_CHANGE_PASSWORD',
      });
    }

    req.authUser = authUser;
    req.effectiveUser = authUser;

    // Optional Google Drive access token forwarded from client memory for live Drive API v3 calls
    const driveHeader = req.headers['x-google-access-token'];
    if (typeof driveHeader === 'string' && driveHeader.trim().length > 10) {
      req.googleAccessToken = driveHeader.trim();
    }

    // Super Admin workspace preview / role inspection (strictly restricted to verified SUPER_ADMIN)
    const actAsHeader = req.headers['x-act-as-user-id'];
    if (
      authUser.role === 'SUPER_ADMIN' &&
      typeof actAsHeader === 'string' &&
      /^[0-9a-f-]{36}$/i.test(actAsHeader.trim())
    ) {
      const target = await db
        .select()
        .from(users)
        .where(eq(users.id, actAsHeader.trim()))
        .limit(1);
      if (target[0]) {
        req.effectiveUser = await hydrateUserProfile(target[0]);
      }
    }

    return next();
  } catch (error) {
    if (error instanceof Error && error.message === 'NO_PROVISIONED_ACCOUNT') {
      return res.status(403).json({
        error:
          'No SEVA MIS account is provisioned for this email yet. NGO accounts are created exclusively by the Super Admin, and staff accounts are created by your NGO Admin.',
      });
    }
    console.error('Auth verification error:', error);
    return res.status(401).json({ error: 'Invalid or expired authentication session.' });
  }
}

export function requireRole(...allowedRoles: AppRole[]) {
  return (req: AuthRequest, res: Response, next: NextFunction) => {
    const role = req.effectiveUser?.role;
    if (!role || !allowedRoles.includes(role)) {
      return res.status(403).json({ error: 'You do not have permission to perform this action.' });
    }
    return next();
  };
}

export function requirePermission(...requiredPerms: SystemPermission[]) {
  return (req: AuthRequest, res: Response, next: NextFunction) => {
    const userPerms = req.effectiveUser?.permissions || [];
    if (req.effectiveUser?.role === 'SUPER_ADMIN') return next();
    const ok = requiredPerms.some((p) => userPerms.includes(p));
    if (!ok) {
      return res.status(403).json({ error: 'Your assigned role does not have permission for this action.' });
    }
    return next();
  };
}
