// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

/**
 * The home page headline's steps, in the order they show: the same order as the app tiles in apps.tsx, so
 * the lit tile moves along the rows. Each step belongs to one app tile, joined by
 * `appUrl` = the tile's `url` in apps.tsx. Every app tile has exactly one step, and every step has a
 * tile: src/guards/home-hero.test.ts fails otherwise. The words and captions are the owner's to approve.
 *
 * No imports, and no words here that Tailwind would read as a class name: it scans every word in every
 * file under src/, comments included.
 */
export interface HeroStep {
  appUrl: string;
  word: string;
  caption: string;
}

export const heroSteps: readonly HeroStep[] = [
  {
    appUrl: 'https://storymap.spertsuite.com/',
    word: 'release plans',
    caption: 'SPERT® Story Map · stories sliced into releases',
  },
  {
    appUrl: 'https://forecaster.spertsuite.com/',
    word: 'forecasts',
    caption: 'SPERT® Forecaster · simulated finish dates',
  },
  {
    appUrl: 'https://ganttapp.spertsuite.com/',
    word: 'timelines',
    caption: 'GanttApp™ · bars with their uncertainty',
  },
  {
    appUrl: 'https://scheduler.spertsuite.com/',
    word: 'schedules',
    caption: 'SPERT® Scheduler · the path that drives the date',
  },
  {
    appUrl: 'https://cfd.spertsuite.com/',
    word: 'flow metrics',
    caption: 'SPERT® CFD · work in each stage over time',
  },
  {
    appUrl: 'https://myscrumbudget.spertsuite.com/',
    word: 'budgets',
    caption: 'MyScrumBudget™ · spend so far and forecast',
  },
];

/** How long each word stays, in milliseconds. */
export const HERO_WAIT_MS = 4200;

const words = heroSteps.map((step) => step.word);

/** The one sentence screen readers get in place of the changing headline, built from the steps. */
export const heroSentence =
  `Give stakeholders ${words.slice(0, -1).join(', ')} and ${words[words.length - 1]} you can defend.`;
