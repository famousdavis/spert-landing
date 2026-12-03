// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

/**
 * Firestore Security Rules — A-03 (profile email binding): a profile's `email`
 * must be the signed-in account's own.
 *
 * WHY THIS EXISTS
 * ---------------
 * Each of the eight `*_profiles` collections let a signed-in user write any
 * email into their own document. That granted no access (SH-1, landing
 * v2.6.3, stopped every function resolving identity from a profile), but the
 * planted address showed in member lists across the suite. Each block's
 * `allow write` now also requires
 *   request.method == 'delete' || profileEmailMatchesToken()
 * and the helper compares `request.resource.data.email` with the token's
 * `email` claim, both lowered, defaulting a missing claim to ''.
 *
 * These pins are written without hasOnly(), so they appear in no register and
 * the register guard does not see them; this file is their coverage.
 *
 * WHAT THIS SUITE PINS (per collection, 14 cases × 8 collections = 112)
 * -------------------------------------------------------------------
 *   C1  own email, lowercased                       allow
 *   C2  someone else's email                        deny
 *   C3  mixed-case claim, email as given            allow   (data side lowered)
 *   C4  mixed-case claim, email JS-lowered          allow   (token side lowered)
 *   C5  no email claim, email ''                    allow   (get() default)
 *   C6  no email claim, any address                 deny
 *   C7a planted seed, merge that omits `email`      deny    (merge keeps the plant)
 *   C7b planted seed, merge with own email          allow   (heals)
 *   C8  another uid writing this document           deny
 *   C9  owner deletes own document                  allow   (delete branch)
 *   C10 Microsoft, email_verified false             allow   (no verified check)
 *   C11 seed carrying legacy keys, own payload      allow   (no key set)
 *   N1  non-ASCII claim, email JS-lowered           deny, RECORDED: the
 *       emulator's lower() is ASCII-only. If this ever passes, revisit check
 *       D4a in the plan.
 *   N2  non-ASCII claim, email as given             allow
 *
 * Each collection's payload is the keys its app writes (plan v4 §3b). The
 * helper reads only `email`, so payload shape documents the apps; it is not a
 * tested dimension, and a wrong-shaped fixture would not be caught here.
 * MyScrumBudget's cases with no seed send its first-write shape, `createdAt`
 * included.
 *
 * Plan: spert-suite-docs apps/landing-page/PLAN_profile-email-binding-v4.md §7a.
 */

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
  type TokenOptions,
} from '@firebase/rules-unit-testing';
import { deleteDoc, doc, serverTimestamp, setDoc, type Firestore } from 'firebase/firestore';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';

const ANN = 'ann';
const BOB = 'bob';
const ANN_EMAIL = 'ann@example.edu';
const BOB_EMAIL = 'bob@example.edu';
const MIXED = 'Ann.Smith@Example.EDU';
const NON_ASCII = 'Ünal@Example.com';

type Payload = Record<string, unknown>;

interface Collection {
  name: string;
  /** The keys the app writes on a returning sign-in (plan v4 §3b). */
  payload: (email: string) => Payload;
  /** The first-write shape, where it differs (MyScrumBudget adds createdAt). */
  firstWrite?: (email: string) => Payload;
  /** A merge that omits `email`, from the same writer. */
  withoutEmail: () => Payload;
  /** Keys a returning user's stored document still carries. */
  legacy: Payload;
}

const fourKeys = (email: string): Payload => ({
  displayName: 'Ann',
  email,
  photoURL: null,
  updatedAt: serverTimestamp(),
});
const fourKeysNoEmail = (): Payload => ({ displayName: 'Ann', photoURL: null, updatedAt: serverTimestamp() });

const COLLECTIONS: Collection[] = [
  {
    name: 'spertsuite_profiles',
    payload: fourKeys,
    withoutEmail: fourKeysNoEmail,
    legacy: { extraKey: 'x' }, // no legacy keys in this app (§3b); an extra key stands in
  },
  {
    name: 'spertahp_profiles',
    payload: fourKeys,
    withoutEmail: fourKeysNoEmail,
    legacy: { extraKey: 'x' }, // no legacy keys in this app (§3b); an extra key stands in
  },
  {
    name: 'spertcfd_profiles',
    payload: fourKeys,
    withoutEmail: fourKeysNoEmail,
    legacy: { extraKey: 'x' }, // no legacy keys in this app (§3b); an extra key stands in
  },
  {
    name: 'ganttapp_profiles',
    payload: fourKeys,
    withoutEmail: fourKeysNoEmail,
    legacy: { lastLogin: 1, createdAt: 1 },
  },
  {
    name: 'spertforecaster_profiles',
    payload: (email) => ({ displayName: 'Ann', email, photoURL: null, lastSignIn: serverTimestamp() }),
    withoutEmail: () => ({ displayName: 'Ann', photoURL: null, lastSignIn: serverTimestamp() }),
    legacy: { extraKey: 'x' }, // no legacy keys in this app (§3b); an extra key stands in
  },
  {
    name: 'spertstorymap_profiles',
    payload: fourKeys,
    withoutEmail: fourKeysNoEmail,
    legacy: { lastLogin: 1 },
  },
  {
    name: 'spertscheduler_profiles',
    payload: fourKeys,
    withoutEmail: fourKeysNoEmail,
    legacy: { lastLogin: 1 },
  },
  {
    name: 'myscrumbudget_profiles',
    payload: (email) => ({ displayName: 'Ann', email, lastLogin: serverTimestamp() }),
    firstWrite: (email) => ({
      displayName: 'Ann',
      email,
      lastLogin: serverTimestamp(),
      createdAt: serverTimestamp(),
    }),
    withoutEmail: () => ({ displayName: 'Ann', lastLogin: serverTimestamp() }),
    legacy: { createdAt: 1 },
  },
];

