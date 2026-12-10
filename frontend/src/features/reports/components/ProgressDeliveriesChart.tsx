import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Card, CardContent, CardHeader, CardTitle } from '@/shared/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/shared/ui/table';
import type { ProgressReport } from '../api/reportsApi';
import {
  computeDeliveriesChartLayout,
  formatQueueSentence,
  groupDeliveriesBuckets,
  SERIES_CREATED_COLOR,
  SERIES_DELIVERED_COLOR,
  X_LABEL_SLOT,
} from '../lib/progressReport';

const DEFAULT_CHART_WIDTH = 640;
const CHART_HEIGHT = 240;

interface ProgressDeliveriesChartProps {
  deliveries: ProgressReport['deliveries'];
}

export function ProgressDeliveriesChart({ deliveries }: ProgressDeliveriesChartProps) {
  const { t, i18n } = useTranslation();
  const [activeKey, setActiveKey] = useState<string | null>(null);
  // Drawn in real pixels: scaling a fixed viewBox would scale the text and the bars with it.
  const [container, setContainer] = useState<HTMLDivElement | null>(null);
  const [chartWidth, setChartWidth] = useState(DEFAULT_CHART_WIDTH);

  useEffect(() => {
    if (!container || typeof ResizeObserver === 'undefined') {
      return;
    }
    const observer = new ResizeObserver((entries) => {
      const width = Math.floor(entries[0]?.contentRect.width ?? 0);
      if (width > 0) {
        setChartWidth(width);
      }
    });
    observer.observe(container);
    return () => observer.disconnect();
  }, [container]);

  useEffect(() => {
    if (activeKey === null) {
      return;
    }
    function handleWindowKeyDown(event: globalThis.KeyboardEvent) {
      if (event.key === 'Escape') {
        setActiveKey(null);
      }
    }
    window.addEventListener('keydown', handleWindowKeyDown);
    return () => window.removeEventListener('keydown', handleWindowKeyDown);
  }, [activeKey]);

  const grouped = useMemo(
    () => groupDeliveriesBuckets(deliveries.weeks, t, i18n.language),
    [deliveries.weeks, i18n.language, t],
  );

  const layout = useMemo(
    () =>
      computeDeliveriesChartLayout(grouped.buckets, {
        width: chartWidth,
        height: CHART_HEIGHT,
        maxXLabels: Math.max(2, Math.floor(chartWidth / X_LABEL_SLOT)),
        minXLabelGap: X_LABEL_SLOT,
      }),
    [chartWidth, grouped.buckets],
  );

  const queueSentence = formatQueueSentence(deliveries.created, deliveries.delivered, t);

  const activeGroup = activeKey
    ? layout.groups.find((group) => group.bucket.key === activeKey)
    : undefined;

  return (
    <Card>
      <CardHeader className="space-y-1.5 pb-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <CardTitle className="text-base">
            {grouped.granularity === 'fourWeeks'
              ? t('reports.progress.deliveries.titleFourWeeks')
              : t('reports.progress.deliveries.titleWeekly')}
          </CardTitle>

          {/* Always-visible legend with standard text color (not series color) */}
          <div className="flex flex-wrap items-center gap-4 text-xs">
            <span className="text-foreground inline-flex items-center gap-1.5 font-medium">
              <span
                aria-hidden="true"
                className="h-2.5 w-2.5 shrink-0 rounded-[2px]"
                style={{ backgroundColor: SERIES_CREATED_COLOR }}
              />
              <span>{t('reports.progress.deliveries.createdSeries')}</span>
            </span>
            <span className="text-foreground inline-flex items-center gap-1.5 font-medium">
              <span
                aria-hidden="true"
                className="h-2.5 w-2.5 shrink-0 rounded-[2px]"
                style={{ backgroundColor: SERIES_DELIVERED_COLOR }}
              />
              <span>{t('reports.progress.deliveries.deliveredSeries')}</span>
            </span>
          </div>
        </div>

        <p className="text-muted-foreground text-sm">
          <span>{queueSentence}</span>
          {deliveries.reopened > 0 && (
            <>
              {' '}
              <span className="text-foreground font-medium">
                {t('reports.progress.deliveries.reopenedCount', {
                  count: deliveries.reopened,
                })}
              </span>
            </>
          )}
        </p>
      </CardHeader>

      <CardContent className="space-y-3">
        {grouped.buckets.length === 0 ? (
          <p className="text-muted-foreground py-6 text-center text-xs">
            {t('reports.progress.deliveries.empty')}
          </p>
        ) : (
          <>
            {/* Fixed height (the hint takes two lines on a phone): a jump would move the bars under the finger. */}
            <div
              role="status"
              aria-live="polite"
              className="text-muted-foreground flex min-h-8 items-center text-xs"
            >
              {activeGroup ? (
                <span className="bg-muted text-foreground inline-block rounded-md px-2.5 py-1 font-medium tabular-nums">
                  {t('reports.progress.deliveries.tooltip', {
                    range: activeGroup.bucket.rangeLabel,
                    created: activeGroup.bucket.created,
                    delivered: activeGroup.bucket.delivered,
                  })}
                </span>
              ) : (
                <span>{t('reports.progress.deliveries.tooltipHint')}</span>
              )}
            </div>

            <div ref={setContainer} className="w-full overflow-hidden">
              <svg
                width={layout.width}
                height={layout.height}
                viewBox={`0 0 ${layout.width} ${layout.height}`}
                role="group"
                aria-label={t('reports.progress.deliveries.chartAriaLabel')}
                className="block max-w-full select-none"
              >
                {/* Horizontal gridlines + integer Y-axis ticks */}
                {layout.gridLines.map((line) => (
                  <g key={line.value}>
                    <line
                      x1={layout.plotLeft}
                      x2={layout.plotRight}
                      y1={line.y}
                      y2={line.y}
                      stroke="currentColor"
                      strokeWidth={1}
                      className="text-border"
                    />
                    <text
                      x={layout.plotLeft - 8}
                      y={line.y + 4}
                      textAnchor="end"
                      fontSize={11}
                      fill="currentColor"
                      className="text-muted-foreground"
                    >
                      {line.value}
                    </text>
                  </g>
                ))}

                {/* Grouped bar slots with full-width interactive hit area */}
                {layout.groups.map((group) => {
                  const isActive = activeKey === group.bucket.key;
                  const slotLabel = t('reports.progress.deliveries.tooltip', {
                    range: group.bucket.rangeLabel,
                    created: group.bucket.created,
                    delivered: group.bucket.delivered,
                  });

                  return (
                    <g
                      key={group.bucket.key}
                      tabIndex={0}
                      role="button"
                      aria-label={slotLabel}
                      onPointerEnter={(event) => {
                        if (event.pointerType === 'mouse') {
                          setActiveKey(group.bucket.key);
                        }
                      }}
                      onPointerLeave={(event) => {
                        // Touch also fires this when the finger lifts; a focused bar keeps its values.
                        if (
                          event.pointerType === 'mouse' &&
                          document.activeElement !== event.currentTarget
                        ) {
                          setActiveKey((prev) =>
                            prev === group.bucket.key ? null : prev,
                          );
                        }
                      }}
                      onFocus={() => setActiveKey(group.bucket.key)}
                      onBlur={() =>
                        setActiveKey((prev) => (prev === group.bucket.key ? null : prev))
                      }
                      onClick={() => setActiveKey(group.bucket.key)}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter' || event.key === ' ') {
                          event.preventDefault();
                          setActiveKey(group.bucket.key);
                        } else if (event.key === 'Escape') {
                          event.preventDefault();
                          setActiveKey(null);
                        }
                      }}
                      className="focus-visible:outline-ring cursor-pointer focus-visible:outline-2"
                    >
                      <rect
                        x={group.hitX}
                        y={layout.plotTop}
                        width={group.hitWidth}
                        height={layout.plotBottom - layout.plotTop}
                        fill="currentColor"
                        className={isActive ? 'text-muted/70' : 'text-transparent'}
                      />

                      {group.createdBar.path && (
                        <path
                          d={group.createdBar.path}
                          fill={SERIES_CREATED_COLOR}
                          aria-hidden="true"
                        />
                      )}

                      {group.deliveredBar.path && (
                        <path
                          d={group.deliveredBar.path}
                          fill={SERIES_DELIVERED_COLOR}
                          aria-hidden="true"
                        />
                      )}
                    </g>
                  );
                })}

                {/* X-axis tick labels rendered outside interactive button groups so accessible names stay clean */}
                <g aria-hidden="true">
                  {layout.groups.map(
                    (group) =>
                      group.showXLabel && (
                        <text
                          key={group.bucket.key}
                          x={group.labelX}
                          y={layout.plotBottom + 18}
                          textAnchor="middle"
                          fontSize={11}
                          fill="currentColor"
                          className="text-muted-foreground"
                        >
                          {group.bucket.shortLabel}
                        </text>
                      ),
                  )}
                </g>
              </svg>
            </div>

            <details className="border-border rounded-lg border">
              <summary className="text-foreground hover:bg-muted/40 focus-visible:ring-ring cursor-pointer px-3 py-2 text-xs font-medium focus-visible:ring-2 focus-visible:outline-none">
                {t('reports.progress.deliveries.viewAsTable')}
              </summary>
              <div className="border-border border-t">
                <Table>
                  <TableHeader>
                    <TableRow className="hover:bg-transparent">
                      <TableHead>
                        {grouped.granularity === 'fourWeeks'
                          ? t('reports.progress.deliveries.tablePeriod')
                          : t('reports.progress.deliveries.tableWeek')}
                      </TableHead>
                      <TableHead className="text-right">
                        {t('reports.progress.deliveries.createdSeries')}
                      </TableHead>
                      <TableHead className="text-right">
                        {t('reports.progress.deliveries.deliveredSeries')}
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {grouped.buckets.map((bucket) => (
                      <TableRow key={bucket.key}>
                        <TableCell className="text-xs font-medium">
                          {bucket.rangeLabel}
                        </TableCell>
                        <TableCell className="text-right text-xs tabular-nums">
                          {bucket.created}
                        </TableCell>
                        <TableCell className="text-right text-xs tabular-nums">
                          {bucket.delivered}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </details>
          </>
        )}
      </CardContent>
    </Card>
  );
}
