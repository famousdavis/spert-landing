// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

/**
 * Firestore Security Rules - `spertscheduler_settings` accepts `projectOrder`,
 * Scheduler v0.93.0's writes of it work on every document a person can hold,
 * and v0.92.x's whole-document write still works.
 *
 * WHY THIS EXISTS (landing 2.16.2, ACCT26 stage 4, R-a)
 * -----------------------------------------------------
 * Scheduler v0.93.0 moves a person's project order into their account
 * settings, `spertscheduler_settings/{uid}`, as `projectOrder`: a `string[]`
 * of their account project ids. 2.16.2 adds the key to the rule's allowlist
 * before any Scheduler build writes it. The rule checks KEYS ONLY.
 *
 * The register (`allowlist-contracts.ts`) recorded `projectOrder` as a key no
 * app writes (`unionOnly`) until 2.16.3 (R-b) re-read the entry at v0.93.0;
 * it is in `appMax` now, and `unionOnly` holds the three per-device keys
 * v0.93.0 never writes here. Either way, the generated
 * cases in `allowlist-coverage.test.ts` follow the register, so they would
 * go on passing if the key left the rule and the register together. These
 * cases do not read the register. They write what v0.93.0 writes, as it
 * writes it, so they fail if the key leaves the rule, whatever the register
 * says (CFD's `spertcfd-settings-project-prefs.test.ts` pattern).
 *
 * THE WRITES (Scheduler's design, ACCT26 SCH Step 1c section 3.6 and 3.9,
 * with Step 1f section 3 and errata E2; re-read in 2.16.3 against v0.93.0 as
 * shipped, spert-scheduler 201734c, its firestore-settings.ts). Every v0.93.0
 * write here is `setDoc(settingsRef, {...}, { merge: true })`:
 *   - a create, clone, sample or import:   `{ projectOrder: arrayUnion(id) }`
 *                                          (appendProjectOrder)
 *   - a delete or Leave:                   `{ projectOrder: arrayRemove(id) }`
 *                                          (removeFromProjectOrder)
 *   - a drag:                              `{ projectOrder: <whole array> }`
 *                                          (writeProjectOrder)
 *   - a setting changed:                   `{ <that key>: value }` (mergeSettings)
 *   - Reset, ONE write (resetSettings):    the defaults of the 18 account keys
 *                                          that have one, and `deleteField()` of
 *                                          the four optional keys that do not
 * Each of Reset's four deletions also runs alone, as R-a wrote them; Reset as
 * one write was added in 2.16.3 (review finding A-03).
 * And v0.92.x (deployed today, still open in other tabs after v0.93.0 ships)
 * saves settings as the WHOLE document, `setDoc(ref, prefs)` with no merge,
 * carrying `theme`, `suppressLocalStorageWarning` and `storeFullSimulationData`
 * (E2: shape 1, a full document, not shape 4). It also MERGES the same keys
 * in migrateLocalToCloud's settings step (spert-scheduler 7e7de54, v0.92.3,
 * its firestore-migration.ts): the "v0.92.x's migration merge" form below.
 * This rule accepts it on every seed; the old one refuses it on a document
 * holding `projectOrder`, so those cases are GUARD (added in R-b's review,
 * B-01; the R-a text said whole-document only).
 *
 * WHICH CASES CAN FAIL FOR A REVERT OF 2.16.2
 * -------------------------------------------
 * `hasOnly()` is a subset predicate and `keys()` judges the document AFTER the
 * write. A write whose resulting document holds `projectOrder` is refused by
 * the old rule: every `projectOrder` write (an `arrayRemove` on a document
 * without the key still creates it, as `[]`), and every write of any kind onto
 * a document that already holds it, except v0.92.x's whole-document write,
 * which replaces the document. Those are the GUARD cases, and each reads the
 * stored document back, so a write that "succeeded" while dropping a field
 * fails. The rest (a setting merged or deleted, or the v0.92.x document, onto
 * a document without `projectOrder`) are accepted by the old rule too: they
 * pin that 2.16.2 changed nothing for them, not that it added anything.
 *
 * CONTROLS. Every ALLOWED write is run again with one unknown top-level key
 * added, and again by another person: both must be refused and must leave the
 * stored document alone. So no ALLOWED here can be passing against a rule
 * that lets everything through, and no DENIED against one that refuses
 * everything.
 *
 * THE TEXT. As for CFD, the match block's statements are pinned, comments
 * removed and whitespace collapsed, and its key list is held equal to the
 * register's allowlist. A widening by an arbitrary key (a second `hasOnly`
 * joined by `||`, or a key added to the rule and the register together)
 * passes every behavioural case; only a pin of the text sees it.
 *
 * WHAT IT DOES NOT CLAIM. Values are unconstrained, as for every key here:
 * `projectOrder: 'junk'` is accepted, and no case pins values either way.
 * That a v0.92.x whole-document write REPLACES a document holding
 * `projectOrder`, and so drops it, is Firestore's `set` without merge, not the
 * rule; the cases below record it as what is stored, nothing more.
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
  arrayRemove,
  arrayUnion,
  deleteField,
  doc,
  getDoc,
  setDoc,
  type DocumentReference,
  type Firestore,
} from 'firebase/firestore';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ALLOWLIST_CONTRACTS } from './allowlist-contracts';

const COL = 'spertscheduler_settings';
const ALICE = 'uid_alice';
/** Has no settings document at all: the target of the first-write cases. */
const BOB = 'uid_bob';

