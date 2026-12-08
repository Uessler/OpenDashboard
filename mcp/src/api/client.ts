import createClient, { type Client } from 'openapi-fetch';
import type { components, paths } from './schema.d.ts';

export type Schemas = components['schemas'];
export type Api = Client<paths>;

/** A failed API call, carrying the ProblemDetail (RFC 9457) the backend returned. */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly retryAfterSeconds: number | null;
  readonly fieldErrors: unknown;

  constructor(status: number, code: string, detail: string, retryAfterSeconds: number | null, fieldErrors: unknown) {
    super(detail);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.retryAfterSeconds = retryAfterSeconds;
    this.fieldErrors = fieldErrors;
  }
}

/**
 * A typed client for the OpenDashboard API that acts as the token's owner.
 * The MCP service keeps nothing: it forwards the caller's own bearer token on every request.
 */
export function createApi(baseUrl: string, token: string, fetchImpl: typeof fetch = globalThis.fetch): Api {
  return createClient<paths>({
    baseUrl,
    fetch: (request) => fetchImpl(request),
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/json',
    },
  });
}

/** Unwraps an openapi-fetch result, turning any non-2xx response into an {@link ApiError}. */
export async function unwrap<T>(call: Promise<{ data?: T; error?: unknown; response: Response }>): Promise<T> {
  const { data, error, response } = await call;
  if (response.ok) {
    return data as T;
  }
  throw toApiError(response, error);
}

function toApiError(response: Response, body: unknown): ApiError {
  const problem = (typeof body === 'object' && body !== null ? body : {}) as Record<string, unknown>;
  const code = typeof problem.code === 'string' ? problem.code : `http.${response.status}`;
  const detail = typeof problem.detail === 'string'
    ? problem.detail
    : typeof problem.title === 'string' ? problem.title : response.statusText || 'Request failed.';
  const retryAfter = Number.parseInt(response.headers.get('Retry-After') ?? '', 10);
  return new ApiError(response.status, code, detail, Number.isFinite(retryAfter) ? retryAfter : null, problem.errors);
}
