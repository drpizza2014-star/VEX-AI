import { getApp, getApps, initializeApp, type FirebaseApp, type FirebaseOptions } from 'firebase/app';
import {
  browserLocalPersistence,
  browserPopupRedirectResolver,
  browserSessionPersistence,
  getAuth,
  getRedirectResult,
  GoogleAuthProvider,
  indexedDBLocalPersistence,
  initializeAuth,
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type Auth,
  type User,
} from 'firebase/auth';
import rawFirebaseConfig from '../../firebase-applet-config.json';
import {
  getBrowserStorageStatus,
  isEmbeddedIframe,
  isLocalFileContext,
} from './runtimeOrigin.ts';

export const WORKSPACE_SCOPES = [
  'https://www.googleapis.com/auth/drive.file',
] as const;

export const SIGNUP_GOOGLE_SCOPES = [
  'https://www.googleapis.com/auth/userinfo.email',
  'https://www.googleapis.com/auth/gmail.send',
] as const;

export type GoogleAuthFlowKind = 'login' | 'signup' | 'workspace';

const PENDING_REDIRECT_KEY = 'vex_google_redirect_flow_v1';
const PENDING_REDIRECT_TTL_MS = 10 * 60 * 1000;

interface PendingRedirectState {
  flow: GoogleAuthFlowKind;
  rememberMe: boolean;
  startedAt: number;
}

export type GoogleRedirectConsumptionResult =
  | { status: 'none' }
  | {
      status: 'success';
      flow: GoogleAuthFlowKind;
      rememberMe: boolean;
      user: User;
      idToken: string;
      accessToken: string | null;
    }
  | {
      status: 'error';
      flow: GoogleAuthFlowKind;
      error: unknown;
    };

function resolveFirebaseOptions(): { options: FirebaseOptions | null; validationError: string | null } {
  const apiKey = typeof rawFirebaseConfig.apiKey === 'string' ? rawFirebaseConfig.apiKey.trim() : '';
  const projectId =
    typeof rawFirebaseConfig.projectId === 'string' ? rawFirebaseConfig.projectId.trim() : '';
  const appId = typeof rawFirebaseConfig.appId === 'string' ? rawFirebaseConfig.appId.trim() : '';
  const configuredAuthDomain =
    typeof rawFirebaseConfig.authDomain === 'string' ? rawFirebaseConfig.authDomain.trim() : '';
  const envAuthDomain =
    typeof import.meta.env.VITE_FIREBASE_AUTH_DOMAIN === 'string'
      ? import.meta.env.VITE_FIREBASE_AUTH_DOMAIN.trim()
      : '';
  const authDomain = envAuthDomain || configuredAuthDomain;

  if (!apiKey || !projectId || !appId || !authDomain) {
    return {
      options: null,
      validationError: 'Firebase authentication configuration is incomplete.',
    };
  }
  if (projectId === 'remixed-project-id' || apiKey.includes('YOUR_')) {
    return {
      options: null,
      validationError: 'Firebase authentication is not provisioned for this project.',
    };
  }

  const options: FirebaseOptions = {
    apiKey,
    authDomain,
    projectId,
    appId,
  };
  if (typeof rawFirebaseConfig.storageBucket === 'string' && rawFirebaseConfig.storageBucket.trim()) {
    options.storageBucket = rawFirebaseConfig.storageBucket.trim();
  }
  if (
    typeof rawFirebaseConfig.messagingSenderId === 'string' &&
    rawFirebaseConfig.messagingSenderId.trim()
  ) {
    options.messagingSenderId = rawFirebaseConfig.messagingSenderId.trim();
  }
  if (typeof rawFirebaseConfig.measurementId === 'string' && rawFirebaseConfig.measurementId.trim()) {
    options.measurementId = rawFirebaseConfig.measurementId.trim();
  }

  return { options, validationError: null };
}

let firebaseApp: FirebaseApp | null = null;
let firebaseAuthInstance: Auth | null = null;
let firebaseInitError: string | null = null;
let resolvedAuthDomain = '';

