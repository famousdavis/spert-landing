// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

'use client';

import { useEffect, useReducer } from 'react';
import type { CSSProperties } from 'react';

import { AppTile } from '@/components/AppTile';
import { heroDrawings } from '@/components/hero/HeroDrawings';
import { initialRotation, isPlaying, makeRotationReducer, mayTimerRun } from '@/components/hero/rotation';
import { apps } from '@/data/apps';
import type { AppInfo } from '@/data/apps';
import { HERO_WAIT_MS, heroSentence, heroSteps } from '@/data/hero';
import { usePageHidden } from '@/hooks/usePageHidden';
import { REDUCED_MOTION_QUERY, useReducedMotion } from '@/hooks/useReducedMotion';

const appTiles = apps.filter((app) => (app.category ?? 'app') === 'app');
const rotationReducer = makeRotationReducer(heroSteps.map((step) => step.appUrl));

/** An app's colors, as custom properties. globals.css picks the word's color for the theme. */
function toneOf(app: AppInfo | undefined): CSSProperties {
  return {
    '--hero-word-light': app?.labelColor ?? app?.color,
    '--hero-word-dark': app?.labelColorDark ?? app?.color,
    '--hero-fill': app?.color,
  } as CSSProperties;
}

const tones = heroSteps.map((step) => toneOf(appTiles.find((app) => app.url === step.appUrl)));

/** A caption with its ® or ™ small and raised, as in the header's tagline. `formatName`'s mark is too big here. */
function captionMarks(caption: string) {
  return caption.split(/(®|™)/).map((part, i) =>
    part === '®' || part === '™' ? (
      <span key={i} className="text-[0.6em] align-top">
        {part}
      </span>
    ) : (
      part
    ),
  );
}

/**
 * The home page's headline block and its app tiles. They share one state, because the tile that matches
 * the headline's word lights up, and pointing at a tile calls up its word.
 *
 * All motion is in globals.css, so one block there can switch it off. No class here moves anything.
 */
export function HomeShowcase() {
  const [state, dispatch] = useReducer(rotationReducer, initialRotation);
  const reducedMotion = useReducedMotion();
  const pageAway = usePageHidden();

  const { index, waitToken } = state;
  const step = heroSteps[index];
  const Drawing = heroDrawings[step.appUrl];
  const playing = isPlaying(state, reducedMotion);
  const running = mayTimerRun(state, reducedMotion, pageAway);

  // `index` and `waitToken` are here to start the wait again, not to be read.
  useEffect(() => {
    if (!running) return;
    const timer = setTimeout(() => dispatch({ type: 'tick' }), HERO_WAIT_MS);
    return () => clearTimeout(timer);
  }, [running, index, waitToken]);

  useEffect(() => {
    const query = window.matchMedia(REDUCED_MOTION_QUERY);
    const onChange = () => dispatch({ type: 'motionSettingChange' });
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, []);

  return (
    <>
      <section
        className="hero-tones mb-8 flex flex-col gap-5 md:min-h-[15.5rem] md:flex-row md:items-center md:gap-8"
        style={tones[index]}
      >
        <div className="md:min-w-0 md:flex-1">
          <h2 className="mb-3 max-w-3xl text-balance text-xl font-bold tracking-tight text-zinc-900 dark:text-zinc-100 sm:text-2xl md:text-[1.6rem]">
            <span className="sr-only">{heroSentence}</span>
            <span aria-hidden="true">
              <span className="block">
                Give stakeholders{' '}
                <span className="hero-slot">
                  <span key={step.appUrl} className="hero-word">
                    {step.word}
                  </span>
                </span>
              </span>
              <span className="block">you can defend.</span>
            </span>
          </h2>
          <p className="mb-2 max-w-2xl text-balance text-zinc-700 dark:text-zinc-300">
            Simulation-based forecasting for schedules, product delivery, and budgets. You bring the judgment, the math is already done.
          </p>
          <p className="text-sm italic text-zinc-500 dark:text-zinc-400">
            No sign-up required to get started!
          </p>

          <div className="hero-controls mt-5 flex items-center gap-3" role="group" aria-label="Headline rotation">
            <button
              type="button"
              className="min-w-[4.25rem] cursor-pointer rounded-full border border-zinc-200 bg-white px-[0.7rem] py-1 text-xs leading-normal font-medium text-zinc-700 hover:border-zinc-500 hover:text-zinc-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:border-zinc-400 dark:hover:text-zinc-100"
              aria-label={playing ? 'Pause the headline rotation' : 'Play the headline rotation'}
              onClick={() => dispatch({ type: 'press', reducedMotion })}
            >
              {playing ? 'Pause' : 'Play'}
            </button>
            <div className="flex items-center">
              {heroSteps.map((s, i) => (
                <button
                  key={s.appUrl}
                  type="button"
                  className="grid size-6 cursor-pointer place-items-center"
                  style={tones[i]}
                  aria-label={`Show ${s.word}`}
                  aria-current={i === index ? 'true' : undefined}
                  onClick={() => dispatch({ type: 'pick', index: i })}
                >
                  <span className="hero-dot" />
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="md:w-[40%] md:shrink-0" aria-hidden="true">
          <svg key={step.appUrl} viewBox="0 0 440 210" focusable="false" className="block h-auto w-full overflow-visible">
            <Drawing />
          </svg>
          <p className="hero-caption mt-1 text-right text-xs leading-normal text-zinc-500 dark:text-zinc-400">
            {captionMarks(step.caption)}
          </p>
        </div>
      </section>

      <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
        {appTiles.map((app) => (
          <AppTile
            key={app.url}
            app={app}
            active={app.url === step.appUrl}
            onPointerEnter={() => dispatch({ type: 'pointerEnter', appUrl: app.url })}
            onPointerLeave={() => dispatch({ type: 'pointerLeave' })}
            onFocus={(event) => {
              // Keyboard focus only. A tile opens a new tab, and a mouse click leaves focus on it: a hold
              // taken from that focus would never end.
              if (event.currentTarget.matches(':focus-visible')) dispatch({ type: 'focusEnter', appUrl: app.url });
            }}
            onBlur={() => dispatch({ type: 'focusLeave' })}
          />
        ))}
      </div>
    </>
  );
}
