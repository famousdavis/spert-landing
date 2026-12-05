// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

/**
 * Firestore Security Rules — A-01 (plan v3, 2026-12-04): who may appear in
 * `members` on the seven `*_projects` collections.
 *
 * WHY THIS EXISTS
 * ---------------
 * Three rules, in every project collection:
 *   - create: a project may name only its creator (`members.size() == 1` with
 *     `members[uid] == 'owner'`); Forecaster, which keeps its owner out of
 *     `members`, names nobody (`get('members', {}) == {}`). Scheduler has had
 *     this since CI-2;
 *   - Leave: a member who is not the owner may delete only their own entry
 *     (AHP: and, optionally, exactly their own `collaborators[]` entry);
 *   - Phase 2, on the main update: from a client, `members` only shrinks and
 *     `owner` never moves. A member is added only through the invitation
 *     Cloud Functions, which use the Admin SDK.
 * None is written with hasOnly(), so the register guard does not see them and
 * these pins appear in no register, as in rules-tests/spertscheduler-membership.test.ts.
 *
 * HOW TO READ IT
 * --------------
 * Every test name carries its pre-registered result on the rules before A-01
 * (7fd3006) and after it: `[today X → after Y]`. The file asserts `after`.
 * Run against the old rules, exactly the cases whose two columns differ fail.
 * A case with the same result on both is a regression guard: the perturbation
 * that flips it is in the build report (plan §8a).
 *
 * The REAL cases are each app's own create (or replace) payload, copied from
 * the code at the SHA in its comment, never from a summary of it: a fixture
 * built from an assumption can confirm a false belief.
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
  deleteField,
  doc,
  runTransaction,
  setDoc,
  updateDoc,
  writeBatch,
  type DocumentReference,
  type Firestore,
} from 'firebase/firestore';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';

const ALICE = 'uid_alice'; // owner
const BOB = 'uid_bob'; // editor
const CAROL = 'uid_carol'; // viewer
const DAVE = 'uid_dave'; // not a member
const T0 = '2026-12-01T00:00:00.000Z';
const T1 = '2026-12-05T00:00:00.000Z';

type R = 'ALLOW' | 'DENY';
type Doc = Record<string, unknown>;
type ColKey = 'ganttapp' | 'storymap' | 'scheduler' | 'forecaster' | 'msb' | 'cfd' | 'ahp';

interface Col {
  key: ColKey;
  collection: string;
  /** False for Forecaster only: its owner is the `owner` field, never a `members` key. */
  ownerInMembers: boolean;
  /** An editor-writable content field, for E1 and L5. */
  content: string;
  /** Allowlisted content fields only: no `owner`, `members`, `collaborators`. */
  base: () => Doc;
}

const COLS: Record<ColKey, Col> = {
  ganttapp: {
    key: 'ganttapp',
    collection: 'ganttapp_projects',
    ownerInMembers: true,
    content: 'name',
    base: () => ({
      name: 'P', finishDate: null, order: 0, schemaVersion: 1,
      _originRef: `uid:${ALICE}`, _changeLog: [], createdAt: T0, updatedAt: T0,
    }),
  },
  storymap: {
    key: 'storymap',
    collection: 'spertstorymap_projects',
    ownerInMembers: true,
    content: 'name',
    base: () => ({
      name: 'P', description: '', createdAt: T0, updatedAt: T0, schemaVersion: 12,
      sizeMapping: [], releases: [], sprints: [], themes: [], _originRef: 'ws-1', _changeLog: [],
    }),
  },
  scheduler: {
    key: 'scheduler',
    collection: 'spertscheduler_projects',
    ownerInMembers: true,
    content: 'name',
    base: () => ({ name: 'P', createdAt: T0, updatedAt: T0, schemaVersion: 27, scenarios: [] }),
  },
  forecaster: {
    key: 'forecaster',
    collection: 'spertforecaster_projects',
    ownerInMembers: false,
    content: 'name',
    base: () => ({
      name: 'P', unitOfMeasure: 'Story Points', sprintCadenceWeeks: 2, projectStartDate: '2026-01-05',
      productivityAdjustments: [], milestones: [], sprints: [], createdAt: T0, updatedAt: T0,
      _originRef: 'ws-1', _changeLog: [], schemaVersion: 1,
    }),
  },
  msb: {
    key: 'msb',
    collection: 'myscrumbudget_projects',
    ownerInMembers: true,
    content: 'name',
    base: () => ({
      name: 'P', startDate: '2026-01-05', endDate: '2026-06-26', reforecasts: [], activeReforecastId: null,
      _teamSnapshot: [], _costSnapshot: null, _originRef: ALICE, _changeLog: [],
      createdAt: T0, updatedAt: T0, schemaVersion: 2,
    }),
  },
  cfd: {
    key: 'cfd',
    collection: 'spertcfd_projects',
    ownerInMembers: true,
    content: 'name',
    base: () => ({
      name: 'P', createdAt: T0, updatedAt: T0, workflow: [], snapshots: [], settings: {},
      _version: '0.25.6', schemaVersion: '0.7.0', _originRef: ALICE, _changeLog: [],
    }),
  },
  ahp: {
    key: 'ahp',
    collection: 'spertahp_projects',
    ownerInMembers: true,
    content: 'title',
    base: () => ({
      title: 'P', goal: 'G', createdBy: ALICE, createdAt: 1764547200000, updatedAt: T0,
      status: 'draft', completionTier: 1, synthesisStatus: 'not_started', disagreementConfig: {},
      publishedSynthesisId: null, criteria: [], alternatives: [], structureVersion: 1,
      responses: {}, synthesis: null, order: 0, _originRef: 'ws-1', _changeLog: [], schemaVersion: 1,
    }),
  },
};
const ALL: ColKey[] = ['ganttapp', 'storymap', 'scheduler', 'forecaster', 'msb', 'cfd', 'ahp'];

