/** Fetch-Hülle für die Bidrix-HTTP-API: Cookies, JSON, CSRF-Doppel-Submit, einheitliche Fehler. */

export interface ApiErrorDetail {
  path: string;
  message: string;
}

export class ApiError extends Error {
  readonly code: string;
  readonly status: number;
  readonly details?: ApiErrorDetail[];
  constructor(code: string, status: number, message: string, details?: ApiErrorDetail[]) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

const CSRF_COOKIE = 'bx_csrf';
const CSRF_HEADER = 'x-bidrix-csrf';
let fetchedToken: string | null = null;

/** Nur für Tests und nach Logout: vergisst den zuletzt geholten Token. */
export function resetCsrf(): void {
  fetchedToken = null;
}

function readCookie(name: string): string | null {
  for (const part of document.cookie.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) {
      const value = decodeURIComponent(v.join('='));
      return value || null;
    }
  }
  return null;
}

async function csrfToken(): Promise<string> {
  const fromCookie = readCookie(CSRF_COOKIE);
  if (fromCookie) return fromCookie;
  if (fetchedToken) return fetchedToken;
  const res = await send<{ token: string }>('GET', '/api/session/csrf');
  fetchedToken = res.token;
  return res.token;
}

function isDetails(v: unknown): v is ApiErrorDetail[] {
  return (
    Array.isArray(v) && v.every((d) => d !== null && typeof d === 'object' && 'path' in d && 'message' in d)
  );
}

async function toError(res: Response): Promise<ApiError> {
  let body: unknown;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  const e = (body as { error?: { code?: unknown; message?: unknown; details?: unknown } } | null)?.error;
  return new ApiError(
    typeof e?.code === 'string' ? e.code : `HTTP_${String(res.status)}`,
    res.status,
    typeof e?.message === 'string' ? e.message : res.statusText,
    isDetails(e?.details) ? e.details : undefined,
  );
}

async function send<T>(method: string, path: string, body?: unknown): Promise<T> {
  const headers = new Headers({ accept: 'application/json' });
  if (body !== undefined) headers.set('content-type', 'application/json');
  if (method !== 'GET') headers.set(CSRF_HEADER, await csrfToken());
  let res: Response;
  try {
    res = await fetch(path, {
      method,
      headers,
      credentials: 'same-origin',
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError('NETWORK', 0, 'Network error');
  }
  if (!res.ok) {
    const err = await toError(res);
    // Abgelaufener CSRF-Token (z. B. nach Login in anderem Tab): einmal frisch holen und wiederholen.
    if (err.code === 'CSRF' && method !== 'GET' && fetchedToken !== null) {
      fetchedToken = null;
      return send<T>(method, path, body);
    }
    throw err;
  }
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  return (text ? JSON.parse(text) : undefined) as T;
}

export const api = {
  get: <T>(path: string) => send<T>('GET', path),
  post: <T>(path: string, body?: unknown) => send<T>('POST', path, body),
  patch: <T>(path: string, body?: unknown) => send<T>('PATCH', path, body),
  put: <T>(path: string, body?: unknown) => send<T>('PUT', path, body),
  del: <T>(path: string) => send<T>('DELETE', path),
};