type Doc = Record<string, unknown>;

/** The four optional keys absent from `DEFAULT_USER_PREFERENCES`, which Reset deletes. */
const OPTIONAL_KEYS = [
  'globalCalendar',
  'defaultHolidayCountry',
  'targetFinishGreenPct',
  'targetFinishAmberPct',
] as const;

/** The three keys v0.93.0 keeps per device and v0.92.x still writes here. */
const PER_DEVICE_KEYS = ['theme', 'suppressLocalStorageWarning', 'storeFullSimulationData'];

/**
 * A v0.92.3 settings document: every `UserPreferences` key, the four optional
 * ones and the three per-device ones included, and no `projectOrder`.
 */
const V092_SETTINGS: Doc = {
  defaultTrialCount: 50000,
  defaultDistributionType: 'normal',
  defaultConfidenceLevel: 'mediumConfidence',
  defaultActivityTarget: 0.5,
  defaultProjectTarget: 0.95,
  dateFormat: 'MM/DD/YYYY',
  autoRunSimulation: true,
  theme: 'system',
  storeFullSimulationData: false,
  defaultHeuristicEnabled: false,
  defaultHeuristicMinPercent: 50,
  defaultHeuristicMaxPercent: 200,
  defaultDependencyMode: false,
  defaultParkinsonsLawEnabled: true,
  globalCalendar: {
    holidays: [{ id: 'h1', name: 'Founders Day', startDate: '2027-03-01', endDate: '2027-03-01' }],
  },
  ganttViewMode: 'deterministic',
  ganttShowToday: true,
  ganttShowCriticalPath: true,
  ganttShowProjectName: true,
  ganttShowArrows: true,
  defaultHolidayCountry: 'US',
  workDays: [1, 2, 3, 4, 5],
  targetFinishGreenPct: 0.8,
  targetFinishAmberPct: 0.5,
  suppressLocalStorageWarning: false,
};

/**
 * What v0.93.0's Reset merges: `DEFAULT_USER_PREFERENCES` (spert-scheduler
 * 201734c, its types.ts) less the three per-device keys, which resetSettings
 * never sends. The four optional keys have no default; Reset deletes them.
 */
const RESET_VALUES: Doc = {
  defaultTrialCount: 10000,
  defaultDistributionType: 'triangular',
  defaultConfidenceLevel: 'mediumConfidence',
  defaultActivityTarget: 0.5,
  defaultProjectTarget: 0.95,
  dateFormat: 'MM/DD/YYYY',
  autoRunSimulation: false,
  defaultHeuristicEnabled: false,
  defaultHeuristicMinPercent: 75,
  defaultHeuristicMaxPercent: 200,
  defaultDependencyMode: false,
  defaultParkinsonsLawEnabled: true,
  ganttViewMode: 'deterministic',
  ganttShowToday: true,
  ganttShowCriticalPath: true,
  ganttShowProjectName: false,
  ganttShowArrows: true,
  workDays: [1, 2, 3, 4, 5],
};

