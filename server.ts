import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { WebSocketServer } from 'ws';
import { createServer as createViteServer } from 'vite';
import { verifySessionToken } from './server/cryptoUtils.ts';
import { createApiRouter } from './server/routes.ts';
import {
  getOnlineUserCount,
  getWagerRaceSummaries,
  reconcileSchedulersNow,
  registerWsClient,
  startRainScheduler,
  unregisterWsClient,
  updateWsClientUser,
} from './server/rainEngine.ts';
import { startOnchainDepositWatcher } from './server/onchainVerifier.ts';
import {
  deleteExpiredSessionsDb,
  getSessionByTokenDb,
} from './src/db/repository.ts';
import {
  DEFAULT_SITE_SETTINGS,
  ensureDbLoaded,
  getPinnedChatMessage,
  sanitizeTriviaForClient,
  SERVER_BOOT_ID,
  store,
} from './server/store.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = 3000;
const isProd = process.env.NODE_ENV === 'production';

function extractCookieToken(cookieHeader?: string): string | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(';')) {
    const eqIdx = part.indexOf('=');
    if (eqIdx === -1) continue;
    const key = part.slice(0, eqIdx).trim();
    if (key !== 'valence_sid') continue;
    const val = part.slice(eqIdx + 1).trim();
    try {
      return decodeURIComponent(val) || null;
    } catch {
      return val || null;
    }
  }
  return null;
}

async function resolveWsTokenUserId(token: string | null | undefined): Promise<string | undefined> {
  if (!token) return undefined;
  const payload = verifySessionToken(token);
  if (!payload || payload.stage !== 'full') return undefined;
  const dbSess = await getSessionByTokenDb(token).catch(() => null);
  if (!dbSess || dbSess.stage !== 'full') return undefined;
  return store.users[dbSess.userId] ? dbSess.userId : undefined;
}

async function bootstrap() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '10mb' }));

  app.use('/api', createApiRouter());

  const vitePromise = !isProd
    ? createViteServer({
        server: { middlewareMode: true, hmr: false, ws: false, watch: null },
        appType: 'spa',
      }).catch((err) => {
        console.error('Vite dev middleware failed to initialize:', err);
        throw err;
      })
    : null;

  if (vitePromise) {
    app.use((req, res, next) => {
      vitePromise
        .then((vite) => {
          vite.middlewares(req, res, next);
        })
        .catch(next);
    });
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('error', (err) => {
    console.error('WebSocketServer error:', err);
  });

  const wsAliveMap = new WeakMap<object, boolean>();

  wss.on('connection', (ws, req) => {
    wsAliveMap.set(ws, true);
    reconcileSchedulersNow();
    const client = registerWsClient(ws);

    const cookieToken = extractCookieToken(req.headers.cookie);
    if (cookieToken) {
      void resolveWsTokenUserId(cookieToken).then((uid) => {
        if (uid) updateWsClientUser(client, uid);
      });
    }

    ws.on('pong', () => {
      wsAliveMap.set(ws, true);
    });

    ws.on('error', () => {
      unregisterWsClient(client);
    });

    try {
      if (ws.readyState === 1) {
        ws.send(
          JSON.stringify({
            event: 'init',
            data: {
              onlineCount: getOnlineUserCount(),
              rainConfig: store.rainConfig,
              siteSettings: store.rainConfig.siteSettings || DEFAULT_SITE_SETTINGS,
              promoBanners: store.promoBanners,
              depositCurrencies: store.depositCurrencies,
              currentRainRound: store.currentRainRound,
              nextRainAt: store.nextRainAt,
              rainHistory: store.rainHistory.slice(0, 10),
              currentWagerRainRound: store.currentWagerRainRound,
              nextWagerRainAt: store.nextWagerRainAt,
              wagerRainHistory: store.wagerRainHistory.slice(0, 10),
              coinDrops: (store.coinDrops || []).slice(0, 15),
              triviaDrops: (store.triviaDrops || []).slice(0, 15).map(sanitizeTriviaForClient),
              wagerRaces: getWagerRaceSummaries(),
              chatMessages: store.chatMessages.slice(-80),
              pinnedChatMessage: getPinnedChatMessage(),
              serverBootId: SERVER_BOOT_ID,
              recentBets: store.bets.slice(0, 40),
            },
          })
        );
      }
    } catch {
      // Ignore transient socket close during init frame
    }

    ws.on('message', (raw) => {
      wsAliveMap.set(ws, true);
      try {
        const msg = JSON.parse(raw.toString()) as { type?: string; token?: string };
        if (msg.type === 'ping') {
          reconcileSchedulersNow();
          if (ws.readyState === 1) {
            ws.send(JSON.stringify({ event: 'pong', data: { ts: Date.now() } }));
          }
          return;
        }
        if (msg.type === 'auth') {
          const candidateToken = msg.token || extractCookieToken(req.headers.cookie);
          if (!candidateToken) {
            updateWsClientUser(client, undefined);
            return;
          }
          void resolveWsTokenUserId(candidateToken).then((uid) => {
            updateWsClientUser(client, uid);
          });
        }
      } catch {
        // Ignore malformed socket frames
      }
    });

    ws.on('close', () => {
      unregisterWsClient(client);
    });
  });

  const wsHeartbeatTimer = setInterval(() => {
    for (const ws of wss.clients) {
      if (wsAliveMap.get(ws) === false) {
        try {
          ws.terminate();
        } catch {
          // Ignore terminate errors
        }
        continue;
      }
      wsAliveMap.set(ws, false);
      try {
        if (ws.readyState === 1) ws.ping();
      } catch {
        // Ignore ping errors
      }
    }
  }, 25_000);
  wss.on('close', () => clearInterval(wsHeartbeatTimer));

  await ensureDbLoaded();
  await deleteExpiredSessionsDb();
  setInterval(() => {
    void deleteExpiredSessionsDb();
  }, 15 * 60_000);

  startRainScheduler();
  startOnchainDepositWatcher();

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Valence server listening on http://0.0.0.0:${PORT}`);
  });
}

bootstrap().catch((err) => {
  console.error('Failed to start Valence server:', err);
  process.exit(1);
});
