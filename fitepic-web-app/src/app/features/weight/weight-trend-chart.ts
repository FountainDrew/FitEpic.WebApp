import { Component, computed, input, signal } from '@angular/core';

import { parseIsoDate } from '../../core/dates/iso-date';

/** One weigh-in on the chart. */
export interface TrendPoint {
  /** ISO date `YYYY-MM-DD`. */
  date: string;
  value: number;
}

/** A straight planned line from one weight on one date to another on a later date. */
export interface TrendPlan {
  /** ISO date `YYYY-MM-DD`. */
  startDate: string;
  startValue: number;
  /** ISO date `YYYY-MM-DD`. */
  endDate: string;
  endValue: number;
}

interface PlottedPoint extends TrendPoint {
  x: number;
  y: number;
  label: string;
}

const WIDTH = 640;
const HEIGHT = 240;
const LEFT = 44;
const RIGHT = 16;
const TOP = 16;
const BOTTOM = 28;
/** Above this many weigh-ins the line carries the shape and per-point markers are noise. */
const MAX_MARKERS = 40;

const DATE_FORMAT = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });
const FULL_DATE_FORMAT = new Intl.DateTimeFormat(undefined, {
  weekday: 'short',
  month: 'short',
  day: 'numeric',
  year: 'numeric',
});

/**
 * Body weight over time as a single line, with an optional dashed target
 * line and an optional dotted plan line running from a starting weight to the
 * target. The weigh-ins are the only data series; the two reference lines are
 * labelled on the plot, so there is no legend. The list of weigh-ins shown
 * with the chart is its table view.
 */
@Component({
  selector: 'app-weight-trend-chart',
  template: `
    @if (model(); as m) {
      <div class="chart" (mouseleave)="hover.set(null)">
        <svg
          [attr.viewBox]="viewBox"
          role="img"
          [attr.aria-label]="m.summary"
          (mousemove)="onMove($event)"
          (touchstart)="onTouch($event)"
          (touchmove)="onTouch($event)"
        >
          @for (tick of m.yTicks; track tick.value) {
            <line class="grid" [attr.x1]="left" [attr.x2]="right" [attr.y1]="tick.y" [attr.y2]="tick.y" />
            <text class="axis-text" [attr.x]="left - 8" [attr.y]="tick.y + 4" text-anchor="end">
              {{ tick.label }}
            </text>
          }
          @for (tick of m.xTicks; track tick.label + tick.x) {
            <text class="axis-text" [attr.x]="tick.x" [attr.y]="height - 8" [attr.text-anchor]="tick.anchor">
              {{ tick.label }}
            </text>
          }

          @if (m.targetY !== null) {
            <line class="target" [attr.x1]="left" [attr.x2]="right" [attr.y1]="m.targetY" [attr.y2]="m.targetY" />
            <text class="target-text" [attr.x]="right" [attr.y]="m.targetLabelY" text-anchor="end">
              {{ m.targetLabel }}
            </text>
          }

          @if (m.plan; as plan) {
            <line class="plan" [attr.x1]="plan.x1" [attr.y1]="plan.y1" [attr.x2]="plan.x2" [attr.y2]="plan.y2" />
            <text class="target-text" [attr.x]="plan.x1 + 6" [attr.y]="plan.labelY">Plan</text>
          }

          @if (m.path) {
            <path class="line" [attr.d]="m.path" />
          }
          @if (m.showMarkers) {
            @for (p of m.points; track p.date) {
              <circle class="marker" [attr.cx]="p.x" [attr.cy]="p.y" r="4" />
            }
          }

          @if (hovered(); as h) {
            <line class="crosshair" [attr.x1]="h.x" [attr.x2]="h.x" [attr.y1]="top" [attr.y2]="bottom" />
            <circle class="marker marker-active" [attr.cx]="h.x" [attr.cy]="h.y" r="5" />
          }
        </svg>

        @if (hovered(); as h) {
          <div
            class="tooltip"
            [class.tooltip-left]="h.x > width / 2"
            [style.left.%]="(h.x / width) * 100"
            [style.top.%]="(h.y / height) * 100"
          >
            <span class="tooltip-value">{{ h.label }}</span>
            <span class="tooltip-date">{{ fullDate(h.date) }}</span>
          </div>
        }
      </div>
    }
  `,
  styles: [
    `
      :host {
        display: block;
      }
      .chart {
        position: relative;
      }
      svg {
        display: block;
        width: 100%;
        height: auto;
        overflow: visible;
      }
      .grid {
        stroke: var(--fe-border);
        stroke-width: 1;
        opacity: 0.6;
      }
      .axis-text,
      .target-text {
        fill: var(--fe-text-muted);
        font-size: 12px;
        font-variant-numeric: tabular-nums;
      }
      .target {
        stroke: var(--fe-text-muted);
        stroke-width: 1.5;
        stroke-dasharray: 6 4;
      }
      .plan {
        stroke: var(--fe-text-muted);
        stroke-width: 1.5;
        stroke-dasharray: 2 5;
        stroke-linecap: round;
      }
      .line {
        fill: none;
        stroke: var(--fe-accent);
        stroke-width: 2;
        stroke-linejoin: round;
        stroke-linecap: round;
      }
      .marker {
        fill: var(--fe-accent);
        stroke: var(--fe-surface);
        stroke-width: 2;
      }
      .crosshair {
        stroke: var(--fe-text-muted);
        stroke-width: 1;
      }
      .tooltip {
        position: absolute;
        transform: translate(12px, -50%);
        display: flex;
        flex-direction: column;
        gap: 2px;
        padding: 6px 10px;
        border: 1px solid var(--fe-border);
        border-radius: 6px;
        background: var(--fe-surface);
        color: var(--fe-text);
        font-size: 13px;
        white-space: nowrap;
        pointer-events: none;
        box-shadow: 0 2px 8px rgb(0 0 0 / 15%);
      }
      .tooltip-left {
        transform: translate(calc(-100% - 12px), -50%);
      }
      .tooltip-value {
        font-weight: 600;
        font-variant-numeric: tabular-nums;
      }
      .tooltip-date {
        color: var(--fe-text-muted);
      }
    `,
  ],
})
export class WeightTrendChart {
  /** Weigh-ins in any order. */
  readonly points = input.required<TrendPoint[]>();
  /** A target weight to draw as a reference line, in the same unit as the points. */
  readonly target = input<number | null>(null);
  /** A planned line to draw behind the weigh-ins, in the same unit. The time axis stretches to cover it. */
  readonly plan = input<TrendPlan | null>(null);
  /** "lb" or "kg". */
  readonly unit = input('lb');

