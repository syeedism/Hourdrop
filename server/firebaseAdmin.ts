import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getApps, getApp, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const configPath = path.resolve(__dirname, '..', 'firebase-applet-config.json');

let projectId = '';
try {
  const raw = fs.readFileSync(configPath, 'utf8');
  const parsed = JSON.parse(raw) as { projectId?: string };
  if (parsed.projectId && parsed.projectId !== 'remixed-project-id') {
    projectId = parsed.projectId;
  }
} catch {
  // Handled gracefully if config file is missing during initial check
}

function getFirebaseAdminApp() {
  if (!projectId) {
    throw new Error('Firebase projectId is not configured in firebase-applet-config.json');
  }
  return getApps().length > 0 ? getApp() : initializeApp({ projectId });
}

export async function verifyFirebaseGoogleToken(idToken: string) {
  const app = getFirebaseAdminApp();
  const decoded = await getAuth(app).verifyIdToken(idToken);
  return decoded;
}
