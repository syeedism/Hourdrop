import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema.ts';

declare global {
  var _postgresPool: Pool | undefined;
}

export const createPool = () => {
  if (!global._postgresPool) {
    global._postgresPool = new Pool({
      host: process.env['SQL_HOST'],
      user: process.env['SQL_USER'],
      password: process.env['SQL_PASSWORD'],
      database: process.env['SQL_DB_NAME'],
      max: 10,
      idleTimeoutMillis: 20_000,
      connectionTimeoutMillis: 15_000,
      allowExitOnIdle: true,
      keepAlive: true,
      keepAliveInitialDelayMillis: 10_000,
    });

    global._postgresPool.on('error', (err: Error & { code?: string }) => {
      const code = String(err?.code || '');
      const msg = String(err?.message || err || '');
      const isExpectedIdleDisconnect =
        code === '57P01' || // admin_shutdown: terminating connection due to administrator command
        code === '57P02' || // crash_shutdown
        code === '57P03' || // cannot_connect_now (scale-to-zero waking up)
        code === '08006' || // connection_failure
        code === '08003' || // connection_does_not_exist
        code === '08000' || // connection_exception
        code === 'ECONNRESET' ||
        code === 'EPIPE' ||
        code === 'ETIMEDOUT' ||
        /terminating connection due to administrator command|connection terminated/i.test(msg);

      if (isExpectedIdleDisconnect) {
        // pg.Pool automatically evicts the closed idle client and reconnects on the next query.
        console.warn(`[DB] Idle SQL pool client closed (${code || 'disconnect'}); pool will reconnect automatically.`);
        return;
      }

      console.error(`[DB] SQL pool client error (${code || 'unknown'}): ${msg}`);
    });
  }
  return global._postgresPool;
};

const pool = createPool();
export const db = drizzle(pool, { schema });
