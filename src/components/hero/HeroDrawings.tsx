// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

import type { CSSProperties, ReactNode } from 'react';

/**
 * The headline's drawings, one per app, each for a 440 x 210 box. Decoration only: no state, no hooks.
 *
 * Colors come from the custom properties HomeShowcase sets: `--hero-fill` is the app's color, and
 * `--hero-word` its text color for the theme. Every shape is written as it looks when finished; the
 * entrance classes in globals.css only say where it starts. No text here carries a reduced opacity.
 *
 * Relative imports only: src/guards/home-hero.test.ts loads this file, and Vitest has no `@/` alias.
 */
const FILL = 'var(--hero-fill)';
const WORD = 'var(--hero-word)';
const LINE = 'var(--hero-axis)';
const PAGE = 'var(--background)';

const after = (ms: number): CSSProperties => ({ animationDelay: `${ms}ms` });

/** The strength of a lighter mark, as it is on the light page. globals.css raises it on the dark one, where it would vanish. */
const lighter = (strength: number) => `calc(${strength} * var(--hero-lighter))`;

function Axis({ d }: { d: string }) {
  return <path d={d} fill="none" stroke={LINE} strokeOpacity="0.6" strokeWidth="1" />;
}

function DashedLine({ d }: { d: string }) {
  return <path d={d} fill="none" stroke={WORD} strokeWidth="1.5" strokeDasharray="4 4" />;
}

const FORECAST_BARS = [6, 14, 28, 48, 74, 100, 122, 134, 128, 112, 92, 72, 54, 40, 28, 18, 10, 5];

/** Where along the axis the bars reach this share of their total. */
function percentileX(share: number): number {
  const target = share * FORECAST_BARS.reduce((sum, v) => sum + v, 0);
  let before = 0;
  for (const [i, v] of FORECAST_BARS.entries()) {
    if (before + v >= target) return 40 + i * 20 + 16 * ((target - before) / v);
    before += v;
  }
  throw new Error(`no bar reaches ${share}`);
}

const FORECAST_LINES = [
  { label: '50%', x: percentileX(0.5) },
  { label: '85%', x: percentileX(0.85) },
];

/** A histogram of simulated finish dates, with its 50% and 85% points. Bars past 85% are lighter. */
function ForecastDrawing() {
  const p85 = percentileX(0.85);
  return (
    <>
      <Axis d="M32 180.5 H408" />
      {FORECAST_BARS.map((v, i) => (
        <rect
          key={i}
          className="hero-grow-y"
          x={40 + i * 20}
          y={180 - v}
          width="16"
          height={v}
          rx="2"
          fill={FILL}
          style={{ ...after(i * 28), fillOpacity: 40 + i * 20 + 8 > p85 ? lighter(0.3) : 0.9 }}
        />
      ))}
      {FORECAST_LINES.map(({ label, x }, k) => (
        <g key={label} className="hero-fade" style={after(650 + k * 200)}>
          <DashedLine d={`M${x.toFixed(1)} 26 V180`} />
          <text className="hero-label" x={x.toFixed(1)} y="18" textAnchor="middle">
            {label}
          </text>
        </g>
      ))}
    </>
  );
}

/** A backbone row with story cards beneath it, cut into two releases. */
function StoryMapDrawing() {
  return (
    <>
      {[3, 4, 2, 4, 3].map((cards, c) => (
        <g key={c}>
          <rect className="hero-pop" x={20 + c * 70} y="24" width="58" height="20" rx="4" fill={FILL} style={after(c * 70)} />
          {Array.from({ length: cards }, (_, j) => (
            <rect
              key={j}
              className="hero-pop"
              x={20 + c * 70}
              y={58 + j * 26}
              width="58"
              height="18"
              rx="4"
              fill={FILL}
              stroke={FILL}
              style={{
                ...after(260 + c * 70 + j * 90),
                fillOpacity: lighter(j < 2 ? 0.32 : 0.1),
                strokeOpacity: lighter(j < 2 ? 0.75 : 0.4),
              }}
            />
          ))}
        </g>
      ))}
      <g className="hero-fade" style={after(950)}>
        <DashedLine d="M14 106 H364" />
        <text className="hero-label" x="372" y="85">
          Release 1
        </text>
        <text className="hero-label" x="372" y="137">
          Release 2
        </text>
      </g>
    </>
  );
}

/** Start, firm length and uncertain length of each bar. */
const GANTT_ROWS: readonly [number, number, number][] = [
  [40, 120, 30],
  [112, 92, 40],
  [176, 124, 26],
  [252, 72, 44],
  [300, 62, 48],
];

/** Five bars, each with a lighter tail for its uncertainty, and a finish diamond. */
function GanttDrawing() {
  return (
    <>
      {[40, 130, 220, 310, 400].map((x) => (
        <path key={x} d={`M${x}.5 24 V186`} fill="none" stroke={LINE} strokeOpacity="0.3" />
      ))}
      {GANTT_ROWS.map(([x, firm, tail], i) => (
        <g key={x}>
          <rect className="hero-grow-x" x={x} y={36 + i * 30} width={firm + tail} height="14" rx="4" fill={FILL} style={{ ...after(i * 110 + 140), fillOpacity: lighter(0.28) }} />
          <rect className="hero-grow-x" x={x} y={36 + i * 30} width={firm} height="14" rx="4" fill={FILL} style={after(i * 110)} />
        </g>
      ))}
      <path className="hero-pop" d="M410 153 l8 10 -8 10 -8 -10 Z" fill={WORD} style={after(900)} />
    </>
  );
}

