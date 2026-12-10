import type { TFunction } from 'i18next';
import { normalizeLanguage } from '@/locales/i18n';
import type { DeliveryWeek } from '../api/reportsApi';
import { formatIsoLocalDate, parseStrictIsoDate } from './reportPeriods';

export const WEEKLY_BARS_LIMIT = 26;
const WEEKS_PER_BLOCK = 4;
export const SERIES_CREATED_COLOR = '#d97706';
export const SERIES_DELIVERED_COLOR = '#2563eb';
export const MAX_BAR_WIDTH = 24;
export const BAR_PAIR_GAP = 2;
export const BAR_TOP_RADIUS = 4;
/** Minimum horizontal distance (px) between centers of adjacent visible X-axis labels. */
export const X_LABEL_SLOT = 72;

export type QueueDirection = 'grew' | 'shrank' | 'same';

export interface QueueDelta {
  direction: QueueDirection;
  amount: number;
}

export function describeQueueDelta(created: number, delivered: number): QueueDelta {
  const diff = created - delivered;
  if (diff > 0) {
    return { direction: 'grew', amount: diff };
  }
  if (diff < 0) {
    return { direction: 'shrank', amount: Math.abs(diff) };
  }
  return { direction: 'same', amount: 0 };
}

/**
 * Formats the deliveries queue summary sentence with proper singular/plural agreement
 * for created, delivered, and delta counts.
 */
export function formatQueueSentence(
  created: number,
  delivered: number,
  t: TFunction,
): string {
  if (created === 0 && delivered === 0) {
    return t('reports.progress.deliveries.queueZero');
  }
  const delta = describeQueueDelta(created, delivered);
  const createdPart = t('reports.progress.deliveries.createdCount', { count: created });
  const deliveredPart = t('reports.progress.deliveries.deliveredCount', {
    count: delivered,
  });
  const deltaPart =
    delta.direction === 'grew'
      ? t('reports.progress.deliveries.queueDeltaGrew', { count: delta.amount })
      : delta.direction === 'shrank'
        ? t('reports.progress.deliveries.queueDeltaShrank', { count: delta.amount })
        : t('reports.progress.deliveries.queueDeltaSame');

  return t('reports.progress.deliveries.queueSentence', {
    created: createdPart,
    delivered: deliveredPart,
    delta: deltaPart,
  });
}

function formatDecimalNumber(value: number, language?: string): string {
  const locale = normalizeLanguage(language);
  const rounded = Math.round(value * 10) / 10;
  return new Intl.NumberFormat(locale, {
    minimumFractionDigits: Number.isInteger(rounded) ? 0 : 1,
    maximumFractionDigits: 1,
  }).format(rounded);
}

/**
 * Formats cycle durations in hours into human-readable days/hours/minutes
 * (e.g. "3 dias", "1,5 dia", "5 h", "45 min").
 */
export function formatCycleDuration(
  hours: number,
  t: TFunction,
  language?: string,
): string {
  if (!Number.isFinite(hours) || hours < 3 / 60) {
    return t('reports.progress.duration.lessThanFiveMinutes');
  }
  if (hours < 1) {
    const minutes = Math.max(1, Math.round(hours * 60));
    return t('reports.progress.duration.minutes', { count: minutes });
  }
  if (hours < 24) {
    const displayHours = hours < 10 ? Math.round(hours * 10) / 10 : Math.round(hours);
    return t('reports.progress.duration.hours', {
      value: formatDecimalNumber(displayHours, language),
    });
  }
  const rawDays = hours / 24;
  const roundedDays = rawDays < 10 ? Math.round(rawDays * 10) / 10 : Math.round(rawDays);
  // In Portuguese, fractional values below 2 ("1,5 dia") use singular; in English "1.5 days" uses plural.
  const isPt = normalizeLanguage(language).startsWith('pt');
  const pluralCount = isPt ? (roundedDays < 2 ? 1 : 2) : roundedDays === 1 ? 1 : 2;
  return t('reports.progress.duration.days', {
    count: pluralCount,
    value: formatDecimalNumber(roundedDays, language),
  });
}

