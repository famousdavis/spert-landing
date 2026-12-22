// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

/**
 * The three Connect AI rule blocks beside the session document itself:
 * `anonymous_sessions/{id}/snapshot`, `anonymous_sessions/{id}/ops` and
 * `pairing_codes`. The session document has its own suite,
 * `anonymous-sessions-lifetime.test.ts`.
 *
 * The AI Privacy Notice says the Read Mode snapshot "can be read only by
 * SPERT®'s relay server". The `snapshot` get and list denials here hold that
 * sentence.
 *
 * Every must-deny sits beside a must-allow in the same `describe`, so a rule
 * that refused everything would red here too. All clients are unauthenticated,
 * as in the apps, and the writes are the apps' real shapes: Story Map sends
 * `product`, Scheduler and Forecaster send `project`, and all three add
 * `updatedAt` and an `expiresAt` 7 days ahead.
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
  collectionGroup,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Firestore,
} from 'firebase/firestore';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

const COL = 'anonymous_sessions';
const SID = '22222222-2222-4222-8222-222222222222';
const CODE = 'CRANE-0384216791';
const DAY = 24 * 60 * 60 * 1000;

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

/** Run `fn` with the rules off, as the Admin SDK would. */
async function asAdmin(fn: (db: Firestore) => Promise<void>): Promise<void> {
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    await fn(ctx.firestore() as unknown as Firestore);
  });
}

/** The session create all three apps send. */
function sessionDoc(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    createdAt: serverTimestamp(),
    lastActiveAt: serverTimestamp(),
    expiresAt: inDays(7),
    browserConnectedAt: serverTimestamp(),
    openProductId: 'p1',
    consentWrite: true,
    consentRead: true,
    lastSeq: 0,
    appVersion: '0.0.0-test',
    appId: 'storymap',
    ...over,
  };
}

const seedSession = (over: Record<string, unknown> = {}) =>
  asAdmin((db) => setDoc(doc(db, COL, SID), sessionDoc(over)));

/** The snapshot body, as Story Map (`product`) or the other two (`project`) send it. */
function snapshotDoc(
  key: 'product' | 'project' = 'product',
  over: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    [key]: { id: 'p1', name: 'Test' },
    updatedAt: serverTimestamp(),
    expiresAt: inDays(7),
    ...over,
  };
}

const seedSnapshot = () =>
  asAdmin((db) => setDoc(doc(db, COL, SID, 'snapshot', 'current'), snapshotDoc()));

const snapRef = (db: Firestore = browser(), id = 'current') =>
  doc(db, COL, SID, 'snapshot', id);

describe('snapshot: no browser reads it', () => {
  beforeEach(async () => {
    await seedSession();
    await seedSnapshot();
  });

  it('control: the seeded snapshot is there, and the browser may overwrite it', async () => {
    await asAdmin(async (db) => {
      expect((await getDoc(snapRef(db))).exists()).toBe(true);
    });
    await assertSucceeds(setDoc(snapRef(), snapshotDoc()));
  });

  it('DENIED: get', async () => {
    await assertFails(getDoc(snapRef()));
  });

  it('DENIED: list', async () => {
    await assertFails(getDocs(collection(browser(), COL, SID, 'snapshot')));
  });

  it('DENIED: a collection-group query', async () => {
    await assertFails(getDocs(collectionGroup(browser(), 'snapshot')));
  });
});

describe('snapshot: what the apps write', () => {
  it('ALLOWED: product, updatedAt, expiresAt at `current` (Story Map)', async () => {
    await seedSession();
    await assertSucceeds(setDoc(snapRef(), snapshotDoc('product')));
  });

  it('ALLOWED: project, updatedAt, expiresAt at `current` (Scheduler, Forecaster)', async () => {
    await seedSession();
    await assertSucceeds(setDoc(snapRef(), snapshotDoc('project')));
  });

  it('ALLOWED: overwriting an existing `current`', async () => {
    await seedSession();
    await seedSnapshot();
    await assertSucceeds(setDoc(snapRef(), snapshotDoc('product')));
  });

  it('ALLOWED: delete with the session present', async () => {
    await seedSession();
    await seedSnapshot();
    await assertSucceeds(deleteDoc(snapRef()));
  });

  it('ALLOWED: delete with the session gone (the apps retry a teardown on the next load)', async () => {
    await seedSnapshot();
    await assertSucceeds(deleteDoc(snapRef()));
  });
});

