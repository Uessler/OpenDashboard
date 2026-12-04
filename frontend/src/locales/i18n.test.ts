import { describe, expect, it } from 'vitest';
import enCommon from './en/common.json';
import { normalizeLanguage } from './i18n';
import ptBrCommon from './pt-BR/common.json';

function collectKeys(obj: Record<string, unknown>, prefix = ''): string[] {
  return Object.entries(obj).flatMap(([key, value]) => {
    const fullKey = prefix ? `${prefix}.${key}` : key;
    if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
      return collectKeys(value as Record<string, unknown>, fullKey);
    }
    return [fullKey];
  });
}

describe('i18n locales', () => {
  it('keeps pt-BR and en translation keys completely in sync', () => {
    const ptKeys = collectKeys(ptBrCommon).sort();
    const enKeys = collectKeys(enCommon).sort();
    expect(ptKeys).toEqual(enKeys);
  });

  it('normalizes browser languages to pt-BR or en', () => {
    expect(normalizeLanguage('pt')).toBe('pt-BR');
    expect(normalizeLanguage('pt-BR')).toBe('pt-BR');
    expect(normalizeLanguage('pt-PT')).toBe('pt-BR');
    expect(normalizeLanguage('en')).toBe('en');
    expect(normalizeLanguage('en-US')).toBe('en');
    expect(normalizeLanguage('es-ES')).toBe('en');
    expect(normalizeLanguage(undefined)).toBe('en');
  });
});
