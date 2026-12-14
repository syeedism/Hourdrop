import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isPostgresConfigured } from './index.ts';
import { flushLocalDbSync, resetLocalDbCacheForTests } from './localStore.ts';
import {
  createSessionDb,
  deleteSessionByTokenDb,
  fetchAllSnapshotFromDb,
  getSessionByTokenDb,
  getUserByIdDb,
  savePlatformStateDb,
  upsertBetDb,
  upsertTransactionDb,
  upsertUserDb,
} from './repository.ts';
import type { BetRecord, TransactionRecord, UserRecord } from '../../server/types.ts';
import { DEFAULT_SITE_SETTINGS, ensureDbLoaded, store } from '../../server/store.ts';

function makeTempDbFile(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'valence-db-test-'));
  return path.join(dir, 'db.json');
}

function makeSampleUser(id: string): UserRecord {
  const now = Date.now();
  return {
    id,
    username: 'testplayer',
    email: 'test@example.com',
    authMethod: 'local',
    isAdmin: false,
    suspended: false,
    balances: { USDT: 125.5 },
    rainBalanceUsdt: 2.5,
    bonusBalanceUsdt: 10,
    depositAddresses: {
      ERC20: '0x1111111111111111111111111111111111111111',
      BEP20: '0x2222222222222222222222222222222222222222',
    },
    totalDepositedUsd: 100,
    hasDeposited: true,
    depositWagerRemainingUsd: 0,
    rainWagerRemainingUsd: 5,
    rainWagerTargetUsd: 5,
    bonusWagerRemainingUsd: 20,
    bonusWagerTargetUsd: 20,
    wagerCompletedUsd: 50,
    wagerLedger: [],
    rainBypassRequirements: false,
    wagerMilestones: [],
    kyc: { status: 'unverified' },
    twoFactor: { enabled: false, recoveryCodeHashes: [] },
    fairness: {
      serverSeed: 'seed123',
      serverSeedHash: 'hash123',
      clientSeed: 'client123',
      nonce: 1,
      history: [],
    },
    createdAt: now,
    lastActiveAt: now,
  };
}

test('repository runs in local persistent mode when SQL env vars are absent', async () => {
  const prevHost = process.env['SQL_HOST'];
  const prevFile = process.env['VALENCE_DB_FILE'];
  delete process.env['SQL_HOST'];
  const tempFile = makeTempDbFile();
  process.env['VALENCE_DB_FILE'] = tempFile;
  resetLocalDbCacheForTests();

  try {
    assert.equal(isPostgresConfigured(), false);

    const emptySnap = await fetchAllSnapshotFromDb();
    assert.equal(emptySnap.hasPlatformRow, false);

    const user = makeSampleUser('usr_test_1');
    await upsertUserDb(user);
    const loadedUser = await getUserByIdDb('usr_test_1');
    assert.ok(loadedUser);
    assert.equal(loadedUser.username, 'testplayer');
    assert.equal(loadedUser.balances.USDT, 125.5);

    await createSessionDb({
      id: 'sess_1',
      rawToken: 'raw_secret_token_123',
      userId: user.id,
      email: user.email,
      authMethod: 'local',
      isAdmin: false,
      stage: 'full',
      expiresAtMs: Date.now() + 60_000,
    });
    const session = await getSessionByTokenDb('raw_secret_token_123');
    assert.ok(session);
    assert.equal(session.userId, user.id);

    const tx: TransactionRecord = {
      id: 'tx_1',
      userId: user.id,
      type: 'deposit',
      currency: 'USDT',
      amount: 100,
      usdValue: 100,
      details: 'Test deposit',
      status: 'approved',
      createdAt: Date.now(),
    };
    await upsertTransactionDb(tx);

    const bet: BetRecord = {
      id: 'bet_1',
      userId: user.id,
      username: user.username,
      game: 'dice',
      currency: 'USDT',
      walletType: 'main',
      betAmount: 5,
      betUsd: 5,
      multiplier: 2,
      payoutAmount: 10,
      payoutUsd: 10,
      profitAmount: 5,
      won: true,
      summary: 'Rolled 75.00 > 50.00',
      serverSeedHash: 'hash123',
      clientSeed: 'client123',
      nonce: 1,
      gameData: {},
      createdAt: Date.now(),
    };
    await upsertBetDb(bet);

    await savePlatformStateDb({
      rainConfig: {
        rewardPercent: 0.3,
        minBalanceUsd: 0.1,
        maxClaimUsd: 1,
        dropIntervalMinutes: 60,
        claimWindowMinutes: 5,
        payoutCurrency: 'USDT',
        autoRainEnabled: true,
        wagerRainEnabled: true,
        wagerRainPotUsd: 5,
        wagerRainMinWagerUsd: 1000,
        wagerRainMinOdd: 1.2,
        wagerRainLookbackDays: 7,
        wagerRainIntervalMinutes: 60,
        wagerRainJoinWindowMinutes: 5,
        rates: { USDT: 1 },
      },
      nextRainAt: Date.now() + 3_600_000,
      nextWagerRainAt: Date.now() + 3_600_000,
      pinnedChatMessageId: null,
      flags: { defaultPromoSeeded: true },
    });

    flushLocalDbSync();
    resetLocalDbCacheForTests();

    // Reload from disk to verify persistence across restarts
    const snap = await fetchAllSnapshotFromDb();
    assert.equal(snap.hasPlatformRow, true);
    assert.equal(snap.users.length, 1);
    assert.equal(snap.transactions.length, 1);
    assert.equal(snap.bets.length, 1);
    assert.equal(snap.users[0].balances.USDT, 125.5);

    const reloadedSession = await getSessionByTokenDb('raw_secret_token_123');
    assert.ok(reloadedSession);
    await deleteSessionByTokenDb('raw_secret_token_123');
    const deletedSession = await getSessionByTokenDb('raw_secret_token_123');
    assert.equal(deletedSession, null);
  } finally {
    resetLocalDbCacheForTests();
    if (prevHost !== undefined) process.env['SQL_HOST'] = prevHost;
    if (prevFile !== undefined) {
      process.env['VALENCE_DB_FILE'] = prevFile;
    } else {
      delete process.env['VALENCE_DB_FILE'];
    }
    fs.rmSync(path.dirname(tempFile), { recursive: true, force: true });
  }
});