/** Task centers, when each appears, and whether it is on the path that drives the date. */
const TASKS = {
  A: { x: 60, y: 105, ms: 0, driving: true },
  B: { x: 165, y: 52, ms: 220, driving: true },
  C: { x: 165, y: 158, ms: 220, driving: false },
  D: { x: 275, y: 52, ms: 520, driving: true },
  E: { x: 275, y: 158, ms: 520, driving: false },
  F: { x: 380, y: 105, ms: 820, driving: true },
};

const LINKS: readonly [keyof typeof TASKS, keyof typeof TASKS, number][] = [
  ['A', 'B', 120],
  ['A', 'C', 120],
  ['B', 'D', 400],
  ['B', 'E', 400],
  ['C', 'E', 400],
  ['D', 'F', 700],
  ['E', 'F', 700],
];

/** Six tasks and their links. The path that drives the date is in the app's color. */
function NetworkDrawing() {
  return (
    <>
      {LINKS.map(([from, to, ms]) => {
        const [a, b] = [TASKS[from], TASKS[to]];
        const driving = a.driving && b.driving;
        return (
          <path
            key={from + to}
            className="hero-draw"
            pathLength="1"
            d={`M${a.x + 30} ${a.y} L${b.x - 30} ${b.y}`}
            fill="none"
            stroke={driving ? FILL : LINE}
            strokeWidth={driving ? 2.5 : 1.5}
            style={after(ms)}
          />
        );
      })}
      {Object.entries(TASKS).map(([name, { x, y, ms, driving }]) => (
        <g key={name} className="hero-pop" style={after(ms)}>
          <rect x={x - 30} y={y - 14} width="60" height="28" rx="6" fill={driving ? FILL : PAGE} stroke={driving ? FILL : LINE} strokeWidth="1.5" />
          <path
            d={`M${x - 16} ${y + 6} L${x - 4} ${y - 7} L${x + 16} ${y + 6} Z`}
            fill="none"
            stroke={driving ? PAGE : FILL}
            strokeWidth="1.5"
            strokeLinejoin="round"
          />
        </g>
      ))}
    </>
  );
}

/** The same bands as `CfdIcon` in src/data/apps.tsx, in its 24-unit box, back to front. */
const CFD_BANDS: readonly [string, string][] = [
  ['#64748b', 'M2 11 C2.83 10.75 5.33 10.08 7 9.5 C8.67 8.92 10.33 8.17 12 7.5 C13.67 6.83 15.33 6.17 17 5.5 C18.67 4.83 21.17 3.83 22 3.5 L22 21 L2 21 Z'],
  ['#f59e0b', 'M2 15.5 C2.83 15.17 5.33 14.08 7 13.5 C8.67 12.92 10.33 12.58 12 12 C13.67 11.42 15.33 10.75 17 10 C18.67 9.25 21.17 7.92 22 7.5 L22 21 L2 21 Z'],
  ['#3b82f6', 'M2 17 C2.83 16.83 5.33 16.58 7 16 C8.67 15.42 10.33 14.25 12 13.5 C13.67 12.75 15.33 12.25 17 11.5 C18.67 10.75 21.17 9.42 22 9 L22 21 L2 21 Z'],
  ['#8b5cf6', 'M2 19 C2.83 18.75 5.33 18.08 7 17.5 C8.67 16.92 10.33 16.25 12 15.5 C13.67 14.75 15.33 13.75 17 13 C18.67 12.25 21.17 11.33 22 11 L22 21 L2 21 Z'],
  ['#22c55e', 'M2 21 C2.83 20.75 5.33 20.17 7 19.5 C8.67 18.83 10.33 17.75 12 17 C13.67 16.25 15.33 15.75 17 15 C18.67 14.25 21.17 12.92 22 12.5 L22 21 L2 21 Z'],
];

/** Work in each stage over time, stacked. */
function CfdDrawing() {
  return (
    <>
      <g transform="translate(4,0) scale(18,8.6)" opacity="0.85">
        {CFD_BANDS.map(([color, d], i) => (
          <path key={color} className="hero-fade" d={d} fill={color} style={after(i * 140)} />
        ))}
      </g>
      <Axis d="M35.5 22 V181.5 H408" />
    </>
  );
}

/** Cumulative spend, the forecast part lighter, under a budget line. */
function BudgetDrawing() {
  return (
    <>
      <Axis d="M32 180.5 H408" />
      {[20, 40, 62, 82, 102, 120, 134, 146].map((v, i) => (
        <rect
          key={v}
          className="hero-grow-y"
          x={52 + i * 42}
          y={180 - v}
          width="26"
          height={v}
          rx="3"
          fill={FILL}
          style={{ ...after(i * 70), fillOpacity: i < 5 ? 0.9 : lighter(0.32) }}
        />
      ))}
      <g className="hero-fade" style={after(750)}>
        <DashedLine d="M32 30 H408" />
        <text className="hero-label" x="408" y="22" textAnchor="end">
          Budget
        </text>
      </g>
    </>
  );
}

/** Keyed by the step's `appUrl`. */
export const heroDrawings: Record<string, () => ReactNode> = {
  'https://forecaster.spertsuite.com/': ForecastDrawing,
  'https://storymap.spertsuite.com/': StoryMapDrawing,
  'https://ganttapp.spertsuite.com/': GanttDrawing,
  'https://scheduler.spertsuite.com/': NetworkDrawing,
  'https://cfd.spertsuite.com/': CfdDrawing,
  'https://myscrumbudget.spertsuite.com/': BudgetDrawing,
};
