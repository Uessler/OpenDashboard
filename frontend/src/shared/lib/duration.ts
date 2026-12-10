export const MIN_DURATION_MINUTES = 1;
export const MAX_DURATION_MINUTES = 1440;

export type DurationParseErrorCode =
  'empty' | 'missing_unit' | 'invalid_format' | 'out_of_range';

export type DurationParseResult =
  { minutes: number; error: null } | { minutes: null; error: DurationParseErrorCode };

const PURE_NUMBER_RE = /^-?\d+(?:[.,]\d+)?$/;
const COLON_RE = /^(\d+):(\d{1,2})$/;
const HOURS_AND_MINUTES_RE = /^(\d+)\s*h\s*(\d+)\s*(?:m|min)?$/;
const HOURS_ONLY_RE = /^(\d+(?:[.,]\d+)?)\s*h$/;
const MINUTES_ONLY_RE = /^(\d+(?:[.,]\d+)?)\s*(?:m|min)$/;
const NEGATIVE_DURATION_RE =
  /^-\s*(?:\d+:\d{1,2}|\d+\s*h\s*\d+\s*(?:m|min)?|\d+(?:[.,]\d+)?\s*(?:h|m|min))$/;

function checkRange(minutes: number): DurationParseResult {
  if (
    !Number.isFinite(minutes) ||
    minutes < MIN_DURATION_MINUTES ||
    minutes > MAX_DURATION_MINUTES
  ) {
    return { minutes: null, error: 'out_of_range' };
  }
  return { minutes, error: null };
}

export function parseDurationDetailed(raw: string): DurationParseResult {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { minutes: null, error: 'empty' };
  }

  const normalized = trimmed.toLowerCase().replace(/\s+/g, ' ');

  if (PURE_NUMBER_RE.test(normalized)) {
    return { minutes: null, error: 'missing_unit' };
  }

  if (NEGATIVE_DURATION_RE.test(normalized)) {
    return { minutes: null, error: 'out_of_range' };
  }

  const colonMatch = COLON_RE.exec(normalized);
  if (colonMatch) {
    const hours = Number(colonMatch[1]);
    const mins = Number(colonMatch[2]);
    if (mins >= 60) {
      return { minutes: null, error: 'invalid_format' };
    }
    return checkRange(hours * 60 + mins);
  }

  const hoursMinutesMatch = HOURS_AND_MINUTES_RE.exec(normalized);
  if (hoursMinutesMatch) {
    const hours = Number(hoursMinutesMatch[1]);
    const mins = Number(hoursMinutesMatch[2]);
    return checkRange(hours * 60 + mins);
  }

  const hoursOnlyMatch = HOURS_ONLY_RE.exec(normalized);
  if (hoursOnlyMatch) {
    const hours = Number(hoursOnlyMatch[1]!.replace(',', '.'));
    return checkRange(Math.round(hours * 60));
  }

  const minutesOnlyMatch = MINUTES_ONLY_RE.exec(normalized);
  if (minutesOnlyMatch) {
    const mins = Number(minutesOnlyMatch[1]!.replace(',', '.'));
    return checkRange(Math.round(mins));
  }

  return { minutes: null, error: 'invalid_format' };
}

export function parseDuration(raw: string): number | null {
  return parseDurationDetailed(raw).minutes;
}

export function formatDuration(minutes: number): string {
  if (!Number.isFinite(minutes) || minutes <= 0) {
    return '0m';
  }
  const rounded = Math.round(minutes);
  const hours = Math.floor(rounded / 60);
  const mins = rounded % 60;
  if (hours === 0) {
    return `${mins}m`;
  }
  if (mins === 0) {
    return `${hours}h`;
  }
  return `${hours}h ${mins}m`;
}
