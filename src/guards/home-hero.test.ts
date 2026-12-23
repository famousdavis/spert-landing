// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import postcss from 'postcss';
import type { Declaration, Node, Rule } from 'postcss';
import { describe, it, expect } from 'vitest';

import { heroDrawings } from '../components/hero/HeroDrawings';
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
 *
 * `postcss` is not a dependency of this repo of its own: it arrives with the pinned `@tailwindcss/postcss`,
 * with `next` and with `vitest`, and `overrides` in package.json pins its version. If that ever stops, the
 * import fails loudly.
 *
 * What can still fool H6: a stronger rule elsewhere that wins over the switch-off block, motion written as
 * SVG elements in a file it does not read, and motion started from a script it does not read.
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

  it('runs in the order of the tiles, so the lit tile moves along the rows and never jumps back', () => {
    expect(stepUrls).toEqual(appTiles.map((app) => app.url));
  });
});

describe('H2: every step has a drawing, and every drawing a step', () => {
  it('has the same keys as the steps', () => {
    expect(Object.keys(heroDrawings).sort()).toEqual([...stepUrls].sort());
  });
});

describe('H3: the words and the dots can be read on the page itself', () => {
  type Theme = 'light' | 'dark';
  const rules: Rule[] = [];
  postcss.parse(readFileSync(join(process.cwd(), 'src', 'app', 'globals.css'), 'utf8')).walkRules((r) => void rules.push(r));

  /** The last value a selector gives a property, by exactly that selector. */
  const valueOf = (selector: string, prop: string): string | undefined =>
    rules
      .filter((r) => r.selectors.includes(selector))
      .flatMap((r) => r.nodes.filter((n): n is Declaration => n.type === 'decl' && n.prop === prop))
      .at(-1)?.value;
  const themed = (theme: Theme, selector: string, prop: string) =>
    (theme === 'dark' ? valueOf(`.dark ${selector}`, prop) : undefined) ?? valueOf(selector, prop);

  /** The page's own color, read from globals.css: a premise typed in here would go stale in silence. */
  const pageColor = (theme: Theme) => valueOf(theme === 'dark' ? ':root.dark' : ':root', '--background');

  const channels = (hex: string | undefined, what: string): number[] => {
    if (!hex || !/^#[0-9a-f]{6}$/i.test(hex)) throw new Error(`${what}: ${JSON.stringify(hex)} is not #rrggbb, so it cannot be checked`);
    return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  };
  const luminance = (rgb: number[]) => {
    const [r, g, b] = rgb.map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  /** WCAG 2.2 ratio of a color laid over the page at a given strength, 1 being solid. */
  const ratio = (color: string | undefined, page: string | undefined, what: string, strength = 1) => {
    const under = channels(page, `${what}, page color`);
    const over = channels(color, what).map((v, i) => v * strength + under[i] * (1 - strength));
    const [a, b] = [luminance(over), luminance(under)];
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  };

  it('computes known ratios (self-check)', () => {
    expect(ratio('#000000', '#ffffff', 'self-check').toFixed(2)).toBe('21.00');
    expect(ratio('#767676', '#ffffff', 'self-check').toFixed(2)).toBe('4.54');
    expect(ratio('#000000', '#ffffff', 'self-check', 0).toFixed(2)).toBe('1.00');
    expect(() => ratio('var(--x)', '#ffffff', 'self-check')).toThrow(/not #rrggbb/);
  });

  it('found a different page color for each theme', () => {
    expect(pageColor('light')).toBeDefined();
    expect(pageColor('dark')).toBeDefined();
    expect(pageColor('light')).not.toBe(pageColor('dark'));
  });

  // A step without a tile is H1's to report. Thrown here, it would stop this whole file from loading.
  const stepApps = heroSteps.flatMap((step) => {
    const app = appTiles.find((a) => a.url === step.appUrl);
    return app ? [{ app, word: step.word }] : [];
  });

  it.each<Theme>(['light', 'dark'])('every word is at least 4.5:1 on the %s page', (theme) => {
    const low = stepApps
      .map(({ app, word }) => {
        const color = (theme === 'dark' ? app.labelColorDark : app.labelColor) ?? app.color;
        return { word, color, is: ratio(color, pageColor(theme), `"${word}" (${theme})`) };
      })
      .filter(({ is }) => is < 4.5)
      .map(({ word, color, is }) => `"${word}" ${color} is ${is.toFixed(2)}:1`);
    expect(stepApps.length).toBeGreaterThan(0);
    expect(low, low.join('\n')).toEqual([]);
  });

  it.each<Theme>(['light', 'dark'])('every dot is at least 3:1 on the %s page, showing or not', (theme) => {
    const strength = Number(themed(theme, '.hero-dot', 'opacity') ?? 1);
    const idle = ratio(themed(theme, '.hero-dot', 'background-color'), pageColor(theme), `a dot (${theme})`, strength);
    expect(idle, `a dot that is not showing is ${idle.toFixed(2)}:1`).toBeGreaterThanOrEqual(3);

    // The dot that is showing takes the app's own color.
    expect(valueOf('[aria-current="true"] > .hero-dot', 'background-color')).toBe('var(--hero-fill)');
    const low = stepApps.filter(({ app, word }) => ratio(app.color, pageColor(theme), `the dot for "${word}" (${theme})`) < 3);
    expect(low.map(({ word }) => word)).toEqual([]);
  });
});

describe('H4: the first word', () => {
  it('is Story Map, the first tile, with its approved word', () => {
    expect(appTiles[0]?.name).toBe('SPERT® Story Map');
    expect(heroSteps[0]?.appUrl).toBe(appTiles[0]?.url);
    expect(heroSteps[0]?.word).toBe('release plans');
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

  it.each<[string, RotationEvent, RotationEvent]>([
    ['the pointer leaves', { type: 'pointerEnter', appUrl: A }, { type: 'pointerLeave' }],
    ['focus leaves', { type: 'focusEnter', appUrl: A }, { type: 'focusLeave' }],
  ])('(f) a hold ending by itself starts the wait again: %s', (_, enter, leave) => {
    const held = after([enter]);
    expect(after([leave], held).waitToken).toBeGreaterThan(held.waitToken);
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

const ROOT = process.cwd();
const read = (...path: string[]) => readFileSync(join(ROOT, 'src', ...path), 'utf8');

/** Built from fragments: the whole word is a class name to Tailwind. */
const SHIFT = 'transi' + 'tion';
const MOTION = new RegExp(`^(-webkit-)?(animation|${SHIFT})`);
const REDUCED = '(prefers-reduced-motion: reduce)';

const within = (node: Node, test: (n: Node) => boolean): boolean => {
  for (let n: Node | undefined = node; n; n = n.parent as Node | undefined) if (test(n)) return true;
  return false;
};
const isAtRule = (n: Node, name: RegExp) => n.type === 'atrule' && name.test((n as postcss.AtRule).name);
const tidy = (selector: string) => selector.replace(/\s+/g, ' ').trim();

/** Every way a style sheet's motion could outlive the reduced-motion block, and how many moving selectors it has. */
function motionProblems(css: string): { problems: string[]; moving: number } {
  const root = postcss.parse(css);
  const problems: string[] = [];
  const blocks = root.nodes.filter((n) => isAtRule(n, /^media$/) && tidy((n as postcss.AtRule).params) === REDUCED);
  const [block] = blocks;
  if (blocks.length !== 1 || !block) return { problems: [`${blocks.length} top-level reduced-motion blocks, expected 1`], moving: 0 };

  root.walkAtRules((rule) => {
    if (/^(layer|apply)$/.test(rule.name)) problems.push(`@${rule.name} ${rule.params}`);
    if (rule.name === 'import' && /\blayer\b/.test(rule.params)) problems.push(`@import into a layer: ${rule.params}`);
    if (rule !== block && /reduced-motion/.test(rule.params)) problems.push(`a second reduced-motion rule: ${rule.params}`);
  });

  const moving: { selector: string; family: string }[] = [];
  const off = new Set<string>();
  root.walkDecls((decl: Declaration) => {
    if (decl.important) problems.push(`forced declaration: ${decl.toString()}`);
    if (!MOTION.test(decl.prop) || decl.prop === 'animation-delay') return;
    if (within(decl, (n) => isAtRule(n, /keyframes$/))) return;
    if (decl.prop.startsWith('-webkit-')) problems.push(`prefixed: ${decl.prop}`);
    const rule = decl.parent as Rule;
    if (rule.type !== 'rule' || rule.parent?.type === 'rule' || within(decl, (n) => isAtRule(n, /^utility$/))) {
      problems.push(`${decl.prop} outside a plain rule`);
      return;
    }
    const family = decl.prop.startsWith('animation') ? 'animation' : SHIFT;
    const keys = rule.selectors.map((selector) => ({ selector: tidy(selector), family }));
    if (rule.parent === block) {
      if (decl.prop !== family || decl.value !== 'none') problems.push(`${rule.selector} still moves in the block`);
      else keys.forEach((k) => off.add(`${k.selector} | ${k.family}`));
      return;
    }
    moving.push(...keys);
    let top: Node = rule;
    while (top.parent && top.parent.type !== 'root') top = top.parent as Node;
    if (root.index(top as postcss.ChildNode) > root.index(block)) problems.push(`${rule.selector} comes after the block`);
  });
  for (const m of moving) {
    if (!off.has(`${m.selector} | ${m.family}`)) problems.push(`${m.selector}: ${m.family} is not switched off by the same selector`);
  }
  return { problems, moving: moving.length };
}

describe('H6: nothing in the headline moves under reduced motion', () => {
  it('(a) (b) (c) (f) globals.css switches off every rule that moves, in one block at the end', () => {
    const { problems, moving } = motionProblems(read('app', 'globals.css'));
    expect(moving).toBeGreaterThan(0);
    expect(problems, problems.join('\n')).toEqual([]);
  });

  const base = '.a .b { animation: x 1s; }';
  const block = `@media ${REDUCED} { .a .b { animation: none; } }`;

  it('accepts a sheet that is right (self-check)', () => {
    expect(motionProblems(base + block)).toEqual({ problems: [], moving: 1 });
  });

  it.each([
    ['a weaker selector in the block', `${base}@media ${REDUCED} { .b { animation: none; } }`],
    ['one selector of a list left out', `.a .b, .c { animation: x 1s; }${block}`],
    ['the block before a moving rule', `${block}${base}`],
    ['no block', base],
    ['longhand properties', `${base}.c { animation-name: x; animation-duration: 1s; }${block}`],
    ['a comment in place of the off rule', `${base}@media ${REDUCED} { /* .a .b { animation: none; } */ .c { color: red; } }`],
    ['a forced declaration', `.a .b { animation: x 1s !important; }${block}`],
    ['the block in a layer', `${base}@layer z { ${block} }`],
    ['a layered import', `@import "x" layer(y);${base}${block}`],
    ['an applied utility', `${base}.c { @apply y; }${block}`],
    ['a prefixed animation', `${base}.c { -webkit-animation: x 1s; }${block}`],
    [`a prefixed ${SHIFT}`, `${base}.c { -webkit-${SHIFT}: all 1s; }${block}`],
    ['a declaration in a custom utility', `${base}@utility c { animation: x 1s; }${block}`],
    ['a nested rule', `${base}.c { & .d { animation: x 1s; } }${block}`],
  ])('catches %s (self-check)', (_, css) => {
    expect(motionProblems(css).problems).not.toEqual([]);
  });

  it('(d) every class string in AppTile.tsx that moves carries its own off switch, and none is forced', () => {
    const off = 'motion-reduce:' + SHIFT + '-none';
    const strings = Array.from(read('components', 'AppTile.tsx').matchAll(/"([^"\n]*)"|'([^'\n]*)'|`([^`]*)`/g), (m) =>
      (m[1] ?? m[2] ?? m[3] ?? '').split(/\s+/),
    );
    const moving = strings.filter((s) => s.some((c) => c !== off && new RegExp(`(^|:|\\[|!)(${SHIFT}|animat)`).test(c)));
    expect(moving.length).toBeGreaterThan(0);
    expect(moving.filter((s) => !s.includes(off)).map((s) => s.join(' '))).toEqual([]);
    const forced = strings.flat().filter((c) => /(^|:)![\w[-]|[\w\])]!$/.test(c));
    expect(forced, `forced classes: ${forced.join(' ')}`).toEqual([]);
  });

  it('(e) the components carry no motion of their own but a delay', () => {
    const files = [['components', 'HomeShowcase.tsx'], ...readdirSync(join(ROOT, 'src', 'components', 'hero')).map((f) => ['components', 'hero', f])];
    expect(files.length).toBeGreaterThan(1);
    const utility = new RegExp(`(?<![\\w-])(${SHIFT}(?![\\w])|animate-|duration-)`);
    const inline = new RegExp(`\\b(animation(?!Delay\\b)|${SHIFT})\\w*['"]?\\s*:`);
    const scripted = /<animate|\.animate\(/;
    const found = files.flatMap((path) => [utility, inline, scripted].filter((p) => p.test(read(...path))).map((p) => `${path.join('/')}: ${p}`));
    expect(found).toEqual([]);
  });
});

describe('H7: the lit tile can win over the tile’s own classes', () => {
  const lit = /const LIT_CLASS = "([^"]*)";/.exec(read('components', 'AppTile.tsx'))?.[1];

  it('(a) is one class name', () => {
    expect(lit).toMatch(/^[\w-]+$/);
  });

  it('(b) has a rule of its own in globals.css that sets its edge color, its glow and its lift', () => {
    const rules = postcss.parse(read('app', 'globals.css')).nodes.filter((n): n is Rule => n.type === 'rule' && n.selector === `.${lit}`);
    const props = rules.flatMap((r) => r.nodes.filter((n): n is Declaration => n.type === 'decl').map((d) => d.prop));
    expect(props).toEqual(expect.arrayContaining(['border-color', 'box-shadow', 'translate']));
  });

  it('(c) no rule lifts by a transform, which would add to the tile’s own lift', () => {
    // Keyframes are left out: the word's entrance is one, and it does move by a transform.
    const lifts: string[] = [];
    postcss.parse(read('app', 'globals.css')).walkDecls('transform', (d) => {
      if (/translate/i.test(d.value) && !within(d, (n) => isAtRule(n, /keyframes$/))) lifts.push(String(d.parent));
    });
    expect(lifts).toEqual([]);
  });

  it('(d) gives keyboard focus a line of its own, with a gap', () => {
    // Focus on a tile always lights it, and the browser's own focus line is blue. Without this rule a blue
    // tile looks the same focused or not. The property's name is built from fragments: it is a class name too.
    const LINE = 'out' + 'line';
    const rules = postcss.parse(read('app', 'globals.css')).nodes.filter((n): n is Rule => n.type === 'rule' && n.selector === `.${lit}:focus-visible`);
    const decls = rules.flatMap((r) => r.nodes.filter((n): n is Declaration => n.type === 'decl').map((d) => [d.prop, d.value]));
    expect(Object.fromEntries(decls)).toEqual({ [LINE]: '2px solid var(--foreground)', [`${LINE}-offset`]: '3px' });
  });
});

describe('H8: the lighter marks and the glow can be seen on the dark page', () => {
  // A mark at a third of its strength reads well on white and vanishes on near-black. The owner chose these looks.
  const value = (selector: string, prop: string) =>
    postcss
      .parse(read('app', 'globals.css'))
      .nodes.filter((n): n is Rule => n.type === 'rule' && n.selector === selector)
      .flatMap((r) => r.nodes.filter((n): n is Declaration => n.type === 'decl' && n.prop === prop))
      .at(-1)?.value;

  it('leaves the light page as drawn, and at least doubles the strength on the dark one', () => {
    expect(value('.hero-tones', '--hero-lighter')).toBe('1');
    expect(Number(value('.dark .hero-tones', '--hero-lighter'))).toBeGreaterThanOrEqual(2);
  });

  it('puts every lighter mark in an app’s color through that setting', () => {
    const drawings = read('components', 'hero', 'HeroDrawings.tsx');
    expect(drawings.match(/lighter\(/g)?.length).toBe(5);
    expect(drawings.match(/(fill|stroke)Opacity[=:]\s*[{"]*[^,\n]*\b0\.[1-7]\d*/g)?.filter((m) => !m.includes('lighter(')) ?? []).toEqual([
      'strokeOpacity="0.6',
      'strokeOpacity="0.3',
    ]);
  });

  it('gives the lit tile a glow of its own there', () => {
    const [light, dark] = [value('.hero-lit', 'box-shadow'), value('.dark .hero-lit', 'box-shadow')];
    expect(dark).toContain('var(--tile-color)');
    expect(dark).not.toBe(light);
  });
});