  protected readonly width = WIDTH;
  protected readonly height = HEIGHT;
  protected readonly left = LEFT;
  protected readonly right = WIDTH - RIGHT;
  protected readonly top = TOP;
  protected readonly bottom = HEIGHT - BOTTOM;
  protected readonly viewBox = `0 0 ${WIDTH} ${HEIGHT}`;

  /** Index into the plotted points of the one under the pointer. */
  protected readonly hover = signal<number | null>(null);

  protected readonly model = computed(() => {
    const sorted = [...this.points()].sort((a, b) => a.date.localeCompare(b.date));
    if (sorted.length === 0) return null;

    const unit = this.unit();
    const target = this.target();
    const values = sorted.map((p) => p.value);
    if (target !== null) values.push(target);
    const plan = this.plan();
    if (plan) values.push(plan.startValue, plan.endValue);
    const ticks = niceTicks(Math.min(...values), Math.max(...values));
    const yMin = ticks[0];
    const yMax = ticks[ticks.length - 1];
    const toY = (value: number): number =>
      this.bottom - ((value - yMin) / (yMax - yMin)) * (this.bottom - this.top);

    const times = sorted.map((p) => parseIsoDate(p.date).getTime());
    // With a plan, the axis runs from the earlier start to the later end, so the weigh-ins
    // sit where they fall along the plan.
    const planStart = plan ? parseIsoDate(plan.startDate).getTime() : null;
    const planEnd = plan ? parseIsoDate(plan.endDate).getTime() : null;
    const tMin = planStart !== null ? Math.min(times[0], planStart) : times[0];
    const tMax =
      planEnd !== null ? Math.max(times[times.length - 1], planEnd) : times[times.length - 1];
    const tSpan = tMax - tMin;
    const toX = (time: number): number =>
      tSpan === 0
        ? (this.left + this.right) / 2
        : this.left + ((time - tMin) / tSpan) * (this.right - this.left);

    const points: PlottedPoint[] = sorted.map((p, i) => ({
      ...p,
      x: toX(times[i]),
      y: toY(p.value),
      label: `${trim(p.value)} ${unit}`,
    }));

    const first = points[0];
    const last = points[points.length - 1];
    const xTicks =
      tSpan === 0
        ? [{ x: first.x, label: DATE_FORMAT.format(tMin), anchor: 'middle' }]
        : [
            { x: this.left, label: DATE_FORMAT.format(tMin), anchor: 'start' },
            { x: this.right, label: DATE_FORMAT.format(tMax), anchor: 'end' },
          ];

    const planLine =
      plan && planStart !== null && planEnd !== null && planEnd > planStart
        ? {
            x1: toX(planStart),
            y1: toY(plan.startValue),
            x2: toX(planEnd),
            y2: toY(plan.endValue),
            // Clear of the line: above its start when it falls away, below when it rises.
            labelY: toY(plan.startValue) + (plan.endValue <= plan.startValue ? -8 : 16),
          }
        : null;

    const targetY = target !== null ? toY(target) : null;
    return {
      points,
      path: points.length > 1 ? points.map((p, i) => `${i ? 'L' : 'M'}${p.x} ${p.y}`).join(' ') : null,
      showMarkers: points.length <= MAX_MARKERS,
      yTicks: ticks.map((value) => ({ value, y: toY(value), label: trim(value) })),
      xTicks,
      targetY,
      plan: planLine,
      // Above the line, unless that would run off the top of the plot.
      targetLabelY: targetY !== null ? (targetY - this.top < 18 ? targetY + 16 : targetY - 6) : 0,
      targetLabel: target !== null ? `Target ${trim(target)} ${unit}` : '',
      summary:
        `Body weight from ${fullDate(first.date)} to ${fullDate(last.date)}: ` +
        `${first.label} to ${last.label}` +
        (target !== null ? `, target ${trim(target)} ${unit}` : '') +
        (plan && planLine
          ? `, with a planned line from ${trim(plan.startValue)} ${unit} on ${fullDate(plan.startDate)} ` +
            `to ${trim(plan.endValue)} ${unit} on ${fullDate(plan.endDate)}.`
          : '.'),
    };
  });