/** What a v0.92.x tab writes next: the same keys, some values changed. */
const V092_NEXT_WRITE: Doc = {
  ...V092_SETTINGS,
  defaultTrialCount: 20000,
  theme: 'dark',
  suppressLocalStorageWarning: true,
  storeFullSimulationData: true,
};

const ORDER = ['p1', 'p2', 'p3'];

/** Documents a person can hold once v0.93.0 ships. */
const SEEDS: ReadonlyArray<{ name: string; data: Doc }> = [
  { name: 'v0.92.3 settings, no order', data: V092_SETTINGS },
  { name: 'v0.92.3 settings + order', data: { ...V092_SETTINGS, projectOrder: ORDER } },
  { name: 'order only', data: { projectOrder: ORDER } },
];

/** Top-level keys a mistaken widening would most likely add. `projectPrefs` is the siblings' key; Scheduler has none. */
const NEAR_MISSES: readonly string[] = ['projectPrefs', 'projectOrders', 'notASetting'];
/** The unknown key every control adds. */
const UNKNOWN = 'notASetting';

const order = (seed: Doc): string[] => (seed.projectOrder as string[] | undefined) ?? [];

interface Form {
  name: string;
  /** Runs only on seeds this accepts (a delete of a key the seed lacks would change nothing). */
  appliesTo: (seed: Doc) => boolean;
  /** The write, with optional extra top-level keys merged in. */
  write: (ref: DocumentReference, extra?: Doc) => Promise<void>;
  /** What the stored document must hold afterwards (`null` seed: no document). */
  expected: (seed: Doc | null) => Doc;
}

const always = (): boolean => true;
const merge = (ref: DocumentReference, data: Doc, extra: Doc): Promise<void> =>
  setDoc(ref, { ...data, ...extra }, { merge: true });

const FORMS: readonly Form[] = [
  {
    name: "v0.93.0's arrayUnion append (a create, clone, sample or import)",
    appliesTo: always,
    write: (ref, extra = {}) => merge(ref, { projectOrder: arrayUnion('p9') }, extra),
    expected: (seed) => ({ ...seed, projectOrder: [...order(seed ?? {}), 'p9'] }),
  },
  {
    name: "v0.93.0's arrayRemove (a delete or Leave)",
    appliesTo: always,
    write: (ref, extra = {}) => merge(ref, { projectOrder: arrayRemove('p2') }, extra),
    // On a document without the key, arrayRemove still writes it, as [].
    expected: (seed) => ({ ...seed, projectOrder: order(seed ?? {}).filter((id) => id !== 'p2') }),
  },
  {
    name: "v0.93.0's drag (the whole array)",
    appliesTo: always,
    write: (ref, extra = {}) => merge(ref, { projectOrder: ['p3', 'p1', 'p2'] }, extra),
    expected: (seed) => ({ ...seed, projectOrder: ['p3', 'p1', 'p2'] }),
  },
  {
    name: "v0.93.0's merge of one setting",
    appliesTo: always,
    write: (ref, extra = {}) => merge(ref, { defaultTrialCount: 10000 }, extra),
    expected: (seed) => ({ ...seed, defaultTrialCount: 10000 }),
  },
  ...OPTIONAL_KEYS.map(
    (key): Form => ({
      name: `v0.93.0's Reset: deleteField() of ${key}`,
      appliesTo: (seed) => key in seed,
      write: (ref, extra = {}) => merge(ref, { [key]: deleteField() }, extra),
      expected: (seed) => {
        const rest = { ...seed };
        delete rest[key];
        return rest;
      },
    }),
  ),
  {
    name: "v0.93.0's Reset as ONE write (the defaults, and deleteField() of the four optional keys)",
    appliesTo: always,
    write: (ref, extra = {}) =>
      merge(
        ref,
        {
          ...RESET_VALUES,
          ...Object.fromEntries(OPTIONAL_KEYS.map((key) => [key, deleteField()])),
        },
        extra,
      ),
    // A merge: per-device keys and a held projectOrder stay as they are.
    expected: (seed) => {
      const rest = { ...(seed ?? {}) };
      for (const key of OPTIONAL_KEYS) delete rest[key];
      return { ...rest, ...RESET_VALUES };
    },
  },
  {
    name: "v0.92.x's migration merge (migrateLocalToCloud: every setting, the per-device keys included, merged)",
    appliesTo: always,
    write: (ref, extra = {}) => merge(ref, V092_NEXT_WRITE, extra),
    // A merge: a held projectOrder stays, so on such a document the old rule refuses it.
    expected: (seed) => ({ ...(seed ?? {}), ...V092_NEXT_WRITE }),
  },
  {
    name: "v0.92.x's whole-document write (no merge; theme, suppressLocalStorageWarning, storeFullSimulationData)",
    appliesTo: always,
    write: (ref, extra = {}) => setDoc(ref, { ...V092_NEXT_WRITE, ...extra }),
    // `set` without merge REPLACES the document, so a held projectOrder is dropped.
    expected: () => ({ ...V092_NEXT_WRITE }),
  },
];

