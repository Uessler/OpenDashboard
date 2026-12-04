import { normalizeLanguage } from '@/locales/i18n';

const MINUTE_SECONDS = 60;
const HOUR_SECONDS = 60 * MINUTE_SECONDS;
const DAY_SECONDS = 24 * HOUR_SECONDS;
const WEEK_SECONDS = 7 * DAY_SECONDS;
const MONTH_SECONDS = 30 * DAY_SECONDS;
const YEAR_SECONDS = 365 * DAY_SECONDS;

export function formatRelativeTime(
  isoDate: string,
  language?: string,
  nowMs: number = Date.now(),
): string {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) {
    return isoDate;
  }

  const locale = normalizeLanguage(language);
  const rtf = new Intl.RelativeTimeFormat(locale, {
    numeric: 'auto',
    style: 'short',
  });

  const diffSeconds = Math.round((date.getTime() - nowMs) / 1000);
  const absSeconds = Math.abs(diffSeconds);

  if (absSeconds < 45) {
    return rtf.format(0, 'second');
  }
  if (absSeconds < HOUR_SECONDS) {
    return rtf.format(Math.round(diffSeconds / MINUTE_SECONDS), 'minute');
  }
  if (absSeconds < DAY_SECONDS) {
    return rtf.format(Math.round(diffSeconds / HOUR_SECONDS), 'hour');
  }
  if (absSeconds < WEEK_SECONDS) {
    return rtf.format(Math.round(diffSeconds / DAY_SECONDS), 'day');
  }
  if (absSeconds < MONTH_SECONDS) {
    return rtf.format(Math.round(diffSeconds / WEEK_SECONDS), 'week');
  }
  if (absSeconds < YEAR_SECONDS) {
    return rtf.format(Math.round(diffSeconds / MONTH_SECONDS), 'month');
  }
  return rtf.format(Math.round(diffSeconds / YEAR_SECONDS), 'year');
}
