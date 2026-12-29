let memoryAuthToken: string | null = null;

export function setApiAuthToken(token: string | null) {
  memoryAuthToken = token;
}

export function getApiAuthToken(): string | null {
  return memoryAuthToken;
}

export class ApiError extends Error {
  status: number;
  issues?: Array<{ path: string; message: string }>;

  constructor(message: string, status: number, issues?: Array<{ path: string; message: string }>) {
    super(message);
    this.status = status;
    this.issues = issues;
  }
}

const DEFAULT_TIMEOUT_MS = 12000;

export async function apiRequest<T>(
  url: string,
  options: RequestInit = {},
): Promise<T> {
  const headers = new Headers(options.headers);
  if (!headers.has('Content-Type') && options.body && typeof options.body === 'string') {
    headers.set('Content-Type', 'application/json');
  }
  if (memoryAuthToken && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${memoryAuthToken}`);
  }

  const controller = new AbortController();
  const timeoutMs = Number((options as RequestInit & { timeout?: number }).timeout) || DEFAULT_TIMEOUT_MS;
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(url, {
      ...options,
      headers,
      credentials: 'include',
      signal: controller.signal,
    });

    const text = await res.text();
    let payload: unknown = null;
    if (text) {
      try {
        payload = JSON.parse(text);
      } catch {
        payload = null;
      }
    }

    if (!res.ok) {
      const errObj = payload as { error?: string; issues?: Array<{ path: string; message: string }> } | null;
      throw new ApiError(
        errObj?.error || `Request failed (${res.status})`,
        res.status,
        errObj?.issues,
      );
    }

    return payload as T;
  } finally {
    clearTimeout(timeoutId);
  }
}
