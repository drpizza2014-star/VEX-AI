import { getApp, getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type Auth,
  type User,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

export const WORKSPACE_SCOPES = [
  'https://www.googleapis.com/auth/drive.file',
] as const;

export const SIGNUP_GOOGLE_SCOPES = [
  'https://www.googleapis.com/auth/userinfo.email',
  'https://www.googleapis.com/auth/gmail.send',
] as const;

let firebaseApp: FirebaseApp | null = null;
let firebaseAuthInstance: Auth | null = null;
let firebaseInitError: string | null = null;

try {
  firebaseApp = getApps().length ? getApp() : initializeApp(firebaseConfig);
  firebaseAuthInstance = getAuth(firebaseApp);
} catch (err: unknown) {
  firebaseInitError =
    err instanceof Error ? err.message : 'Firebase authentication could not be initialized.';
  console.error('[Crust AI] Firebase init failed:', firebaseInitError);
}

export const firebaseAuth = firebaseAuthInstance;
export const googleIdentityProvider = new GoogleAuthProvider();
googleIdentityProvider.setCustomParameters({ prompt: 'select_account' });

export const googleSignupProvider = new GoogleAuthProvider();
for (const scope of SIGNUP_GOOGLE_SCOPES) {
  googleSignupProvider.addScope(scope);
}
googleSignupProvider.setCustomParameters({ prompt: 'select_account' });

export const googleAuthProvider = new GoogleAuthProvider();
for (const scope of WORKSPACE_SCOPES) {
  googleAuthProvider.addScope(scope);
}
googleAuthProvider.setCustomParameters({ prompt: 'select_account' });

// Keep Google Workspace OAuth access tokens strictly in memory (never localStorage/sessionStorage)
let cachedDriveAccessToken: string | null = null;
let cachedGmailSendToken: string | null = null;

if (firebaseAuth) {
  onAuthStateChanged(firebaseAuth, (user) => {
    if (!user) {
      cachedDriveAccessToken = null;
      cachedGmailSendToken = null;
    }
  });
}

export function getFirebaseInitError(): string | null {
  return firebaseInitError;
}

export async function signInWithGoogleIdentity(): Promise<{
  user: User;
  idToken: string;
}> {
  if (!firebaseAuth) {
    throw new Error(firebaseInitError || 'Google sign-in is unavailable in this environment.');
  }
  const result = await signInWithPopup(firebaseAuth, googleIdentityProvider);
  const idToken = await result.user.getIdToken();
  return {
    user: result.user,
    idToken,
  };
}

export async function signInWithGoogleSignup(): Promise<{
  user: User;
  idToken: string;
  accessToken: string | null;
}> {
  if (!firebaseAuth) {
    throw new Error(firebaseInitError || 'Google sign-in is unavailable in this environment.');
  }
  const result = await signInWithPopup(firebaseAuth, googleSignupProvider);
  const credential = GoogleAuthProvider.credentialFromResult(result);
  if (credential?.accessToken) {
    cachedGmailSendToken = credential.accessToken;
  }
  const idToken = await result.user.getIdToken();
  return {
    user: result.user,
    idToken,
    accessToken: credential?.accessToken ?? cachedGmailSendToken,
  };
}

export function getGmailSignupAccessToken(): string | null {
  return cachedGmailSendToken;
}

export function clearGmailSignupAccessToken(): void {
  cachedGmailSendToken = null;
}

export async function signInWithGoogleWorkspace(): Promise<{
  user: User;
  accessToken: string | null;
}> {
  if (!firebaseAuth) {
    throw new Error(firebaseInitError || 'Google sign-in is unavailable in this environment.');
  }
  const result = await signInWithPopup(firebaseAuth, googleAuthProvider);
  const credential = GoogleAuthProvider.credentialFromResult(result);
  if (credential?.accessToken) {
    cachedDriveAccessToken = credential.accessToken;
  }
  return {
    user: result.user,
    accessToken: cachedDriveAccessToken,
  };
}

export async function signOutFirebaseAccount(): Promise<void> {
  cachedDriveAccessToken = null;
  cachedGmailSendToken = null;
  if (!firebaseAuth) return;
  await signOut(firebaseAuth).catch(() => {});
}

export function getDriveAccessToken(): string | null {
  return cachedDriveAccessToken;
}

export function clearDriveAccessToken(): void {
  cachedDriveAccessToken = null;
}