let testEnv: RulesTestEnvironment;

function as(uid: string): Firestore {
  return testEnv
    .authenticatedContext(uid, { email: `${uid}@example.com`, email_verified: true })
    .firestore() as unknown as Firestore;
}

function ref(uid: string, col: Col, id: string): DocumentReference {
  return doc(as(uid), col.collection, id);
}

async function seed(col: Col, id: string, data: Doc): Promise<void> {
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore() as unknown as Firestore, col.collection, id), data);
  });
}

/** AHP's collaborators[] entry, as CollaboratorDoc. */
function entry(userId: string, role: string): Doc {
  return { userId, role, isVoting: true };
}
const EA = entry(ALICE, 'owner');
const EB = entry(BOB, 'editor');
const EC = entry(CAROL, 'viewer');
const ED = entry(DAVE, 'viewer');

/** ALICE owns it, BOB edits, CAROL views. */
function sharedDoc(col: Col, collaborators: Doc[] = [EA, EB, EC]): Doc {
  const members = col.ownerInMembers
    ? { [ALICE]: 'owner', [BOB]: 'editor', [CAROL]: 'viewer' }
    : { [BOB]: 'editor', [CAROL]: 'viewer' };
  return { ...col.base(), owner: ALICE, members, ...(col.key === 'ahp' ? { collaborators } : {}) };
}

/** What a clean create writes: the creator alone (Forecaster: nobody). */
function cleanDoc(col: Col): Doc {
  return {
    ...col.base(),
    owner: ALICE,
    members: col.ownerInMembers ? { [ALICE]: 'owner' } : {},
    ...(col.key === 'ahp' ? { collaborators: [] } : {}),
  };
}

const SHARED = 'shared';

/** A case: its pre-registered result before A-01 (`today`) and after it. */
interface Case {
  id: string;
  what: string;
  cols: ColKey[];
  today: R | Partial<Record<ColKey, R>> & { default: R };
  after: R;
  /** Seeds what it needs, then returns the ONE write whose outcome is asserted. */
  run: (col: Col) => Promise<unknown>;
}

function todayFor(c: Case, k: ColKey): R {
  return typeof c.today === 'string' ? c.today : (c.today[k] ?? c.today.default);
}

const leaveOwn = (uid: string): Doc => ({ [`members.${uid}`]: deleteField() });