export function getStaleDaysSince(
  lastActivityAt: string,
  now: Date = new Date(),
): number {
  const parsed = Date.parse(lastActivityAt);
  if (Number.isNaN(parsed)) {
    return 0;
  }
  const diffDays = Math.floor((now.getTime() - parsed) / 86_400_000);
  return Math.max(1, diffDays);
}

export function getOverdueDays(dueDate: string, now: Date = new Date()): number {
  const parsed = parseStrictIsoDate(dueDate);
  if (!parsed) {
    return 0;
  }
  const todayUtc = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const dueUtc = Date.UTC(parsed.year, parsed.month - 1, parsed.day);
  const diffDays = Math.round((todayUtc - dueUtc) / 86_400_000);
  return Math.max(1, diffDays);
}

export interface DeliveryBucket {
  key: string;
  start: string;
  end: string;
  created: number;
  delivered: number;
  shortLabel: string;
  rangeLabel: string;
}

export interface GroupedDeliveries {
  granularity: 'week' | 'fourWeeks';
  buckets: DeliveryBucket[];
}

function addDaysToIso(iso: string, deltaDays: number): string {
  const parsed = parseStrictIsoDate(iso);
  if (!parsed) {
    return iso;
  }
  const date = new Date(parsed.year, parsed.month - 1, parsed.day + deltaDays);
  return formatIsoLocalDate(date);
}

function formatWeekRangeLabel(
  startIso: string,
  endIso: string,
  t: TFunction,
  language?: string,
  now: Date = new Date(),
): string {
  const start = parseStrictIsoDate(startIso);
  const end = parseStrictIsoDate(endIso);
  if (!start || !end) {
    return startIso;
  }
  const locale = normalizeLanguage(language);
  const startDate = new Date(start.year, start.month - 1, start.day);
  const endDate = new Date(end.year, end.month - 1, end.day);
  const showYear = start.year !== now.getFullYear() || end.year !== now.getFullYear();

  if (start.year === end.year && start.month === end.month) {
    const monthPart = new Intl.DateTimeFormat(locale, {
      month: 'short',
      ...(showYear ? { year: 'numeric' } : {}),
    }).format(endDate);
    return t('reports.progress.deliveries.sameMonthRange', {
      startDay: start.day,
      endDay: end.day,
      month: monthPart,
    });
  }

  const fmt = new Intl.DateTimeFormat(locale, {
    day: 'numeric',
    month: 'short',
    ...(showYear ? { year: 'numeric' } : {}),
  });
  return t('reports.progress.deliveries.crossMonthRange', {
    start: fmt.format(startDate),
    end: fmt.format(endDate),
  });
}

function formatShortWeekTick(iso: string, language?: string): string {
  const parsed = parseStrictIsoDate(iso);
  if (!parsed) {
    return iso;
  }
  const locale = normalizeLanguage(language);
  const date = new Date(parsed.year, parsed.month - 1, parsed.day);
  return new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short' }).format(date);
}