/**
 * A guard case: the old rule (no `projectOrder`) refuses it, because `keys()`
 * judges the document after the write and that document holds the key.
 */
const guards = (seed: Doc, form: Form): boolean => 'projectOrder' in form.expected(seed);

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

function dbAs(uid: string): Firestore {
  return testEnv.authenticatedContext(uid).firestore() as unknown as Firestore;
}

async function seedAlice(data: Doc): Promise<void> {
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore() as unknown as Firestore, COL, ALICE), data);
  });
}

async function stored(uid: string): Promise<Doc | null> {
  let out: Doc | null = null;
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const snap = await getDoc(doc(ctx.firestore() as unknown as Firestore, COL, uid));
    out = snap.exists() ? (snap.data() as Doc) : null;
  });
  return out;
}

function brokenMessage(form: Form, seedName: string, err: unknown): Error {
  return new Error(
    `PROJECTORDER GUARD BROKEN: ${form.name} to a Scheduler settings document ` +
      `(${seedName}) was DENIED. The spertscheduler_settings rule in firestore.rules must ` +
      'accept it. If projectOrder has left the allowlist while people\'s documents hold it, ' +
      'every merge Scheduler v0.93.0 makes to such a document is refused (a new project is ' +
      'not placed, a deleted one stays in the order, a drag does not stick, a setting does ' +
      "not save). See the spertscheduler_settings entry's notes in allowlist-contracts.ts. " +
      `Cause: ${String(err)}`,
  );
}

describe('harness self-check', () => {
  it('the v0.92.3 document holds every setting, the per-device and optional keys included, and no projectOrder', () => {
    expect(Object.keys(V092_SETTINGS)).toHaveLength(25);
    for (const key of [...PER_DEVICE_KEYS, ...OPTIONAL_KEYS]) {
      expect(V092_SETTINGS, key).toHaveProperty(key);
    }
    expect(V092_SETTINGS).not.toHaveProperty('projectOrder');
    expect(Object.keys(V092_NEXT_WRITE).sort()).toStrictEqual(Object.keys(V092_SETTINGS).sort());
  });

  it("Reset's values are the 18 account keys with a default: the 25 less the per-device and optional keys", () => {
    const expectedKeys = Object.keys(V092_SETTINGS).filter(
      (key) => !PER_DEVICE_KEYS.includes(key) && !(OPTIONAL_KEYS as readonly string[]).includes(key),
    );
    expect(Object.keys(RESET_VALUES).sort()).toStrictEqual(expectedKeys.sort());
    expect(Object.keys(RESET_VALUES)).toHaveLength(18);
  });

  it('every form that runs on a seed changes it, and every seed carries guard cases', () => {
    for (const seed of SEEDS) {
      const runs = FORMS.filter((f) => f.appliesTo(seed.data));
      for (const form of runs) {
        expect(form.expected(seed.data), `${form.name} on ${seed.name} changes the document`)
          .not.toStrictEqual(seed.data);
      }
      expect(runs.some((f) => guards(seed.data, f)), `${seed.name} has a guard case`).toBe(true);
    }
  });

  it('no near-miss key is on the allowlist the text pin holds', () => {
    for (const key of NEAR_MISSES) expect(PINNED_KEYS).not.toContain(key);
  });

  it('BOB has no settings document, so the first-write cases start from nothing', async () => {
    await seedAlice(SEEDS[0].data);
    expect(await stored(BOB)).toBeNull();
  });
});

