import { drizzle } from 'drizzle-orm/node-postgres';
import { sql } from 'drizzle-orm';
import { Pool } from 'pg';
import * as schema from './schema.ts';

declare global {
  var _postgresPool: Pool | undefined;
}

export const createPool = () => {
  if (!global._postgresPool) {
    global._postgresPool = new Pool({
      host: process.env.SQL_HOST,
      user: process.env.SQL_USER,
      password: process.env.SQL_PASSWORD,
      database: process.env.SQL_DB_NAME,
      max: 10,
      connectionTimeoutMillis: 15000,
    });

    global._postgresPool.on('error', (err) => {
      console.error('Unexpected error on idle SQL pool client:', err);
    });
  }
  return global._postgresPool;
};

const pool = createPool();
export const db = drizzle(pool, { schema });

export interface TenantSessionContext {
  organizationId: string | null;
  userId: string;
  role: 'SUPER_ADMIN' | 'NGO_ADMIN' | 'FIELD_USER';
}

/**
 * Runs a Drizzle transaction with PostgreSQL session claims set via SET LOCAL
 * so RLS policies enforce tenant and role isolation at the database layer.
 */
export async function withTenantTransaction<T>(
  ctx: TenantSessionContext,
  fn: (tx: Parameters<Parameters<typeof db.transaction>[0]>[0]) => Promise<T>
): Promise<T> {
  try {
    return await db.transaction(async (tx) => {
      await tx.execute(
        sql`SELECT set_config('app.current_org_id', ${ctx.organizationId ?? ''}, true),
                   set_config('app.current_user_id', ${ctx.userId}, true),
                   set_config('app.current_role', ${ctx.role}, true)`
      );
      return await fn(tx);
    });
  } catch (error) {
    console.error('Tenant database transaction failed:', error);
    throw new Error('Database operation failed. Please try again later.', { cause: error });
  }
}
