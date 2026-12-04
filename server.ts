import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { eq } from 'drizzle-orm';
import { db } from './src/db/index.ts';
import { organizations, users } from './src/db/schema.ts';
import { rateLimitAuth, requireAuth, type AuthRequest } from './src/server/middleware/auth.ts';
import adminRoutes from './src/server/routes/admin.routes.ts';
import authRoutes from './src/server/routes/auth.routes.ts';
import workspaceRoutes from './src/server/routes/workspace.routes.ts';
import driveRoutes from './src/server/routes/drive.routes.ts';
import impactRoutes from './src/server/routes/impact.routes.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);

  // Allow Firebase Google Sign-In popups to communicate back to the opener window cleanly
  app.use((_req, res, next) => {
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
    next();
  });

  // Body parsing (22MB limit to accommodate 15MB binary Excel/CSV uploads encoded as base64)
  app.use(express.json({ limit: '22mb' }));
  app.use(express.urlencoded({ extended: true, limit: '22mb' }));

  // Health check
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', service: 'SevaMIS', timestamp: new Date().toISOString() });
  });

  // Auth session info + Super Admin workspace role inspector options
  app.get('/api/auth/me', rateLimitAuth(60, 60_000), requireAuth, async (req: AuthRequest, res) => {
    try {
      let switcherAccounts: Array<{
        id: string;
        name: string;
        email: string;
        role: string;
        organizationName: string | null;
      }> = [];

      if (req.authUser?.role === 'SUPER_ADMIN') {
        const [allUsers, allOrgs] = await Promise.all([
          db.select().from(users),
          db.select({ id: organizations.id, name: organizations.name }).from(organizations),
        ]);
        const orgMap = new Map(allOrgs.map((o) => [o.id, o.name]));
        switcherAccounts = allUsers
          .filter((u) => u.status === 'active' || u.status === 'invited')
          .map((u) => ({
            id: u.id,
            name: u.name,
            email: u.email,
            role: u.role,
            organizationName: u.organizationId ? orgMap.get(u.organizationId) || null : 'Platform Global',
          }));
      }

      res.json({
        authUser: req.authUser,
        effectiveUser: req.effectiveUser,
        authMethod: req.authMethod || 'google',
        canSwitchRoles: req.authUser?.role === 'SUPER_ADMIN',
        switcherAccounts,
      });
    } catch (error) {
      console.error('Auth me error:', error);
      res.status(500).json({ error: 'Failed to load profile.' });
    }
  });

  // Public & authenticated credential routes (/login, /logout, /change-password, /reset-request, /reset-confirm)
  app.use('/api/auth', authRoutes);

  // Optional 2FA preference toggle for authenticated user
  app.post('/api/auth/mfa/toggle', requireAuth, async (req: AuthRequest, res) => {
    try {
      const enabled = Boolean(req.body?.enabled);
      await db
        .update(users)
        .set({ mfaEnabled: enabled, updatedAt: new Date() })
        .where(eq(users.id, req.authUser!.id));
      res.json({ mfaEnabled: enabled });
    } catch (error) {
      console.error('MFA toggle error:', error);
      res.status(500).json({ error: 'Failed to update 2FA preference.' });
    }
  });

  // Mount protected multi-tenant API routers
  app.use('/api/admin', requireAuth, adminRoutes);
  app.use('/api/drive', requireAuth, driveRoutes);
  app.use('/api/impact', requireAuth, impactRoutes);
  app.use('/api', requireAuth, workspaceRoutes);

  // Never let unmatched /api/* requests fall through to static hosting or SPA HTML
  app.all('/api/*', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  // Vite dev middleware or production static assets
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const PORT = Number(process.env.PORT) || 3000;
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`SevaMIS server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
