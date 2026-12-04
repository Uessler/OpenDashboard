import { describe, expect, it } from 'vitest';
import enCommon from './en/common.json';
import { normalizeLanguage } from './i18n';
import ptBrCommon from './pt-BR/common.json';

function collectEntries(
  obj: Record<string, unknown>,
  prefix = '',
): Array<[string, unknown]> {
  return Object.entries(obj).flatMap(([key, value]) => {
    const fullKey = prefix ? `${prefix}.${key}` : key;
    if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
      return collectEntries(value as Record<string, unknown>, fullKey);
    }
    return [[fullKey, value]];
  });
}

function extractPlaceholders(value: string): string[] {
  return Array.from(value.matchAll(/\{\{(\w+)\}\}/g), (match) => match[1]!).sort();
}

describe('i18n locales', () => {
  it('keeps pt-BR and en translation keys completely in sync with no empty values', () => {
    const ptEntries = collectEntries(ptBrCommon);
    const enEntries = collectEntries(enCommon);
    const ptKeys = ptEntries.map(([key]) => key).sort();
    const enKeys = enEntries.map(([key]) => key).sort();

    expect(ptKeys).toEqual(enKeys);

    const ptMap = new Map(ptEntries);
    const enMap = new Map(enEntries);

    for (const key of ptKeys) {
      const ptValue = ptMap.get(key);
      const enValue = enMap.get(key);

      expect(typeof ptValue, `pt-BR key "${key}" must be a string`).toBe('string');
      expect(typeof enValue, `en key "${key}" must be a string`).toBe('string');
      expect(
        (ptValue as string).trim().length,
        `pt-BR key "${key}" must not be empty`,
      ).toBeGreaterThan(0);
      expect(
        (enValue as string).trim().length,
        `en key "${key}" must not be empty`,
      ).toBeGreaterThan(0);
      expect(
        extractPlaceholders(ptValue as string),
        `Placeholders mismatch for key "${key}"`,
      ).toEqual(extractPlaceholders(enValue as string));
    }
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
