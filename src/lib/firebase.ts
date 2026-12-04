import { initializeApp, getApps } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  type User,
} from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocFromServer,
  getFirestore,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Timestamp,
  type Unsubscribe,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const app = getApps().length ? getApps()[0] : initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId: string | undefined;
    email: string | null | undefined;
    emailVerified: boolean | undefined;
    isAnonymous: boolean | undefined;
    tenantId: string | null | undefined;
    providerInfo: {
      providerId: string;
      displayName: string | null;
      email: string | null;
      photoUrl: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData.map((provider) => ({
          providerId: provider.providerId,
          displayName: provider.displayName,
          email: provider.email,
          photoUrl: provider.photoURL,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
    // Skip logging for other errors, as this is simply a connection test.
  }
}
void testConnection();

export type PreferredLanguage = 'en' | 'mr' | 'hi';

export interface UserPreferenceDoc {
  userId: string;
  preferredLanguage: PreferredLanguage;
  defaultProjectId: string;
  autoSyncOnWifi: boolean;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export type NotificationStatus = 'unread' | 'read' | 'archived';

export interface ActivityNotificationDoc {
  id: string;
  userId: string;
  title: string;
  message: string;
  status: NotificationStatus;
  tags?: string[];
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

const VALID_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;

function sanitizeProjectId(value?: string): string {
  const trimmed = (value || 'all').trim().slice(0, 128);
  return VALID_ID_REGEX.test(trimmed) ? trimmed : 'all';
}

function sanitizeLanguage(value?: string): PreferredLanguage {
  if (value === 'mr' || value === 'hi' || value === 'en') {
    return value;
  }
  return 'en';
}

export async function saveUserPreferences(input: {
  preferredLanguage?: PreferredLanguage;
  defaultProjectId?: string;
  autoSyncOnWifi?: boolean;
}): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified || !VALID_ID_REGEX.test(user.uid)) {
    return;
  }
  const docPath = `userPreferences/${user.uid}`;
  const ref = doc(db, 'userPreferences', user.uid);
  try {
    const existingSnap = await getDoc(ref);
    if (existingSnap.exists()) {
      const current = existingSnap.data() as Partial<UserPreferenceDoc>;
      await updateDoc(ref, {
        preferredLanguage: sanitizeLanguage(input.preferredLanguage ?? current.preferredLanguage),
        defaultProjectId: sanitizeProjectId(input.defaultProjectId ?? current.defaultProjectId),
        autoSyncOnWifi:
          typeof input.autoSyncOnWifi === 'boolean'
            ? input.autoSyncOnWifi
            : Boolean(current.autoSyncOnWifi ?? true),
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        userId: user.uid,
        preferredLanguage: sanitizeLanguage(input.preferredLanguage),
        defaultProjectId: sanitizeProjectId(input.defaultProjectId),
        autoSyncOnWifi: input.autoSyncOnWifi ?? true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, docPath);
  }
}

export function subscribeUserPreferences(
  onData: (prefs: UserPreferenceDoc | null) => void
): Unsubscribe {
  const user = auth.currentUser;
  if (!user || !user.emailVerified || !VALID_ID_REGEX.test(user.uid)) {
    return () => {};
  }
  const docPath = `userPreferences/${user.uid}`;
  const ref = doc(db, 'userPreferences', user.uid);
  return onSnapshot(
    ref,
    (snapshot) => {
      onData(snapshot.exists() ? (snapshot.data() as UserPreferenceDoc) : null);
    },
    (error) => {
      handleFirestoreError(error, OperationType.GET, docPath);
    }
  );
}

export function subscribeUserNotifications(
  onData: (items: ActivityNotificationDoc[]) => void
): Unsubscribe {
  const user = auth.currentUser;
  if (!user || !user.emailVerified || !VALID_ID_REGEX.test(user.uid)) {
    return () => {};
  }
  const colPath = 'activityNotifications';
  const q = query(collection(db, colPath), where('userId', '==', user.uid));
  return onSnapshot(
    q,
    (snapshot) => {
      const items: ActivityNotificationDoc[] = snapshot.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<ActivityNotificationDoc, 'id'>),
      }));
      onData(items);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, colPath);
    }
  );
}

export async function markNotificationStatus(
  notificationId: string,
  nextStatus: NotificationStatus
): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified || !VALID_ID_REGEX.test(notificationId)) {
    return;
  }
  const docPath = `activityNotifications/${notificationId}`;
  const ref = doc(db, 'activityNotifications', notificationId);
  try {
    await updateDoc(ref, {
      status: nextStatus,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, docPath);
  }
}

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
