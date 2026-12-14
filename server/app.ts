import express from 'express';
import type { Express, NextFunction, Request, Response } from 'express';
import { isPostgresConfigured, isServerlessRuntime } from '../src/db/index.ts';
import { flushLocalDbSync } from '../src/db/localStore.ts';
import { flushTrackedDbWrites } from '../src/db/writeTracker.ts';
import { createApiRouter } from './routes.ts';
import { ensureDbLoaded, persistPlatformStateNow } from './store.ts';

export function createApiApp(): Express {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '10mb' }));

  app.use('/api', async (req: Request, res: Response, next: NextFunction) => {
    const isHealthPath = req.path === '/health';
    try {
      await ensureDbLoaded();
    } catch (err) {
      if (!isHealthPath) {
        console.error('[API] Database initialization failed:', err);
        res.status(503).json({
          error: 'Database service temporarily unavailable. Please retry.',
        });
        return;
      }
    }

    if (isServerlessRuntime() && !isHealthPath) {
      const originalEnd = res.end.bind(res) as (...args: unknown[]) => Response;
      let flushed = false;
      let ending = false;

      res.end = ((...args: unknown[]) => {
        if (ending) {
          return originalEnd(...args);
        }
        ending = true;
        if (flushed) {
          return originalEnd(...args);
        }
        flushed = true;
        Promise.race([
          Promise.allSettled([
            persistPlatformStateNow(),
            flushTrackedDbWrites(3500),
            Promise.resolve().then(() => {
              if (!isPostgresConfigured()) {
                flushLocalDbSync();
              }
            }),
          ]),
          new Promise<void>((resolve) => {
            const t = setTimeout(resolve, 4000);
            t.unref?.();
          }),
        ]).finally(() => {
          originalEnd(...args);
        });
        return res;
      }) as typeof res.end;
    }

    next();
  });

  app.use('/api', createApiRouter());
  return app;
}