// ── Cases on every collection ───────────────────────────────────────────────
const COMMON: Case[] = [
  {
    id: 'C0', what: 'a create naming only the creator (Forecaster: nobody)', cols: ALL,
    today: 'ALLOW', after: 'ALLOW',
    run: (col) => setDoc(ref(ALICE, col, 'new'), cleanDoc(col)),
  },
  {
    id: 'C1', what: 'a create also naming another user', cols: ALL,
    today: { default: 'ALLOW', scheduler: 'DENY' }, after: 'DENY',
    run: (col) => setDoc(ref(ALICE, col, 'new'), {
      ...cleanDoc(col),
      members: col.ownerInMembers ? { [ALICE]: 'owner', [DAVE]: 'editor' } : { [DAVE]: 'editor' },
    }),
  },
  {
    id: 'L1', what: 'an editor removes their own entry (Leave)', cols: ALL,
    today: { default: 'DENY', scheduler: 'ALLOW' }, after: 'ALLOW',
    run: async (col) => { await seed(col, SHARED, sharedDoc(col)); return updateDoc(ref(BOB, col, SHARED), leaveOwn(BOB)); },
  },
  {
    id: 'L2', what: 'a viewer removes their own entry (Leave)', cols: ALL,
    today: { default: 'DENY', scheduler: 'ALLOW' }, after: 'ALLOW',
    run: async (col) => { await seed(col, SHARED, sharedDoc(col)); return updateDoc(ref(CAROL, col, SHARED), leaveOwn(CAROL)); },
  },
  {
    id: 'L4', what: 'an editor removes someone else', cols: ALL,
    today: 'DENY', after: 'DENY',
    run: async (col) => { await seed(col, SHARED, sharedDoc(col)); return updateDoc(ref(BOB, col, SHARED), leaveOwn(CAROL)); },
  },
  {
    id: 'L5', what: 'a leave that also writes another field', cols: ALL,
    today: 'DENY', after: 'DENY',
    run: async (col) => {
      await seed(col, SHARED, sharedDoc(col));
      return updateDoc(ref(BOB, col, SHARED), { ...leaveOwn(BOB), updatedAt: T1 });
    },
  },
  {
    id: 'L6', what: 'a viewer promotes themselves', cols: ALL,
    today: 'DENY', after: 'DENY',
    run: async (col) => {
      await seed(col, SHARED, sharedDoc(col));
      return updateDoc(ref(CAROL, col, SHARED), { [`members.${CAROL}`]: 'editor' });
    },
  },
  {
    id: 'L7', what: 'a non-member "leaves"', cols: ALL,
    today: 'DENY', after: 'DENY',
    run: async (col) => { await seed(col, SHARED, sharedDoc(col)); return updateDoc(ref(DAVE, col, SHARED), leaveOwn(DAVE)); },
  },
  {
    id: 'L8', what: 'an editor leaves and adds someone in one write', cols: ALL,
    today: 'DENY', after: 'DENY',
    run: async (col) => {
      await seed(col, SHARED, sharedDoc(col));
      return updateDoc(ref(BOB, col, SHARED), { ...leaveOwn(BOB), [`members.${DAVE}`]: 'viewer' });
    },
  },
  {
    id: 'E1', what: "control: an editor's content save", cols: ALL,
    today: 'ALLOW', after: 'ALLOW',
    run: async (col) => {
      await seed(col, SHARED, sharedDoc(col));
      return updateDoc(ref(BOB, col, SHARED), { [col.content]: 'Q', updatedAt: T1 });
    },
  },
  {
    id: 'O1', what: "the owner changes a member's role", cols: ALL,
    today: 'ALLOW', after: 'ALLOW',
    run: async (col) => {
      await seed(col, SHARED, sharedDoc(col));
      return updateDoc(ref(ALICE, col, SHARED), { [`members.${BOB}`]: 'viewer' });
    },
  },
  {
    id: 'O2', what: 'the owner removes a member', cols: ALL,
    today: 'ALLOW', after: 'ALLOW',
    run: async (col) => { await seed(col, SHARED, sharedDoc(col)); return updateDoc(ref(ALICE, col, SHARED), leaveOwn(CAROL)); },
  },
  {
    id: 'O3', what: 'the owner adds a user to a shared project by a client update', cols: ALL,
    today: 'ALLOW', after: 'DENY',
    run: async (col) => {
      await seed(col, SHARED, sharedDoc(col));
      return updateDoc(ref(ALICE, col, SHARED), { [`members.${DAVE}`]: 'viewer' });
    },
  },
  {
    id: 'O4', what: 'the owner sets `owner` to a member', cols: ALL,
    today: 'ALLOW', after: 'DENY',
    run: async (col) => { await seed(col, SHARED, sharedDoc(col)); return updateDoc(ref(ALICE, col, SHARED), { owner: BOB }); },
  },
  {
    id: 'O5', what: 'the owner deletes their own entry (Forecaster: the whole `members` field); pinned so a tightening is a decision', cols: ALL,
    today: 'ALLOW', after: 'ALLOW',
    run: async (col) => {
      await seed(col, SHARED, sharedDoc(col));
      return updateDoc(ref(ALICE, col, SHARED), col.ownerInMembers ? leaveOwn(ALICE) : { members: deleteField() });
    },
  },
  {
    id: 'R2b', what: 'after a clean create, the owner adds a user by a client update', cols: ALL,
    today: 'ALLOW', after: 'DENY',
    run: async (col) => {
      await assertSucceeds(setDoc(ref(ALICE, col, 'r2b'), cleanDoc(col)));
      return updateDoc(ref(ALICE, col, 'r2b'), { [`members.${DAVE}`]: 'editor' });
    },
  },
];

