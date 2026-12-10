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
  registerWsClient,
  startRainScheduler,
  unregisterWsClient,
  updateWsClientUser,
} from './server/rainEngine.ts';
import { startOnchainDepositWatcher } from './server/onchainVerifier.ts';
import {
  getPinnedChatMessage,
  hydratePublicStoreFromFirestore,
  sanitizeTriviaForClient,
  SERVER_BOOT_ID,
  store,
} from './server/store.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = 3000;
const isProd = process.env.NODE_ENV === 'production';

async function bootstrap() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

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

  wss.on('connection', (ws) => {
    const client = registerWsClient(ws);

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
      try {
        const msg = JSON.parse(raw.toString()) as { type?: string; token?: string };
        if (msg.type === 'auth') {
          if (!msg.token) {
            updateWsClientUser(client, undefined);
            return;
          }
          const payload = verifySessionToken(msg.token);
          if (payload && payload.stage === 'full' && store.users[payload.userId]) {
            updateWsClientUser(client, payload.userId);
          } else {
            updateWsClientUser(client, undefined);
          }
        }
      } catch {
        // Ignore malformed socket frames
      }
    });

    ws.on('close', () => {
      unregisterWsClient(client);
    });
  });

  await hydratePublicStoreFromFirestore();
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
