import { beforeEach, describe, expect, it } from 'vitest';
import {
  consumePostLoginRedirect,
  peekPostLoginRedirect,
  savePostLoginRedirect,
} from './redirectStorage';

describe('redirectStorage', () => {
  beforeEach(() => {
    sessionStorage.clear();
  });

  it('saves, peeks, and consumes valid internal paths', () => {
    savePostLoginRedirect('/invite/token-123');
    expect(peekPostLoginRedirect()).toBe('/invite/token-123');
    expect(consumePostLoginRedirect()).toBe('/invite/token-123');
    expect(peekPostLoginRedirect()).toBeNull();
  });

  it('rejects external URLs, protocol-relative URLs, and /login', () => {
    savePostLoginRedirect('https://evil.example/phish');
    expect(peekPostLoginRedirect()).toBeNull();

    savePostLoginRedirect('//evil.example/phish');
    expect(peekPostLoginRedirect()).toBeNull();

    savePostLoginRedirect('/login');
    expect(peekPostLoginRedirect()).toBeNull();
  });
});