// ── Each app's real create payload ──────────────────────────────────────────
const REAL: Case[] = [
  {
    // GanttApp@da49a76: executeFirestoreSave phase 1 batch.set and switchToCloudMode, both through
    // projectToFirestoreMeta(project, uid, undefined, order) (firestore-converters.ts).
    id: 'REAL-gantt', what: 'GanttApp projectToFirestoreMeta create', cols: ['ganttapp'],
    today: 'ALLOW', after: 'ALLOW',
    run: (col) => setDoc(ref(ALICE, col, 'real'), {
      name: 'Plan', owner: ALICE, members: { [ALICE]: 'owner' }, finishDate: null, order: 3,
      workDays: [1, 2, 3, 4, 5], legendLabels: { blue: 'Build' }, schemaVersion: 1,
      _originRef: `uid:${ALICE}`, _changeLog: [], createdAt: T1, updatedAt: T1,
    }),
  },
  {
    // spert-story-map@ee3304d: createProduct (firestoreDriver.ts), also Duplicate, import and
    // migrateLocalToCloud's setDoc (migration.ts), which write the same keys: the Product minus
    // id/_owner/_members/_storageRef/_exportedBy/_exportedById, then owner, members, updatedAt.
    id: 'REAL-sm-create', what: 'Story Map createProduct', cols: ['storymap'],
    today: 'ALLOW', after: 'ALLOW',
    run: (col) => setDoc(ref(ALICE, col, 'real'), {
      name: 'Map', description: 'd', createdAt: T1, schemaVersion: 12, sizeMapping: [{ size: 'S', points: 1 }],
      releases: [], sprints: [], themes: [{ id: 't', name: 'T', backbones: [] }], sprintCadenceWeeks: 2,
      releaseCardOrder: {}, sizingCardOrder: {}, cardColorLabels: {}, _originRef: 'ws-1',
      _changeLog: [{ op: 'create', uid: ALICE }], owner: ALICE, members: { [ALICE]: 'owner' }, updatedAt: T1,
    }),
  },
  {
    // spert-story-map@ee3304d: replaceProduct (firestoreDriver.ts) when the document does not exist:
    // existing = {}, so owner = uid, members = {uid: 'owner'}, _originRef from the product.
    id: 'REAL-sm-replace-absent', what: 'Story Map replaceProduct on an absent document', cols: ['storymap'],
    today: 'ALLOW', after: 'ALLOW',
    run: (col) => setDoc(ref(ALICE, col, 'real'), {
      name: 'Map', description: 'd', createdAt: T1, schemaVersion: 12, sizeMapping: [], releases: [],
      sprints: [], themes: [], _originRef: 'ws-1', _changeLog: [],
      owner: ALICE, members: { [ALICE]: 'owner' }, updatedAt: T1,
    }),
  },
  {
    // MyScrumBudget@b2764cb: createProject (firestoreRepo.ts), stripUndefined(docData).
    id: 'REAL-msb-create', what: 'MyScrumBudget createProject', cols: ['msb'],
    today: 'ALLOW', after: 'ALLOW',
    run: (col) => setDoc(ref(ALICE, col, 'real'), {
      name: 'Budget', startDate: '2026-01-05', endDate: '2026-06-26', reforecasts: [{ id: 'rf1' }],
      activeReforecastId: 'rf1', owner: ALICE, members: { [ALICE]: 'owner' }, _teamSnapshot: [],
      _costSnapshot: null, _originRef: ALICE, _changeLog: [], createdAt: T1, updatedAt: T1, schemaVersion: 2,
    }),
  },
  {
    // MyScrumBudget@b2764cb: importAll (firestoreRepo.ts) for a new or regenerated id.
    id: 'REAL-msb-import', what: 'MyScrumBudget importAll create', cols: ['msb'],
    today: 'ALLOW', after: 'ALLOW',
    run: (col) => setDoc(ref(ALICE, col, 'real'), {
      name: 'Budget', startDate: '2026-01-05', endDate: '2026-06-26', reforecasts: [],
      activeReforecastId: null, owner: ALICE, members: { [ALICE]: 'owner' }, _teamSnapshot: [],
      _costSnapshot: null, _originRef: 'ws-imported', _changeLog: [{ action: 'imported' }],
      createdAt: T1, updatedAt: T1, schemaVersion: 2,
    }),
  },
  {
    // spert-cfd@f612ab2 (app code = 27e385d's): createProject (firestore-driver.ts), written by
    // setDoc or placedProjectWrite; create, clone, import and migrateLocalToCloud all reach it.
    id: 'REAL-cfd', what: 'CFD createProject', cols: ['cfd'],
    today: 'ALLOW', after: 'ALLOW',
    run: (col) => setDoc(ref(ALICE, col, 'real'), {
      name: 'Flow', createdAt: T1, updatedAt: T1, workflow: [{ id: 'w1', name: 'Doing' }], snapshots: [],
      settings: { dateFormat: 'iso' }, _version: '0.25.6', owner: ALICE, members: { [ALICE]: 'owner' },
      schemaVersion: '0.7.0', _originRef: ALICE, _changeLog: [{ action: 'created', timestamp: T1, actor: ALICE }],
    }),
  },
  {
    // spert-scheduler@6e0f93e: FirestoreDriver.create (firestore-driver.ts): sanitizeForFirestore of the
    // Project minus id, with schemaVersion = SCHEMA_VERSION (27), owner and members, then updatedAt.
    id: 'REAL-scheduler', what: 'Scheduler FirestoreDriver.create', cols: ['scheduler'],
    today: 'ALLOW', after: 'ALLOW',
    run: (col) => setDoc(ref(ALICE, col, 'real'), {
      name: 'Schedule', createdAt: T1, scenarios: [{ id: 's1', name: 'Base', activities: [] }],
      showActivityIds: false, archived: false, schemaVersion: 27, owner: ALICE,
      members: { [ALICE]: 'owner' }, updatedAt: T1,
    }),
  },
  {
    // spert-ahp@52badfc: createModel (FirestoreAdapter.ts).
    id: 'REAL-ahp-create', what: 'AHP createModel', cols: ['ahp'],
    today: 'ALLOW', after: 'ALLOW',
    run: (col) => setDoc(ref(ALICE, col, 'real'), {
      ...col.base(), owner: ALICE, members: { [ALICE]: 'owner' }, createdBy: ALICE,
      collaborators: [], responses: {}, synthesis: null,
    }),
  },
  {
    // spert-ahp@52badfc: createModelFromBundle (FirestoreAdapter.ts) from JSON import:
    // buildBundleFromEnvelope names the importer only. members is {uid: 'owner'} whatever the bundle says.
    id: 'REAL-ahp-import', what: 'AHP createModelFromBundle, JSON import', cols: ['ahp'],
    today: 'ALLOW', after: 'ALLOW',
    run: (col) => setDoc(ref(ALICE, col, 'real'), {
      ...col.base(), owner: ALICE, members: { [ALICE]: 'owner' }, createdBy: 'uid_original_author',
      collaborators: [EA], responses: { [ALICE]: { userId: ALICE, status: 'complete' } }, synthesis: null,
    }),
  },
  {
    // spert-ahp@52badfc: createModelFromBundle from the local-to-cloud upload: buildUploadBundle
    // (migration.ts) names only the uploader in collaborators[], and keeps every OTHER id's response
    // under its own id (decision 5).
    id: 'REAL-ahp-upload', what: "AHP upload: only the uploader, other ids' responses kept", cols: ['ahp'],
    today: 'ALLOW', after: 'ALLOW',
    run: (col) => setDoc(ref(ALICE, col, 'real'), {
      ...col.base(), owner: ALICE, members: { [ALICE]: 'owner' }, createdBy: ALICE,
      collaborators: [EA],
      responses: {
        [ALICE]: { userId: ALICE, status: 'complete' },
        'local-session-other': { userId: 'local-session-other', status: 'complete' },
      },
      synthesis: null,
      _changeLog: [{ action: 'uploaded', timestamp: 1764892800000, actor: ALICE }],
    }),
  },
  {
    // spert-forecaster@3e58ad2: saveProjectImmediate(projectToFirestoreDoc(..., existingDoc undefined))
    // (firestore-driver.ts, firestore-converters.ts): owner = uid, members = {} (sanitizeForFirestore keeps
    // an empty map). New project, unload flush, an import's create, and migrateLocalToCloud.
    id: 'REAL-forecaster', what: 'Forecaster saveProjectImmediate create', cols: ['forecaster'],
    today: 'ALLOW', after: 'ALLOW',
    run: (col) => setDoc(ref(ALICE, col, 'real'), {
      name: 'Forecast', unitOfMeasure: 'Story Points', sprintCadenceWeeks: 2, projectStartDate: '2026-01-05',
      projectFinishDate: '2026-06-26', firstSprintStartDate: '2026-01-05', productivityAdjustments: [],
      milestones: [], sprints: [], createdAt: T1, updatedAt: T1, owner: ALICE, members: {},
      _originRef: 'ws-1', _changeLog: [], schemaVersion: 1,
    }),
  },
];

