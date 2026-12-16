export const API_BASE_URL = import.meta.env.VITE_API_URL || '/api';

function readCookie(name: string): string {
  if (typeof document === 'undefined') return '';
  const match = document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]*)`));
  return match ? decodeURIComponent(match[1]) : '';
}

function csrfHeaders(method: string): Record<string, string> {
  if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(method.toUpperCase())) return {};
  const csrf = readCookie('dinecore_csrf');
  return csrf ? { 'X-CSRF-Token': csrf } : {};
}

let refreshPromise: Promise<boolean> | null = null;
async function tryRefresh(isPlatform: boolean): Promise<boolean> {
  if (refreshPromise) return refreshPromise;
  const endpoint = isPlatform ? '/platform/auth/refresh' : '/auth/refresh';
  refreshPromise = fetch(`${API_BASE_URL}${endpoint}`, {
    method: 'POST',
    credentials: 'include',
    headers: csrfHeaders('POST'),
  })
    .then((r) => r.ok)
    .catch(() => false)
    .finally(() => {
      refreshPromise = null;
    });
  return refreshPromise;
}

export async function apiFetch<T>(
  path: string,
  options: { method?: string; body?: unknown; token?: string } = {},
): Promise<T> {
  const method = (options.method || 'GET').toUpperCase();
  const buildHeaders = () => {
    const headers: Record<string, string> = { ...csrfHeaders(method) };
    if (options.body !== undefined) headers['Content-Type'] = 'application/json';
    if (options.token) headers.Authorization = `Bearer ${options.token}`;
    return headers;
  };
  const doFetch = () =>
    fetch(`${API_BASE_URL}${path}`, {
      method,
      credentials: 'include',
      headers: buildHeaders(),
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    });

  let response = await doFetch();
  const canRefresh =
    response.status === 401 &&
    !path.startsWith('/public') &&
    !path.endsWith('/auth/login') &&
    !path.endsWith('/auth/refresh');
  if (canRefresh && (await tryRefresh(path.startsWith('/platform')))) {
    response = await doFetch();
  }

  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'The request could not be completed.');
  return result as T;
}

export function apiRequest<T>(path: string, body: Record<string, unknown>): Promise<T> {
  return apiFetch<T>(path, { method: 'POST', body });
}

export async function apiUpload<T>(path: string, formData: FormData, token = ''): Promise<T> {
  const headers: Record<string, string> = { ...csrfHeaders('POST') };
  if (token) headers.Authorization = `Bearer ${token}`;
  const response = await fetch(`${API_BASE_URL}${path}`, {
    method: 'POST',
    credentials: 'include',
    headers,
    body: formData,
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'Upload could not be completed.');
  return result as T;
}

export async function apiDownload(path: string, token = '', filename: string): Promise<void> {
  const headers: Record<string, string> = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  const response = await fetch(`${API_BASE_URL}${path}`, {
    credentials: 'include',
    headers,
  });
  if (!response.ok) {
    const result = await response.json();
    throw new Error(result.error || 'Download could not be created.');
  }
  const url = URL.createObjectURL(await response.blob());
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}
