import { initializeApp, getApps } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  type User,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

const app = getApps().length ? getApps()[0] : initializeApp(firebaseConfig);
export const auth = getAuth(app);

const SCOPES = ['https://www.googleapis.com/auth/drive.file'];

function buildGoogleProvider(includeDriveScope: boolean) {
  const provider = new GoogleAuthProvider();
  if (includeDriveScope) {
    for (const scope of SCOPES) {
      provider.addScope(scope);
    }
    provider.setCustomParameters({
      prompt: 'consent',
    });
  }
  return provider;
}

// Keep OAuth access token strictly in memory (never localStorage/sessionStorage)
let cachedGoogleAccessToken: string | null = null;
let isSigningIn = false;

export function getCachedGoogleAccessToken(): string | null {
  return cachedGoogleAccessToken;
}

export function clearCachedGoogleAccessToken(): void {
  cachedGoogleAccessToken = null;
}

export async function getFirebaseIdToken(forceRefresh = false): Promise<string | null> {
  const user = auth.currentUser;
  if (!user) return null;
  return await user.getIdToken(forceRefresh);
}

export function subscribeAuthState(
  onUser: (user: User | null) => void
): () => void {
  return onAuthStateChanged(auth, (user) => {
    if (!user && !isSigningIn) {
      cachedGoogleAccessToken = null;
    }
    onUser(user);
  });
}

function formatAuthError(error: unknown): Error {
  const code = (error as { code?: string })?.code || '';
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
    return new Error(
      'The Google sign-in window was closed before finishing. Please try again and complete sign-in inside the popup (if popups are blocked in this preview, open the app in a new tab).'
    );
  }
  if (code === 'auth/popup-blocked') {
    return new Error(
      'Your browser blocked the Google sign-in popup. Please allow popups for this site and try again.'
    );
  }
  if (code === 'auth/unauthorized-domain') {
    return new Error(
      'This preview domain is not authorized yet. Please reload or open the Development App URL directly.'
    );
  }
  return error instanceof Error ? error : new Error('Google sign-in failed. Please try again.');
}

/**
 * Primary Sign in with Google flow (fast sign-in; Google Drive permission is requested separately in Settings -> Google Drive).
 */
export async function googleSignIn(): Promise<{ user: User; googleAccessToken: string | null }> {
  isSigningIn = true;
  try {
    const provider = buildGoogleProvider(false);
    provider.setCustomParameters({ prompt: 'select_account' });
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (credential?.accessToken) {
      cachedGoogleAccessToken = credential.accessToken;
    }
    return {
      user: result.user,
      googleAccessToken: cachedGoogleAccessToken,
    };
  } catch (error) {
    throw formatAuthError(error);
  } finally {
    isSigningIn = false;
  }
}

/**
 * Dedicated Google Drive Connect popup for NGO Admins to obtain a fresh drive.file access token.
 */
export async function authorizeGoogleDrivePopup(): Promise<{
  email: string;
  accessToken: string;
}> {
  isSigningIn = true;
  try {
    const provider = buildGoogleProvider(true);
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Google Drive authorization did not return an access token. Please try again.');
    }
    cachedGoogleAccessToken = credential.accessToken;
    return {
      email: result.user.email || 'admin@ngo.org',
      accessToken: credential.accessToken,
    };
  } catch (error) {
    throw formatAuthError(error);
  } finally {
    isSigningIn = false;
  }
}

export async function logoutGoogle(): Promise<void> {
  cachedGoogleAccessToken = null;
  await auth.signOut();
}