  protected readonly hovered = computed(() => {
    const index = this.hover();
    const points = this.model()?.points;
    return index !== null && points ? (points[index] ?? null) : null;
  });

  protected fullDate(iso: string): string {
    return fullDate(iso);
  }

  protected onMove(event: MouseEvent): void {
    this.hoverAt(event.currentTarget as SVGSVGElement, event.clientX);
  }

  protected onTouch(event: TouchEvent): void {
    const touch = event.touches[0];
    if (touch) this.hoverAt(event.currentTarget as SVGSVGElement, touch.clientX);
  }

  /** Picks the weigh-in nearest the pointer horizontally, so the whole plot is a hit target. */
  private hoverAt(svg: SVGSVGElement, clientX: number): void {
    const points = this.model()?.points;
    if (!points) return;
    const box = svg.getBoundingClientRect();
    if (box.width === 0) return;
    const x = ((clientX - box.left) / box.width) * WIDTH;

    let nearest = 0;
    for (let i = 1; i < points.length; i++) {
      if (Math.abs(points[i].x - x) < Math.abs(points[nearest].x - x)) nearest = i;
    }
    this.hover.set(nearest);
  }
}

function fullDate(iso: string): string {
  return FULL_DATE_FORMAT.format(parseIsoDate(iso));
}

function trim(value: number): string {
  return String(Math.round(value * 10) / 10);
}

/** Round axis values that cover `min` to `max` with a little room either side. */
export function niceTicks(min: number, max: number): number[] {
  const span = Math.max(max - min, 1);
  const rough = span / 4;
  const magnitude = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 5, 10].map((m) => m * magnitude).find((s) => s >= rough) ?? magnitude * 10;

  let low = Math.floor(min / step) * step;
  let high = Math.ceil(max / step) * step;
  // Keep the extreme values off the plot's edges.
  if (low === min) low -= step;
  if (high === max) high += step;

  const ticks: number[] = [];
  for (let value = low; value <= high + step / 2; value += step) {
    ticks.push(Math.round(value * 100) / 100);
  }
  return ticks;
}
