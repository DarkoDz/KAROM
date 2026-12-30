let currentCsrfToken: string | null = null;

export function setCsrfToken(token: string | null): void {
  currentCsrfToken = token;
}

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string
  ) {
    super(message);
  }
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const method = (options.method || 'GET').toUpperCase();
  const headers: Record<string, string> = {
    ...(options.body ? { 'Content-Type': 'application/json' } : {}),
    ...(options.headers as Record<string, string> | undefined),
  };

  if (!['GET', 'HEAD', 'OPTIONS'].includes(method) && currentCsrfToken) {
    headers['x-csrf-token'] = currentCsrfToken;
  }

  const res = await fetch(`/api${path}`, {
    ...options,
    headers,
    credentials: 'include',
  });

  if (res.status === 204) {
    return undefined as T;
  }

  const text = await res.text();
  let json: Record<string, unknown> | null = null;
  try {
    json = text ? (JSON.parse(text) as Record<string, unknown>) : null;
  } catch {
    json = null;
  }

  if (!res.ok) {
    const errMsg =
      typeof json?.error === 'string'
        ? json.error
        : json?.error
        ? JSON.stringify(json.error)
        : `Request failed with status ${res.status}`;
    throw new ApiError(res.status, errMsg);
  }

  return (json as T) ?? ({} as T);
}
