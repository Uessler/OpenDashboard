import { describe, expect, it } from 'vitest';
import {
  parseReportSearchParams,
  resolvePresetRange,
  updateReportSearchParams,
  validateCustomRange,
} from './reportPeriods';

describe('reportPeriods', () => {
  it('starts weeks on Monday, including when today is Sunday or crosses month/year boundary', () => {
    // Sunday 2026-12-13 -> Monday 2026-12-07 .. Sunday 2026-12-13
    const sunday = new Date(2026, 11, 13, 15, 0, 0);
    expect(resolvePresetRange('this_week', sunday)).toEqual({
      from: '2026-12-07',
      to: '2026-12-13',
    });
    expect(resolvePresetRange('last_week', sunday)).toEqual({
      from: '2026-11-30',
      to: '2026-12-06',
    });

    // Thursday 2026-01-01 -> Monday 2025-12-29 .. Sunday 2026-01-04
    const newYear = new Date(2026, 0, 1, 23, 30, 0);
    expect(resolvePresetRange('this_week', newYear)).toEqual({
      from: '2025-12-29',
      to: '2026-01-04',
    });
  });

  it('handles month and year rollovers, leap years, and inclusive 30-day windows in local time', () => {
    // January 2026 -> last_month is December 2025
    const jan = new Date(2026, 0, 15, 22, 45, 0);
    expect(resolvePresetRange('this_month', jan)).toEqual({
      from: '2026-01-01',
      to: '2026-01-31',
    });
    expect(resolvePresetRange('last_month', jan)).toEqual({
      from: '2025-12-01',
      to: '2025-12-31',
    });

    // March 2024 (leap year) -> last_month ends on Feb 29
    const marLeap = new Date(2024, 2, 10, 10, 0, 0);
    expect(resolvePresetRange('last_month', marLeap)).toEqual({
      from: '2024-02-01',
      to: '2024-02-29',
    });

    // Last 30 days inclusive: 2026-03-01 -> 2026-01-31 .. 2026-03-01 (30 days)
    const mar1 = new Date(2026, 2, 1, 0, 15, 0);
    expect(resolvePresetRange('last_30_days', mar1)).toEqual({
      from: '2026-01-31',
      to: '2026-03-01',
    });
  });

  it('validates custom ranges strictly (invalid dates, inverted, > 366 days)', () => {
    expect(validateCustomRange('2026-01-01', '2026-01-01')).toBeNull();
    expect(validateCustomRange('2024-01-01', '2024-12-31')).toBeNull(); // 366 days inclusive
    expect(validateCustomRange('2024-01-01', '2025-01-01')).toBe('too_long'); // 367 days
    expect(validateCustomRange('2026-12-10', '2026-12-01')).toBe('inverted');
    expect(validateCustomRange('2026-02-30', '2026-03-01')).toBe('invalid_dates');
    expect(validateCustomRange('', '2026-03-01')).toBe('invalid_dates');
  });

  it('falls back to default period and tab on garbage URL params, drops non-UUID userId/boardId, and updates search params cleanly', () => {
    const now = new Date(2026, 11, 10, 12, 0, 0);
    const validUuid = '01950000-0000-7000-8000-000000000001';
    const parsedValid = parseReportSearchParams(
      new URLSearchParams(`tab=garbage&period=invalid_garbage&userId=${validUuid}`),
      now,
    );
    expect(parsedValid).toEqual({
      tab: 'progress',
      period: 'this_month',
      from: '2026-12-01',
      to: '2026-12-31',
      userId: validUuid,
      boardId: undefined,
      periodError: null,
    });

    const parsedTimeTab = parseReportSearchParams(
      new URLSearchParams(`tab=time&userId=${validUuid}`),
      now,
    );
    expect(parsedTimeTab.tab).toBe('time');
    expect(parsedTimeTab.userId).toBe(validUuid);

    // Non-UUID userId and boardId are discarded (fall back to All)
    const parsedInvalidIds = parseReportSearchParams(
      new URLSearchParams('userId=not-a-uuid&boardId=123'),
      now,
    );
    expect(parsedInvalidIds.userId).toBeUndefined();
    expect(parsedInvalidIds.boardId).toBeUndefined();

    const next = updateReportSearchParams(
      new URLSearchParams(`tab=time&period=last_week&userId=${validUuid}`),
      { tab: 'progress', period: 'this_month', userId: null, boardId: validUuid },
      now,
    );
    expect(next.toString()).toBe(`boardId=${validUuid}`);

    // Switching tabs preserves active filters
    const switched = updateReportSearchParams(
      new URLSearchParams(`period=last_week&boardId=${validUuid}`),
      { tab: 'time' },
      now,
    );
    expect(switched.get('tab')).toBe('time');
    expect(switched.get('period')).toBe('last_week');
    expect(switched.get('boardId')).toBe(validUuid);
  });
});