const { options: validatedOptions, validationError } = resolveFirebaseOptions();
if (validationError || !validatedOptions) {
  firebaseInitError = validationError || 'Firebase authentication could not be initialized.';
  console.error('[VEX AI Auth] Invalid Firebase configuration:', firebaseInitError);
} else {
  resolvedAuthDomain = validatedOptions.authDomain || '';
  try {
    firebaseApp = getApps().length ? getApp() : initializeApp(validatedOptions);
    try {
      firebaseAuthInstance = initializeAuth(firebaseApp, {
        persistence: [
          indexedDBLocalPersistence,
          browserLocalPersistence,
          browserSessionPersistence,
        ],
        popupRedirectResolver: browserPopupRedirectResolver,
      });
    } catch {
      firebaseAuthInstance = getAuth(firebaseApp);
    }
  } catch (err: unknown) {
    firebaseInitError =
      err instanceof Error ? err.message : 'Firebase authentication could not be initialized.';
    console.error('[VEX AI Auth] Firebase init failed:', firebaseInitError);
  }
}

export const firebaseAuth = firebaseAuthInstance;
export const googleIdentityProvider = new GoogleAuthProvider();
googleIdentityProvider.addScope('email');
googleIdentityProvider.addScope('profile');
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
let googleAuthInFlight = false;
let redirectResultPromise: Promise<GoogleRedirectConsumptionResult> | null = null;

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

export function getConfiguredAuthDomain(): string {
  return resolvedAuthDomain;
}

export function isGoogleAuthInFlight(): boolean {
  return googleAuthInFlight;
}

function savePendingRedirectState(flow: GoogleAuthFlowKind, rememberMe = true): void {
  if (typeof window === 'undefined') return;
  const payload = JSON.stringify({
    flow,
    rememberMe,
    startedAt: Date.now(),
  } satisfies PendingRedirectState);
  try {
    window.sessionStorage.setItem(PENDING_REDIRECT_KEY, payload);
  } catch {
    // Ignore sessionStorage failures
  }
  try {
    window.localStorage.setItem(PENDING_REDIRECT_KEY, payload);
  } catch {
    // Ignore localStorage failures
  }
}

function consumePendingRedirectState(): PendingRedirectState | null {
  if (typeof window === 'undefined') return null;
  let raw: string | null = null;
  try {
    raw = window.sessionStorage.getItem(PENDING_REDIRECT_KEY);
    window.sessionStorage.removeItem(PENDING_REDIRECT_KEY);
  } catch {
    raw = null;
  }
  if (!raw) {
    try {
      raw = window.localStorage.getItem(PENDING_REDIRECT_KEY);
    } catch {
      raw = null;
    }
  }
  try {
    window.localStorage.removeItem(PENDING_REDIRECT_KEY);
  } catch {
    // Ignore removal error
  }
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<PendingRedirectState>;
    if (
      (parsed.flow === 'login' || parsed.flow === 'signup' || parsed.flow === 'workspace') &&
      typeof parsed.startedAt === 'number' &&
      Date.now() - parsed.startedAt <= PENDING_REDIRECT_TTL_MS
    ) {
      return {
        flow: parsed.flow,
        rememberMe: parsed.rememberMe !== false,
        startedAt: parsed.startedAt,
      };
    }
  } catch {
    // Ignore malformed pending redirect payload
  }
  return null;
}

function extractFirebaseErrorCode(err: unknown): string {
  if (typeof err === 'object' && err !== null && 'code' in err) {
    return String((err as { code?: unknown }).code || '').trim();
  }
  if (err instanceof Error) {
    const match = err.message.match(/auth\/[a-z0-9-]+/i);
    if (match) return match[0].toLowerCase();
  }
  return '';
}

function logFirebaseAuthDiagnostic(action: string, err: unknown): string {
  const code = extractFirebaseErrorCode(err);
  const message = err instanceof Error ? err.message : String(err ?? 'Unknown error');
  const origin = typeof window !== 'undefined' ? window.location.origin : 'ssr';
  console.error('[VEX AI Auth]', {
    action,
    code: code || 'unknown',
    message,
    origin,
    authDomain: resolvedAuthDomain || 'unset',
  });
  return code;
}

function shouldFallbackToRedirect(code: string): boolean {
  if (typeof window === 'undefined') return false;
  if (isLocalFileContext() || isEmbeddedIframe()) return false;
  return (
    code === 'auth/popup-blocked' ||
    code === 'auth/operation-not-supported-in-this-environment'
  );
}

