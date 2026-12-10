import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '@/locales/i18n';
import { type DeliveryWeek, getBrowserTimeZone } from '../api/reportsApi';
import {
  BAR_PAIR_GAP,
  computeDeliveriesChartLayout,
  computeNiceYAxis,
  describeQueueDelta,
  formatCycleDuration,
  formatQueueSentence,
  groupDeliveriesBuckets,
  MAX_BAR_WIDTH,
  roundedTopBarPath,
  WEEKLY_BARS_LIMIT,
  X_LABEL_SLOT,
} from './progressReport';

function buildWeeks(startIso: string, count: number): DeliveryWeek[] {
  const [y, m, d] = startIso.split('-').map(Number);
  const weeks: DeliveryWeek[] = [];
  for (let i = 0; i < count; i += 1) {
    const date = new Date(y!, m! - 1, d! + i * 7);
    const yyyy = date.getFullYear();
    const mm = String(date.getMonth() + 1).padStart(2, '0');
    const dd = String(date.getDate()).padStart(2, '0');
    weeks.push({
      weekStart: `${yyyy}-${mm}-${dd}`,
      created: (i % 5) + 1,
      delivered: (i % 3) + 1,
    });
  }
  return weeks;
}

describe('progressReport helpers', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('pt-BR');
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('describes queue delta direction and amount (grew, shrank, same)', () => {
    expect(describeQueueDelta(12, 9)).toEqual({ direction: 'grew', amount: 3 });
    expect(describeQueueDelta(5, 7)).toEqual({ direction: 'shrank', amount: 2 });
    expect(describeQueueDelta(4, 4)).toEqual({ direction: 'same', amount: 0 });
    expect(describeQueueDelta(0, 0)).toEqual({ direction: 'same', amount: 0 });
  });

  it('formats queue sentence with singular/plural agreement when created, delivered, or delta is 1', () => {
    const tPt = i18n.getFixedT('pt-BR');
    expect(formatQueueSentence(12, 9, tPt)).toBe(
      '12 criadas e 9 entregues: entraram 3 a mais do que foram entregues.',
    );
    expect(formatQueueSentence(1, 0, tPt)).toBe(
      '1 criada e 0 entregues: entrou 1 a mais do que foi entregue.',
    );
    expect(formatQueueSentence(0, 1, tPt)).toBe(
      '0 criadas e 1 entregue: foi entregue 1 a mais do que entrou.',
    );
    expect(formatQueueSentence(1, 1, tPt)).toBe(
      '1 criada e 1 entregue: entrou o mesmo tanto que foi entregue.',
    );
    expect(formatQueueSentence(3, 1, tPt)).toBe(
      '3 criadas e 1 entregue: entraram 2 a mais do que foram entregues.',
    );
    expect(formatQueueSentence(1, 3, tPt)).toBe(
      '1 criada e 3 entregues: foram entregues 2 a mais do que entraram.',
    );
    expect(formatQueueSentence(0, 0, tPt)).toBe('0 criadas e 0 entregues.');

    const tEn = i18n.getFixedT('en');
    expect(formatQueueSentence(1, 0, tEn)).toBe(
      '1 created and 0 delivered: 1 more came in than was delivered.',
    );
    expect(formatQueueSentence(0, 1, tEn)).toBe(
      '0 created and 1 delivered: 1 more was delivered than came in.',
    );
    expect(formatQueueSentence(5, 7, tEn)).toBe(
      '5 created and 7 delivered: 2 more were delivered than came in.',
    );
  });

  it('formats cycle durations including less than 5 min for 0 h / < 3 min across pt-BR and en', async () => {
    const tPt = i18n.getFixedT('pt-BR');
    expect(formatCycleDuration(0, tPt, 'pt-BR')).toBe('menos de 5 min');
    expect(formatCycleDuration(-3, tPt, 'pt-BR')).toBe('menos de 5 min');
    expect(formatCycleDuration(0.02, tPt, 'pt-BR')).toBe('menos de 5 min');
    expect(formatCycleDuration(0.04, tPt, 'pt-BR')).toBe('menos de 5 min');
    expect(formatCycleDuration(0.1, tPt, 'pt-BR')).toBe('6 min');
    expect(formatCycleDuration(0.5, tPt, 'pt-BR')).toBe('30 min');
    expect(formatCycleDuration(5, tPt, 'pt-BR')).toBe('5 h');
    expect(formatCycleDuration(2.5, tPt, 'pt-BR')).toBe('2,5 h');
    expect(formatCycleDuration(24, tPt, 'pt-BR')).toBe('1 dia');
    expect(formatCycleDuration(36, tPt, 'pt-BR')).toBe('1,5 dia');
    expect(formatCycleDuration(72, tPt, 'pt-BR')).toBe('3 dias');
    expect(formatCycleDuration(264, tPt, 'pt-BR')).toBe('11 dias');

    const tEn = i18n.getFixedT('en');
    expect(formatCycleDuration(0, tEn, 'en')).toBe('less than 5 min');
    expect(formatCycleDuration(0.03, tEn, 'en')).toBe('less than 5 min');
    expect(formatCycleDuration(0.5, tEn, 'en')).toBe('30 min');
    expect(formatCycleDuration(5, tEn, 'en')).toBe('5 h');
    expect(formatCycleDuration(24, tEn, 'en')).toBe('1 day');
    expect(formatCycleDuration(36, tEn, 'en')).toBe('1.5 days');
    expect(formatCycleDuration(72, tEn, 'en')).toBe('3 days');
  });

  it('keeps weekly granularity up to 26 weeks and groups by four weeks above 26 weeks', () => {
    const tPt = i18n.getFixedT('pt-BR');
    const now = new Date(2026, 11, 15);

    const exact26 = buildWeeks('2026-06-01', WEEKLY_BARS_LIMIT);
    const weekly = groupDeliveriesBuckets(exact26, tPt, 'pt-BR', now);
    expect(weekly.granularity).toBe('week');
    expect(weekly.buckets).toHaveLength(26);
    expect(weekly.buckets[0]?.key).toBe('2026-06-01');
    expect(weekly.buckets[0]?.rangeLabel).toMatch(/1 a 7 de jun/i);

    // 30 weeks crossing a year boundary -> four-week buckets with summed counts
    const weeks30 = buildWeeks('2025-10-06', 30);
    const blocks = groupDeliveriesBuckets(weeks30, tPt, 'pt-BR', now);
    expect(blocks.granularity).toBe('fourWeeks');
    expect(blocks.buckets.length).toBeLessThan(weeks30.length);
    expect(blocks.buckets).toHaveLength(8);

    const totalCreatedIn = weeks30.reduce((sum, w) => sum + w.created, 0);
    const totalDeliveredIn = weeks30.reduce((sum, w) => sum + w.delivered, 0);
    const totalCreatedOut = blocks.buckets.reduce((sum, b) => sum + b.created, 0);
    const totalDeliveredOut = blocks.buckets.reduce((sum, b) => sum + b.delivered, 0);
    expect(totalCreatedOut).toBe(totalCreatedIn);
    expect(totalDeliveredOut).toBe(totalDeliveredIn);
  });

  it('computes nice integer Y-axis scales starting at 0', () => {
    expect(computeNiceYAxis(0)).toEqual({ max: 2, ticks: [0, 1, 2] });
    expect(computeNiceYAxis(3)).toEqual({ max: 3, ticks: [0, 1, 2, 3] });

    const scale13 = computeNiceYAxis(13);
    expect(scale13.ticks[0]).toBe(0);
    expect(scale13.max).toBeGreaterThanOrEqual(13);
    expect(scale13.ticks.every((tick) => Number.isInteger(tick))).toBe(true);

    const scale95 = computeNiceYAxis(95);
    expect(scale95.ticks[0]).toBe(0);
    expect(scale95.max).toBeGreaterThanOrEqual(95);
    expect(scale95.ticks.every((tick) => Number.isInteger(tick))).toBe(true);
  });

  it('computes grouped bar chart geometry with capped width, 2px pair gap, zero baseline, and spaced X labels', () => {
    const tPt = i18n.getFixedT('pt-BR');
    const now = new Date(2026, 11, 15);

    // Empty data still produces zero-anchored gridLines
    const emptyLayout = computeDeliveriesChartLayout([]);
    expect(emptyLayout.groups).toEqual([]);
    expect(emptyLayout.gridLines[0]).toEqual({
      value: 0,
      y: emptyLayout.plotBottom,
    });

    // Small series: bar width capped at MAX_BAR_WIDTH (24) and 2px gap between created & delivered
    const twoWeeks = groupDeliveriesBuckets(
      [
        { weekStart: '2026-12-07', created: 5, delivered: 3 },
        { weekStart: '2026-12-14', created: 0, delivered: 2 },
      ],
      tPt,
      'pt-BR',
      now,
    ).buckets;

    const smallLayout = computeDeliveriesChartLayout(twoWeeks, {
      width: 640,
      height: 240,
      maxXLabels: 6,
    });
    expect(smallLayout.barWidth).toBeLessThanOrEqual(MAX_BAR_WIDTH);
    expect(smallLayout.barWidth).toBe(MAX_BAR_WIDTH);
    expect(smallLayout.yAxis.ticks[0]).toBe(0);
    expect(smallLayout.gridLines[0]?.value).toBe(0);
    expect(smallLayout.gridLines[0]?.y).toBe(smallLayout.plotBottom);

    const first = smallLayout.groups[0]!;
    expect(first.deliveredBar.x - (first.createdBar.x + first.createdBar.width)).toBe(
      BAR_PAIR_GAP,
    );
    expect(first.createdBar.y + first.createdBar.height).toBeCloseTo(
      smallLayout.plotBottom,
    );
    expect(first.createdBar.path).toContain('Q ');

    // Zero value bar produces empty SVG path
    const second = smallLayout.groups[1]!;
    expect(second.createdBar.height).toBe(0);
    expect(second.createdBar.path).toBe('');
    expect(roundedTopBarPath(10, 100, 20, 0)).toBe('');

    // Large series: X labels are thinned so mobile never crowds, and last label is always visible
    const twentyWeeks = groupDeliveriesBuckets(
      buildWeeks('2026-07-06', 20),
      tPt,
      'pt-BR',
      now,
    ).buckets;
    const denseLayout = computeDeliveriesChartLayout(twentyWeeks, {
      width: 640,
      height: 240,
      maxXLabels: 6,
    });
    const visibleLabels = denseLayout.groups.filter((g) => g.showXLabel);
    expect(visibleLabels.length).toBeLessThanOrEqual(7);
    expect(visibleLabels.length).toBeGreaterThanOrEqual(3);
    expect(denseLayout.groups[denseLayout.groups.length - 1]?.showXLabel).toBe(true);
    expect(denseLayout.barWidth).toBeLessThanOrEqual(MAX_BAR_WIDTH);
    expect(denseLayout.barWidth).toBeGreaterThanOrEqual(2);
  });

  it('never places two visible X-axis labels closer than X_LABEL_SLOT px at 360px widths and prioritizes the last label', () => {
    const tPt = i18n.getFixedT('pt-BR');
    const now = new Date(2026, 11, 15);

    for (const width of [296, 320, 160]) {
      for (const count of [2, 5, 6, 10, 13]) {
        const buckets = groupDeliveriesBuckets(
          buildWeeks('2026-09-07', count),
          tPt,
          'pt-BR',
          now,
        ).buckets;
        const layout = computeDeliveriesChartLayout(buckets, {
          width,
          height: 240,
          maxXLabels: Math.max(2, Math.floor(width / X_LABEL_SLOT)),
          minXLabelGap: X_LABEL_SLOT,
        });

        expect(layout.groups[layout.groups.length - 1]?.showXLabel).toBe(true);
        const visible = layout.groups.filter((group) => group.showXLabel);
        for (let i = 1; i < visible.length; i += 1) {
          expect(visible[i]!.labelX - visible[i - 1]!.labelX).toBeGreaterThanOrEqual(
            X_LABEL_SLOT,
          );
        }
      }
    }
  });

  it('normalizes missing, empty, or Etc/Unknown browser timezone to UTC', () => {
    const mockTz = (value: string | undefined) => {
      vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockReturnValue({
        locale: 'pt-BR',
        calendar: 'gregory',
        numberingSystem: 'latn',
        timeZone: value as string,
      });
    };

    mockTz('America/Sao_Paulo');
    expect(getBrowserTimeZone()).toBe('America/Sao_Paulo');

    mockTz('');
    expect(getBrowserTimeZone()).toBe('UTC');

    mockTz('   ');
    expect(getBrowserTimeZone()).toBe('UTC');

    mockTz(undefined);
    expect(getBrowserTimeZone()).toBe('UTC');

    mockTz('Etc/Unknown');
    expect(getBrowserTimeZone()).toBe('UTC');

    vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockImplementation(() => {
      throw new Error('Intl unavailable');
    });
    expect(getBrowserTimeZone()).toBe('UTC');
  });
});