describe.each(SEEDS)('spertscheduler_settings: $name', (seed) => {
  beforeEach(async () => {
    await seedAlice(seed.data);
  });

  for (const form of FORMS.filter((f) => f.appliesTo(seed.data))) {
    const tag = guards(seed.data, form) ? 'GUARD' : 'UNCHANGED BY 2.16.2';
    it(`ALLOWED (${tag}): ${form.name}`, async () => {
      await assertSucceeds(form.write(doc(dbAs(ALICE), COL, ALICE))).catch((err: unknown) => {
        throw brokenMessage(form, seed.name, err);
      });
      expect(await stored(ALICE)).toStrictEqual(form.expected(seed.data));
    });

    it(`CONTROL DENIED: ${form.name}, plus a top-level \`${UNKNOWN}\``, async () => {
      await assertFails(form.write(doc(dbAs(ALICE), COL, ALICE), { [UNKNOWN]: 'not allowed' }));
      expect(await stored(ALICE), 'a denial leaves the document alone').toStrictEqual(seed.data);
    });

    it(`CONTROL DENIED: ${form.name}, made by another person`, async () => {
      await assertFails(form.write(doc(dbAs(BOB), COL, ALICE)));
      expect(await stored(ALICE), 'a denial leaves the document alone').toStrictEqual(seed.data);
    });
  }
});

describe('spertscheduler_settings: the first write, onto a document that does not exist', () => {
  // A person with no settings document yet: a v0.93.0 user's first create, or
  // an invitee who never saved a setting leaving a shared project.
  const FIRST = FORMS.filter(
    (f) => f.appliesTo({}) && !f.name.startsWith("v0.92.x's"),
  );

  it('harness self-check: the first-write forms are the three order writes, the one-setting merge and Reset', () => {
    expect(FIRST).toHaveLength(5);
  });

  for (const form of FIRST) {
    it(`ALLOWED: ${form.name} creates the person's document`, async () => {
      await assertSucceeds(form.write(doc(dbAs(BOB), COL, BOB))).catch((err: unknown) => {
        throw brokenMessage(form, 'no document', err);
      });
      expect(await stored(BOB)).toStrictEqual(form.expected(null));
    });

    it(`CONTROL DENIED: ${form.name}, plus a top-level \`${UNKNOWN}\``, async () => {
      await assertFails(form.write(doc(dbAs(BOB), COL, BOB), { [UNKNOWN]: 'not allowed' }));
      expect(await stored(BOB)).toBeNull();
    });

    it(`CONTROL DENIED: ${form.name}, made by another person`, async () => {
      await assertFails(form.write(doc(dbAs(ALICE), COL, BOB)));
      expect(await stored(BOB)).toBeNull();
    });
  }
});

describe('spertscheduler_settings: the named near-miss keys are refused', () => {
  // On SEEDS[0], which holds no `projectOrder`, and paired with the one-setting
  // merge, which writes none, so the near-miss key is the ONLY key in the
  // resulting document the allowlist might refuse: each case is refused for
  // its own key, or not at all. Until 2.16.3 both blocks seeded SEEDS[1] and
  // paired the arrayUnion append, so a rule that had lost `projectOrder` (or
  // misspelt it `projectOrders`) still refused them, for `projectOrder` -
  // review finding A-08.
  const seed = SEEDS[0];
  beforeEach(async () => {
    await seedAlice(seed.data);
  });

  const setting = FORMS.find((f) => f.name === "v0.93.0's merge of one setting")!;
  it('harness self-check: the seed and the paired write carry no projectOrder', () => {
    expect(setting, 'the one-setting merge form').toBeDefined();
    expect(seed.data).not.toHaveProperty('projectOrder');
    expect(setting.expected(seed.data)).not.toHaveProperty('projectOrder');
  });

  for (const key of NEAR_MISSES) {
    it(`DENIED: ${setting.name}, plus a top-level \`${key}\``, async () => {
      await assertFails(setting.write(doc(dbAs(ALICE), COL, ALICE), { [key]: ['p1'] }));
      expect(await stored(ALICE), 'a denial leaves the document alone').toStrictEqual(seed.data);
    });

    it(`DENIED: \`${key}\` written alone`, async () => {
      await assertFails(setDoc(doc(dbAs(ALICE), COL, ALICE), { [key]: ['p1'] }, { merge: true }));
      expect(await stored(ALICE)).toStrictEqual(seed.data);
    });
  }
});