export function formatFirebaseAuthError(err: unknown): {
  code: string;
  userMessage: string;
  showCookieHelp: boolean;
} {
  const code = extractFirebaseErrorCode(err).toLowerCase();
  const currentHost =
    typeof window !== 'undefined' && window.location.hostname
      ? window.location.hostname
      : 'this domain';

  if (code === 'auth/concurrent-request') {
    return {
      code,
      userMessage: 'Google sign-in is already in progress. Finish the open window or wait a moment.',
      showCookieHelp: false,
    };
  }
  if (code === 'auth/popup-closed-by-user') {
    return {
      code,
      userMessage: 'Google sign-in was cancelled before finishing.',
      showCookieHelp: false,
    };
  }
  if (code === 'auth/cancelled-popup-request') {
    return {
      code,
      userMessage: 'A Google sign-in window is already open. Complete it or try again.',
      showCookieHelp: false,
    };
  }
  if (code === 'auth/popup-blocked') {
    return {
      code,
      userMessage:
        'Your browser blocked the Google sign-in pop-up. Allow pop-ups for this site and try again.',
      showCookieHelp: false,
    };
  }
  if (code === 'auth/unauthorized-domain') {
    return {
      code,
      userMessage: `Google sign-in is not yet authorized for ${currentHost}. Add "${currentHost}" in Firebase Authentication → Settings → Authorized domains, or sign in with email below.`,
      showCookieHelp: false,
    };
  }
  if (code === 'auth/web-storage-unsupported' || code === 'auth/missing-initial-state') {
    const storageStatus = getBrowserStorageStatus();
    if (storageStatus.restricted) {
      return {
        code,
        userMessage:
          storageStatus.reason === 'local_file'
            ? 'Google sign-in cannot run from a local file. Open the hosted HTTPS app in your browser.'
            : 'Browser cookies or site storage are disabled in this window. Enable cookies and site data (or exit strict private mode) to sign in with Google.',
        showCookieHelp: true,
      };
    }
    return {
      code,
      userMessage:
        'Google sign-in could not verify browser session state across the redirect. Make sure third-party sign-in pop-ups or cookies are allowed and try again.',
      showCookieHelp: false,
    };
  }
  if (code === 'auth/network-request-failed') {
    return {
      code,
      userMessage: 'Network error while reaching Google sign-in. Check your connection and try again.',
      showCookieHelp: false,
    };
  }
  if (code === 'auth/invalid-action-code' || code === 'auth/expired-action-code') {
    return {
      code,
      userMessage: 'The sign-in action expired or is invalid. Please start Google sign-in again.',
      showCookieHelp: false,
    };
  }
  if (
    code === 'auth/operation-not-allowed' ||
    code === 'auth/configuration-not-found' ||
    code === 'auth/invalid-api-key' ||
    code === 'auth/app-not-authorized'
  ) {
    return {
      code,
      userMessage: `Google sign-in is not properly configured in Firebase (${code}). Verify Google provider settings in Firebase Console.`,
      showCookieHelp: false,
    };
  }
  if (code === 'auth/account-exists-with-different-credential') {
    return {
      code,
      userMessage:
        'An account with this email already exists using another sign-in method. Sign in with your email and password instead.',
      showCookieHelp: false,
    };
  }
  if (code === 'auth/user-disabled') {
    return {
      code,
      userMessage: 'This Google account has been disabled in authentication settings.',
      showCookieHelp: false,
    };
  }
  return {
    code: code || 'unknown',
    userMessage: 'Unable to reach Google sign-in right now. Please try again or use email sign-in.',
    showCookieHelp: false,
  };
}

export async function signInWithGoogleIdentity(options?: {
  rememberMe?: boolean;
}): Promise<{
  user?: User;
  idToken?: string;
  redirected?: boolean;
}> {
  if (!firebaseAuth) {
    throw new Error(firebaseInitError || 'Google sign-in is unavailable in this environment.');
  }
  if (googleAuthInFlight) {
    const busyErr = new Error('Google sign-in is already in progress.') as Error & { code?: string };
    busyErr.code = 'auth/concurrent-request';
    throw busyErr;
  }
  googleAuthInFlight = true;
  try {
    const result = await signInWithPopup(
      firebaseAuth,
      googleIdentityProvider,
      browserPopupRedirectResolver
    );
    const idToken = await result.user.getIdToken();
    return {
      user: result.user,
      idToken,
    };
  } catch (err: unknown) {
    const code = logFirebaseAuthDiagnostic('signInWithGoogleIdentity', err);
    if (shouldFallbackToRedirect(code)) {
      savePendingRedirectState('login', options?.rememberMe !== false);
      await signInWithRedirect(
        firebaseAuth,
        googleIdentityProvider,
        browserPopupRedirectResolver
      );
      return { redirected: true };
    }
    throw err;
  } finally {
    googleAuthInFlight = false;
  }
}

