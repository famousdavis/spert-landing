// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

/**
 * The headline's rotation, as pure functions: no imports, no React, no DOM, so the guard can test every
 * rule in Node. Two inputs are not state, and are passed in: whether the device asks for reduced motion,
 * and whether the page is out of view.
 */

/** The visitor's own choice. `none` until they press the button. */
export type Choice = 'none' | 'play' | 'pause';

export interface RotationState {
  /** The step showing. */
  index: number;
  choice: Choice;
  /** The `appUrl` of the tile the pointer is over. */
  pointerHold: string | null;
  /** The `appUrl` of the tile that has keyboard focus. Kept apart from the pointer's: either can end first. */
  focusHold: string | null;
  /** Goes up on every event that must start the wait again, even if nothing else changed. */
  waitToken: number;
}

export type RotationEvent =
  | { type: 'tick' }
  | { type: 'pick'; index: number }
  | { type: 'press'; reducedMotion: boolean }
  | { type: 'pointerEnter'; appUrl: string }
  | { type: 'pointerLeave' }
  | { type: 'focusEnter'; appUrl: string }
  | { type: 'focusLeave' }
  | { type: 'motionSettingChange' };

export const initialRotation: RotationState = {
  index: 0,
  choice: 'none',
  pointerHold: null,
  focusHold: null,
  waitToken: 0,
};

/** Reduced motion only sets the starting state: a visitor who pressed Play is playing. */
export function isPlaying(state: RotationState, reducedMotion: boolean): boolean {
  return state.choice === 'play' || (state.choice === 'none' && !reducedMotion);
}

export function mayTimerRun(state: RotationState, reducedMotion: boolean, pageAway: boolean): boolean {
  return isPlaying(state, reducedMotion) && state.pointerHold === null && state.focusHold === null && !pageAway;
}

/** `appUrls` is the list of steps' `appUrl`s, in step order. */
export function makeRotationReducer(appUrls: readonly string[]) {
  /** The step for a tile, or the one already showing if there is no tile or no step for it. */
  const stepFor = (appUrl: string | null, showing: number): number => {
    const found = appUrl === null ? -1 : appUrls.indexOf(appUrl);
    return found === -1 ? showing : found;
  };

  return function rotationReducer(state: RotationState, event: RotationEvent): RotationState {
    switch (event.type) {
      case 'tick':
        return { ...state, index: (state.index + 1) % appUrls.length };
      case 'pick':
        return { ...state, index: event.index, waitToken: state.waitToken + 1 };
      case 'press':
        return {
          ...state,
          choice: isPlaying(state, event.reducedMotion) ? 'pause' : 'play',
          waitToken: state.waitToken + 1,
        };
      case 'pointerEnter':
        return { ...state, pointerHold: event.appUrl, index: stepFor(event.appUrl, state.index) };
      case 'pointerLeave':
        return {
          ...state,
          pointerHold: null,
          index: stepFor(state.focusHold, state.index),
          waitToken: state.waitToken + 1,
        };
      case 'focusEnter':
        return { ...state, focusHold: event.appUrl, index: stepFor(event.appUrl, state.index) };
      case 'focusLeave':
        return {
          ...state,
          focusHold: null,
          index: stepFor(state.pointerHold, state.index),
          waitToken: state.waitToken + 1,
        };
      case 'motionSettingChange':
        // A Play is forgotten, so the setting decides again. A Pause never is.
        return state.choice === 'play' ? { ...state, choice: 'none' } : state;
    }
  };
}
