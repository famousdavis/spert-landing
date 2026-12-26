// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, it, expect } from 'vitest';

import sitemap from '../app/sitemap';
import { ASSISTANTS } from '../data/connectAi';
import { changelog } from '../data/changelog';

/**
 * Words on the site's pages that the legal documents rely on, or that state a
 * checked fact (2.20.0). Each is pinned so that a tidy-up can't change what the
 * site promises. A deliberate change moves the page and the literal together.
 *
 * It reads each page's source as a reader would see it: tags, comments and line
 * breaks out, entities in. What it cannot see is the built page.
 */
function pageText(...path: string[]): string {
  return readFileSync(join(process.cwd(), 'src', 'app', ...path, 'page.tsx'), 'utf-8')
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, '')
    .replace(/\{formatName\('([^']*)'\)\}/g, '$1')
    .replace(/\{' '\}/g, ' ')
    .split(/<[^>]*>/)
    .join('')
    .replace(/&rsquo;/g, '’')
    .replace(/&reg;/g, '®')
    .replace(/\s+/g, ' ')
    .replace(/ ([.,])/g, '$1');
}

describe('the Security page holds the rules the Terms of Service point to', () => {
  const text = pageText('security');

  /** Terms §4 (1.5) bans security testing except as these published rules permit. */
  it('has the heading and the permission, word for word', () => {
    expect(text).toContain('Scope and rules for testing');
    expect(text).toContain(
      'social engineering and phishing. You may test in good faith within this scope, using only your own account and your own data. For anything else, ask us first at security@spertsuite.com.',
    );
  });

  it('links to the page about testing', () => {
    expect(text).toContain('See also: How the apps are tested.');
  });
});

describe('How the apps are tested', () => {
  const text = pageText('how-the-apps-are-tested');

  it('is in the sitemap', () => {
    expect(sitemap().map((e) => e.url)).toContain('https://spertsuite.com/how-the-apps-are-tested');
  });

  it('says exactly what was checked', () => {
    expect(text).toContain(
      'Every change to a SPERT® Suite app has to pass that app’s automated tests before it is released, and GitHub blocks any change that fails. Together, the apps have more than 15,000 of these tests. Some check the math: SPERT® Scheduler, for example, must reproduce a stored set of simulation results, and MyScrumBudget™ must produce the expected costs for a worked example. The rules that control who can open a cloud project are tested too.',
    );
    expect(text).toContain(
      'You don’t have to take our word for it. The source code, test results and changelogs are public, and IT reviewers can read the Approval Kit. Tests can’t catch everything, so if a number looks wrong, check it and tell us.',
    );
    expect(text).toContain('Not a warranty.');
  });

  /**
   * The page's date is the day of the release that last checked its statements. When a later release checks them
   * again, move the date on the page and this version together.
   */
  const CHECKED_IN = '2.20.0';
  it('carries the date of the release that last checked it', () => {
    const asOf = /const AS_OF = '([^']+)'/.exec(
      readFileSync(join(process.cwd(), 'src', 'app', 'how-the-apps-are-tested', 'page.tsx'), 'utf-8'),
    )?.[1];
    const release = changelog.find((e) => e.version === CHECKED_IN);
    expect(release, `no changelog entry for ${CHECKED_IN}`).toBeDefined();
    expect(asOf, `the page's date is not the date of the ${CHECKED_IN} entry`).toBe(release?.date);
  });
});

describe('the Approval Kit page says what has changed since the kit was checked', () => {
  const text = pageText('approval-kit');

  it('has the notice, word for word', () => {
    for (const sentence of [
      'The facts in this edition were checked on November 29, 2026. Since then:',
      'spertsuite.com and the apps count visits with Vercel Web Analytics, without cookies, as the Privacy Policy (section 2.8) describes.',
      'The apps no longer have a storage setting. Signed out, your work stays in your browser, unless you use Connect AI. Signed in, it is saved in your account.',
      'A Connect AI session now ends no later than 30 days after it starts, and SPERT® CFD offers Connect AI, read-only, from version 0.28.0.',
      'New Terms of Service and a new Privacy Policy take effect on December 31, 2026. From then, where this kit quotes either of them, the new text replaces the quotation.',
    ]) {
      expect(text).toContain(sentence);
    }
  });

  /** A version number here goes stale the day the next edition is published. */
  it('names no Privacy Policy version', () => {
    expect(text).not.toMatch(/Privacy Policy (v|version )?\d/i);
  });
});

describe('the Connect AI setup page', () => {
  const text = pageText('help', 'connect-ai');

  /** The server refuses a session 30 days after it began (AI-4): guards/ai-session-lifetime.test.ts. */
  it('gives both limits on a connection', () => {
    expect(text).toContain(
      'Otherwise it ends by itself 7 days after it was last used, and 30 days after you connected at the latest.',
    );
  });

  it('does not call Grok’s maker xAI', () => {
    expect(ASSISTANTS.find((a) => a.id === 'grok')?.maker).toBe('SpaceX Super Intelligence');
    expect(text).toContain('Its maker names no plan limit.');
    expect(text).not.toMatch(/\bxAI\b/);
  });
});
