# Deploying on Vercel

This project uses Vite for the browser app and an Express API. The
`api/[...path].ts` entry exposes the Express API as a Vercel Function so
requests such as `/api/auth/login` reach the backend instead of returning a
static-file 404.

## Vercel settings

- Framework preset: **Vite**
- Build command: `npm run build`
- Output directory: `dist`
- Root directory: the repository root

Add these environment variables for **Production** and **Preview**, then
redeploy:

- `SQL_HOST`, `SQL_USER`, `SQL_PASSWORD`, `SQL_DB_NAME`: credentials for the
  app's PostgreSQL database. Use a managed PostgreSQL provider reachable from
  Vercel.
- `SESSION_SECRET`: a stable, private random value of at least 32 characters.
- `VITE_DISABLE_WEBSOCKETS`: `true` (applies to the frontend build).

Before the first deployment, create the app's tables by running
`npx drizzle-kit push` with `SQL_HOST`, `SQL_DB_NAME`, `SQL_ADMIN_USER`, and
`SQL_ADMIN_PASSWORD` set for your database. The admin credentials can match
the runtime database user if that user is allowed to create tables.

Firebase's browser configuration is read from `firebase-applet-config.json`.
In Firebase Authentication, add the production and Vercel preview domains to
the authorized domains list.

## Runtime limitations

Vercel Functions do not keep this app's Express process running between
requests. Setting `VITE_DISABLE_WEBSOCKETS=true` prevents the client from
trying to connect to the unsupported `/ws` endpoint and uses periodic API
refreshes instead. Background schedulers and real-time delivery will not
behave exactly as they do on a continuously running Node server. For all
real-time features, run the existing `npm start` server on a host that
supports persistent Node processes and WebSockets.