// ── Forecaster only ─────────────────────────────────────────────────────────
/** Forecaster@3e58ad2 writeProjectWithoutOwnership: setDoc with a mergeFields mask, never owner or members. */
function forecasterMaskedUpdate(uid: string, col: Col): Promise<void> {
  const { owner: _o, members: _m, ...content } = { ...col.base(), name: 'Replaced', updatedAt: T1 } as Doc;
  return setDoc(ref(uid, col, SHARED), content, { mergeFields: Object.keys(content) });
}

const FORECASTER: Case[] = [
  {
    id: 'C2', what: 'a create with no `members` key', cols: ['forecaster'],
    today: 'ALLOW', after: 'ALLOW',
    run: (col) => setDoc(ref(ALICE, col, 'new'), { ...col.base(), owner: ALICE }),
  },
  {
    id: 'C3', what: 'a create whose `members` is a list', cols: ['forecaster'],
    today: 'ALLOW', after: 'DENY',
    run: (col) => setDoc(ref(ALICE, col, 'new'), { ...col.base(), owner: ALICE, members: [DAVE] }),
  },
  {
    id: 'C4', what: 'a create naming the creator in `members`', cols: ['forecaster'],
    today: 'ALLOW', after: 'DENY',
    run: (col) => setDoc(ref(ALICE, col, 'new'), { ...col.base(), owner: ALICE, members: { [ALICE]: 'owner' } }),
  },
  {
    id: 'R2c', what: 'after a clean create, the owner sets `owner` to a non-member', cols: ['forecaster'],
    today: 'ALLOW', after: 'DENY',
    run: async (col) => {
      await assertSucceeds(setDoc(ref(ALICE, col, 'r2c'), cleanDoc(col)));
      return updateDoc(ref(ALICE, col, 'r2c'), { owner: DAVE });
    },
  },
  {
    id: 'F1', what: "the old Replace: a winner created carrying the original's members", cols: ['forecaster'],
    today: 'ALLOW', after: 'DENY',
    run: (col) => setDoc(ref(ALICE, col, 'winner'), { ...col.base(), owner: ALICE, members: { [BOB]: 'editor', [CAROL]: 'viewer' } }),
  },
  {
    id: 'F2', what: 'one batch: create with `{}`, then add members', cols: ['forecaster'],
    today: 'ALLOW', after: 'DENY',
    run: (col) => {
      const db = as(ALICE); // one instance: a batch refuses a reference from another
      const b = writeBatch(db);
      const r = doc(db, col.collection, 'winner');
      b.set(r, { ...col.base(), owner: ALICE, members: {} });
      b.update(r, { [`members.${BOB}`]: 'editor' });
      return b.commit();
    },
  },
  {
    // Forecaster@3e58ad2 since v0.54.10: a name-conflict Replace keeps the id and is the masked update
    // (saveImportedProject -> saveProjectUpdateImmediate -> writeProjectWithoutOwnership).
    id: 'FR-O', what: "the in-place Replace: the owner's masked update", cols: ['forecaster'],
    today: 'ALLOW', after: 'ALLOW',
    run: async (col) => { await seed(col, SHARED, sharedDoc(col)); return forecasterMaskedUpdate(ALICE, col); },
  },
  {
    id: 'FR-E', what: "the same masked update from an editor (an import's update)", cols: ['forecaster'],
    today: 'ALLOW', after: 'ALLOW',
    run: async (col) => { await seed(col, SHARED, sharedDoc(col)); return forecasterMaskedUpdate(BOB, col); },
  },
];

