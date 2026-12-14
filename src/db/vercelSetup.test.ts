import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import {
  getPostgresConnectionString,
  isPostgresConfigured,
  isServerlessRuntime,
} from './index.ts';
import { getDbFilePath, resetLocalDbCacheForTests } from './localStore.ts';
import { flushTrackedDbWrites, trackDbWrite } from './writeTracker.ts';
import { createApiApp } from '../../server/app.ts';

async function withServer(
  handler: ReturnType<typeof createApiApp>,
  fn: (baseUrl: string) => Promise<void>
): Promise<void> {
  const server = http.createServer(handler);
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  try {
    await fn(baseUrl);
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  }
}

test('detects Postgres URL env vars and Vercel serverless runtime', () => {
  const prevDbUrl = process.env['DATABASE_URL'];
  const prevPgUrl = process.env['POSTGRES_URL'];
  const prevHost = process.env['SQL_HOST'];
  const prevVercel = process.env['VERCEL'];
  const prevDbFile = process.env['VALENCE_DB_FILE'];

  try {
    delete process.env['DATABASE_URL'];
    delete process.env['POSTGRES_URL'];
    delete process.env['SQL_HOST'];
    delete process.env['VERCEL'];
    delete process.env['VALENCE_DB_FILE'];

    assert.equal(isPostgresConfigured(), false);
    assert.equal(getPostgresConnectionString(), null);
    assert.equal(isServerlessRuntime(), false);

    process.env['DATABASE_URL'] = 'postgres://user:pass@ep-cool-db.us-east-2.aws.neon.tech/neondb';
    assert.equal(isPostgresConfigured(), true);
    assert.ok(getPostgresConnectionString()?.includes('neon.tech'));

    delete process.env['DATABASE_URL'];
    process.env['POSTGRES_URL'] = 'postgres://user:pass@localhost:5432/hourdrop';
    assert.equal(isPostgresConfigured(), true);

    process.env['VERCEL'] = '1';
    assert.equal(isServerlessRuntime(), true);
    const tmpPath = getDbFilePath();
    assert.ok(tmpPath.startsWith(os.tmpdir()));
  } finally {
    if (prevDbUrl !== undefined) process.env['DATABASE_URL'] = prevDbUrl;
    else delete process.env['DATABASE_URL'];
    if (prevPgUrl !== undefined) process.env['POSTGRES_URL'] = prevPgUrl;
    else delete process.env['POSTGRES_URL'];
    if (prevHost !== undefined) process.env['SQL_HOST'] = prevHost;
    else delete process.env['SQL_HOST'];
    if (prevVercel !== undefined) process.env['VERCEL'] = prevVercel;
    else delete process.env['VERCEL'];
    if (prevDbFile !== undefined) process.env['VALENCE_DB_FILE'] = prevDbFile;
    else delete process.env['VALENCE_DB_FILE'];
  }
});

test('flushTrackedDbWrites waits for tracked background mutations', async () => {
  let finished = false;
  void trackDbWrite(
    new Promise<void>((resolve) => {
      setTimeout(() => {
        finished = true;
        resolve();
      }, 60);
    })
  );
  assert.equal(finished, false);
  await flushTrackedDbWrites(1000);
  assert.equal(finished, true);
});

test('Vercel serverless app exposes /api/health, wsSupported=false in /api/bootstrap, and CRON_SECRET-protected /api/cron', async () => {
  const prevVercel = process.env['VERCEL'];
  const prevCronSecret = process.env['CRON_SECRET'];
  const prevDbFile = process.env['VALENCE_DB_FILE'];
  const prevDbUrl = process.env['DATABASE_URL'];
  const prevHost = process.env['SQL_HOST'];

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hourdrop-vercel-test-'));
  const dbFile = path.join(tmpDir, 'db.json');

  try {
    process.env['VERCEL'] = '1';
    process.env['CRON_SECRET'] = 'test_cron_secret_xyz';
    process.env['VALENCE_DB_FILE'] = dbFile;
    delete process.env['DATABASE_URL'];
    delete process.env['SQL_HOST'];
    resetLocalDbCacheForTests();

    const app = createApiApp();
    await withServer(app, async (baseUrl) => {
      const healthRes = await fetch(`${baseUrl}/api/health`);
      assert.equal(healthRes.status, 200);
      const health = (await healthRes.json()) as {
        ok: boolean;
        runtime: string;
        dbMode: string;
        wsSupported: boolean;
      };
      assert.equal(health.ok, true);
      assert.equal(health.runtime, 'serverless');
      assert.equal(health.dbMode, 'local');
      assert.equal(health.wsSupported, false);

      const bootRes = await fetch(`${baseUrl}/api/bootstrap`);
      assert.equal(bootRes.status, 200);
      const boot = (await bootRes.json()) as {
        wsSupported: boolean;
        serverRuntime: string;
        siteSettings: { siteName: string };
      };
      assert.equal(boot.wsSupported, false);
      assert.equal(boot.serverRuntime, 'serverless');
      assert.equal(boot.siteSettings.siteName, 'HourDrop');

      const unauthCron = await fetch(`${baseUrl}/api/cron`);
      assert.equal(unauthCron.status, 401);

      const badCron = await fetch(`${baseUrl}/api/cron`, {
        headers: { Authorization: 'Bearer wrong_secret' },
      });
      assert.equal(badCron.status, 401);

      const okCron = await fetch(`${baseUrl}/api/cron`, {
        headers: { Authorization: 'Bearer test_cron_secret_xyz' },
      });
      assert.equal(okCron.status, 200);
      const cronJson = (await okCron.json()) as {
        ok: boolean;
        runtime: string;
        reconciledAt: number;
      };
      assert.equal(cronJson.ok, true);
      assert.equal(cronJson.runtime, 'serverless');
      assert.ok(cronJson.reconciledAt > 0);
      assert.equal(fs.existsSync(dbFile), true);
    });
  } finally {
    resetLocalDbCacheForTests();
    if (prevVercel !== undefined) process.env['VERCEL'] = prevVercel;
    else delete process.env['VERCEL'];
    if (prevCronSecret !== undefined) process.env['CRON_SECRET'] = prevCronSecret;
    else delete process.env['CRON_SECRET'];
    if (prevDbFile !== undefined) process.env['VALENCE_DB_FILE'] = prevDbFile;
    else delete process.env['VALENCE_DB_FILE'];
    if (prevDbUrl !== undefined) process.env['DATABASE_URL'] = prevDbUrl;
    else delete process.env['DATABASE_URL'];
    if (prevHost !== undefined) process.env['SQL_HOST'] = prevHost;
    else delete process.env['SQL_HOST'];
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
