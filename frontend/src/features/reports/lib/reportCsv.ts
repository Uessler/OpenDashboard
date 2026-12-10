import type { TimeReportByTask } from '../api/reportsApi';

const LEADING_FORMULA_RE = /^(?:[ \t\r]*[=+\-@]|[\t\r])/;
const EMBEDDED_FORMULA_RE = /([;,\t\r\n][ ]*)([=+\-@])/g;
const UTF8_BOM = '\uFEFF';

export interface TimeReportCsvHeaders {
  taskNumber: string;
  title: string;
  board: string;
  person: string;
  lastWorkedOn: string;
  hours: string;
  minutes: string;
}

export function isPortugueseLocale(language: string): boolean {
  return language.trim().toLowerCase().startsWith('pt');
}

export function getCsvSeparator(language: string): ';' | ',' {
  return isPortugueseLocale(language) ? ';' : ',';
}

export function formatCsvHours(minutes: number, language: string): string {
  const safeMinutes = Number.isFinite(minutes) ? minutes : 0;
  const fixed = (safeMinutes / 60).toFixed(2);
  return isPortugueseLocale(language) ? fixed.replace('.', ',') : fixed;
}

function neutralizeFormulaInjection(value: string): string {
  const neutralizedEmbedded = value.replace(EMBEDDED_FORMULA_RE, "$1'$2");
  return LEADING_FORMULA_RE.test(neutralizedEmbedded)
    ? `'${neutralizedEmbedded}`
    : neutralizedEmbedded;
}

export function sanitizeCsvCell(
  value: string,
  separator: ';' | ',',
  isText = true,
): string {
  const guarded = isText ? neutralizeFormulaInjection(value) : value;
  const needsQuotes =
    guarded.includes(separator) ||
    guarded.includes('"') ||
    guarded.includes('\n') ||
    guarded.includes('\r');
  if (!needsQuotes) {
    return guarded;
  }
  return `"${guarded.replaceAll('"', '""')}"`;
}

export function buildTimeReportCsv(
  rows: readonly TimeReportByTask[],
  headers: TimeReportCsvHeaders,
  language: string,
): string {
  const separator = getCsvSeparator(language);
  const headerLine = [
    headers.taskNumber,
    headers.title,
    headers.board,
    headers.person,
    headers.lastWorkedOn,
    headers.hours,
    headers.minutes,
  ]
    .map((cell) => sanitizeCsvCell(cell, separator, true))
    .join(separator);

  const dataLines = rows.map((row) =>
    [
      sanitizeCsvCell(String(row.taskNumber), separator, false),
      sanitizeCsvCell(row.taskTitle, separator, true),
      sanitizeCsvCell(row.boardName, separator, true),
      sanitizeCsvCell(row.user.name, separator, true),
      sanitizeCsvCell(row.lastWorkedOn, separator, true),
      sanitizeCsvCell(formatCsvHours(row.minutes, language), separator, false),
      sanitizeCsvCell(String(row.minutes), separator, false),
    ].join(separator),
  );

  return `${UTF8_BOM}${[headerLine, ...dataLines].join('\r\n')}`;
}

export function buildTimeReportCsvFilename(
  teamName: string,
  from: string,
  to: string,
): string {
  const slug = teamName
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  const safeTeam = slug || 'equipe';
  return `tempo-${safeTeam}-${from}-${to}.csv`;
}