// ── The role-change race (Scheduler and Forecaster updateMemberRole, AHP updateCollaborator) ──
const RACE: Case[] = [
  {
    // None of the three checks membership before writing the role (read at 6e0f93e, 3e58ad2, 52badfc),
    // so a role change for someone who has left re-adds them. AHP's write also carries collaborators[].
    id: 'RACE', what: 'the owner writes a role for someone not in `members`', cols: ['scheduler', 'forecaster', 'ahp'],
    today: 'ALLOW', after: 'DENY',
    run: async (col) => {
      await seed(col, SHARED, sharedDoc(col));
      const extra = col.key === 'ahp' ? { collaborators: [EA, EB, EC], updatedAt: T1 } : {};
      return updateDoc(ref(ALICE, col, SHARED), { ...extra, [`members.${DAVE}`]: 'viewer' });
    },
  },
];

// ── AHP only ────────────────────────────────────────────────────────────────
const twoKey = (list: Doc[]): Doc => ({ ...leaveOwn(BOB), collaborators: list });
const DUP: Doc[] = [EA, EB, EB, EC]; // what KO writes

const AHP: Case[] = [
  {
    id: 'LA', what: 'two-key leave: own key and own collaborators[] entry', cols: ['ahp'],
    today: 'DENY', after: 'ALLOW',
    run: async (col) => { await seed(col, SHARED, sharedDoc(col)); return updateDoc(ref(BOB, col, SHARED), twoKey([EA, EC])); },
  },
  {
    id: 'LA2', what: 'the same, remaining entries reordered', cols: ['ahp'],
    today: 'DENY', after: 'ALLOW',
    run: async (col) => { await seed(col, SHARED, sharedDoc(col)); return updateDoc(ref(BOB, col, SHARED), twoKey([EC, EA])); },
  },
  {
    id: 'K6', what: 'members-only leave, own collaborators[] entry kept', cols: ['ahp'],
    today: 'DENY', after: 'ALLOW',
    run: async (col) => { await seed(col, SHARED, sharedDoc(col)); return updateDoc(ref(BOB, col, SHARED), leaveOwn(BOB)); },
  },
  {
    id: 'LB', what: "a leave that also drops someone else's entry", cols: ['ahp'],
    today: 'DENY', after: 'DENY',
    run: async (col) => { await seed(col, SHARED, sharedDoc(col)); return updateDoc(ref(BOB, col, SHARED), twoKey([EA])); },
  },
  {
    id: 'LBk', what: "a leave that keeps own entry and drops someone else's", cols: ['ahp'],
    today: 'DENY', after: 'DENY',
    run: async (col) => { await seed(col, SHARED, sharedDoc(col)); return updateDoc(ref(BOB, col, SHARED), twoKey([EA, EB])); },
  },
  {
    id: 'LBd', what: "a leave that drops someone else's entry and duplicates the owner's", cols: ['ahp'],
    today: 'DENY', after: 'DENY',
    run: async (col) => { await seed(col, SHARED, sharedDoc(col)); return updateDoc(ref(BOB, col, SHARED), twoKey([EA, EA])); },
  },
  {
    id: 'LRd', what: 'a stored duplicate; a leave that adds a stranger', cols: ['ahp'],
    today: 'DENY', after: 'DENY',
    run: async (col) => {
      await seed(col, SHARED, sharedDoc(col, [EA, EB, EC, EC]));
      return updateDoc(ref(BOB, col, SHARED), twoKey([EA, EC, ED]));
    },
  },
  {
    id: 'LA6', what: 'a two-key leave that also changes the title', cols: ['ahp'],
    today: 'DENY', after: 'DENY',
    run: async (col) => {
      await seed(col, SHARED, sharedDoc(col));
      return updateDoc(ref(BOB, col, SHARED), { ...twoKey([EA, EC]), title: 'Mine now' });
    },
  },
  {
    id: 'K1', what: 'a leave that duplicates a remaining entry', cols: ['ahp'],
    today: 'DENY', after: 'DENY',
    run: async (col) => { await seed(col, SHARED, sharedDoc(col)); return updateDoc(ref(BOB, col, SHARED), twoKey([EA, EC, EC])); },
  },
  {
    id: 'LC7', what: "a leave that replaces own entry with a copy of the owner's", cols: ['ahp'],
    today: 'DENY', after: 'DENY',
    run: async (col) => { await seed(col, SHARED, sharedDoc(col)); return updateDoc(ref(BOB, col, SHARED), twoKey([EA, EA, EC])); },
  },
  {
    id: 'LC10', what: "a leave that adds a stranger's entry", cols: ['ahp'],
    today: 'DENY', after: 'DENY',
    run: async (col) => { await seed(col, SHARED, sharedDoc(col)); return updateDoc(ref(BOB, col, SHARED), twoKey([EA, EC, ED])); },
  },
  {
    id: 'LC11', what: "a leave that adds an ally's entry as 'owner'", cols: ['ahp'],
    today: 'DENY', after: 'DENY',
    run: async (col) => {
      await seed(col, SHARED, sharedDoc(col));
      return updateDoc(ref(BOB, col, SHARED), twoKey([EA, EC, entry(CAROL, 'owner')]));
    },
  },
  {
    id: 'KO', what: "the owner duplicates a member's entry (one ordinary write)", cols: ['ahp'],
    today: 'ALLOW', after: 'ALLOW',
    run: async (col) => {
      await seed(col, SHARED, sharedDoc(col));
      return updateDoc(ref(ALICE, col, SHARED), { collaborators: DUP, updatedAt: T1 });
    },
  },
  {
    id: 'KC4', what: "after KO, that member's two-key leave", cols: ['ahp'],
    today: 'DENY', after: 'DENY',
    run: async (col) => { await seed(col, SHARED, sharedDoc(col, DUP)); return updateDoc(ref(BOB, col, SHARED), twoKey([EA, EC])); },
  },
  {
    id: 'KC6', what: "after KO, that member's members-only leave", cols: ['ahp'],
    today: 'DENY', after: 'ALLOW',
    run: async (col) => { await seed(col, SHARED, sharedDoc(col, DUP)); return updateDoc(ref(BOB, col, SHARED), leaveOwn(BOB)); },
  },
  {
    id: 'A1', what: 'the old upload: a create naming the uid and a stale local id, both owner', cols: ['ahp'],
    today: 'ALLOW', after: 'DENY',
    run: (col) => setDoc(ref(ALICE, col, 'new'), {
      ...col.base(), owner: ALICE, members: { [ALICE]: 'owner', 'local-session-old': 'owner' },
      collaborators: [EA, entry('local-session-old', 'owner')],
    }),
  },
  {
    // spert-ahp@52badfc: useAHP's createModel calls addCollaborator for the creator; the write
    // (FirestoreAdapter.ts addCollaborator) carries members.<own uid> = 'owner', its existing value.
    id: 'SELF', what: "the creator's self-add (addCollaborator, own 'owner')", cols: ['ahp'],
    today: 'ALLOW', after: 'ALLOW',
    run: async (col) => {
      await assertSucceeds(setDoc(ref(ALICE, col, 'mine'), cleanDoc(col)));
      return updateDoc(ref(ALICE, col, 'mine'), {
        collaborators: [EA],
        [`members.${ALICE}`]: 'owner',
        updatedAt: T1,
        [`responses.${ALICE}`]: { userId: ALICE, status: 'in_progress', criteriaMatrix: {}, alternativeMatrices: {}, cr: {}, lastModifiedAt: 1, structureVersionAtSubmission: 0 },
      });
    },
  },
  {
    // spert-ahp@52badfc: replaceModelFromBundle (FirestoreAdapter.ts): a transaction that reads the stored
    // document and writes it whole, carrying the stored members and collaborators.
    id: 'AREP', what: 'replaceModelFromBundle over a shared decision (members carried)', cols: ['ahp'],
    today: 'ALLOW', after: 'ALLOW',
    run: async (col) => {
      await seed(col, SHARED, sharedDoc(col));
      const db = as(ALICE);
      return runTransaction(db, async (tx) => {
        const r = doc(db, col.collection, SHARED);
        const d = (await tx.get(r)).data() as Doc;
        tx.set(r, {
          ...col.base(), owner: ALICE, members: d.members, collaborators: d.collaborators,
          createdBy: d.createdBy, createdAt: d.createdAt, _originRef: d._originRef,
          title: 'Imported', updatedAt: T1, responses: { [BOB]: { userId: BOB }, [CAROL]: { userId: CAROL } },
        });
      });
    },
  },
];

