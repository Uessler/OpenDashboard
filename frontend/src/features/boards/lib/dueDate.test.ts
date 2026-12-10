import { describe, expect, it } from 'vitest';
import { formatLocalDate } from './dueDate';

describe('formatLocalDate', () => {
  it('omits year for dates in the current year and includes year for other years', () => {
    const nowIn2026 = new Date(2026, 5, 15, 12, 0, 0);

    const sameYearPt = formatLocalDate('2026-12-10', 'pt-BR', nowIn2026);
    expect(sameYearPt).not.toContain('2026');
    expect(sameYearPt).toContain('10');

    const prevYearPt = formatLocalDate('2025-12-10', 'pt-BR', nowIn2026);
    expect(prevYearPt).toContain('2025');
    expect(prevYearPt).toContain('10');

    const nextYearEn = formatLocalDate('2027-01-05', 'en', nowIn2026);
    expect(nextYearEn).toContain('2027');
    expect(nextYearEn).toContain('05');
  });
});
