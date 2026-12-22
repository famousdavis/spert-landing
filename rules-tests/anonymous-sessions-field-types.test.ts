// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

/**
 * The `anonymous_sessions` rules type the fields a browser writes (2.17.1).
 *
 * The first half is every write the three Connect AI apps make to the session
 * document, read at their `main` on 2026-12-22 and at the first build of each
 * that sent an `appId`. The payloads are the same in both; only the
 * project-change write differs (Forecaster, and Story Map's first build). A
 * refused heartbeat ends the session in that browser, so a red here means the
 * rule is wrong, not the app.
 *
 * The second half is what the rules refuse, each beside a must-allow. Its last
 * two blocks are what belongs to the server alone: the token hashes, the write
 * consent once given, the list of sessions, and deleting one.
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
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  type Firestore,
} from 'firebase/firestore';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';

const SID = '11111111-1111-4111-8111-111111111111';
const DAY = 24 * 60 * 60 * 1000;
type Fields = Record<string, unknown>;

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

const ref = () => doc(
  testEnv.unauthenticatedContext().firestore() as unknown as Firestore,
  'anonymous_sessions', SID,
);
const inDays = (d: number): Date => new Date(Date.now() + d * DAY);
const now = serverTimestamp;

const createDoc = (over: Fields = {}): Fields => ({
  createdAt: now(),
  lastActiveAt: now(),
  expiresAt: inDays(7),
  browserConnectedAt: now(),
  openProductId: 'p1',
  consentWrite: true,
  consentRead: false,
  lastSeq: 0,
  appVersion: '0.62.2',
  appId: 'storymap',
  ...over,
});

const without = (field: string): Fields => {
  const d = createDoc();
  delete d[field];
  return d;
};

const create = (d: Fields) => setDoc(ref(), d);
const update = (d: Fields) => updateDoc(ref(), d);

/** Seeds a day-old session with the rules off. An undefined value drops the field. */
async function seed(over: Fields = {}): Promise<void> {
  const session: Fields = {
    ...createDoc(),
    createdAt: Timestamp.fromMillis(Date.now() - DAY),
    lastActiveAt: Timestamp.now(),
    browserConnectedAt: Timestamp.now(),
    ...over,
  };
  for (const k of Object.keys(session)) if (session[k] === undefined) delete session[k];
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(
      doc(ctx.firestore() as unknown as Firestore, 'anonymous_sessions', SID),
      session,
    );
  });
}

const APPS = [
  { appId: 'storymap', consentWrite: true },
  { appId: 'scheduler', consentWrite: true },
  { appId: 'forecaster', consentWrite: false },
];

const UPDATES: Array<[string, () => Fields]> = [
  ['resume', () => ({
    consentRead: true, openProductId: 'p1', lastActiveAt: now(),
    browserConnectedAt: now(), expiresAt: inDays(7),
  })],
  ['heartbeat', () => ({
    browserConnectedAt: now(), lastActiveAt: now(), expiresAt: inDays(7), openProductId: 'p1',
  })],
  ['heartbeat, no project open', () => ({
    browserConnectedAt: now(), lastActiveAt: now(), expiresAt: inDays(7), openProductId: null,
  })],
  ['visibility', () => ({ browserConnectedAt: now(), openProductId: 'p1' })],
  ['visibility, no project open', () => ({ browserConnectedAt: now(), openProductId: null })],
  ['project change', () => ({ openProductId: 'p2', lastActiveAt: now() })],
  ['permission change', () => ({ consentRead: true, lastActiveAt: now() })],
  // Forecaster's restoreConsent. The rule still tests the stored project id.
  ['consent restored', () => ({ consentRead: true })],
];

describe.each(APPS)('ALLOWED: every session write $appId makes', (app) => {
  it('create', async () => {
    await assertSucceeds(create(createDoc(app)));
  });

  it.each(UPDATES)('%s', async (_name, payload) => {
    await seed(app);
    await assertSucceeds(update(payload()));
  });

  it.each(UPDATES)('%s, on a session stored with no project open', async (_name, payload) => {
    await seed({ ...app, openProductId: null });
    await assertSucceeds(update(payload()));
  });
});