export function groupDeliveriesBuckets(
  weeks: readonly DeliveryWeek[],
  t: TFunction,
  language?: string,
  now: Date = new Date(),
): GroupedDeliveries {
  if (weeks.length <= WEEKLY_BARS_LIMIT) {
    return {
      granularity: 'week',
      buckets: weeks.map((week) => {
        const end = addDaysToIso(week.weekStart, 6);
        return {
          key: week.weekStart,
          start: week.weekStart,
          end,
          created: week.created,
          delivered: week.delivered,
          shortLabel: formatShortWeekTick(week.weekStart, language),
          rangeLabel: formatWeekRangeLabel(week.weekStart, end, t, language, now),
        };
      }),
    };
  }

  // Long periods: blocks of four whole weeks. Calendar months would split weeks between two bars.
  const buckets: DeliveryBucket[] = [];
  for (let index = 0; index < weeks.length; index += WEEKS_PER_BLOCK) {
    const block = weeks.slice(index, index + WEEKS_PER_BLOCK);
    const start = block[0]!.weekStart;
    const end = addDaysToIso(block[block.length - 1]!.weekStart, 6);
    buckets.push({
      key: start,
      start,
      end,
      created: block.reduce((sum, week) => sum + week.created, 0),
      delivered: block.reduce((sum, week) => sum + week.delivered, 0),
      shortLabel: formatShortWeekTick(start, language),
      rangeLabel: formatWeekRangeLabel(start, end, t, language, now),
    });
  }

  return { granularity: 'fourWeeks', buckets };
}

export interface YAxisScale {
  max: number;
  ticks: number[];
}

/**
 * Computes a clean integer Y-axis starting at 0 with round step intervals.
 */
export function computeNiceYAxis(maxValue: number, targetSteps = 4): YAxisScale {
  if (!Number.isFinite(maxValue) || maxValue <= 0) {
    return { max: 2, ticks: [0, 1, 2] };
  }

  const rawStep = maxValue / Math.max(1, targetSteps);
  const magnitude = 10 ** Math.floor(Math.log10(rawStep));
  const normalized = rawStep / magnitude;

  let niceNormalized: number;
  if (normalized <= 1) {
    niceNormalized = 1;
  } else if (normalized <= 2) {
    niceNormalized = 2;
  } else if (normalized <= 5) {
    niceNormalized = 5;
  } else {
    niceNormalized = 10;
  }

  const step = Math.max(1, Math.round(niceNormalized * magnitude));
  const max = Math.ceil(maxValue / step) * step;
  const ticks: number[] = [];
  for (let v = 0; v <= max; v += step) {
    ticks.push(v);
  }
  return { max, ticks };
}

/**
 * SVG path for a bar with rounded top corners (radius px) and a flat bottom edge.
 */
export function roundedTopBarPath(
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number = BAR_TOP_RADIUS,
): string {
  if (height <= 0 || width <= 0) {
    return '';
  }
  const r = Math.min(radius, width / 2, height);
  const bottom = y + height;
  const right = x + width;
  return [
    `M ${x} ${bottom}`,
    `L ${x} ${y + r}`,
    `Q ${x} ${y} ${x + r} ${y}`,
    `L ${right - r} ${y}`,
    `Q ${right} ${y} ${right} ${y + r}`,
    `L ${right} ${bottom}`,
    'Z',
  ].join(' ');
}

export interface ChartBarGeometry {
  bucket: DeliveryBucket;
  index: number;
  hitX: number;
  hitWidth: number;
  centerX: number;
  labelX: number;
  createdBar: { x: number; y: number; width: number; height: number; path: string };
  deliveredBar: { x: number; y: number; width: number; height: number; path: string };
  showXLabel: boolean;
}

export interface DeliveriesChartLayout {
  width: number;
  height: number;
  plotLeft: number;
  plotRight: number;
  plotTop: number;
  plotBottom: number;
  yAxis: YAxisScale;
  gridLines: Array<{ value: number; y: number }>;
  barWidth: number;
  groups: ChartBarGeometry[];
}

export interface DeliveriesChartOptions {
  width?: number;
  height?: number;
  maxXLabels?: number;
  minXLabelGap?: number;
}

