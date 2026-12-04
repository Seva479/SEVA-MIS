import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { Router } from 'express';
import { and, eq, gt, isNull, sql } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import { loginAuditLogs, organizations, userSessions, users } from '../../db/schema.ts';
import {
  createSessionTokenForUser,
  rateLimitAuth,
  requireAuth,
  revokeSessionByToken,
  type AuthRequest,
} from '../middleware/auth.ts';
import { logAudit } from '../middleware/audit.ts';
import { normalizePhoneNumber, validatePasswordStrength } from '../services/rbac.service.ts';

const router = Router();

const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_MINUTES = 15;

async function recordLoginAttempt(params: {
  organizationId: string | null;
  userId: string | null;
  identifier: string;
  authMethod: string;
  success: boolean;
  failureReason?: string | null;
  ip?: string;
  userAgent?: string;
}) {
  try {
    await db.insert(loginAuditLogs).values({
      organizationId: params.organizationId,
      userId: params.userId,
      identifier: params.identifier.slice(0, 180),
      authMethod: params.authMethod,
      success: params.success,
      failureReason: params.failureReason ?? null,
      ip: params.ip ?? null,
      userAgent: params.userAgent ? params.userAgent.slice(0, 240) : null,
    });
  } catch (err) {
    console.error('Failed to record login audit log:', err);
  }
}

/**
 * POST /api/auth/login
 * Supports both Option A (Email + Password) and Option B (Mobile Number + Password).
 * Enforces lockout after 5 failed attempts, checks NGO & user active status, and returns a signed session token.
 */
router.post('/login', rateLimitAuth(25, 60_000), async (req, res) => {
  try {
    const method = req.body?.method === 'mobile' ? 'mobile' : 'email';
    const rawIdentifier = String(req.body?.identifier || '').trim();
    const password = String(req.body?.password || '');
    const ua = req.headers['user-agent'] || '';

    if (!rawIdentifier || !password) {
      return res.status(400).json({ error: 'Please enter your login credentials and password.' });
    }

    const authMethod = method === 'mobile' ? 'password_mobile' : 'password_email';
    let userRow: typeof users.$inferSelect | undefined;

    if (method === 'mobile') {
      const normalized = normalizePhoneNumber(rawIdentifier);
      if (!normalized) {
        await recordLoginAttempt({
          organizationId: null,
          userId: null,
          identifier: rawIdentifier,
          authMethod,
          success: false,
          failureReason: 'Invalid mobile format',
          ip: req.ip,
          userAgent: ua,
        });
        return res.status(401).json({ error: 'Invalid mobile number or password.' });
      }
      const rows = await db
        .select()
        .from(users)
        .where(eq(users.phoneNormalized, normalized))
        .limit(1);
      userRow = rows[0];
    } else {
      const emailOrUser = rawIdentifier.toLowerCase();
      const byEmail = await db
        .select()
        .from(users)
        .where(sql`lower(${users.email}) = ${emailOrUser}`)
        .limit(1);
      if (byEmail[0]) {
        userRow = byEmail[0];
      } else {
        const byUsername = await db
          .select()
          .from(users)
          .where(sql`lower(${users.username}) = ${emailOrUser}`)
          .limit(1);
        userRow = byUsername[0];
      }
    }

    if (!userRow) {
      await recordLoginAttempt({
        organizationId: null,
        userId: null,
        identifier: rawIdentifier,
        authMethod,
        success: false,
        failureReason: 'Account not found',
        ip: req.ip,
        userAgent: ua,
      });
      return res.status(401).json({ error: 'Invalid credentials. Please check your email/mobile and password.' });
    }

    // Check account lockout
    if (userRow.lockedUntil && new Date(userRow.lockedUntil).getTime() > Date.now()) {
      const minsLeft = Math.ceil((new Date(userRow.lockedUntil).getTime() - Date.now()) / 60_000);
      await recordLoginAttempt({
        organizationId: userRow.organizationId,
        userId: userRow.id,
        identifier: rawIdentifier,
        authMethod,
        success: false,
        failureReason: 'Account temporarily locked',
        ip: req.ip,
        userAgent: ua,
      });
      return res.status(423).json({
        error: `Account temporarily locked due to repeated failed attempts. Try again in ${minsLeft} minute(s) or contact your administrator.`,
      });
    }

    // Check user status
    if (userRow.status === 'suspended' || userRow.status === 'inactive') {
      await recordLoginAttempt({
        organizationId: userRow.organizationId,
        userId: userRow.id,
        identifier: rawIdentifier,
        authMethod,
        success: false,
        failureReason: `Account status: ${userRow.status}`,
        ip: req.ip,
        userAgent: ua,
      });
      return res.status(403).json({ error: 'Your user account is inactive or suspended. Contact your administrator.' });
    }

    // Check NGO organization status (for non-Super Admins)
    if (userRow.organizationId && userRow.role !== 'SUPER_ADMIN') {
      const [org] = await db
        .select()
        .from(organizations)
        .where(eq(organizations.id, userRow.organizationId))
        .limit(1);
      if (!org || org.status !== 'active') {
        await recordLoginAttempt({
          organizationId: userRow.organizationId,
          userId: userRow.id,
          identifier: rawIdentifier,
          authMethod,
          success: false,
          failureReason: `Organization status: ${org?.status || 'missing'}`,
          ip: req.ip,
          userAgent: ua,
        });
        return res.status(403).json({
          error: 'Your NGO organization account is currently deactivated or suspended. Contact the Super Admin.',
        });
      }
    }

    // Verify password hash
    const validPassword = await bcrypt.compare(password, userRow.passwordHash);
    if (!validPassword) {
      const nextAttempts = (userRow.failedLoginAttempts || 0) + 1;
      const shouldLock = nextAttempts >= MAX_FAILED_ATTEMPTS;
      const lockedUntil = shouldLock ? new Date(Date.now() + LOCKOUT_MINUTES * 60_000) : null;

      await db
        .update(users)
        .set({
          failedLoginAttempts: nextAttempts,
          lockedUntil,
          updatedAt: new Date(),
        })
        .where(eq(users.id, userRow.id));

      await recordLoginAttempt({
        organizationId: userRow.organizationId,
        userId: userRow.id,
        identifier: rawIdentifier,
        authMethod,
        success: false,
        failureReason: shouldLock ? 'Invalid password (account locked)' : 'Invalid password',
        ip: req.ip,
        userAgent: ua,
      });

      if (shouldLock) {
        return res.status(423).json({
          error: `Too many failed login attempts. Account locked for ${LOCKOUT_MINUTES} minutes.`,
        });
      }
      return res.status(401).json({
        error: `Invalid credentials. ${MAX_FAILED_ATTEMPTS - nextAttempts} attempt(s) remaining before temporary lockout.`,
      });
    }

    // Reset lockout counters & activate invited account on first valid login
    await db
      .update(users)
      .set({
        failedLoginAttempts: 0,
        lockedUntil: null,
        lastLoginAt: new Date(),
        status: userRow.status === 'invited' ? 'active' : userRow.status,
        updatedAt: new Date(),
      })
      .where(eq(users.id, userRow.id));

    const { token, expiresAt } = await createSessionTokenForUser({
      userId: userRow.id,
      organizationId: userRow.organizationId,
      authMethod,
      ip: req.ip,
      userAgent: ua,
    });

    await recordLoginAttempt({
      organizationId: userRow.organizationId,
      userId: userRow.id,
      identifier: rawIdentifier,
      authMethod,
      success: true,
      ip: req.ip,
      userAgent: ua,
    });

    res.json({
      token,
      expiresAt: expiresAt.toISOString(),
      mustChangePassword: Boolean(userRow.mustChangePassword),
      role: userRow.role,
    });
  } catch (error) {
    console.error('Password login failed:', error);
    res.status(500).json({ error: 'Authentication failed. Please try again.' });
  }
});

