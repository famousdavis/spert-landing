// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { compile } from '@tailwindcss/node';
import { describe, it, expect } from 'vitest';

/**
 * The page is set in Geist. From 1.0 to 2.17.2 it was not, and nobody noticed: `next/font`'s variable
 * classes sat on `<body>`, while Tailwind declares `--font-sans: var(--font-geist-sans)` on `:root`.
 * A custom property resolves on the element that declares it, so on `<html>` it came out empty, the
 * body's `font-family` was invalid, and every page fell back to the system font.
 *
 * ⚠️ WHAT THIS CAN AND CANNOT SEE. It runs in Node: it reads `layout.tsx` as text and compiles
 * `globals.css` with the repo's own Tailwind. So it proves the wiring (each font variable the root
 * rules read is set on `<html>`, by a font the layout loads), and it would have failed on 1.0. It
 * cannot prove what a browser computes, that a font file downloads, or that Geist is what gets
 * painted. Those were measured in headless Chrome for 2.17.3; measure again after touching either file.
 */

const ROOT = join(__dirname, '..', '..');
const LAYOUT = join(ROOT, 'src', 'app', 'layout.tsx');
const GLOBALS_CSS = join(ROOT, 'src', 'app', 'globals.css');

const layout = readFileSync(LAYOUT, 'utf8');

/** `const geistSans = Geist({ variable: '--font-geist-sans', ... })` as geistSans -> --font-geist-sans. */
const loaded = new Map(
  Array.from(layout.matchAll(/^const (\w+) = \w+\(\{[^}]*?\bvariable: '(--[\w-]+)'/gm), (m) => [m[1], m[2]] as const),
);

/** The custom properties `next/font` sets on an element, read from the classes in its opening tag. */
function fontVariablesOn(tag: 'html' | 'body'): string[] {
  const open = new RegExp(`<${tag}\\s[^>]*>`).exec(layout)?.[0];
  if (!open) throw new Error(`layout.tsx: no opening <${tag}> tag with attributes`);
  return Array.from(open.matchAll(/\$\{(\w+)\.variable\}/g), (m) => loaded.get(m[1]) ?? `unknown font ${m[1]}`);
}

/** The declarations of every compiled rule whose selector list is exactly `selector`. */
function declarations(css: string, selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return Array.from(css.matchAll(new RegExp(`^\\s*${escaped}\\s*\\{([^{}]*)\\}`, 'gm')), (m) => m[1]).join('\n');
}

describe('the page is set in Geist, not the system font', () => {
  it('every font variable the root rules read is set on <html>', async () => {
    const compiler = await compile(readFileSync(GLOBALS_CSS, 'utf8'), { base: dirname(GLOBALS_CSS), onDependency() {} });
    const root = declarations(compiler.build([]), ':root, :host');

    // The premise: Tailwind declares these on :root. If an upgrade changes that, look again here.
    expect(root).toMatch(/--font-sans:\s*var\(--font-geist-sans\)/);

    const read = new Set(Array.from(root.matchAll(/^\s*--[\w-]*font[\w-]*:\s*var\((--font-[\w-]+)\)/gm), (m) => m[1]));
    expect([...read].sort()).toEqual(['--font-geist-mono', '--font-geist-sans']);
    expect(fontVariablesOn('html').sort()).toEqual([...read].sort());
  }, 60_000);

  it("the body's font-family starts with --font-sans", () => {
    expect(declarations(readFileSync(GLOBALS_CSS, 'utf8'), 'body')).toMatch(/font-family:\s*var\(--font-sans\)/);
  });
});
