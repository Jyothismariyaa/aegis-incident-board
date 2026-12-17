/** Small wrapper around fetch: JSON in, JSON out, readable errors. */

export interface FieldError {
  field: string;
  message: string;
}

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public fieldErrors: FieldError[] = [],
  ) {
    super(message);
  }
}

async function request<T>(method: string, url: string, body?: unknown): Promise<T> {
  let res: Response;
  const isForm = body instanceof FormData;
  try {
    res = await fetch(url, {
      method,
      credentials: 'same-origin',
      // For a file upload the browser sets the multipart header itself.
      headers: body === undefined || isForm ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : isForm ? body : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, 'Cannot reach the server. Check your connection and try again.');
  }
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const details = Array.isArray(data.details) ? (data.details as FieldError[]) : [];
    throw new ApiError(res.status, data.error ?? fallbackMessage(res.status), details);
  }
  return data as T;
}

/** Used when the server sent no message of its own, for example when a proxy answers instead. */
function fallbackMessage(status: number): string {
  if (status === 502 || status === 503 || status === 504) {
    return 'The Aegis server is not responding. It may be starting or stopped; try again in a moment.';
  }
  if (status === 413) return 'That file is too large.';
  if (status === 429) return 'Too many attempts. Wait a minute and try again.';
  if (status >= 500) return 'Something went wrong on the server. Try again; if it keeps happening, check System status.';
  return `The request was refused (error ${status}).`;
}

export const api = {
  get: <T>(url: string) => request<T>('GET', url),
  post: <T>(url: string, body?: unknown) => request<T>('POST', url, body ?? {}),
  patch: <T>(url: string, body: unknown) => request<T>('PATCH', url, body),
  delete: <T>(url: string) => request<T>('DELETE', url),
  upload: <T>(url: string, form: FormData) => request<T>('POST', url, form),
};
