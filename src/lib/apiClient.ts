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
  const resp = await fetch(url, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = (await resp.json().catch(() => ({}))) as Record<string, unknown>;
  if (!resp.ok) {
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
