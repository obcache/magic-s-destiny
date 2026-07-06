interface ErrorPayload {
  error?: string;
  detail?: string;
}

export async function apiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !(init.body instanceof Blob) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const response = await fetch(`/api${path}`, {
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