const OTHER: Case[] = [
  {
    // spert-story-map@ee3304d: replaceProduct (firestoreDriver.ts) over an existing document: a transaction
    // carrying the stored owner, members, createdAt and _originRef.
    id: 'SMREP', what: 'Story Map replaceProduct over a shared map (members carried)', cols: ['storymap'],
    today: 'ALLOW', after: 'ALLOW',
    run: async (col) => {
      await seed(col, SHARED, sharedDoc(col));
      const db = as(ALICE);
      return runTransaction(db, async (tx) => {
        const r = doc(db, col.collection, SHARED);
        const existing = (await tx.get(r)).data() as Doc;
        tx.set(r, {
          ...col.base(), name: 'Imported', owner: existing.owner ?? ALICE, members: existing.members,
          createdAt: existing.createdAt, _originRef: existing._originRef, updatedAt: T1,
        });
      });
    },
  },
  {
    // MyScrumBudget@b2764cb: importAll (firestoreRepo.ts) over a document the importer holds: a full
    // setDoc with members {uid: 'owner'}, which removes the others.
    id: 'MIMP', what: 'MyScrumBudget importAll over an owned shared project (members shrink)', cols: ['msb'],
    today: 'ALLOW', after: 'ALLOW',
    run: async (col) => {
      await seed(col, SHARED, sharedDoc(col));
      return setDoc(ref(ALICE, col, SHARED), {
        name: 'Imported', startDate: '2026-01-05', endDate: '2026-06-26', reforecasts: [],
        activeReforecastId: null, owner: ALICE, members: { [ALICE]: 'owner' }, _teamSnapshot: [],
        _costSnapshot: null, _originRef: ALICE, _changeLog: [], createdAt: T1, updatedAt: T1, schemaVersion: 2,
      });
    },
  },
];

const CASES: Case[] = [...COMMON, ...REAL, ...FORECASTER, ...RACE, ...AHP, ...OTHER];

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

for (const key of ALL) {
  const col = COLS[key];
  describe(`A-01 ${col.collection}`, () => {
    for (const c of CASES.filter((x) => x.cols.includes(key))) {
      it(`${key} ${c.id}: ${c.what} [today ${todayFor(c, key)} → after ${c.after}]`, async () => {
        const write = c.run(col);
        await (c.after === 'ALLOW' ? assertSucceeds(write) : assertFails(write));
      });
    }
  });
}