describe('spertscheduler_settings: reads, only by the owner', () => {
  beforeEach(async () => {
    await seedAlice(SEEDS[1].data);
  });

  it('ALLOWED: the owner reads their own settings, projectOrder included', async () => {
    const snap = await assertSucceeds(getDoc(doc(dbAs(ALICE), COL, ALICE)));
    expect(snap.data()).toStrictEqual(SEEDS[1].data);
  });

  it('DENIED: another person reads them', async () => {
    await assertFails(getDoc(doc(dbAs(BOB), COL, ALICE)));
  });

  it('DENIED: a signed-out reader reads them', async () => {
    const signedOut = testEnv.unauthenticatedContext().firestore() as unknown as Firestore;
    await assertFails(getDoc(doc(signedOut, COL, ALICE)));
  });
});

/**
 * THE TEXT PIN. The behavioural cases above refuse three NAMED near-miss
 * keys, and `src/guards/allowlist-vs-rules.test.ts` reads only the first
 * `hasOnly(` on a line, so a widening by any OTHER key passes them all (the
 * gap PR #169's review measured for CFD). This pins the block's text, and
 * checks nothing else in the file can match the path. A deliberate change
 * moves PINNED_KEYS here and the register entry in the same commit; the last
 * case holds the two together.
 */
const PINNED_KEYS = [
  'defaultTrialCount',
  'defaultDistributionType',
  'defaultConfidenceLevel',
  'defaultActivityTarget',
  'defaultProjectTarget',
  'dateFormat',
  'autoRunSimulation',
  'theme',
  'storeFullSimulationData',
  'defaultHeuristicEnabled',
  'defaultHeuristicMinPercent',
  'defaultHeuristicMaxPercent',
  'defaultDependencyMode',
  'globalCalendar',
  'ganttViewMode',
  'ganttShowToday',
  'ganttShowCriticalPath',
  'ganttShowProjectName',
  'ganttShowArrows',
  'defaultHolidayCountry',
  'workDays',
  'defaultParkinsonsLawEnabled',
  'targetFinishGreenPct',
  'targetFinishAmberPct',
  'suppressLocalStorageWarning',
  'projectOrder',
];
const PINNED_BLOCK =
  'match /spertscheduler_settings/{userId} { ' +
  'allow read: if isAuth() && request.auth.uid == userId; ' +
  'allow write: if isAuth() && request.auth.uid == userId ' +
  `&& request.resource.data.keys().hasOnly([ ${PINNED_KEYS.map((k) => `'${k}'`).join(', ')} ]); }`;

/** `firestore.rules` with every `//` comment cut off, line by line. */
function strippedRules(): string {
  return readFileSync(resolve(process.cwd(), 'firestore.rules'), 'utf8')
    .split('\n')
    .map((line) => {
      const i = line.indexOf('//');
      return i === -1 ? line : line.slice(0, i);
    })
    .join('\n');
}

/** The `match /spertscheduler_settings/...` block, braces balanced, whitespace collapsed. */
function settingsBlock(stripped: string): string {
  const start = stripped.indexOf('match /spertscheduler_settings/');
  if (start === -1) {
    throw new Error('firestore.rules has no `match /spertscheduler_settings/` block');
  }
  const segmentEnd = stripped.indexOf('}', start); // closes the `{userId}` path segment
  const open = stripped.indexOf('{', segmentEnd); // the block's own brace
  let depth = 0;
  for (let i = open; i < stripped.length; i++) {
    if (stripped[i] === '{') depth++;
    else if (stripped[i] === '}' && --depth === 0) {
      return stripped.slice(start, i + 1).replace(/\s+/g, ' ').trim();
    }
  }
  throw new Error('unbalanced braces after `match /spertscheduler_settings/`');
}

