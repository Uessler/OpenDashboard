import { afterEach, describe, expect, it, vi } from 'vitest';
import { apiClient, setUnauthorizedHandler } from './client';
import { CSRF_HEADER_NAME } from './csrf';

describe('apiClient middleware', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('attaches X-XSRF-TOKEN on non-GET requests and omits it on GET', async () => {
    document.cookie = 'XSRF-TOKEN=csrf-secret-value; path=/';

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const request = input as Request;
      if (request.method === 'GET') {
        expect(request.headers.get(CSRF_HEADER_NAME)).toBeNull();
        return new Response(
          JSON.stringify({
            id: '01950000-0000-7000-8000-000000000001',
            email: 'ada@example.com',
            name: 'Ada Lovelace',
            avatarUrl: null,
            locale: 'pt-BR',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }

      expect(request.headers.get(CSRF_HEADER_NAME)).toBe('csrf-secret-value');
      return new Response(
        JSON.stringify({
          id: '01950000-0000-7000-8000-000000000001',
          email: 'ada@example.com',
          name: 'Ada Lovelace',
          avatarUrl: null,
          locale: 'pt-BR',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });

    await apiClient.GET('/api/me');
    await apiClient.POST('/api/dev/login', {
      body: { email: 'ada@example.com', name: 'Ada Lovelace' },
    });

    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it('bootstraps CSRF cookie before non-GET when cookie is missing without triggering 401 handler', async () => {
    const onUnauthorized = vi.fn();
    setUnauthorizedHandler(onUnauthorized);

    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (input, init) => {
        const url = typeof input === 'string' ? input : (input as Request).url;
        const method =
          typeof input === 'string' ? (init?.method ?? 'GET') : (input as Request).method;

        if (url.endsWith('/api/me') && method === 'GET') {
          document.cookie = 'XSRF-TOKEN=rotated-csrf-token; path=/';
          return new Response(null, { status: 401 });
        }

        if (url.endsWith('/logout') && method === 'POST') {
          const request = input as Request;
          expect(request.headers.get(CSRF_HEADER_NAME)).toBe('rotated-csrf-token');
          return new Response(null, { status: 204 });
        }

        throw new Error(`Unexpected request: ${method} ${url}`);
      });

    const result = await apiClient.POST('/logout');

    expect(result.response.status).toBe(204);
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(onUnauthorized).not.toHaveBeenCalled();
  });

  it('invokes unauthorized handler on 401 response', async () => {
    const onUnauthorized = vi.fn();
    setUnauthorizedHandler(onUnauthorized);

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          status: 401,
          title: 'Unauthorized',
        }),
        { status: 401, headers: { 'Content-Type': 'application/problem+json' } },
      ),
    );

    const result = await apiClient.GET('/api/me');
    expect(result.response.status).toBe(401);
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
  });
});
