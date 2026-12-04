export const CSRF_COOKIE_NAME = 'XSRF-TOKEN';
export const CSRF_HEADER_NAME = 'X-XSRF-TOKEN';

const SAFE_HTTP_METHODS = new Set(['GET', 'HEAD', 'OPTIONS', 'TRACE']);

let inflightCsrfBootstrap: Promise<string | null> | null = null;

export function isSafeHttpMethod(method: string): boolean {
  return SAFE_HTTP_METHODS.has(method.toUpperCase());
}

export function getCsrfToken(cookieString?: string): string | null {
  const source = cookieString ?? (typeof document !== 'undefined' ? document.cookie : '');
  if (!source) {
    return null;
  }

  const cookies = source.split(';');
  for (const rawCookie of cookies) {
    const trimmed = rawCookie.trim();
    if (!trimmed) {
      continue;
    }
    const separatorIndex = trimmed.indexOf('=');
    if (separatorIndex === -1) {
      continue;
    }
    const name = trimmed.slice(0, separatorIndex).trim();
    if (name === CSRF_COOKIE_NAME) {
      const value = trimmed.slice(separatorIndex + 1).trim();
      if (!value) {
        return null;
      }
      try {
        return decodeURIComponent(value);
      } catch {
        return value;
      }
    }
  }

  return null;
}

export async function ensureCsrfToken(baseUrl = ''): Promise<string | null> {
  const existing = getCsrfToken();
  if (existing) {
    return existing;
  }

  if (!inflightCsrfBootstrap) {
    inflightCsrfBootstrap = (async () => {
      try {
        await fetch(`${baseUrl}/api/me`, {
          method: 'GET',
          credentials: 'same-origin',
        });
      } catch {
        // Best-effort bootstrap; the subsequent mutating request will surface any failure.
      }
      return getCsrfToken();
    })().finally(() => {
      inflightCsrfBootstrap = null;
    });
  }

  return inflightCsrfBootstrap;
}
