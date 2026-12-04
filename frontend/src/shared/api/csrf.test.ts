import { afterEach, describe, expect, it, vi } from 'vitest';
import { ensureCsrfToken, getCsrfToken, isSafeHttpMethod } from './csrf';

describe('csrf helpers', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('extracts XSRF-TOKEN from cookie string', () => {
    expect(getCsrfToken('SESSION=abc; XSRF-TOKEN=token-123; theme=light')).toBe(
      'token-123',
    );
  });

  it('decodes URL-encoded cookie values including equals signs', () => {
    expect(getCsrfToken('XSRF-TOKEN=abc%3D%3Ddef%2B1')).toBe('abc==def+1');
    expect(getCsrfToken('XSRF-TOKEN=abc==def')).toBe('abc==def');
  });

  it('returns null when XSRF-TOKEN cookie is missing or empty', () => {
    expect(getCsrfToken('SESSION=abc')).toBeNull();
    expect(getCsrfToken('XSRF-TOKEN=')).toBeNull();
    expect(getCsrfToken('')).toBeNull();
  });

  it('classifies safe and mutating HTTP methods accurately', () => {
    expect(isSafeHttpMethod('GET')).toBe(true);
    expect(isSafeHttpMethod('get')).toBe(true);
    expect(isSafeHttpMethod('HEAD')).toBe(true);
    expect(isSafeHttpMethod('OPTIONS')).toBe(true);

    expect(isSafeHttpMethod('POST')).toBe(false);
    expect(isSafeHttpMethod('PUT')).toBe(false);
    expect(isSafeHttpMethod('PATCH')).toBe(false);
    expect(isSafeHttpMethod('DELETE')).toBe(false);
  });

  it('returns existing cookie without fetching in ensureCsrfToken', async () => {
    document.cookie = 'XSRF-TOKEN=existing-token; path=/';
    const fetchSpy = vi.spyOn(globalThis, 'fetch');

    await expect(ensureCsrfToken('http://localhost:5173')).resolves.toBe(
      'existing-token',
    );
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('bootstraps missing CSRF token via GET /api/me', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
      document.cookie = 'XSRF-TOKEN=fresh-token; path=/';
      return new Response(null, { status: 401 });
    });

    await expect(ensureCsrfToken('http://localhost:5173')).resolves.toBe('fresh-token');
    expect(fetchSpy).toHaveBeenCalledWith('http://localhost:5173/api/me', {
      method: 'GET',
      credentials: 'same-origin',
    });
  });
});
