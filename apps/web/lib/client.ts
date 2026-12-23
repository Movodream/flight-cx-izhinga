export class ClientApiError extends Error {
  constructor(
    message: string,
    public readonly code: string,
    public readonly fieldErrors: Record<string, string> = {},
    public readonly problems: string[] = [],
  ) {
    super(message);
  }
}

/** Browser-side fetch for the admin API. Sends the user to sign-in when the session has ended. */
export async function apiFetch<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    // A file upload sets its own multipart header, so only plain bodies are marked as JSON.
    headers: {
      ...(init?.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
      ...init?.headers,
    },
  });
  if (res.status === 401) {
    window.location.assign('/login');
    throw new ClientApiError('Your session has ended. Sign in again.', 'UNAUTHENTICATED');
  }
  const body = (await res.json().catch(() => null)) as {
    error?: {
      message?: string;
      code?: string;
      fieldErrors?: Record<string, string>;
      problems?: string[];
    };
  } | null;
  if (!res.ok) {
    throw new ClientApiError(
      body?.error?.message ?? 'Something went wrong. Try again.',
      body?.error?.code ?? 'UNKNOWN',
      body?.error?.fieldErrors,
      body?.error?.problems,
    );
  }
  return body as T;
}
