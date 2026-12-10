export type ReportTab = 'progress' | 'time';

export const DEFAULT_REPORT_TAB: ReportTab = 'progress';

export type ReportPeriodPreset =
  'this_week' | 'last_week' | 'this_month' | 'last_month' | 'last_30_days' | 'custom';

export const REPORT_PERIOD_PRESETS: readonly ReportPeriodPreset[] = [
  'this_week',
  'last_week',
  'this_month',
  'last_month',
  'last_30_days',
  'custom',
] as const;

export const DEFAULT_REPORT_PERIOD: ReportPeriodPreset = 'this_month';
export const MAX_REPORT_PERIOD_DAYS = 366;

export type CustomPeriodError = 'invalid_dates' | 'inverted' | 'too_long';

export interface ReportDateRange {
  from: string;
  to: string;
}

export interface ParsedReportFilters {
  tab: ReportTab;
  period: ReportPeriodPreset;
  from: string;
  to: string;
  userId?: string;
  boardId?: string;
  periodError: CustomPeriodError | null;
}

const VALID_PERIOD_SET = new Set<string>(REPORT_PERIOD_PRESETS);
const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isValidUuid(value: string | undefined): value is string {
  return Boolean(value && UUID_RE.test(value));
}

export function formatIsoLocalDate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function parseStrictIsoDate(
  isoDate: string,
): { year: number; month: number; day: number } | null {
  const match = ISO_DATE_RE.exec(isoDate.trim());
  if (!match) {
    return null;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const check = new Date(year, month - 1, day);
  if (
    check.getFullYear() !== year ||
    check.getMonth() !== month - 1 ||
    check.getDate() !== day
  ) {
    return null;
  }
  return { year, month, day };
}

export function resolvePresetRange(
  preset: Exclude<ReportPeriodPreset, 'custom'>,
  now: Date = new Date(),
): ReportDateRange {
  const year = now.getFullYear();
  const month = now.getMonth();
  const day = now.getDate();

  switch (preset) {
    case 'this_week': {
      // Monday = 0, ..., Sunday = 6
      const daysSinceMonday = (now.getDay() + 6) % 7;
      const start = new Date(year, month, day - daysSinceMonday);
      const end = new Date(year, month, day - daysSinceMonday + 6);
      return { from: formatIsoLocalDate(start), to: formatIsoLocalDate(end) };
    }
    case 'last_week': {
      const daysSinceMonday = (now.getDay() + 6) % 7;
      const start = new Date(year, month, day - daysSinceMonday - 7);
      const end = new Date(year, month, day - daysSinceMonday - 1);
      return { from: formatIsoLocalDate(start), to: formatIsoLocalDate(end) };
    }
    case 'this_month': {
      const start = new Date(year, month, 1);
      const end = new Date(year, month + 1, 0);
      return { from: formatIsoLocalDate(start), to: formatIsoLocalDate(end) };
    }
    case 'last_month': {
      const start = new Date(year, month - 1, 1);
      const end = new Date(year, month, 0);
      return { from: formatIsoLocalDate(start), to: formatIsoLocalDate(end) };
    }
    case 'last_30_days': {
      const start = new Date(year, month, day - 29);
      const end = new Date(year, month, day);
      return { from: formatIsoLocalDate(start), to: formatIsoLocalDate(end) };
    }
  }
}

export function validateCustomRange(from: string, to: string): CustomPeriodError | null {
  const parsedFrom = parseStrictIsoDate(from);
  const parsedTo = parseStrictIsoDate(to);
  if (!parsedFrom || !parsedTo) {
    return 'invalid_dates';
  }
  const fromUtc = Date.UTC(parsedFrom.year, parsedFrom.month - 1, parsedFrom.day);
  const toUtc = Date.UTC(parsedTo.year, parsedTo.month - 1, parsedTo.day);
  if (fromUtc > toUtc) {
    return 'inverted';
  }
  const inclusiveDays = Math.round((toUtc - fromUtc) / 86_400_000) + 1;
  if (inclusiveDays > MAX_REPORT_PERIOD_DAYS) {
    return 'too_long';
  }
  return null;
}

export function parseReportSearchParams(
  searchParams: URLSearchParams,
  now: Date = new Date(),
): ParsedReportFilters {
  const rawTab = searchParams.get('tab') ?? '';
  const tab: ReportTab = rawTab === 'time' ? 'time' : DEFAULT_REPORT_TAB;

  const rawPeriod = searchParams.get('period') ?? '';
  const period: ReportPeriodPreset = VALID_PERIOD_SET.has(rawPeriod)
    ? (rawPeriod as ReportPeriodPreset)
    : DEFAULT_REPORT_PERIOD;

  const rawUserId = searchParams.get('userId')?.trim() ?? '';
  const rawBoardId = searchParams.get('boardId')?.trim() ?? '';
  const userId = isValidUuid(rawUserId) ? rawUserId : undefined;
  const boardId = isValidUuid(rawBoardId) ? rawBoardId : undefined;

  if (period === 'custom') {
    const rawFrom = searchParams.get('from')?.trim() ?? '';
    const rawTo = searchParams.get('to')?.trim() ?? '';
    const periodError = validateCustomRange(rawFrom, rawTo);
    return {
      tab,
      period,
      from: rawFrom,
      to: rawTo,
      userId,
      boardId,
      periodError,
    };
  }

  const range = resolvePresetRange(period, now);
  return {
    tab,
    period,
    from: range.from,
    to: range.to,
    userId,
    boardId,
    periodError: null,
  };
}

export interface ReportSearchParamsPatch {
  tab?: ReportTab;
  period?: ReportPeriodPreset;
  from?: string;
  to?: string;
  userId?: string | null;
  boardId?: string | null;
}

export function updateReportSearchParams(
  prev: URLSearchParams,
  patch: ReportSearchParamsPatch,
  now: Date = new Date(),
): URLSearchParams {
  const next = new URLSearchParams(prev);

  if (patch.tab !== undefined) {
    if (patch.tab === DEFAULT_REPORT_TAB) {
      next.delete('tab');
    } else {
      next.set('tab', patch.tab);
    }
  }

  if (patch.period !== undefined) {
    if (patch.period === DEFAULT_REPORT_PERIOD) {
      next.delete('period');
      next.delete('from');
      next.delete('to');
    } else if (patch.period === 'custom') {
      next.set('period', 'custom');
      const fallback = resolvePresetRange('this_month', now);
      const fromValue = patch.from ?? (next.get('from') || fallback.from);
      const toValue = patch.to ?? (next.get('to') || fallback.to);
      next.set('from', fromValue);
      next.set('to', toValue);
    } else {
      next.set('period', patch.period);
      next.delete('from');
      next.delete('to');
    }
  } else {
    if (patch.from !== undefined) {
      next.set('period', 'custom');
      next.set('from', patch.from);
    }
    if (patch.to !== undefined) {
      next.set('period', 'custom');
      next.set('to', patch.to);
    }
  }

  if (patch.userId !== undefined) {
    if (patch.userId) {
      next.set('userId', patch.userId);
    } else {
      next.delete('userId');
    }
  }

  if (patch.boardId !== undefined) {
    if (patch.boardId) {
      next.set('boardId', patch.boardId);
    } else {
      next.delete('boardId');
    }
  }

  return next;
}