describe('snapshot: the shape of a write', () => {
  it('ALLOWED: expiresAt 7 days ahead, as the apps send it', async () => {
    await seedSession();
    await assertSucceeds(setDoc(snapRef(), snapshotDoc('product', { expiresAt: inDays(7) })));
  });

  it('DENIED: a write with no parent session', async () => {
    await assertFails(setDoc(snapRef(), snapshotDoc()));
  });

  it('DENIED: a document id other than `current`', async () => {
    await seedSession();
    await assertFails(setDoc(snapRef(browser(), 'other'), snapshotDoc()));
  });

  it('DENIED: a field none of the apps send', async () => {
    await seedSession();
    await assertFails(setDoc(snapRef(), snapshotDoc('product', { extra: 1 })));
  });

  it('DENIED: no expiresAt', async () => {
    await seedSession();
    await assertFails(
      setDoc(snapRef(), { product: { id: 'p1' }, updatedAt: serverTimestamp() }),
    );
  });

  it('DENIED: expiresAt as a string', async () => {
    await seedSession();
    await assertFails(
      setDoc(snapRef(), snapshotDoc('product', { expiresAt: inDays(7).toISOString() })),
    );
  });

  it('DENIED: expiresAt 9 days ahead', async () => {
    await seedSession();
    await assertFails(setDoc(snapRef(), snapshotDoc('product', { expiresAt: inDays(9) })));
  });

  it('DENIED: an update that breaks the shape of a snapshot already there', async () => {
    await seedSession();
    await seedSnapshot();
    await assertFails(updateDoc(snapRef(), { extra: 1 }));
    await assertFails(updateDoc(snapRef(), { expiresAt: inDays(9) }));
    await assertSucceeds(updateDoc(snapRef(), { expiresAt: inDays(7) }));
  });

  it('after the session is gone: a write is DENIED, the delete is still ALLOWED', async () => {
    await seedSession();
    await assertSucceeds(setDoc(snapRef(), snapshotDoc()));
    await asAdmin((db) => deleteDoc(doc(db, COL, SID)));
    await assertFails(setDoc(snapRef(), snapshotDoc()));
    await assertSucceeds(deleteDoc(snapRef()));
  });

  it('ACCEPTED (M-01, bounded and not closed): a client may store a snapshot under a session it created', async () => {
    // A session is created without sign-in, so the rule cannot say who is
    // writing. What it stores is bounded: these fields, and 8 days.
    await assertSucceeds(setDoc(doc(browser(), COL, SID), sessionDoc()));
    await assertSucceeds(setDoc(snapRef(), snapshotDoc()));
  });
});

describe('snapshot: Read Mode must be on in the session', () => {
  it('ALLOWED with consentRead true, DENIED with it false', async () => {
    await seedSession({ consentRead: true });
    await assertSucceeds(setDoc(snapRef(), snapshotDoc()));
    await seedSession({ consentRead: false });
    await assertFails(setDoc(snapRef(), snapshotDoc()));
  });

  it('a tab that missed the switch-off: its write is DENIED, the delete still ALLOWED', async () => {
    await seedSession({ consentRead: true });
    await assertSucceeds(setDoc(snapRef(), snapshotDoc()));
    await assertSucceeds(
      updateDoc(doc(browser(), COL, SID), { consentRead: false, lastActiveAt: serverTimestamp() }),
    );
    await assertFails(setDoc(snapRef(), snapshotDoc()));
    await assertSucceeds(deleteDoc(snapRef()));
  });
});

/**
 * Each app's own writes, in the order the app issues them. The steps are the
 * same in all three hooks (`useAiConnectivity`): the consent write is awaited,
 * and the snapshot follows it.
 */
const APPS = [
  { appId: 'storymap', key: 'product', consentWrite: true },
  { appId: 'scheduler', key: 'project', consentWrite: true },
  { appId: 'forecaster', key: 'project', consentWrite: false },
] as const;

describe.each(APPS)('snapshot: the order $appId writes in', ({ appId, key, consentWrite }) => {
  const sessionRef = () => doc(browser(), COL, SID);
  const create = (consentRead: boolean) =>
    assertSucceeds(setDoc(sessionRef(), sessionDoc({ appId, consentWrite, consentRead })));
  const push = () => assertSucceeds(setDoc(snapRef(), snapshotDoc(key)));
  /** `changePermissions`. */
  const toggle = (consentRead: boolean) =>
    assertSucceeds(updateDoc(sessionRef(), { consentRead, lastActiveAt: serverTimestamp() }));
  /** Connect AI pressed again on a stored session. */
  const reconnect = (consentRead: boolean) =>
    assertSucceeds(
      updateDoc(sessionRef(), {
        consentRead,
        openProductId: 'p1',
        lastActiveAt: serverTimestamp(),
        browserConnectedAt: serverTimestamp(),
        expiresAt: inDays(7),
      }),
    );
  const heartbeat = () =>
    assertSucceeds(
      updateDoc(sessionRef(), {
        browserConnectedAt: serverTimestamp(),
        lastActiveAt: serverTimestamp(),
        expiresAt: inDays(7),
        openProductId: 'p1',
      }),
    );

  it('connect with Read Mode on, then the snapshot, then a refresh of it', async () => {
    await create(true);
    await heartbeat();
    await push();
    await push();
  });

  it('connect with Read Mode off, switch it on, then the snapshot', async () => {
    await create(false);
    await heartbeat();
    await toggle(true);
    await push();
  });

  it('reconnect a stored session, Read Mode on before and after', async () => {
    await seedSession({ appId, consentWrite, consentRead: true });
    await seedSnapshot();
    await reconnect(true);
    await heartbeat();
    await push();
  });

  it('reconnect a stored session, Read Mode off before and on now', async () => {
    await seedSession({ appId, consentWrite, consentRead: false });
    await reconnect(true);
    await push();
  });

  it('switch Read Mode off (the snapshot is deleted), and on again', async () => {
    await create(true);
    await push();
    await toggle(false);
    await assertSucceeds(deleteDoc(snapRef()));
    await toggle(true);
    await push();
  });
});

