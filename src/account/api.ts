interface ErrorPayload {
  error?: string;
  detail?: string;
}

const configuredApiEntry = import.meta.env.VITE_API_URL?.trim();

export function apiUrl(path: string): string {
  const entry = configuredApiEntry || `${import.meta.env.BASE_URL}api/index.php`;
  const url = new URL(entry, window.location.href);
  const [routePath, routeQuery = ''] = path.split('?');
  url.searchParams.set('route', routePath.startsWith('/') ? routePath : `/${routePath}`);
  new URLSearchParams(routeQuery).forEach((value, key) => url.searchParams.set(key, value));
  return url.toString();
}

export async function apiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !(init.body instanceof Blob) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const response = await fetch(apiUrl(path), {
    ...init,
    headers,
    credentials: 'same-origin',
  });
  const isJson = response.headers.get('content-type')?.includes('application/json');
  const payload = isJson ? ((await response.json()) as T & ErrorPayload) : null;
  if (!response.ok) {
    throw new Error(payload?.error ?? payload?.detail ?? `Request failed with status ${response.status}.`);
  }
  return payload as T;
}
