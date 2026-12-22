// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

/**
 * AI-4 (2.15.11): the Connect AI hard lifetime is one number written twice,
 * in two languages that cannot import each other: `SESSION_MAX_AGE_DAYS` in
 * the MCP server, and `duration.value(N, 'd')` in the session update rule.
 * If they drift, either the server serves a session the browser can no
 * longer heartbeat, or the browser keeps alive one the server refuses. The
 * hourly sweep imports the constant, so it cannot drift on its own.
 */

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (p: string) => readFileSync(resolve(process.cwd(), p), 'utf8');

/** The rules text from one `match` line up to the next one named. */
function rulesBetween(from: string, to: string): string {
  const rules = read('firestore.rules');
  const start = rules.indexOf(from);
  const end = rules.indexOf(to, start);
  expect(start, `${from} found`).toBeGreaterThan(-1);
  expect(end, `${to} found after it`).toBeGreaterThan(start);
  return rules.slice(start, end);
}

/** The session document's own rules, up to its first subcollection (`ops`). */
const sessionBlock = () =>
  rulesBetween('match /anonymous_sessions/{sessionId} {', 'match /ops/{opId}');

/** The Read Mode snapshot's rules. */
const snapshotBlock = () =>
  rulesBetween('match /snapshot/{doc} {', 'match /pairing_codes/{code}');

const EXPIRY_BOUND =
  /request\.resource\.data\.expiresAt <= request\.time \+ duration\.value\(8, 'd'\)/g;

describe('AI-4: one hard lifetime, in the rules and the MCP server', () => {
  it('the server constant is a whole number of days', () => {
    const m = read('functions/src/mcp/session.ts').match(
      /export const SESSION_MAX_AGE_DAYS = (\d+);/,
    );
    expect(m, 'SESSION_MAX_AGE_DAYS declared').not.toBeNull();
  });

  it('the update rule refuses at exactly that many days after createdAt', () => {
    const days = read('functions/src/mcp/session.ts').match(
      /export const SESSION_MAX_AGE_DAYS = (\d+);/,
    )![1];
    const block = sessionBlock();
    const caps = [
      ...block.matchAll(/request\.time < resource\.data\.createdAt \+ duration\.value\((\d+), 'd'\)/g),
    ].map((m) => m[1]);
    expect(caps).toEqual([days]);
  });

  it('the sweep uses the constant, not a literal', () => {
    const sweep = read('functions/src/mcp/expireAiSessions.ts');
    expect(sweep).toMatch(/import \{SESSION_MAX_AGE_DAYS\} from "\.\/session";/);
    expect(sweep).toMatch(/Date\.now\(\) - SESSION_MAX_AGE_DAYS \*/);
  });

  it('create pins createdAt to request.time, and both ops bound expiresAt', () => {
    const block = sessionBlock();
    expect(block).toContain('request.resource.data.createdAt == request.time');
    expect(block.match(EXPIRY_BOUND)?.length, 'one bound on create, one on update').toBe(2);
  });

  it('the snapshot rule carries its own bound on expiresAt', () => {
    expect(snapshotBlock().match(EXPIRY_BOUND)?.length).toBe(1);
  });

  it('the sweep is exported, so a functions deploy creates it', () => {
    expect(read('functions/src/index.ts')).toContain(
      'export {expireAiSessions} from "./mcp/expireAiSessions";',
    );
  });
});
