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
  let resp = await fetch(url, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  // Retry once on transient cold-start/gateway errors
  if (resp.status === 502 || resp.status === 503 || resp.status === 504) {
    await new Promise((r) => setTimeout(r, 800));
    resp = await fetch(url, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  }
  const data = (await resp.json().catch(() => ({}))) as Record<string, unknown>;
  if (!resp.ok) {
    if (resp.status === 404 && !data.error) {
      throw new Error(
        `Server not reachable on ${url} (HTTP 404). Refresh the Live Preview or republish the app to activate the backend.`,
      );
    }
    throw new Error(String(data.error || `Request failed (HTTP ${resp.status}) on ${url}.`));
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
