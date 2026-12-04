import createClient, { type Middleware } from 'openapi-fetch';
import { CSRF_HEADER_NAME, ensureCsrfToken, isSafeHttpMethod } from './csrf';
import type { paths } from './schema';

export type UnauthorizedHandler = (requestUrl: string) => void;

const defaultUnauthorizedHandler: UnauthorizedHandler = () => {
  if (typeof window !== 'undefined' && window.location.pathname !== '/login') {
    window.location.assign('/login');
  }
};

let unauthorizedHandler: UnauthorizedHandler = defaultUnauthorizedHandler;

export function setUnauthorizedHandler(handler: UnauthorizedHandler): () => void {
  unauthorizedHandler = handler;
  return () => {
    if (unauthorizedHandler === handler) {
      unauthorizedHandler = defaultUnauthorizedHandler;
    }
  };
}

export function resetUnauthorizedHandler(): void {
  unauthorizedHandler = defaultUnauthorizedHandler;
}

export function resolveSameOriginBaseUrl(): string {
  if (
    typeof window !== 'undefined' &&
    window.location.origin &&
    window.location.origin !== 'null'
  ) {
    return window.location.origin;
  }
  return '';
}

export function notifyUnauthorized(requestUrl: string): void {
  unauthorizedHandler(requestUrl);
}

const csrfMiddleware: Middleware = {
  async onRequest({ request }) {
    if (!isSafeHttpMethod(request.method)) {
      const token = await ensureCsrfToken(resolveSameOriginBaseUrl());
      if (token) {
        request.headers.set(CSRF_HEADER_NAME, token);
      }
    }
    return request;
  },
};

const unauthorizedMiddleware: Middleware = {
  onResponse({ request, response }) {
    if (response.status === 401) {
      unauthorizedHandler(request.url);
    }
    return response;
  },
};

export const apiClient = createClient<paths>({
  baseUrl: resolveSameOriginBaseUrl(),
  credentials: 'same-origin',
  fetch: (request) => globalThis.fetch(request),
});

apiClient.use(csrfMiddleware);
apiClient.use(unauthorizedMiddleware);
