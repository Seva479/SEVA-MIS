import type { Request, Response, NextFunction } from 'express';
import { eq } from 'drizzle-orm';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { adminAuth } from '../../lib/firebase-admin.ts';
import { db } from '../../db/index.ts';
import { organizations, users } from '../../db/schema.ts';

export type AppRole = 'SUPER_ADMIN' | 'NGO_ADMIN' | 'FIELD_USER';

export interface DbUserProfile {
  id: string;
  firebaseUid: string | null;
  organizationId: string | null;
  organizationName: string | null;
  name: string;
  email: string;
  phone: string | null;
  role: AppRole;
  status: string;
  mfaEnabled: boolean;
}

export interface AuthRequest extends Request {
  firebaseUser?: DecodedIdToken;
  authUser?: DbUserProfile; // Actual authenticated user
  effectiveUser?: DbUserProfile; // Effective user (same as authUser unless SUPER_ADMIN switches workspace view)
  googleAccessToken?: string;
}

const DEFAULT_ORG_ID = '11111111-1111-4111-8111-111111111101';

// Simple in-memory sliding window rate limiter for auth endpoints
const rateBuckets = new Map<string, { count: number; resetAt: number }>();

export function rateLimitAuth(maxRequests = 40, windowMs = 60_000) {
  return (req: Request, res: Response, next: NextFunction) => {
    const key = req.ip || 'unknown';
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

  return {
    id: userRow.id,
    firebaseUid: userRow.firebaseUid,
    organizationId: userRow.organizationId,
    organizationName,
    name: userRow.name,
    email: userRow.email,
    phone: userRow.phone,
    role: userRow.role as AppRole,
    status: userRow.status,
    mfaEnabled: userRow.mfaEnabled,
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

  // 2. Lookup by email (matches pre-seeded Super Admin, NGO Admins, or invited Field Users)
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

  // 3. Concurrency-safe upsert for newly authenticated users (provision as NGO_ADMIN in default org)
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
    return res.status(401).json({ error: 'Authentication required. Please sign in with Google.' });
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    return res.status(401).json({ error: 'Missing authentication token.' });
  }

  try {
    const decoded = await adminAuth.verifyIdToken(token);
    req.firebaseUser = decoded;
    const authUser = await resolveOrCreateDbUser(decoded);

    if (authUser.status === 'suspended' || authUser.status === 'inactive') {
      return res.status(403).json({ error: 'Your account is currently inactive or suspended.' });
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
