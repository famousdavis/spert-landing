// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

/**
 * AI-4 (2.15.11): a Connect AI session has a hard lifetime of 30 days from
 * its `createdAt`, however much it is used.
 *
 * The rules hold three parts of it, and each has a must-allow control next
 * to its must-deny, so a rule that refused everything would red here too:
 *
 *   1. `createdAt` is the server's clock on create, so the browser cannot
 *      choose when its own 30 days start.
 *   2. `expiresAt` is a timestamp at most 8 days ahead, on create and on
 *      every update, so a sessionId-holder cannot set it to the year 3000 and
 *      outlive the TTL policy. The apps write 7 days ahead.
 *   3. No browser update after 30 days. Story Map and Scheduler read the
 *      refusal as "start a new session"; the hourly expireAiSessions sweep
 *      deletes the document for Forecaster, which does not.
 *
 * The writes below are the apps' real shapes: the create all three send
 * (Story Map's `createSessionDoc`, Scheduler's `createFreshSession`,
 * Forecaster's `startSession`), the heartbeat, the resume, and the
 * visibilitychange write. All sessions are unauthenticated, as in the apps.
 */

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  doc,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  type Firestore,
} from 'firebase/firestore';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';

const COL = 'anonymous_sessions';
const SID = '11111111-1111-4111-8111-111111111111';
const MIN = 60 * 1000;
const DAY = 24 * 60 * MIN;

let testEnv: RulesTestEnvironment;

beforeAll(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: 'spert-suite',
    firestore: {
      host: '127.0.0.1',
      port: 8080,
      rules: readFileSync(resolve(process.cwd(), 'firestore.rules'), 'utf8'),
    },
  });
});

afterAll(async () => {
  await testEnv?.cleanup();
});

beforeEach(async () => {
  await testEnv.clearFirestore();
});

const browser = (): Firestore =>
  testEnv.unauthenticatedContext().firestore() as unknown as Firestore;

const inDays = (d: number): Date => new Date(Date.now() + d * DAY);

/** The create every app sends, with overrides. */
function createDoc(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    createdAt: serverTimestamp(),
    lastActiveAt: serverTimestamp(),
    expiresAt: inDays(7),
    browserConnectedAt: serverTimestamp(),
    openProductId: 'p1',
    consentWrite: true,
    consentRead: false,
    lastSeq: 0,
    appVersion: '0.0.0-test',
    appId: 'storymap',
    ...over,
  };
}

/** Seed a session created `ageMs` ago, rules off, as production would hold it. */
async function seed(ageMs: number, over: Record<string, unknown> = {}): Promise<void> {
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const admin = ctx.firestore() as unknown as Firestore;
    await setDoc(doc(admin, COL, SID), {
      ...createDoc(),
      createdAt: Timestamp.fromMillis(Date.now() - ageMs),
      lastActiveAt: Timestamp.now(),
      browserConnectedAt: Timestamp.now(),
      ...over,
    });
  });
}

const ref = () => doc(browser(), COL, SID);

const heartbeat = () =>
  updateDoc(ref(), {
    browserConnectedAt: serverTimestamp(),
    lastActiveAt: serverTimestamp(),
    expiresAt: inDays(7),
    openProductId: 'p1',
  });

const resume = () =>
  updateDoc(ref(), {
    consentRead: true,
    openProductId: 'p1',
    lastActiveAt: serverTimestamp(),
    browserConnectedAt: serverTimestamp(),
    expiresAt: inDays(7),
  });

/** Moves no `expiresAt`: the stored one is still checked. */
const visible = () =>
  updateDoc(ref(), { browserConnectedAt: serverTimestamp(), openProductId: 'p2' });

describe('create: createdAt is the server clock', () => {
  it('ALLOWED: the apps\' create, serverTimestamp() createdAt and expiresAt 7 days out', async () => {
    await assertSucceeds(setDoc(ref(), createDoc()));
  });

  it('ALLOWED: expiresAt 8 days out minus a minute (client clock a day fast)', async () => {
    await assertSucceeds(
      setDoc(ref(), createDoc({ expiresAt: new Date(Date.now() + 8 * DAY - MIN) })),
    );
  });

  it('DENIED: a createdAt the browser chose, 40 days back', async () => {
    await assertFails(
      setDoc(ref(), createDoc({ createdAt: Timestamp.fromMillis(Date.now() - 40 * DAY) })),
    );
  });

  it('DENIED: a createdAt the browser chose, in the future', async () => {
    await assertFails(setDoc(ref(), createDoc({ createdAt: Timestamp.fromDate(inDays(365)) })));
  });

  it('DENIED: a client-clock createdAt, even one close to now', async () => {
    await assertFails(setDoc(ref(), createDoc({ createdAt: Timestamp.now() })));
  });

  it('DENIED: expiresAt in the year 3000', async () => {
    await assertFails(setDoc(ref(), createDoc({ expiresAt: new Date('3000-01-01T00:00:00Z') })));
  });

  it('DENIED: expiresAt as a string', async () => {
    await assertFails(setDoc(ref(), createDoc({ expiresAt: inDays(7).toISOString() })));
  });
});

describe('update: nothing after 30 days, expiresAt bounded', () => {
  it('ALLOWED: heartbeat on a day-old session', async () => {
    await seed(DAY);
    await assertSucceeds(heartbeat());
  });

  it('ALLOWED: resume on a day-old session', async () => {
    await seed(DAY);
    await assertSucceeds(resume());
  });

  it('ALLOWED: visibilitychange on a day-old session (expiresAt unchanged)', async () => {
    await seed(DAY);
    await assertSucceeds(visible());
  });

  it('ALLOWED: heartbeat a minute short of 30 days', async () => {
    await seed(30 * DAY - MIN);
    await assertSucceeds(heartbeat());
  });

  it('DENIED: heartbeat a minute past 30 days', async () => {
    await seed(30 * DAY + MIN);
    await assertFails(heartbeat());
  });

  it('DENIED: resume a minute past 30 days (Story Map and Scheduler then start afresh)', async () => {
    await seed(30 * DAY + MIN);
    await assertFails(resume());
  });

  it('DENIED: visibilitychange a minute past 30 days', async () => {
    await seed(30 * DAY + MIN);
    await assertFails(visible());
  });

  it('DENIED: a day-old session pushing expiresAt to the year 3000', async () => {
    await seed(DAY);
    await assertFails(updateDoc(ref(), { expiresAt: new Date('3000-01-01T00:00:00Z') }));
  });

  it('DENIED: a day-old session pushing expiresAt 9 days out', async () => {
    await seed(DAY);
    await assertFails(updateDoc(ref(), { expiresAt: inDays(9) }));
  });

  it('DENIED: any update to a session whose createdAt is not a timestamp (fail closed)', async () => {
    await seed(DAY, { createdAt: '2026-11-28T00:00:00Z' });
    await assertFails(visible());
  });
});
