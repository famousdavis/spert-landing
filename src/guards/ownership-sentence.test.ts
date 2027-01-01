// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * The footer says who owns the marks (2.22.9). The words are the ones every
 * app shows on its About page, where each app pins them with a test of its
 * own. The list of names has to agree with LICENSE clause (c) and Terms of
 * Service section 7, so a name added or dropped in one place is a change to
 * all of them.
 *
 * Read from the source file: the root package has no page renderer in its
 * tests. Each symbol sits in a <Mark> element, which draws it small and raised.
 */

const SENTENCE =
  'SPERT®, Statistical PERT® and Estimation Made Easy® are registered trademarks of famousdavis, LLC. ' +
  'GanttApp™ and MyScrumBudget™ are trademarks of famousdavis, LLC.';

const footer = readFileSync(join(process.cwd(), 'src/components/Footer.tsx'), 'utf8');

/** The footer's words as a reader sees them: each <Mark> replaced by its symbol, line breaks turned into spaces. */
function wordsOf(source: string): string {
  return source.replace(/<Mark>(.)<\/Mark>/g, '$1').replace(/\s+/g, ' ');
}

describe('the ownership sentence in the footer', () => {
  it('O1: is there, word for word', () => {
    expect(wordsOf(footer)).toContain(SENTENCE);
  });

  it('O2: draws every symbol through Mark, never as a bare character in the sentence', () => {
    const start = footer.indexOf('SPERT<Mark>');
    expect(start, 'the sentence is no longer written with <Mark>').toBeGreaterThan(-1);
    const written = footer.slice(start, footer.indexOf('</div>', start));
    expect(written.match(/<Mark>[®™]<\/Mark>/g)).toHaveLength(5);
    expect(written.replace(/<Mark>.<\/Mark>/g, '')).not.toMatch(/[®™]/);
  });

  it('O3: puts no symbol on a descriptive word', () => {
    expect(wordsOf(footer)).not.toMatch(/(Suite|Scheduler|Forecaster|Story Map|CFD|AHP)\s?[®™]/);
  });

  it('O4: the reader used here finds a symbol that is present', () => {
    expect(wordsOf('Estimation Made Easy<Mark>®</Mark> and\n  more')).toBe('Estimation Made Easy® and more');
    expect(wordsOf('SPERT<Mark>®</Mark> Suite<Mark>™</Mark>')).toMatch(/(Suite|Scheduler)\s?[®™]/);
  });
});
