import { getCachedGoogleAccessToken, getFirebaseIdToken } from './firebase';

let activeActAsUserId: string | null = null;

export function setActAsUserId(userId: string | null) {
  activeActAsUserId = userId;
}

export function getActAsUserId(): string | null {
  return activeActAsUserId;
}

export async function apiFetch<T = unknown>(
  url: string,
  options: RequestInit & { googleAccessTokenOverride?: string } = {}
): Promise<T> {
  const idToken = await getFirebaseIdToken();
  const headers = new Headers(options.headers || {});

  if (idToken) {
    headers.set('Authorization', `Bearer ${idToken}`);
  }
  const driveToken = options.googleAccessTokenOverride || getCachedGoogleAccessToken();
  if (driveToken) {
    headers.set('X-Google-Access-Token', driveToken);
  }
  if (activeActAsUserId) {
    headers.set('X-Act-As-User-Id', activeActAsUserId);
  }
  if (options.body && !(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const response = await fetch(url, {
    ...options,
    headers,
  });

  if (!response.ok) {
    let errMsg = `Request failed (${response.status})`;
    try {
      const parsed = await response.json();
      if (parsed?.error) errMsg = parsed.error;
    } catch {
      // ignore JSON parse failure
    }
    throw new Error(errMsg);
  }

  const contentType = response.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    return (await response.json()) as T;
  }
  return (await response.blob()) as unknown as T;
}