let testEnv: RulesTestEnvironment;

function as(uid: string, token: TokenOptions): Firestore {
  return testEnv.authenticatedContext(uid, token).firestore() as unknown as Firestore;
}

const annToken: TokenOptions = { email: ANN_EMAIL, email_verified: true };

async function seed(col: string, id: string, data: Payload): Promise<void> {
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore() as unknown as Firestore, col, id), data);
  });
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
});

describe.each(COLLECTIONS)('A-03 $name: email bound to the signed-in account', (c) => {
  /** The shape a write with no stored document sends. */
  const fresh = (email: string) => (c.firstWrite ?? c.payload)(email);
  const write = (db: Firestore, id: string, data: Payload) => setDoc(doc(db, c.name, id), data, { merge: true });

  it('C1 own email, lowercased: allowed', async () => {
    await assertSucceeds(write(as(ANN, annToken), ANN, fresh(ANN_EMAIL)));
  });

  it("C2 someone else's email: denied", async () => {
    await assertFails(write(as(ANN, annToken), ANN, fresh(BOB_EMAIL)));
  });

  it('C3 mixed-case claim, email as given: allowed', async () => {
    await assertSucceeds(write(as(ANN, { email: MIXED, email_verified: true }), ANN, fresh(MIXED)));
  });

  it('C4 mixed-case claim, email JS-lowered: allowed', async () => {
    await assertSucceeds(write(as(ANN, { email: MIXED, email_verified: true }), ANN, fresh(MIXED.toLowerCase())));
  });

  it("C5 no email claim, email '': allowed", async () => {
    await assertSucceeds(write(as(ANN, {}), ANN, fresh('')));
  });

  it('C6 no email claim, any address: denied', async () => {
    await assertFails(write(as(ANN, {}), ANN, fresh('x@example.edu')));
  });

  it('C7a planted seed, merge without email: denied (the merge keeps the plant)', async () => {
    await seed(c.name, ANN, c.payload(BOB_EMAIL));
    await assertFails(write(as(ANN, annToken), ANN, c.withoutEmail()));
  });

  it('C7b planted seed, merge with own email: allowed (heals)', async () => {
    await seed(c.name, ANN, c.payload(BOB_EMAIL));
    await assertSucceeds(write(as(ANN, annToken), ANN, c.payload(ANN_EMAIL)));
  });

  it("C8 another uid writing this document, with its own email: denied", async () => {
    await assertFails(write(as(BOB, { email: BOB_EMAIL, email_verified: true }), ANN, fresh(BOB_EMAIL)));
  });

  it('C9 owner deletes own document: allowed', async () => {
    await seed(c.name, ANN, c.payload(ANN_EMAIL));
    await assertSucceeds(deleteDoc(doc(as(ANN, annToken), c.name, ANN)));
  });

  it('C10 Microsoft sign-in, email_verified false: allowed', async () => {
    const token: TokenOptions = {
      email: ANN_EMAIL,
      email_verified: false,
      firebase: { sign_in_provider: 'microsoft.com' },
    };
    await assertSucceeds(write(as(ANN, token), ANN, fresh(ANN_EMAIL)));
  });

  it('C11 seed carrying legacy keys, own payload: allowed', async () => {
    await seed(c.name, ANN, { ...c.payload(ANN_EMAIL), ...c.legacy });
    await assertSucceeds(write(as(ANN, annToken), ANN, c.payload(ANN_EMAIL)));
  });

  it("N1 non-ASCII claim, email JS-lowered: denied, RECORDED (emulator lower() is ASCII-only; if this passes, revisit D4a)", async () => {
    const lowered = NON_ASCII.toLowerCase();
    await assertFails(write(as(ANN, { email: NON_ASCII, email_verified: true }), ANN, fresh(lowered)));
  });

  it('N2 non-ASCII claim, email as given: allowed', async () => {
    await assertSucceeds(write(as(ANN, { email: NON_ASCII, email_verified: true }), ANN, fresh(NON_ASCII)));
  });
});
