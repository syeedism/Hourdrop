import { getApps, getApp, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import firebaseConfig from '../firebase-applet-config.json' with { type: 'json' };

const projectId =
  firebaseConfig.projectId && firebaseConfig.projectId !== 'remixed-project-id'
    ? firebaseConfig.projectId
    : '';

function getFirebaseAdminApp() {
  if (!projectId) {
    throw new Error('Firebase projectId is not configured in firebase-applet-config.json');
  }
  return getApps().length > 0 ? getApp() : initializeApp({ projectId });
}

export const adminAuth = projectId ? getAuth(getFirebaseAdminApp()) : null;

export async function verifyFirebaseGoogleToken(idToken: string) {
  const app = getFirebaseAdminApp();
  const decoded = await getAuth(app).verifyIdToken(idToken);
  return decoded;
}
