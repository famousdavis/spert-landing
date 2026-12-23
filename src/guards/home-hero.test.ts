// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

import { describe, it, expect } from 'vitest';

import { initialRotation, isPlaying, makeRotationReducer, mayTimerRun } from '../components/hero/rotation';
import type { RotationEvent, RotationState } from '../components/hero/rotation';
import { apps } from '../data/apps';
import { heroSentence, heroSteps } from '../data/hero';

/**
 * The home page headline: one word per app tile, a drawing for each, and the matching tile lit.
 *
 * ⚠️ These tests run in Node. Nothing here measures a rendered page: not the motion, not the layout, not
 * hydration, not a painted color.
 *
 * ⚠️ Tailwind scans every word in every file under src/, comments and names included. Keep class-like
 * words out of this file; where one must be searched for, build it from two fragments.
 */

const appTiles = apps.filter((app) => (app.category ?? 'app') === 'app');
const stepUrls = heroSteps.map((step) => step.appUrl);

describe('H1: every app tile has one step, and every step has a tile', () => {
  it('found tiles and steps to compare', () => {
    expect(appTiles.length).toBeGreaterThan(0);
    expect(heroSteps.length).toBeGreaterThan(0);
  });

  it('matches each step to exactly one app tile', () => {
    const wrong = stepUrls.filter((url) => appTiles.filter((app) => app.url === url).length !== 1);
    expect(wrong, `steps without exactly one app tile: ${wrong.join(', ')}`).toEqual([]);
  });

  it('matches each app tile to exactly one step', () => {
    const wrong = appTiles.filter((app) => stepUrls.filter((url) => url === app.url).length !== 1);
    expect(
      wrong.map((app) => app.name),
      'app tiles without exactly one step in src/data/hero.ts. A new app needs its word, caption and drawing',
    ).toEqual([]);
  });
});

describe('H4: the first word', () => {
  it('is Forecaster, with the word the page had before it moved', () => {
    const forecaster = appTiles.find((app) => app.name === 'SPERT® Forecaster');
    expect(heroSteps[0]?.appUrl).toBe(forecaster?.url);
    expect(heroSteps[0]?.word).toBe('forecasts');
  });

  it('is in the screen readers’ sentence, with every other word', () => {
    const missing = heroSteps.filter((step) => !heroSentence.includes(step.word));
    expect(missing).toEqual([]);
  });
});

describe('H5: the rotation', () => {
  const [A, B] = [stepUrls[2] as string, stepUrls[4] as string];
  const reduce = makeRotationReducer(stepUrls);
  const after = (events: RotationEvent[], from: RotationState = initialRotation) => events.reduce(reduce, from);
  const press = (reducedMotion: boolean): RotationEvent => ({ type: 'press', reducedMotion });

  it('(a) a tick advances, and the last step wraps to the first', () => {
    expect(after([{ type: 'tick' }]).index).toBe(1);
    const all = stepUrls.map((): RotationEvent => ({ type: 'tick' }));
    expect(after(all.slice(1)).index).toBe(stepUrls.length - 1);
    expect(after(all).index).toBe(0);
  });

  it('(b) the timer runs at the start, with nothing in its way', () => {
    expect(mayTimerRun(initialRotation, false, false)).toBe(true);
  });

  it.each<[string, RotationState, boolean, boolean]>([
    ['the choice is pause', after([press(false)]), false, false],
    ['the pointer holds a tile', after([{ type: 'pointerEnter', appUrl: A }]), false, false],
    ['focus holds a tile', after([{ type: 'focusEnter', appUrl: A }]), false, false],
    ['the page is out of view', initialRotation, false, true],
    ['nothing is chosen and reduced motion is on', initialRotation, true, false],
  ])('(b) the timer does not run while %s', (_, state, reducedMotion, pageAway) => {
    expect(mayTimerRun(state, reducedMotion, pageAway)).toBe(false);
  });

  it('(c) the timer runs under reduced motion once the visitor chose play', () => {
    expect(mayTimerRun(after([press(true)]), true, false)).toBe(true);
  });

  it('(d) a change of the motion setting forgets a play and keeps a pause', () => {
    const played = after([press(true)]);
    const paused = after([press(false)]);
    expect([played.choice, paused.choice]).toEqual(['play', 'pause']);
    expect(after([{ type: 'motionSettingChange' }], played).choice).toBe('none');
    expect(after([{ type: 'motionSettingChange' }], paused).choice).toBe('pause');
  });

  it('(e) picking a dot starts the wait again, the dot already showing included', () => {
    const other = after([{ type: 'pick', index: 3 }]);
    expect(other.index).toBe(3);
    expect(other.waitToken).toBeGreaterThan(initialRotation.waitToken);
    const same = after([{ type: 'pick', index: 3 }], other);
    expect(same.index).toBe(3);
    expect(same.waitToken).toBeGreaterThan(other.waitToken);
  });

  describe('(f) focus on tile A and the pointer over tile B', () => {
    const both = after([
      { type: 'focusEnter', appUrl: A },
      { type: 'pointerEnter', appUrl: B },
    ]);

    it('shows B, the later of the two', () => {
      expect(both.index).toBe(stepUrls.indexOf(B));
    });

    it('goes back to A and stays held when the pointer leaves', () => {
      const left = after([{ type: 'pointerLeave' }], both);
      expect(left.index).toBe(stepUrls.indexOf(A));
      expect(mayTimerRun(left, false, false)).toBe(false);
    });

    it('shows B and stays held when focus leaves', () => {
      const left = after([{ type: 'focusLeave' }], both);
      expect(left.index).toBe(stepUrls.indexOf(B));
      expect(mayTimerRun(left, false, false)).toBe(false);
    });

    it.each<[string, RotationEvent[]]>([
      ['pointer first', [{ type: 'pointerLeave' }, { type: 'focusLeave' }]],
      ['focus first', [{ type: 'focusLeave' }, { type: 'pointerLeave' }]],
    ])('runs again with a fresh wait when both have left, %s', (_, events) => {
      const left = after(events, both);
      expect(mayTimerRun(left, false, false)).toBe(true);
      expect(left.waitToken).toBeGreaterThan(both.waitToken);
    });
  });

  it('(g) a press pauses while playing and plays while not, the first press under reduced motion included', () => {
    expect(isPlaying(initialRotation, false)).toBe(true);
    expect(after([press(false)]).choice).toBe('pause');
    expect(after([press(false), press(false)]).choice).toBe('play');
    expect(isPlaying(initialRotation, true)).toBe(false);
    expect(after([press(true)]).choice).toBe('play');
    expect(after([press(true), press(true)]).choice).toBe('pause');
    expect(after([press(true)]).waitToken).toBeGreaterThan(initialRotation.waitToken);
  });
});
