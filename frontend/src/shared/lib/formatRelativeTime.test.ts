import { describe, expect, it } from 'vitest';
import { formatRelativeTime } from './formatRelativeTime';

describe('formatRelativeTime', () => {
  const now = new Date('2026-12-04T12:00:00Z').getTime();

  it('formats recent seconds, minutes, hours, and days in pt-BR', () => {
    expect(formatRelativeTime('2026-12-04T11:59:40Z', 'pt-BR', now)).toMatch(/agora/i);
    expect(formatRelativeTime('2026-12-04T11:55:00Z', 'pt-BR', now)).toMatch(/5 min/);
    expect(formatRelativeTime('2026-12-04T10:00:00Z', 'pt-BR', now)).toMatch(/2 h/);
    expect(formatRelativeTime('2026-12-03T12:00:00Z', 'pt-BR', now)).toMatch(/ontem/i);
  });

  it('formats relative time in English', () => {
    expect(formatRelativeTime('2026-12-04T11:59:45Z', 'en', now)).toMatch(/now/i);
    expect(formatRelativeTime('2026-12-04T11:55:00Z', 'en', now)).toMatch(/5 min/i);
    expect(formatRelativeTime('2026-12-04T09:00:00Z', 'en', now)).toMatch(/3 hr/i);
    expect(formatRelativeTime('2026-12-03T12:00:00Z', 'en', now)).toMatch(/yesterday/i);
  });

  it('returns the original input for invalid dates', () => {
    expect(formatRelativeTime('not-a-date', 'en', now)).toBe('not-a-date');
  });
});
