import { getCachedGoogleAccessToken, getFirebaseIdToken } from './firebase';

let activeActAsUserId: string | null = null;
// Custom password-session token is stored strictly in JS memory (never localStorage/sessionStorage)
let activeCustomSessionToken: string | null = null;

export function setActAsUserId(userId: string | null) {
  activeActAsUserId = userId;
}

export function getActAsUserId(): string | null {
  return activeActAsUserId;
}

export function setCustomSessionToken(token: string | null) {
  activeCustomSessionToken = token;
}

export function getCustomSessionToken(): string | null {
  return activeCustomSessionToken;
}

export async function apiFetch<T = unknown>(
  url: string,
  options: RequestInit & { googleAccessTokenOverride?: string } = {}
): Promise<T> {
  const bearerToken = activeCustomSessionToken || (await getFirebaseIdToken());
  const headers = new Headers(options.headers || {});

  if (bearerToken) {
    headers.set('Authorization', `Bearer ${bearerToken}`);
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
    let errMsg =
      response.status === 405
        ? 'API server is not active on this URL (HTTP 405). Please open SEVA MIS on the active app server URL or redeploy the backend.'
        : `Request failed (${response.status})`;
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