export async function signInWithGoogleSignup(): Promise<{
  user?: User;
  idToken?: string;
  accessToken?: string | null;
  redirected?: boolean;
}> {
  if (!firebaseAuth) {
    throw new Error(firebaseInitError || 'Google sign-in is unavailable in this environment.');
  }
  if (googleAuthInFlight) {
    const busyErr = new Error('Google sign-in is already in progress.') as Error & { code?: string };
    busyErr.code = 'auth/concurrent-request';
    throw busyErr;
  }
  googleAuthInFlight = true;
  try {
    const result = await signInWithPopup(
      firebaseAuth,
      googleSignupProvider,
      browserPopupRedirectResolver
    );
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
  } catch (err: unknown) {
    const code = logFirebaseAuthDiagnostic('signInWithGoogleSignup', err);
    if (shouldFallbackToRedirect(code)) {
      savePendingRedirectState('signup', true);
      await signInWithRedirect(
        firebaseAuth,
        googleSignupProvider,
        browserPopupRedirectResolver
      );
      return { redirected: true };
    }
    throw err;
  } finally {
    googleAuthInFlight = false;
  }
}

export function getGmailSignupAccessToken(): string | null {
  return cachedGmailSendToken;
}

export function clearGmailSignupAccessToken(): void {
  cachedGmailSendToken = null;
}

export async function signInWithGoogleWorkspace(): Promise<{
  user?: User;
  accessToken?: string | null;
  redirected?: boolean;
}> {
  if (!firebaseAuth) {
    throw new Error(firebaseInitError || 'Google sign-in is unavailable in this environment.');
  }
  if (googleAuthInFlight) {
    const busyErr = new Error('Google sign-in is already in progress.') as Error & { code?: string };
    busyErr.code = 'auth/concurrent-request';
    throw busyErr;
  }
  googleAuthInFlight = true;
  try {
    const result = await signInWithPopup(
      firebaseAuth,
      googleAuthProvider,
      browserPopupRedirectResolver
    );
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (credential?.accessToken) {
      cachedDriveAccessToken = credential.accessToken;
    }
    return {
      user: result.user,
      accessToken: cachedDriveAccessToken,
    };
  } catch (err: unknown) {
    const code = logFirebaseAuthDiagnostic('signInWithGoogleWorkspace', err);
    if (shouldFallbackToRedirect(code)) {
      savePendingRedirectState('workspace', true);
      await signInWithRedirect(
        firebaseAuth,
        googleAuthProvider,
        browserPopupRedirectResolver
      );
      return { redirected: true };
    }
    throw err;
  } finally {
    googleAuthInFlight = false;
  }
}

export function consumePendingGoogleRedirectResult(): Promise<GoogleRedirectConsumptionResult> {
  if (redirectResultPromise) {
    return redirectResultPromise;
  }
  redirectResultPromise = (async (): Promise<GoogleRedirectConsumptionResult> => {
    if (!firebaseAuth) {
      return { status: 'none' };
    }
    const pending = consumePendingRedirectState();
    try {
      const result = await getRedirectResult(firebaseAuth, browserPopupRedirectResolver);
      if (!result || !result.user) {
        return { status: 'none' };
      }
      const flow: GoogleAuthFlowKind = pending?.flow ?? 'login';
      const rememberMe = pending?.rememberMe !== false;
      const credential = GoogleAuthProvider.credentialFromResult(result);
      const accessToken = credential?.accessToken ?? null;
      if (flow === 'signup' && accessToken) {
        cachedGmailSendToken = accessToken;
      } else if (flow === 'workspace' && accessToken) {
        cachedDriveAccessToken = accessToken;
      }
      const idToken = await result.user.getIdToken();
      return {
        status: 'success',
        flow,
        rememberMe,
        user: result.user,
        idToken,
        accessToken,
      };
    } catch (err: unknown) {
      logFirebaseAuthDiagnostic('getRedirectResult', err);
      return {
        status: 'error',
        flow: pending?.flow ?? 'login',
        error: err,
      };
    }
  })();
  return redirectResultPromise;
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