test('HourDrop branding default and legacy Valence migration on initial DB load', async () => {
  assert.equal(DEFAULT_SITE_SETTINGS.siteName, 'HourDrop');
  assert.ok(DEFAULT_SITE_SETTINGS.footerTagline.startsWith('HourDrop'));

  const prevHost = process.env['SQL_HOST'];
  const prevFile = process.env['VALENCE_DB_FILE'];
  delete process.env['SQL_HOST'];
  const tempFile = makeTempDbFile();
  process.env['VALENCE_DB_FILE'] = tempFile;
  resetLocalDbCacheForTests();

  try {
    await savePlatformStateDb({
      rainConfig: {
        rewardPercent: 0.3,
        minBalanceUsd: 0.1,
        maxClaimUsd: 1,
        dropIntervalMinutes: 60,
        claimWindowMinutes: 5,
        payoutCurrency: 'USDT',
        autoRainEnabled: true,
        wagerRainEnabled: true,
        wagerRainPotUsd: 5,
        wagerRainMinWagerUsd: 1000,
        wagerRainMinOdd: 1.2,
        wagerRainLookbackDays: 7,
        wagerRainIntervalMinutes: 60,
        wagerRainJoinWindowMinutes: 5,
        siteSettings: {
          ...DEFAULT_SITE_SETTINGS,
          siteName: 'Valence',
          footerTagline: 'Valence · Provably Fair USDT Casino & 3-Wallet Vault',
          supportEmail: 'support@valence.casino',
        },
        rates: { USDT: 1 },
      },
      nextRainAt: Date.now() + 3_600_000,
      nextWagerRainAt: Date.now() + 3_600_000,
      pinnedChatMessageId: null,
      flags: { defaultPromoSeeded: true },
    });

    await ensureDbLoaded();

    assert.equal(store.rainConfig.siteSettings?.siteName, 'HourDrop');
    assert.equal(
      store.rainConfig.siteSettings?.footerTagline,
      'HourDrop · Provably Fair USDT Casino & 3-Wallet Vault'
    );
    assert.equal(store.rainConfig.siteSettings?.supportEmail, 'support@hourdrop.casino');

    flushLocalDbSync();
    resetLocalDbCacheForTests();
    const persisted = await fetchAllSnapshotFromDb();
    assert.equal(persisted.platformRow?.rainConfig.siteSettings?.siteName, 'HourDrop');
    assert.equal(persisted.platformRow?.flags?.hourdropBrandV1Migrated, true);
  } finally {
    resetLocalDbCacheForTests();
    if (prevHost !== undefined) process.env['SQL_HOST'] = prevHost;
    if (prevFile !== undefined) {
      process.env['VALENCE_DB_FILE'] = prevFile;
    } else {
      delete process.env['VALENCE_DB_FILE'];
    }
    fs.rmSync(path.dirname(tempFile), { recursive: true, force: true });
  }
});