describe('create: appId names one of the four apps', () => {
  it.each(['storymap', 'scheduler', 'forecaster', 'cfd'])('ALLOWED: %s', async (appId) => {
    await assertSucceeds(create(createDoc({ appId })));
  });

  it('DENIED: no appId', async () => {
    await assertFails(create(without('appId')));
  });

  it.each([['an unknown id', 'ganttapp'], ['null', null], ['a list', ['storymap']]])(
    'DENIED: %s', async (_name, appId) => {
      await assertFails(create(createDoc({ appId })));
    });

  it('update: a session that carries no appId still takes a heartbeat', async () => {
    await seed({ appId: undefined });
    await assertSucceeds(update({ browserConnectedAt: now(), openProductId: null }));
  });

  it('DENIED: changing appId on update', async () => {
    await seed();
    await assertFails(update({ appId: 'scheduler' }));
  });
});

describe('create: appVersion is a string of at most 64 characters', () => {
  it('ALLOWED: 64', async () => {
    await assertSucceeds(create(createDoc({ appVersion: 'v'.repeat(64) })));
  });

  it.each([['65 characters', 'v'.repeat(65)], ['a number', 62], ['null', null]])(
    'DENIED: %s', async (_name, appVersion) => {
      await assertFails(create(createDoc({ appVersion })));
    });
});

const BAD_PROJECT_IDS: Array<[string, unknown]> = [
  ['1,501 characters', 'p'.repeat(1501)],
  ['a map', { id: 'p1' }],
  ['a number', 7],
];

describe('openProductId is null or a string of at most 1,500 characters', () => {
  it.each([['1,500 characters', 'p'.repeat(1500)], ['null', null]])(
    'ALLOWED on create and update: %s', async (_name, openProductId) => {
      await assertSucceeds(create(createDoc({ openProductId })));
      await assertSucceeds(update({ openProductId, lastActiveAt: now() }));
    });

  it.each(BAD_PROJECT_IDS)('DENIED on create: %s', async (_name, openProductId) => {
    await assertFails(create(createDoc({ openProductId })));
  });

  it.each(BAD_PROJECT_IDS)('DENIED on update: %s', async (_name, openProductId) => {
    await seed();
    await assertFails(update({ openProductId, lastActiveAt: now() }));
  });
});

describe.each(['lastActiveAt', 'browserConnectedAt'])('%s is a timestamp', (field) => {
  const BAD: Array<[string, unknown]> = [
    ['a string', '2026-12-22T00:00:00Z'],
    ['a map', { toDate: 'x' }],
    ['null', null],
  ];

  it('ALLOWED: a client Date, on create and update', async () => {
    await assertSucceeds(create(createDoc({ [field]: new Date() })));
    await assertSucceeds(update({ [field]: new Date() }));
  });

  it.each(BAD)('DENIED on create: %s', async (_name, value) => {
    await assertFails(create(createDoc({ [field]: value })));
  });

  it.each(BAD)('DENIED on update: %s', async (_name, value) => {
    await seed();
    await assertFails(update({ [field]: value }));
  });

  it('DENIED: removing it on update', async () => {
    await seed();
    await assertFails(update({ [field]: deleteField() }));
  });
});

describe('the token hashes and the write consent are not the browser\'s to set', () => {
  const HASH = 'a'.repeat(64);
  const OTHER = 'b'.repeat(64);
  /** A paired session, as the server leaves it. */
  const paired = () => seed({ tokenHash: HASH, prevTokenHash: HASH });

  it('ALLOWED: an update of one field that is the browser\'s, on a paired session', async () => {
    await paired();
    await assertSucceeds(update({ consentRead: true }));
  });

  it.each([['tokenHash', OTHER], ['prevTokenHash', OTHER], ['consentWrite', false]])(
    'DENIED: an update that changes %s', async (field, value) => {
      await paired();
      await assertFails(update({ [field]: value }));
    });

  it('create: ALLOWED without tokenHash, DENIED with it', async () => {
    await assertFails(create(createDoc({ tokenHash: HASH })));
    await assertSucceeds(create(createDoc()));
  });
});

describe('a session is read by its id, never listed, and never deleted by a browser', () => {
  const list = () => getDocs(collection(
    testEnv.unauthenticatedContext().firestore() as unknown as Firestore,
    'anonymous_sessions',
  ));

  it('ALLOWED: get. DENIED: list', async () => {
    await seed();
    await assertSucceeds(getDoc(ref()));
    await assertFails(list());
  });

  it('DENIED: delete', async () => {
    await seed();
    await assertFails(deleteDoc(ref()));
  });
});
