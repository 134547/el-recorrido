// Session Bearer token kept strictly in JS memory (never localStorage/sessionStorage)
let sessionToken: string | null = null;

export function setSessionToken(token: string | null): void {
  sessionToken = token;
}

export function getSessionToken(): string | null {
  return sessionToken;
}

export async function getAuthBearerHeaders(): Promise<Record<string, string>> {
  return sessionToken ? { Authorization: `Bearer ${sessionToken}` } : {};
}

async function request<T>(method: string, url: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = {};
  if (sessionToken) {
    headers.Authorization = `Bearer ${sessionToken}`;
  }
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  const fetchOptions: RequestInit = {
    method,
    headers,
    credentials: 'same-origin',
    body: body !== undefined ? JSON.stringify(body) : undefined,
  };
  let resp = await fetch(url, fetchOptions);
  // Retry once on transient cold-start/gateway errors
  if (resp.status === 502 || resp.status === 503 || resp.status === 504) {
    await new Promise((r) => setTimeout(r, 800));
    resp = await fetch(url, fetchOptions);
  }
  const contentType = resp.headers.get('content-type') || '';
  const data = contentType.includes('application/json')
    ? ((await resp.json().catch(() => ({}))) as Record<string, unknown>)
    : ({} as Record<string, unknown>);
  if (!resp.ok) {
    if (resp.status === 404 && !data.error) {
      const host = typeof window !== 'undefined' ? window.location.host : 'current host';
      throw new Error(
        `Backend API not reachable on ${host}${url} (HTTP 404). Open the active Live Preview URL or republish the full-stack app.`,
      );
    }
    throw new Error(String(data.error || `Request failed (HTTP ${resp.status}) on ${url}.`));
  }
  if (!contentType.includes('application/json')) {
    const host = typeof window !== 'undefined' ? window.location.host : 'current host';
    throw new Error(
      `Unexpected response from ${host}${url} (expected JSON). Refresh the page to restore your preview session.`,
    );
  }
  return data as T;
}

export function apiGet<T>(url: string): Promise<T> {
  return request<T>('GET', url);
}

export function apiPost<T>(url: string, body?: unknown): Promise<T> {
  return request<T>('POST', url, body ?? {});
}

export function apiPatch<T>(url: string, body?: unknown): Promise<T> {
  return request<T>('PATCH', url, body ?? {});
}

export function apiPut<T>(url: string, body?: unknown): Promise<T> {
  return request<T>('PUT', url, body ?? {});
}

export function apiDelete<T>(url: string): Promise<T> {
  return request<T>('DELETE', url);
}
