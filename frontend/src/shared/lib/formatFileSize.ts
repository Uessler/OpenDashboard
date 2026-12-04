import { normalizeLanguage } from '@/locales/i18n';

export const MAX_ATTACHMENT_SIZE_BYTES = 25 * 1024 * 1024;

const KIB = 1024;
const MIB = 1024 * KIB;
const GIB = 1024 * MIB;

type SizeUnit = 'byte' | 'kilobyte' | 'megabyte' | 'gigabyte';

function formatWithUnit(
  value: number,
  unit: SizeUnit,
  locale: string,
  maximumFractionDigits: number,
): string {
  return new Intl.NumberFormat(locale, {
    style: 'unit',
    unit,
    unitDisplay: 'short',
    maximumFractionDigits,
  }).format(value);
}

export function formatFileSize(bytes: number, language?: string): string {
  const locale = normalizeLanguage(language);
  if (!Number.isFinite(bytes) || bytes < 0) {
    return formatWithUnit(0, 'byte', locale, 0);
  }
  if (bytes < KIB) {
    return formatWithUnit(Math.round(bytes), 'byte', locale, 0);
  }
  if (bytes < MIB) {
    return formatWithUnit(bytes / KIB, 'kilobyte', locale, 1);
  }
  if (bytes < GIB) {
    return formatWithUnit(bytes / MIB, 'megabyte', locale, 1);
  }
  return formatWithUnit(bytes / GIB, 'gigabyte', locale, 1);
}