describe('spertscheduler_settings: the rule text is pinned', () => {
  it('the match block reads exactly as pinned', () => {
    const found = settingsBlock(strippedRules());
    if (found !== PINNED_BLOCK) {
      throw new Error(
        'SPERTSCHEDULER_SETTINGS RULE CHANGED: the match /spertscheduler_settings/{userId} ' +
          'block in firestore.rules no longer reads as pinned. Nothing else in the suite sees ' +
          'every widening of this rule: allowlist-vs-rules reads only the first hasOnly( on a ' +
          'line and the generated cases follow the register. If the change is deliberate, move ' +
          'PINNED_KEYS here and the spertscheduler_settings register entry in the same commit, ' +
          'and add cases for what the new rule allows. ' +
          `\n  pinned: ${PINNED_BLOCK}\n  found:  ${found}`,
      );
    }
    expect(found).toBe(PINNED_BLOCK);
  });

  it('no other rule in the file can match a spertscheduler_settings document', () => {
    const stripped = strippedRules();
    expect(
      stripped.match(/match\s+\/spertscheduler_settings\//g) ?? [],
      'exactly one match block for the collection',
    ).toHaveLength(1);
    expect(stripped.match(/match\s+\/\{/g) ?? [], 'no match whose first segment is a wildcard')
      .toHaveLength(0);
    expect(stripped.match(/=\*\*\}/g) ?? [], 'no recursive wildcard').toHaveLength(0);
  });

  it("the pinned key list is the register's allowlist, so a deliberate change moves both", () => {
    const entry = ALLOWLIST_CONTRACTS.find((c) => c.key === 'spertscheduler_settings');
    expect(entry, 'spertscheduler_settings register entry present').toBeDefined();
    expect([...entry!.allowlist].sort()).toStrictEqual([...PINNED_KEYS].sort());
  });

  // Since 2.16.3 (R-b). The generated shape 5 case for this site exists only
  // while the register declares the removals, and emptying `clearable` passes
  // every generated self-check (they compare the register with itself). This
  // holds it to the four keys v0.93.0's Reset deletes.
  it("the register's clearable is the four keys Reset deletes, so shape 5 runs for each", () => {
    const entry = ALLOWLIST_CONTRACTS.find((c) => c.key === 'spertscheduler_settings');
    expect(entry, 'spertscheduler_settings register entry present').toBeDefined();
    expect([...entry!.clearable].sort()).toStrictEqual([...OPTIONAL_KEYS].sort());
  });

  // B-02 (R-b's review): the register's re-read at v0.93.0, pinned. The
  // generated self-checks compare the register with itself, so R-a's values
  // (v0.92.3's 25 keys, `unionOnly: ['projectOrder']`, seven required keys)
  // restored together would pass them all. These hold each cell to what
  // v0.93.0 writes: the pinned schema keys less the per-device ones, plus
  // `projectOrder`.
  it("the register's appMax, unionOnly and appMin are v0.93.0's: schema keys less per-device, plus projectOrder", () => {
    const entry = ALLOWLIST_CONTRACTS.find((c) => c.key === 'spertscheduler_settings');
    expect(entry, 'spertscheduler_settings register entry present').toBeDefined();
    const schemaKeys = PINNED_KEYS.filter((k) => k !== 'projectOrder');
    expect([...schemaKeys].sort(), 'the pinned schema keys are the v0.92.3 document').toStrictEqual(
      Object.keys(V092_SETTINGS).sort(),
    );
    const v093 = [...schemaKeys.filter((k) => !PER_DEVICE_KEYS.includes(k)), 'projectOrder'];
    expect(v093).toHaveLength(23);
    expect([...entry!.appMax].sort(), 'appMax').toStrictEqual(v093.sort());
    expect([...entry!.unionOnly].sort(), 'unionOnly').toStrictEqual([...PER_DEVICE_KEYS].sort());
    expect(entry!.appMin, 'appMin').toStrictEqual(['projectOrder']);
  });
});
