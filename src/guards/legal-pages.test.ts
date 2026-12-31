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

/**
 * What the Security page tells users about past problems and past reviews (2.21.0). The owner approved these words.
 * Each part is compared whole, from its heading to the next one, so an added sentence fails as well as a changed one.
 */
describe('the Security page states its reviews and advisories word for word', () => {
  const text = pageText('security');

  /** The text from one heading up to the next. Each heading must appear exactly once. */
  function part(heading: string, next: string): string {
    for (const h of [heading, next]) {
      expect(text.split(h).length - 1, `times "${h}" appears on the page`).toBe(1);
    }
    return text.slice(text.indexOf(heading), text.indexOf(next)).trim();
  }

  const REVIEWS = 'Security reviews';
  const ADVISORIES = 'Security advisories';
  const GANTT = 'GanttApp™: deleted projects, fixed December 28, 2026';
  const EXPORT = 'MyScrumBudget™: exporting one project, fixed December 26, 2026';
  const CONNECT_AI = 'Connect AI, fixed between October 24 and December 29, 2026';
  const ACCOUNTS = 'Accounts and shared projects, fixed between October 24 and December 30, 2026';
  const SCOPE = 'Scope and rules for testing';

  it('promises an advisory for a fixed security issue', () => {
    expect(text).toContain(
      'When a fixed security issue could have affected users’ data, we publish a short security advisory after the fix is deployed.',
    );
  });

  it('lists the security reviews', () => {
    expect(part(REVIEWS, ADVISORIES)).toBe(
      [
        REVIEWS,
        'The operator reviews its own code for security, with the help of AI models, and plans a review at least once a quarter. This is an intention, not a commitment. These are self-reviews. No independent party has audited or penetration-tested SPERT® Suite.',
        'December 21 to 23, 2026: the Connect AI server, the relay’s access rules, and the Connect AI code in SPERT® Scheduler, SPERT® Story Map, SPERT® Forecaster and SPERT® CFD.',
        'October 24 and 25, 2026: the shared database’s access rules, the server functions, and the code of all seven apps.',
      ].join(' '),
    );
  });

  it('puts the newest advisory first', () => {
    expect(part(ADVISORIES, GANTT)).toBe(ADVISORIES);
  });

  it('has the advisory about deleted GanttApp projects', () => {
    expect(part(GANTT, EXPORT)).toBe(
      [
        GANTT,
        'Before this fix, deleting a GanttApp™ project from an account, or replacing it with an imported file, could leave its releases and saved snapshots in the database. A signed-in person who still had the project’s internal identifier could then read, change or delete them. Former members of the project, people invited to it and people who were given an exported file of it could have that identifier.',
        'Releases and snapshots are now deleted with the project. On December 27, we removed the ones that had been left behind, and a daily clean-up removes any left since then. We have had no report that anyone did this, but we can’t rule it out. You don’t need to do anything.',
      ].join(' '),
    );
  });

  it('has the advisory about exporting one project', () => {
    expect(part(EXPORT, CONNECT_AI)).toBe(
      [
        EXPORT,
        'Before version 0.50.3, a file exported for one project also held your whole team pool, with everyone’s name and role, and all your labor rates. If someone you shared a project with exported it, the file held your labor rates too. Now the file holds only the people and rates used on that project. Export All still includes everything.',
        'If you gave someone a file exported for one project, it may hold names and rates you didn’t mean to share.',
      ].join(' '),
    );
  });

  it('has the advisory about Connect AI', () => {
    expect(part(CONNECT_AI, ACCOUNTS)).toBe(
      [
        CONNECT_AI,
        'These problems concerned people who connected an AI assistant to SPERT® Scheduler, SPERT® Story Map or SPERT® Forecaster. All of them are fixed.',
        'Signing out. Until December 24, signing out did not always end the connection. The assistant could keep reading the connected project and, in SPERT® Scheduler and SPERT® Story Map, changing it, for up to seven days after its last use.',
        'Disconnecting. Until December 22, in a rare case, Disconnect in SPERT® Story Map did not end the connection, although it looked as if it had. The assistant could keep its access until the connection expired.',
        'Changing projects. Until December 22, SPERT® Scheduler could leave the connection to an earlier project running. Until December 29, if you used your browser’s history to go straight from one SPERT® Scheduler project to another, an assistant connected to the first could read the second when Read Mode was on, and could change it. Until November 13, SPERT® Story Map could apply an assistant’s change to a different product.',
        'Shared connections. Until December 22, someone who had a connection’s identifier, or who saw a pairing code in time, could use that connection too.',
        'Read Mode in SPERT® Forecaster. Until December 21, someone who had a connection’s identifier could cause the open project to be uploaded although Read Mode was off.',
        'Pairing codes. Until October 24, the codes were short enough to guess with many attempts.',
        'We know of no one outside our own testing who used Connect AI during that time. If you did, disconnect your assistant and connect it again with a new code. You don’t need to do anything else.',
      ].join(' '),
    );
  });

  it('has the advisory about accounts and shared projects', () => {
    expect(part(ACCOUNTS, SCOPE)).toBe(
      [
        ACCOUNTS,
        'These problems concerned people who sign in to a SPERT® app. All of them are fixed.',
        'Contact details. Until December 3, a person signed in to a SPERT® app could look up other users’ names, email addresses and profile-photo links.',
        'Sharing with the wrong person. Until October 24, someone could claim another person’s email address in their profile and receive a project meant for that person.',
        'Unwanted projects. Until December 5, a signed-in person could put a project on another user’s project list without an invitation.',
        'Removed members. Until December 5, a person removed from a shared project could, in rare cases, be put back by a later save.',
        'Projects that stopped an app. Until October 29, a shared project could hold content that kept an app from opening for its other members. In SPERT® Forecaster, it could also add sprints to another project.',
        'Invitations. Until December 29, in rare cases, someone invited to a project that was later deleted could be added to another person’s copy of that project.',
        'Shared browsers. Until December 30, when two people used SPERT® Story Map in the same browser, an import the first person left open stayed open for the next person, who could add its products to their own account. In rare cases, other products of the first person could also be copied into the next person’s account.',
        'We have had no report that anyone did any of this, but we can’t rule it out. If you own shared projects, check who is on each member list. If you share a browser with someone, look for products in SPERT® Story Map that aren’t yours. You don’t need to do anything else.',
      ].join(' '),
    );
  });

  /**
   * The compiler drops a plain space after a closing tag when the text that follows holds an entity and runs over
   * several lines: the built page then reads "Signing out.Until". The source looks right, so only {' '} is allowed.
   */
  it('writes the space after bold words as {\' \'}', () => {
    const source = readFileSync(join(process.cwd(), 'src', 'app', 'security', 'page.tsx'), 'utf-8');
    const after = [...source.matchAll(/<\/strong>(.{0,5})/g)].map((m) => m[1]);
    expect(after).toHaveLength(15);
    expect(after.filter((s) => s !== "{' '}")).toEqual([]);
  });

  /** People link to an advisory by its id. */
  it('keeps each advisory’s address', () => {
    const source = readFileSync(join(process.cwd(), 'src', 'app', 'security', 'page.tsx'), 'utf-8');
    expect([...source.matchAll(/<h4 id="([^"]+)"/g)].map((m) => m[1])).toEqual([
      'advisory-ganttapp-deleted-projects',
      'advisory-myscrumbudget-export',
      'advisory-connect-ai',
      'advisory-accounts-shared-projects',
    ]);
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

describe('the Approval Kit page', () => {
  const text = pageText('approval-kit');

  it('names the Approval Guide as its document is named', () => {
    expect(text).toContain('Project managers: read the Approval Guide first.');
  });

  /** The notice corrected edition 2.3.1. Edition 3.0.0 has a What Changed document instead. */
  it('no longer lists changes since the edition', () => {
    expect(text).toContain('If you used an earlier edition: read What Changed.');
    expect(text).not.toContain('Changes since this edition');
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