describe('snapshot: Forecaster resumes on page load', () => {
  const sessionRef = () => doc(browser(), COL, SID);
  const forecaster = { appId: 'forecaster', consentWrite: false };

  it('Read Mode on in both places: read the session, then the snapshot', async () => {
    await seedSession({ ...forecaster, consentRead: true });
    const session = await assertSucceeds(getDoc(sessionRef()));
    expect(session.data()?.consentRead).toBe(true);
    await assertSucceeds(setDoc(snapRef(), snapshotDoc('project')));
  });

  it('on in the browser, off in the session: write it back, then the snapshot', async () => {
    await seedSession({ ...forecaster, consentRead: false });
    await assertSucceeds(updateDoc(sessionRef(), { consentRead: true }));
    await assertSucceeds(setDoc(snapRef(), snapshotDoc('project')));
  });

  it('off in the browser, on in the session: write it back, then delete the snapshot', async () => {
    await seedSession({ ...forecaster, consentRead: true });
    await seedSnapshot();
    await assertSucceeds(updateDoc(sessionRef(), { consentRead: false }));
    await assertSucceeds(deleteDoc(snapRef()));
  });
});

describe('ops: the browser drains the queue and never writes it', () => {
  const opRef = (db: Firestore = browser(), id = 'op1') => doc(db, COL, SID, 'ops', id);
  const op = { seq: 1, op: 'update_rib', payload: { id: 'r1' } };

  beforeEach(async () => {
    await seedSession();
    await asAdmin((db) => setDoc(opRef(db), op));
  });

  it('ALLOWED: get with the session id', async () => {
    const snap = await assertSucceeds(getDoc(opRef()));
    expect(snap.exists()).toBe(true);
  });

  it('ALLOWED: list with the session id, by seq, as the apps drain it', async () => {
    const drained = await assertSucceeds(
      getDocs(query(collection(browser(), COL, SID, 'ops'), where('seq', '>', 0), orderBy('seq'))),
    );
    expect(drained.docs.map((d) => d.id)).toEqual(['op1']);
  });

  it('DENIED: create', async () => {
    await assertFails(setDoc(opRef(browser(), 'op2'), { ...op, seq: 2 }));
  });

  it('DENIED: update', async () => {
    await assertFails(updateDoc(opRef(), { seq: 2 }));
  });

  it('DENIED: delete', async () => {
    await assertFails(deleteDoc(opRef()));
  });

  it('DENIED: a collection-group query', async () => {
    await assertFails(getDocs(collectionGroup(browser(), 'ops')));
  });
});

describe('pairing_codes: server only', () => {
  const codeRef = (db: Firestore = browser(), id = CODE) => doc(db, 'pairing_codes', id);
  const code = () => ({ code: CODE, sessionId: SID, expiresAt: inDays(1) });

  beforeEach(async () => {
    await asAdmin((db) => setDoc(codeRef(db), code()));
  });

  it('control: the seeded code is there with the rules off', async () => {
    await asAdmin(async (db) => {
      expect((await getDoc(codeRef(db))).data()?.sessionId).toBe(SID);
    });
  });

  it('DENIED: get', async () => {
    await assertFails(getDoc(codeRef()));
  });

  it('DENIED: list', async () => {
    await assertFails(getDocs(collection(browser(), 'pairing_codes')));
  });

  it('DENIED: create', async () => {
    await assertFails(setDoc(codeRef(browser(), 'CRANE-0000000001'), code()));
  });

  it('DENIED: update', async () => {
    await assertFails(updateDoc(codeRef(), { sessionId: 'other' }));
  });

  it('DENIED: delete', async () => {
    await assertFails(deleteDoc(codeRef()));
  });
});