/**
 * POST /api/auth/logout
 * Revokes the active server-side session token.
 */
router.post('/logout', requireAuth, async (req: AuthRequest, res) => {
  try {
    const authHeader = req.headers.authorization || '';
    if (authHeader.startsWith('Bearer ')) {
      const token = authHeader.slice('Bearer '.length).trim();
      await revokeSessionByToken(token);
    }
    res.json({ loggedOut: true });
  } catch (error) {
    console.error('Logout error:', error);
    res.status(500).json({ error: 'Logout failed.' });
  }
});

/**
 * POST /api/auth/change-password
 * Allows authenticated users (and enforces first-login password rotation) to update their password.
 */
router.post('/change-password', requireAuth, async (req: AuthRequest, res) => {
  try {
    const userId = req.authUser?.id;
    if (!userId) return res.status(401).json({ error: 'Authentication required.' });

    const { currentPassword, newPassword, confirmPassword } = req.body || {};
    if (!newPassword || newPassword !== confirmPassword) {
      return res.status(400).json({ error: 'New password and confirmation do not match.' });
    }

    const strengthError = validatePasswordStrength(String(newPassword));
    if (strengthError) {
      return res.status(400).json({ error: strengthError });
    }

    const [userRow] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
    if (!userRow) return res.status(404).json({ error: 'User not found.' });

    // Require currentPassword if user signed in via password (or already has a password)
    if (req.authMethod !== 'google') {
      if (!currentPassword) {
        return res.status(400).json({ error: 'Current password is required.' });
      }
      const matches = await bcrypt.compare(String(currentPassword), userRow.passwordHash);
      if (!matches) {
        return res.status(400).json({ error: 'Current password is incorrect.' });
      }
      if (String(currentPassword) === String(newPassword)) {
        return res.status(400).json({ error: 'New password must be different from your current password.' });
      }
    }

    const nextHash = await bcrypt.hash(String(newPassword), 12);
    await db
      .update(users)
      .set({
        passwordHash: nextHash,
        mustChangePassword: false,
        passwordChangedAt: new Date(),
        failedLoginAttempts: 0,
        lockedUntil: null,
        updatedAt: new Date(),
      })
      .where(eq(users.id, userId));

    await logAudit({
      organizationId: userRow.organizationId,
      userId,
      action: 'auth.password_changed',
      entity: 'user',
      entityId: userId,
      ip: req.ip,
      meta: { forcedRotationCompleted: Boolean(userRow.mustChangePassword) },
    });

    res.json({ updated: true, mustChangePassword: false });
  } catch (error) {
    console.error('Change password failed:', error);
    res.status(500).json({ error: 'Failed to update password.' });
  }
});

