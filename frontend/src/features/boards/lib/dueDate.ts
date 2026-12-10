import { normalizeLanguage } from '@/locales/i18n';

export function getTodayIsoLocalDate(now: Date = new Date()): string {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function isDueDateOverdue(
  dueDate: string | null | undefined,
  statusCategory?: string,
  now?: Date,
): boolean {
  if (!dueDate || statusCategory === 'DONE') {
    return false;
  }
  return dueDate < getTodayIsoLocalDate(now);
}

export function formatLocalDate(
  isoLocalDate: string,
  language?: string,
  now: Date = new Date(),
): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoLocalDate);
  if (!match) {
    return isoLocalDate;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(year, month - 1, day);
  if (Number.isNaN(date.getTime())) {
    return isoLocalDate;
  }
  const locale = normalizeLanguage(language);
  const options: Intl.DateTimeFormatOptions =
    year === now.getFullYear()
      ? { day: '2-digit', month: 'short' }
      : { day: '2-digit', month: 'short', year: 'numeric' };
  return new Intl.DateTimeFormat(locale, options).format(date);
}
