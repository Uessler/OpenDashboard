const POST_LOGIN_REDIRECT_KEY = 'opendashboard.postLoginRedirect';

function isSafeInternalPath(path: string): boolean {
  return path.startsWith('/') && !path.startsWith('//') && path !== '/login';
}

export function savePostLoginRedirect(path: string): void {
  if (!isSafeInternalPath(path) || typeof sessionStorage === 'undefined') {
    return;
  }
  try {
    sessionStorage.setItem(POST_LOGIN_REDIRECT_KEY, path);
  } catch {
    // Ignore storage quota / privacy mode errors.
  }
}

export function peekPostLoginRedirect(): string | null {
  if (typeof sessionStorage === 'undefined') {
    return null;
  }
  try {
    const stored = sessionStorage.getItem(POST_LOGIN_REDIRECT_KEY);
    return stored && isSafeInternalPath(stored) ? stored : null;
  } catch {
    return null;
  }
}

export function clearPostLoginRedirect(): void {
  if (typeof sessionStorage !== 'undefined') {
    try {
      sessionStorage.removeItem(POST_LOGIN_REDIRECT_KEY);
    } catch {
      // Ignore storage errors.
    }
  }
}

export function consumePostLoginRedirect(): string | null {
  const path = peekPostLoginRedirect();
  clearPostLoginRedirect();
  return path;
}