/**
 * POST /api/auth/reset-request
 * Generates a short-lived one-time password reset code (hashed in DB) and logs the request for admin/user verification.
 */
router.post('/reset-request', rateLimitAuth(10, 60_000), async (req, res) => {
  try {
    const rawIdentifier = String(req.body?.identifier || '').trim();
    if (!rawIdentifier) {
      return res.status(400).json({ error: 'Enter your registered email or mobile number.' });
    }

    const normalizedPhone = normalizePhoneNumber(rawIdentifier);
    const byEmail = await db.select().from(users).where(eq(users.email, rawIdentifier.toLowerCase())).limit(1);
    const byPhone =
      !byEmail[0] && normalizedPhone
        ? await db.select().from(users).where(eq(users.phoneNormalized, normalizedPhone)).limit(1)
        : [];
    const target = byEmail[0] || byPhone[0];

    if (target && target.status !== 'suspended') {
      // Generate a secure 8-character uppercase reset token, store only its SHA-256 hash
      const resetToken = crypto.randomBytes(5).toString('hex').toUpperCase();
      const tokenHash = crypto.createHash('sha256').update(resetToken).digest('hex');
      const expiresAt = new Date(Date.now() + 30 * 60_000); // 30 minutes

      await db
        .update(users)
        .set({
          passwordResetTokenHash: tokenHash,
          passwordResetExpiresAt: expiresAt,
          updatedAt: new Date(),
        })
        .where(eq(users.id, target.id));

      await logAudit({
        organizationId: target.organizationId,
        userId: target.id,
        action: 'auth.password_reset_requested',
        entity: 'user',
        entityId: target.id,
        ip: req.ip,
        meta: { expiresAt: expiresAt.toISOString() },
      });
    }

    // Generic non-enumerating response
    res.json({
      requested: true,
      message:
        'If an active account matches that email or mobile number, a time-limited reset request has been logged. Please contact your Super Admin or NGO Admin for credential reset assistance if outbound email is not configured.',
    });
  } catch (error) {
    console.error('Reset request failed:', error);
    res.status(500).json({ error: 'Failed to process password reset request.' });
  }
});

/**
 * POST /api/auth/reset-confirm
 * Completes password reset using a valid reset token.
 */
router.post('/reset-confirm', rateLimitAuth(10, 60_000), async (req, res) => {
  try {
    const { identifier, resetToken, newPassword, confirmPassword } = req.body || {};
    if (!identifier || !resetToken || !newPassword || newPassword !== confirmPassword) {
      return res.status(400).json({ error: 'All fields are required and passwords must match.' });
    }
    const strengthErr = validatePasswordStrength(String(newPassword));
    if (strengthErr) return res.status(400).json({ error: strengthErr });

    const tokenHash = crypto
      .createHash('sha256')
      .update(String(resetToken).trim().toUpperCase())
      .digest('hex');

    const [target] = await db
      .select()
      .from(users)
      .where(
        and(
          eq(users.passwordResetTokenHash, tokenHash),
          gt(users.passwordResetExpiresAt, new Date())
        )
      )
      .limit(1);

    if (!target) {
      return res.status(400).json({ error: 'Invalid or expired reset code.' });
    }

    const normPhone = normalizePhoneNumber(String(identifier));
    const matchesId =
      target.email.toLowerCase() === String(identifier).trim().toLowerCase() ||
      (normPhone && target.phoneNormalized === normPhone);
    if (!matchesId) {
      return res.status(400).json({ error: 'Reset code does not match this account.' });
    }

    const nextHash = await bcrypt.hash(String(newPassword), 12);
    await db
      .update(users)
      .set({
        passwordHash: nextHash,
        mustChangePassword: false,
        failedLoginAttempts: 0,
        lockedUntil: null,
        passwordResetTokenHash: null,
        passwordResetExpiresAt: null,
        passwordChangedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(users.id, target.id));

    // Revoke all existing sessions for security
    await db
      .update(userSessions)
      .set({ revokedAt: new Date() })
      .where(and(eq(userSessions.userId, target.id), isNull(userSessions.revokedAt)));

    await logAudit({
      organizationId: target.organizationId,
      userId: target.id,
      action: 'auth.password_reset_completed',
      entity: 'user',
      entityId: target.id,
      ip: req.ip,
    });

    res.json({ reset: true });
  } catch (error) {
    console.error('Reset confirm failed:', error);
    res.status(500).json({ error: 'Failed to reset password.' });
  }
});

export default router;
