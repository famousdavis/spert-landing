// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

/**
 * Firestore Security Rules — SH-2: no client may list any `*_profiles`
 * collection.
 *
 * WHY THIS EXISTS
 * ---------------
 * The eight profile collections each allowed
 *   allow list: if isAuth() && request.query.limit <= 1;
 * which stopped a bulk read but let any signed-in user page through every
 * profile one document at a time, or probe for one address with
 * `where('email', '==', …)`, harvesting the suite's emails. Each block now
 * reads `allow list: if false;`. Reads are `get` by uid only, which is how
 * every app's member list reads profiles. The three remaining client list
 * queries (AHP, Forecaster, Story Map) sit in branches that render only when
 * INVITATIONS_ENABLED is false, a compile-time true in all three apps.
 *
 * THIS FILE IS THE ONLY COVERAGE OF THESE `list` RULES. They are not written
 * with hasOnly(), so they appear in no register and the register guard does
 * not see them.
 *
 * WHAT THIS SUITE PINS (per collection, 6 cases × 8 collections = 48)
 * -----------------------------------------------------------------
 *   L1  signed in, where(email ==) + limit(1)   deny   (the one-address probe)
 *   L2  signed in, limit(1)                     deny   (paging one at a time)
 *   L3  signed in, unbounded getDocs            deny   (was already denied: it
 *       guards against a relaxation back to plain isAuth())
 *   L4  signed in, get another user's document  allow  (member lists still work)
 *   L5  signed in, write own document           allow  (the app's own payload,
 *       with the token's email, so it stays valid under A-03's email pin)
 *   L6  signed out, get                         deny
 *
 * Payloads are each app's profile keys (plan v4 §3b, the same table as
 * profile-email-binding.test.ts). MyScrumBudget's L5 sends its first-write
 * shape, `createdAt` included, since nothing is seeded for Ann.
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
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  where,
  type Firestore,
} from 'firebase/firestore';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';

const ANN = 'ann';
const BOB = 'bob';
const ANN_EMAIL = 'ann@example.edu';
const PROBED = 'x@example.edu';

type Payload = Record<string, unknown>;

const fourKeys = (email: string): Payload => ({
  displayName: 'Ann',
  email,
  photoURL: null,
  updatedAt: serverTimestamp(),
});

/** Each collection and the shape its app writes when no document exists yet. */
const COLLECTIONS: { name: string; firstWrite: (email: string) => Payload }[] = [
  { name: 'spertsuite_profiles', firstWrite: fourKeys },
  { name: 'spertahp_profiles', firstWrite: fourKeys },
  { name: 'spertcfd_profiles', firstWrite: fourKeys },
  { name: 'ganttapp_profiles', firstWrite: fourKeys },
  {
    name: 'spertforecaster_profiles',
    firstWrite: (email) => ({ displayName: 'Ann', email, photoURL: null, lastSignIn: serverTimestamp() }),
  },
  { name: 'spertstorymap_profiles', firstWrite: fourKeys },
  { name: 'spertscheduler_profiles', firstWrite: fourKeys },
  {
    name: 'myscrumbudget_profiles',
    firstWrite: (email) => ({
      displayName: 'Ann',
      email,
      lastLogin: serverTimestamp(),
      createdAt: serverTimestamp(),
    }),
  },
];

let testEnv: RulesTestEnvironment;

function asAnn(): Firestore {
  return testEnv
    .authenticatedContext(ANN, { email: ANN_EMAIL, email_verified: true })
    .firestore() as unknown as Firestore;
}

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
  // Bob's profile carries the probed address, so L1 is a probe that would find someone.
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore() as unknown as Firestore;
    for (const c of COLLECTIONS) {
      await setDoc(doc(db, c.name, BOB), { displayName: 'Bob', email: PROBED });
    }
  });
});

describe.each(COLLECTIONS)('SH-2 $name: listing is refused, get by uid still works', (c) => {
  it('L1 signed in, where(email ==) + limit(1): denied', async () => {
    await assertFails(getDocs(query(collection(asAnn(), c.name), where('email', '==', PROBED), limit(1))));
  });

  it('L2 signed in, limit(1): denied', async () => {
    await assertFails(getDocs(query(collection(asAnn(), c.name), limit(1))));
  });

  it('L3 signed in, unbounded getDocs: denied', async () => {
    await assertFails(getDocs(collection(asAnn(), c.name)));
  });

  it("L4 signed in, get another user's document: allowed", async () => {
    await assertSucceeds(getDoc(doc(asAnn(), c.name, BOB)));
  });

  it('L5 signed in, write own document with own email: allowed', async () => {
    await assertSucceeds(setDoc(doc(asAnn(), c.name, ANN), c.firstWrite(ANN_EMAIL), { merge: true }));
  });

  it('L6 signed out, get: denied', async () => {
    const db = testEnv.unauthenticatedContext().firestore() as unknown as Firestore;
    await assertFails(getDoc(doc(db, c.name, BOB)));
  });
});