export function computeDeliveriesChartLayout(
  buckets: readonly DeliveryBucket[],
  options: DeliveriesChartOptions = {},
): DeliveriesChartLayout {
  const width = options.width ?? 640;
  const height = options.height ?? 240;
  const maxXLabels = options.maxXLabels ?? 6;
  const minXLabelGap = options.minXLabelGap ?? X_LABEL_SLOT;

  const plotLeft = 36;
  const plotRight = width - 12;
  const plotTop = 16;
  const plotBottom = height - 34;
  const plotWidth = Math.max(1, plotRight - plotLeft);
  const plotHeight = Math.max(1, plotBottom - plotTop);

  let maxValue = 0;
  for (const bucket of buckets) {
    if (bucket.created > maxValue) maxValue = bucket.created;
    if (bucket.delivered > maxValue) maxValue = bucket.delivered;
  }

  const yAxis = computeNiceYAxis(maxValue, 4);
  const gridLines = yAxis.ticks.map((value) => ({
    value,
    y: plotBottom - (value / yAxis.max) * plotHeight,
  }));

  const count = buckets.length;
  if (count === 0) {
    return {
      width,
      height,
      plotLeft,
      plotRight,
      plotTop,
      plotBottom,
      yAxis,
      gridLines,
      barWidth: MAX_BAR_WIDTH,
      groups: [],
    };
  }

  const slotWidth = plotWidth / count;
  const usableSlotWidth = Math.max(4, slotWidth * 0.72);
  const rawBarWidth = (usableSlotWidth - BAR_PAIR_GAP) / 2;
  const barWidth = Math.max(2, Math.min(MAX_BAR_WIDTH, Math.floor(rawBarWidth)));
  const pairWidth = barWidth * 2 + BAR_PAIR_GAP;

  const minLabelX = Math.min(width / 2, minXLabelGap / 2);
  const maxLabelX = Math.max(width / 2, width - minXLabelGap / 2);
  const labelXs = buckets.map((_, index) => {
    const centerX = plotLeft + (index + 0.5) * slotWidth;
    return Math.min(Math.max(centerX, minLabelX), maxLabelX);
  });

  // Always prioritize the last label and never allow two visible labels closer than minXLabelGap.
  const visibleLabelIndices = new Set<number>([count - 1]);
  const lastLabelX = labelXs[count - 1]!;
  const labelStep = Math.max(
    1,
    Math.ceil(count / Math.max(1, maxXLabels)),
    Math.ceil(minXLabelGap / Math.max(1, slotWidth)),
  );
  let prevVisibleX = -Infinity;
  for (let index = 0; index < count - 1; index += labelStep) {
    const x = labelXs[index]!;
    if (x - prevVisibleX >= minXLabelGap && lastLabelX - x >= minXLabelGap) {
      visibleLabelIndices.add(index);
      prevVisibleX = x;
    }
  }

  const groups: ChartBarGeometry[] = buckets.map((bucket, index) => {
    const hitX = plotLeft + index * slotWidth;
    const centerX = hitX + slotWidth / 2;
    const pairStartX = centerX - pairWidth / 2;

    const createdHeight = (bucket.created / yAxis.max) * plotHeight;
    const createdY = plotBottom - createdHeight;

    const deliveredHeight = (bucket.delivered / yAxis.max) * plotHeight;
    const deliveredY = plotBottom - deliveredHeight;

    return {
      bucket,
      index,
      hitX,
      hitWidth: slotWidth,
      centerX,
      labelX: labelXs[index]!,
      createdBar: {
        x: pairStartX,
        y: createdY,
        width: barWidth,
        height: createdHeight,
        path: roundedTopBarPath(pairStartX, createdY, barWidth, createdHeight),
      },
      deliveredBar: {
        x: pairStartX + barWidth + BAR_PAIR_GAP,
        y: deliveredY,
        width: barWidth,
        height: deliveredHeight,
        path: roundedTopBarPath(
          pairStartX + barWidth + BAR_PAIR_GAP,
          deliveredY,
          barWidth,
          deliveredHeight,
        ),
      },
      showXLabel: visibleLabelIndices.has(index),
    };
  });

  return {
    width,
    height,
    plotLeft,
    plotRight,
    plotTop,
    plotBottom,
    yAxis,
    gridLines,
    barWidth,
    groups,
  };
}
