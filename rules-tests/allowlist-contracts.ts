// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

/**
 * Firestore Security Rules - the `hasOnly()` field allowlist contracts.
 *
 * WHAT THIS FILE IS
 * -----------------
 * `firestore.rules` contains FOURTEEN `hasOnly()` allowlist sites - twelve
 * before 2.5.17, which added `spertForecasterProjectFields()` and
 * `spertAhpProjectFields()`. Before 2.5.16 exactly one was tested -
 * `ganttAppSnapshotFields()`, added in 2.5.15 after that allowlist silently
 * rejected every GanttApp snapshot save for seven days. The other eleven were
 * unexercised: a rule tightened past what an app writes produces
 * `PERMISSION_DENIED` on a routine save, and nothing in the suite would fail.
 * The thirteen entries below cover every site but the snapshot one, which keeps
 * its own suite.
 *
 * WHAT IT CATCHES, AND WHAT IT DOES NOT
 * -------------------------------------
 * It does NOT prevent a recurrence of the 2.5.15 defect. That was an *app*
 * adding a field the rules did not allow. `appMax`/`appMin` below are a COPY
 * of what the apps write; when GanttApp added `todayDateOverride`, nothing in
 * this repository changed and a test written this way would have kept passing.
 *
 * It catches the MIRROR IMAGE: rules tightened past what an app already
 * writes. That is a real, previously untested failure mode, and it is the half
 * that can be closed from this repository alone.
 *
 * WHY THE FIELD SETS ARE DATA
 * ---------------------------
 * `appMax`, `appMin`, `source`, `minSource`, `sourceVersion` and
 * `sourceCommit` are the seam a later brief consumes to compare these
 * declarations against the apps' real converters. Inline literals scattered
 * through test cases cannot be consumed, so every test in
 * `allowlist-coverage.test.ts` derives from the structure below rather than
 * restating it.
 *
 * `sourceVersion` AND `sourceCommit` are both recorded because a tag can be
 * re-pointed and a SHA cannot. Together they let a later session report how
 * stale a snapshot is rather than merely that it is one.
 *
 * !! THESE FIELD SETS WERE READ FROM THE APP REPOSITORIES ON 2026-08-20.
 * They are a dated snapshot, not a live query, pinned per entry by
 * `sourceVersion` and `sourceCommit`.
 *
 * WHAT `source` NAMES IS NOT UNIFORM, and this header used to say it was
 * ("the exact function"). Most entries do name a function; `spertahp_projects`
 * names a TypeScript interface, `spertforecaster_projects` a key-set constant,
 * and five name more than one function. (CORRECTED 2.16.3, ACCT26 R-b:
 * `spertscheduler_settings` named a Zod schema, and four named more than one
 * function, until R-b re-read that entry at its five writers.) Read the string
 * rather than a rule about the strings. The `appMin`
 * counterpart is `minSource`, which is not uniform either and says so per
 * entry.
 *
 * At the time of reading, every site's real field set matched its allowlist
 * exactly (see `coincides`), with one exception: Story Map, whose update
 * allowlist was broader than any single save touches. 2.5.25 closed that by
 * scoping `appMax` to ALL write paths reaching a site rather than to the one
 * symbol `source` names - see that entry, and `appMax` below.
 *
 * !! `clearable` RE-DERIVED 2026-08-24 across all seven app repos, at
 * spert-story-map@3d6a1ab, spert-forecaster@b4ad06a, GanttApp@4df3e58,
 * spert-scheduler@93d7bd6, spert-cfd@e7185c1, MyScrumBudget@c803f9b and
 * spert-ahp@9ff3050. The original 2.5.17 pass populated `clearable` only for
 * the two sites it authored and back-filled `[]` for the other eleven without
 * a sweep, so five real `members.<editor>` deletion paths went unrecorded and
 * shape 5 generated no case for any of them.
 *
 * !! 2.5.25 read those same seven repositories AT THE SAME SEVEN SHAs listed
 * above - verified against their working trees at the time, not assumed - for
 * two further things: the member-removal SYMBOL now recorded beside each
 * project site's `clearable`, and a per-field check that every
 * `coincides: true` entry is really written by its app. Two sites were checked
 * exhaustively (`spertscheduler_settings` 25 of 25 fields,
 * `spertscheduler_projects` 16 of 16); the other ten were sampled at three
 * fields each, chosen as the least plausible. No counterexample. THESE ARE
 * THREE DISTINCT READS, NOT ONE SWEEP - 2.5.23's was a different release, and
 * the SHAs coinciding is a fact about these repositories on 2026-08-24 rather
 * than a property of the sweeps.
 *
 * Recorded as dated blocks rather than per-entry fields on purpose:
 * `sourceVersion`/`sourceCommit` already exist to say how stale a snapshot is,
 * and that pair has already failed silently here - `spertcfd_settings` pinned a
 * commit at which the transforms its `source` describes did not exist
 * (`a29dbd0`, v0.15.1; the arrayUnion/arrayRemove writes arrived in v0.15.9).
 * 2.14.3 re-read that entry and re-stamped it, so the example is history. A
 * second instance of the same mechanism would not fix the first. A date, seven
 * repos at seven SHAs and a diff to read are checkable; twenty-six strings
 * nobody can verify without redoing the sweep are not.
 *
 * EACH CLAIM ABOVE NAMES ITS OWN DIFF, because one pointer cannot carry two
 * releases: the `clearable` re-derivation is PR #114, and the 2.5.25 additions
 * are PR #116. A single "the diff is ..." line under both would leave half
 * this block checkable and half of it pinned to a release that does not
 * contain it - which is the `spertcfd_settings` failure one level up.
 */

/** Which rule operations a site guards. `write` covers create and update together. */
export type AllowlistOp = 'create' | 'update' | 'write';

/**
 * How a site's rule is reached, which decides what the test must seed and who
 * must act.
 *
 *  - `project`       top-level `*_projects` doc with a members map. Needs an
 *                    owner/editor/viewer caller; `owner` and `members` are
 *                    themselves allowlisted, so a maximal write touches them
 *                    and must run as OWNER (see the escalation guard: the
 *                    owner-only `hasAny([...])` clause every project update
 *                    rule carries, which always includes `owner` and
 *                    `members` - exactly those two in five of the seven -
 *                    first in `ganttapp_projects`). Named, not numbered,
 *                    since 2.5.40: this cited firestore.rules:295-298,
 *                    right when written (2.5.16) and moved off the guard
 *                    by lines added above it.
 *  - `subcollection` doc under a project. Gates on `canWriteGet(projectId)`,
 *                    which `get()`s the PARENT - the parent must be seeded or
 *                    every write is denied for the wrong reason.
 *  - `selfOwned`     keyed by the caller's own uid (`request.auth.uid == uid`).
 *                    No members map, no owner/editor split.
 *  - `anonymous`     unauthenticated capability-token document. No auth, no
 *                    membership; the sessionId itself is the credential.
 */
export type AllowlistShape = 'project' | 'subcollection' | 'selfOwned' | 'anonymous';

export interface AllowlistContract {
  /** Stable identifier; also the describe() block name. */
  key: string;
  /** Human-readable document path, as written in the ruleset. */
  path: string;
  /** Top-level collection segment. */
  collection: string;
  /** Subcollection segment, or null for a top-level document. */
  sub: string | null;
  /** Operations this site's allowlist guards. */
  ops: AllowlistOp[];
  /**
   * Line number in firestore.rules per op, in the same order as `ops`.
   *
   * DELIBERATELY LINE NUMBERS, and the one place in this file where that is
   * right. These are SAME-REPO and SELF-VERIFIED: `allowlist-coverage.test.ts`
   * reads firestore.rules and asserts every number here still lands on a line
   * containing `hasOnly(`, so drift fails loudly instead of rotting quietly.
   * A line pointer is fine exactly when something can check it. Everywhere
   * else - see `source` below - the target is in another repository that no
   * test here can read, so those name a SYMBOL. Do not "fix" these into
   * symbols; that would delete a working check. See
   * `src/guards/cross-repo-pointers.test.ts`.
   */
  lines: number[];
  shape: AllowlistShape;
  /** Every field the `hasOnly()` permits. */
  allowlist: string[];
  /**
   * Maximal field set the app writes to this site.
   *
   * ALL-PATHS SCOPED, AND THE UNIT IS THE SITE
   * ------------------------------------------
   * Every write path in the app that reaches THIS SITE, unioned - not only the
   * one symbol `source` names. `source` records where the set was READ; it is
   * not the boundary of what counts. 2.5.23 shipped `clearable` all-paths
   * beside an `appMax` scoped to a single save path, and the two then made
   * opposite claims about `members` on `spertstorymap_projects`: one listed it
   * as cleared there, the other as never written there. 2.5.25 removed the
   * collision by scoping this field the same way rather than by narrowing
   * `clearable`.
   *
   * The unit is the SITE, not the document, and `anonymous_sessions` is split
   * into `_create`/`_update` for exactly that reason. Under a document reading
   * `anonymous_sessions_update` would have to gain `lastSeq` and
   * `aiLastSeenAt` - MCP-server-owned, absent from that allowlist, and the
   * subset self-check would red. That reading is not implementable here.
   *
   * `functions/` IS OUT OF SCOPE, and durably so: `appMax` is the app-side
   * pre-image of a rules predicate, and an Admin SDK write never faces the
   * predicate, so it cannot inform it. Counting Admin writes would report a
   * gap on `aiLastSeenAt`, whose EXCLUSION from the browser allowlist is the
   * security control - the report would argue for widening the thing that
   * holds the line.
   *
   * A MAXIMUM CAN BE SCOPED THIS WAY AND A MINIMUM CANNOT - see `appMin`.
   *
   * Note that `appMax` and `clearable` are still NOT read from the same place,
   * so the two sweeps are not one sweep. They co-locate for MOST project
   * sites, not all - 4 of 7 by the file the `source` SYMBOL lives in, 5 of 7
   * by whether the `source` string mentions the file at all. Forecaster is
   * the difference: it names `firestore-sharing.ts` in a parenthetical rather
   * than as its symbol. State which criterion you mean before quoting either
   * number.
   */
  appMax: string[];
  /**
   * Minimal realistic write to this site - every conditional field absent.
   *
   * NOT ALL-PATHS SCOPED, AND NOT UNIFORM. `appMax` is a union over write
   * paths: monotone, and well defined all-paths. A minimum is an infimum, and
   * taken over all paths it collapses to the smallest single-key write
   * anywhere, which asserts almost nothing. On `spertstorymap_projects` the
   * all-paths minimum would be `['_changeLog']` - one key - because the
   * changelog delta rides its own arrayUnion update.
   *
   * So each entry's `appMin` is ANCHORED at one write path or bound, and
   * `minSource` names which. Read `minSource` and the comment above each
   * array. There is no single rule covering all thirteen: the anchors are a
   * routine save for some, a rule-imposed bound for others, and a deliberate
   * policy for one. An attempt to state one uniform rule was wrong for five of
   * them, which is why the anchor is recorded per entry instead.
   */
  appMin: string[];
  /**
   * True when `appMax` and `allowlist` are the same set.
   *
   * `coincides: false` and a non-empty `unionOnly` are the same statement, and
   * both are pinned by self-checks that red when either moves. It is the
   * current answer, not an invariant. See `unionOnly`.
   *
   * CORRECTED 2.5.40 (2026-09-17). This said "True for all thirteen since
   * 2.5.25". It was, until MyScrumBudget v0.42.0 stopped writing `color`,
   * `archived` and `order`: `myscrumbudget_projects` is now `false`, ON
   * PURPOSE, because the three are kept on the allowlist until the documents
   * that still store them are cleaned - see that entry's `notes`. The other
   * twelve still coincide.
   *
   * CORRECTED 2.14.3 (DASH26 R2a): eleven now. `spertcfd_settings` is `false`
   * too, ON PURPOSE: `projectPrefs` is allowlisted ahead of the CFD release
   * that writes it, and R2c flips it back once that release ships - see that
   * entry's `notes`.
   *
   * CORRECTED 2.15.1 (DASH26 R2c): twelve again. spert-cfd v0.21.0 writes
   * `projectPrefs`, so `spertcfd_settings` coincides once more, and
   * `myscrumbudget_projects` is again the one entry that does not.
   *
   * CORRECTED 2.16.2 (ACCT26 stage 4, R-a): eleven now. `spertscheduler_settings`
   * is `false` too, ON PURPOSE: `projectOrder` is allowlisted ahead of
   * Scheduler v0.93.0, which writes it, and R-b re-reads that entry once
   * v0.93.0 is live - see that entry's `notes`.
   *
   * CORRECTED 2.16.3 (ACCT26 stage 4, R-b): still eleven, and
   * `spertscheduler_settings` still `false`, for a different reason. v0.93.0
   * writes `projectOrder`, but keeps `theme`, `suppressLocalStorageWarning`
   * and `storeFullSimulationData` per device and never writes them here; they
   * stay allowlisted for v0.92.x's whole-document write.
   */
  coincides: boolean;
  /**
   * Allowlisted keys the app does NOT write here - `allowlist` minus `appMax`.
   * Derived, but recorded so a reader sees the gap named instead of computing
   * it, and pinned by a self-check so the two statements cannot drift apart.
   * Empty wherever `coincides` is true.
   *
   * A NON-EMPTY `unionOnly` MEANS AN ALLOWLISTED FIELD NO APP WRITES;
   * `coincides: false` says the same thing; the self-check reds when either
   * changes. Shape 4 in `allowlist-coverage.test.ts` runs ONLY in that case.
   * Do not remove the branch when nothing exercises it: the day it runs is the
   * day an allowlist has grown past what its app writes, which is the gap a new
   * app field lands in.
   *
   * CORRECTED 2.5.40 (2026-09-17). This said "It is empty for all thirteen
   * since 2.5.25, so shape 4 is skipped everywhere - that is the current
   * answer, NOT a dead branch." It held until MyScrumBudget v0.42.0 stopped
   * writing `color`, `archived` and `order`. `myscrumbudget_projects` now
   * carries all three here and its shape 4 RUNS, on create and on update: the
   * case the paragraph above describes, reached on purpose rather than by
   * drift. The other twelve are still empty and still skip.
   *
   * CORRECTED 2.14.3 (DASH26 R2a): eleven now. `spertcfd_settings` carries
   * `projectPrefs` here, allowlisted ahead of the CFD release that writes it,
   * and its shape 4 runs on `write` - writing the same one-key document as its
   * shape 2, because its `appMax` and `appMin` are both `['projectOrder']`. The
   * cases that can fail for that widening are in
   * `spertcfd-settings-project-prefs.test.ts`.
   *
   * CORRECTED 2.15.1 (DASH26 R2c): twelve empty again. spert-cfd v0.21.0
   * writes `projectPrefs`, so `spertcfd_settings` carries nothing here and its
   * shape 4 skips; `myscrumbudget_projects`' is again the one that runs.
   *
   * CORRECTED 2.16.2 (ACCT26 stage 4, R-a): eleven empty. `spertscheduler_settings`
   * carries `projectOrder` here, allowlisted ahead of Scheduler v0.93.0, and its
   * shape 4 runs on `write` - the v0.92.3 document, shape 1 without
   * `projectOrder`. The cases that can fail for that widening are in
   * `spertscheduler-settings-project-order.test.ts`.
   *
   * CORRECTED 2.16.3 (ACCT26 stage 4, R-b): still eleven empty.
   * `spertscheduler_settings` now carries the three per-device keys
   * (`theme`, `suppressLocalStorageWarning`, `storeFullSimulationData`), which
   * Scheduler v0.93.0 never writes here, instead of `projectOrder`, which it
   * does. Its shape 4 still runs: the 23 keys v0.93.0 writes.
   */
  unionOnly: string[];
  /**
   * Fields the app clears with `deleteField()`. A plain name is a top-level
   * removal; the token `members.<editor>` is a nested removal from the members
   * map, which the harness expands to the editor uid. Empty means the app has
   * no clearing path at this site - not that removals are forbidden.
   *
   * ALL-PATHS scoped - and since 2.5.25 so is `appMax`, which removes the
   * scope contrast this note used to draw. What survives it is the ANCHOR
   * contrast, which is the part that mattered: `clearable` never came from the
   * one symbol `source` names, and still does not. Forecaster's
   * `members.<editor>` comes from `firestore-sharing.ts`, not from the
   * `_PROJECT_WRITE_KEYS_GUARD` its `source` names. `appMin` remains the
   * narrow one - anchored per entry, see `minSource`.
   *
   * The symbol each project site removes a member with is named in the comment
   * beside its array, so the two sweeps stay traceable to different code.
   */
  clearable: string[];
  /*
   * THERE IS DELIBERATELY NO `transforms` FIELD - proposed twice, cut twice.
   *
   * FIVE of the thirteen sites carry a non-`deleteField` transform:
   * `users_tos.acceptedAt`; `spertstorymap_projects._changeLog`;
   * `spertcfd_settings.projectOrder` (arrayUnion AND arrayRemove); and both
   * `anonymous_sessions` rows' serverTimestamps. Every one already sits inside
   * its own allowlist, so there is nothing live to catch. Nothing would consume
   * the field either - shape 5 consumes `clearable`, `appMax`/`appMin` feed the
   * comparison brief - and of these same transforms
   * `ganttapp-snapshot-fields.test.ts:257` already says it: "They add no engine
   * information".
   *
   * ⚠️ IT WAS SIX UNTIL 2.5.26, AND TWO CLAUSES MOVED, NOT ONE. Brief 19
   * converged `updatedAt` on ISO 8601, so `spertscheduler_projects.updatedAt`
   * stopped being a transform and its site dropped out of the count entirely;
   * `spertstorymap_projects.updatedAt` stopped being one too, but that site
   * SURVIVES on `_changeLog`, so it does not drop out. Repairing only the
   * number would have left the second clause false in the file whose entire
   * point is that its claims are checked.
   *
   * ⚠️ THE DECISIVE ARGUMENT FOR CUTTING IT DIED IN THE SAME RELEASE, AND IS
   * KEPT HERE BECAUSE THE DECISION IT CARRIED WAS TAKEN TWICE. It read: the
   * `[]` cells would have been FALSE, because `clearable` is swept from the app
   * repositories' `src/` while `claimPendingInvitations.ts` wrote
   * `updatedAt: FieldValue.serverTimestamp()` into all seven `*_projects`
   * collections from `functions/`, outside that boundary - five rows would have
   * read "swept, nothing here." True when written. Both Functions now write an
   * ISO string to those collections, so `functions/` no longer contributes a
   * project-collection transform at all, and that particular falsifier is gone.
   * ⚠️ The BOUNDARY observation under it is untouched: `functions/` still writes
   * these collections and is still outside any sweep of the apps' `src/`. A
   * future `transforms` column would be un-falsified here rather than false -
   * which is a weaker reason to cut it than the one above, and is why this
   * paragraph records the death rather than deleting it.
   *
   * Revisit only for a NAMED consumer. "We are already reading these files" is
   * not one.
   */
  /**
   * True when the collection keeps `owner` OUT of the members map, so the two
   * are orthogonal (Forecaster alone). The seeded pre-image must then name the
   * ACTING uid in the top-level `owner` field: its update rule reads
   * `resource.data.owner`, and a pre-image owned by someone else is denied
   * before the allowlist is ever reached.
   *
   * REQUIRED SINCE 2.5.29, and the change is about the FOURTEENTH entry, not
   * the thirteen. While it was optional, twelve entries asserted `false` BY
   * OMISSION - which is indistinguishable from having never considered the
   * question. A new entry could be added without its author ever meeting the
   * owner/members distinction, and `seedValue` would silently seed a
   * pre-image owned by someone else; the ALLOWED cases would then fail on the
   * escalation guard rather than the allowlist, which is a red that means
   * nothing. Wrongly-FALSE is loud - measured, it reds exactly three ALLOWED
   * update cases with the suite total preserved at 172 - but wrongly-ABSENT
   * was not a state anything could see. Now `tsc` names it.
   */
  ownerOrthogonal: boolean;
  /**
   * Exact function the field sets were read from, as `path:symbolName`.
   *
   * SYMBOL-anchored, never a line number: every target lives in another
   * repository on its own release cycle, so a line number here cannot be
   * verified and cannot stay correct. A symbol survives every edit that does
   * not rename it - and a rename is the one case where the reference should
   * break loudly. Eleven of these were already correct; the two
   * `useAiConnectivity.ts` entries were line-anchored and were re-anchored in
   * 2.5.18. Enforced by `src/guards/cross-repo-pointers.test.ts`.
   */
  source: string;
  /**
   * The symbol, or described write path, this entry's `appMin` is ANCHORED at.
   * Where the create rule compels extra keys, or the bound is read off a rule
   * rather than off code, the entry comment beside `appMin` states which.
   *
   * NOT the same kind of thing as `source`, and deliberately not uniform.
   * `source` says where `appMax` was read; `minSource` says what a minimum was
   * taken OVER, and the answers genuinely differ in kind: `saveProject` and
   * `updateStructure` are routine-save symbols, `anonymous_sessions_create`
   * has no app symbol at all (its bound is the create rule's own `hasAll()`),
   * and `users_tos` records a policy rather than a reading. Three entries -
   * `spertforecaster_projects`, `spertscheduler_projects` and
   * `spertstorymap_projects` - anchor somewhere OTHER than the symbol their
   * `source` names, so copying `source` here is wrong for them specifically.
   *
   * REQUIRED, so `tsc` fails when an entry omits it, and DELIBERATELY carrying
   * no runtime assertion. Not because a `toBeTruthy()` would be worthless - it
   * would catch `''`, which `tsc` will not - but because presence is not the
   * property that matters. A green presence check over a plausible-but-wrong
   * anchor is exactly the geometry 2.5.25 exists to remove, and adding one
   * would buy the appearance of coverage over the one field whose value only a
   * reader can judge. Do not "complete" this by asserting it is non-empty.
   *
   * Subject to `src/guards/cross-repo-pointers.test.ts`, which scans this file
   * WHOLE rather than merely its `source` strings, so a path followed by a
   * colon and a line number reds `npm test` here just as it would in `source`.
   * Name symbols, never line numbers. (Writing the offending form inline as an
   * illustration reds it too - that is how this sentence lost its example.)
   */
  minSource: string;
  sourceVersion: string;
  sourceCommit: string;
  /** Anything structurally unusual about this site. */
  notes?: string;
}

/**
 * What holds one field of this register to reality. Exactly two kinds, and
 * naming them is the point of the map below.
 *
 *  - `joined`   Something IN THIS REPOSITORY goes red when the cell is wrong.
 *               `joiner` names it, as `file:symbol` - a real symbol, so the
 *               claim can be checked rather than believed.
 *  - `unjoined` Nothing here can falsify it. `trigger` names the event that
 *               should prompt a re-read, because a cell nobody can check is
 *               only as good as the last time a human looked. `crossRepo`
 *               says whether the unfalsifiable claim is about ANOTHER
 *               repository - which is the expensive kind - or merely local.
 */
export type Bucket =
  | { kind: 'joined'; joiner: string }
  | { kind: 'unjoined'; crossRepo: boolean; trigger: string };

/**
 * Every field of `AllowlistContract`, bucketed.
 *
 * `satisfies`, NOT AN ANNOTATION, AND THE REASON IS MEASURED
 * ---------------------------------------------------------
 * Both forms name a missing key (`satisfies` -> TS1360, annotation -> TS2741)
 * and both reject an excess one (TS2353), and narrowing at a read site works
 * under both. An earlier draft of this file justified `satisfies` by claiming
 * the annotation widens `kind` to `string` and kills the union at read sites.
 * That was measured FALSE on tsc 6.0.3.
 *
 * What `satisfies` actually buys is PER-FIELD LITERAL PRECISION: under it
 * `typeof FIELD_BUCKETS['appMax']['kind']` is exactly `'unjoined'`, and under
 * the annotation it is the whole union. `_PinsSatisfies` below depends on that
 * and is the only thing stopping a later "simplification" back to `:`.
 *
 * ⚠️ ONE COST YOU MAY HIT. Under `satisfies`, a CONCRETE-key read narrowed the
 * wrong way - `FIELD_BUCKETS['appMax'].joiner` - fails with TS2339, because
 * that entry's type is known exactly and has no `joiner`. A GENERIC read does
 * not: `FIELD_BUCKETS[k]` with `k` a union compiles clean, as do
 * `Object.values(FIELD_BUCKETS).map(...)` and a `Bucket`-typed helper. Do not
 * "fix" a TS2339 by switching to the annotation - that silently discards the
 * property `_PinsSatisfies` tests. Narrow on `kind` instead.
 *
 * ⚠️ THE TYPE FORCES EVERY FIELD TO CARRY A LABEL. IT CANNOT FORCE THE LABEL
 * TO BE TRUE. A map labelling all nineteen identically type-checks. That is
 * what `src/guards/register-field-buckets.test.ts` exists to catch.
 */
export const FIELD_BUCKETS = {
  // --- joined: something here reds when the cell is wrong -----------------
  collection: {
    kind: 'joined',
    joiner: 'src/guards/allowlist-vs-rules.test.ts:contractPath',
  },
  sub: {
    kind: 'joined',
    joiner: 'src/guards/allowlist-vs-rules.test.ts:contractPath',
  },
  ops: {
    kind: 'joined',
    joiner: 'src/guards/allowlist-vs-rules.test.ts:compare',
  },
  allowlist: {
    kind: 'joined',
    joiner: 'src/guards/allowlist-vs-rules.test.ts:compare',
  },
  lines: {
    kind: 'joined',
    joiner: 'rules-tests/allowlist-coverage.test.ts:ALLOWLIST_CONTRACTS',
  },
  shape: {
    kind: 'joined',
    joiner: 'rules-tests/allowlist-coverage.test.ts:seedFor',
  },
  coincides: {
    kind: 'joined',
    joiner: 'rules-tests/allowlist-contracts.ts:sameSet',
  },
  unionOnly: {
    kind: 'joined',
    joiner: 'rules-tests/allowlist-contracts.ts:sameSet',
  },
  ownerOrthogonal: {
    kind: 'joined',
    joiner: 'rules-tests/allowlist-coverage.test.ts:seedValue',
  },

  // --- unjoined, and about ANOTHER repository ------------------------------
  // These seven are the expensive kind: read from an app repo on a date, and
  // nothing in this repository can tell you they have gone stale. `appMax`
  // had ZERO app-tracking refreshes across eight register versions, counted
  // when this was written (2.5.29). CORRECTED 2.5.40 (2026-09-17): the first is
  // 2.5.40 itself - `myscrumbudget_projects`, re-read at MyScrumBudget v0.42.0
  // after that app stopped writing three fields. The one `appMax` change in
  // between, 2.5.38's `_costSnapshot`, went AHEAD of its app rather than
  // tracking it, so it is not counted.
  appMax: {
    kind: 'unjoined',
    crossRepo: true,
    trigger: "the app's document type gains or loses a TOP-LEVEL field",
  },
  appMin: {
    kind: 'unjoined',
    crossRepo: true,
    trigger: "a field named in this entry's `minSource` write path becomes conditional",
  },
  clearable: {
    kind: 'unjoined',
    crossRepo: true,
    trigger: 'the app gains or drops a deleteField() path at this site',
  },
  source: {
    kind: 'unjoined',
    crossRepo: true,
    trigger: 'the named symbol is renamed, moved, or stops being the widest writer',
  },
  minSource: {
    kind: 'unjoined',
    crossRepo: true,
    trigger: 'the anchor write path is renamed, or stops being the narrowest',
  },
  sourceVersion: {
    kind: 'unjoined',
    crossRepo: true,
    trigger: 'any re-read of this entry from its app repository',
  },
  sourceCommit: {
    kind: 'unjoined',
    crossRepo: true,
    trigger: 'any re-read of this entry from its app repository',
  },

  // --- unjoined, but purely local ------------------------------------------
  // Nothing checks these either, and saying so is the honest answer. They are
  // cheap to re-derive by reading this file, which is why they are not in the
  // expensive bucket above.
  key: {
    kind: 'unjoined',
    crossRepo: false,
    trigger: 'a site is added to or removed from firestore.rules',
  },
  path: {
    kind: 'unjoined',
    crossRepo: false,
    trigger: 'the document path in firestore.rules changes',
  },
  notes: {
    kind: 'unjoined',
    crossRepo: false,
    trigger: 'the structural oddity the note describes is fixed or changes',
  },
} satisfies Record<keyof AllowlistContract, Bucket>;

/**
 * Type-level pin on the `satisfies` choice itself.
 *
 * Under `satisfies` each entry keeps its own narrow literal type, which the
 * whole `Bucket` union does NOT extend, so this resolves to `true`. Swap
 * `satisfies` for `: Record<keyof AllowlistContract, Bucket>` and every entry
 * widens to `Bucket`, `Bucket extends Bucket` holds, the conditional falls to
 * `never`, and `tsc` fails here with TS2322. Nothing else notices that swap -
 * the missing-key and excess-key errors fire identically under both forms - so
 * without this the mandate would survive exactly until someone tidied it.
 *
 * ⚠️ DELIBERATELY KIND-AGNOSTIC. An earlier version pinned
 * `FIELD_BUCKETS['appMax']['kind']` against the literal `'unjoined'`, which
 * silently made this a second assertion about how `appMax` is BUCKETED -
 * measured: re-labelling `appMax` failed here with "Type 'true' is not
 * assignable to type 'never'" instead of the crossRepo pin's message naming
 * the field. Re-bucketing a field is a content decision and belongs to
 * `src/guards/register-field-buckets.test.ts` alone. This form holds for
 * either kind and cares only about the widening.
 */
type _PinsSatisfies<T> = Bucket extends T ? never : true;
const _pinsSatisfies: _PinsSatisfies<(typeof FIELD_BUCKETS)['appMax']> = true;
void _pinsSatisfies;

/** Set equality, used to derive and to self-check `coincides`. */
export function sameSet(a: string[], b: string[]): boolean {
  return a.length === b.length && [...a].sort().join(' ') === [...b].sort().join(' ');
}

export const ALLOWLIST_CONTRACTS: AllowlistContract[] = [
  {
    key: 'ganttapp_projects',
    path: 'ganttapp_projects/{projectId}',
    collection: 'ganttapp_projects',
    sub: null,
    ops: ['create', 'update'],
    lines: [330, 349],
    shape: 'project',
    allowlist: [
      'name', 'owner', 'members', 'finishDate', 'order',
      'workDays', 'legendLabels',
      'schemaVersion', 'createdAt', 'updatedAt',
      '_originRef', '_changeLog',
    ],
    appMax: [
      'name', 'owner', 'members', 'finishDate', 'order',
      'workDays', 'legendLabels',
      'schemaVersion', '_originRef', '_changeLog', 'createdAt', 'updatedAt',
    ],
    // `order` is spread only when defined; `workDays` and `legendLabels` only
    // when non-empty. `finishDate` is NOT conditional - the converter writes
    // an explicit null when unset.
    appMin: [
      'name', 'owner', 'members', 'finishDate',
      'schemaVersion', '_originRef', '_changeLog', 'createdAt', 'updatedAt',
    ],
    coincides: true,
    unionOnly: [],
    // firestore-sharing.ts removeCollaborator drops members.<uid>.
    clearable: ['members.<editor>'],
    ownerOrthogonal: false,
    source: 'GanttApp/src/shared/utils/firestore-converters.ts:projectToFirestoreMeta',
    minSource: 'GanttApp/src/shared/utils/firestore-converters.ts:projectToFirestoreMeta',
    sourceVersion: 'GanttApp v0.28.10',
    sourceCommit: '73931d1',
  },
  {
    key: 'ganttapp_releases',
    path: 'ganttapp_projects/{projectId}/releases/{releaseId}',
    collection: 'ganttapp_projects',
    sub: 'releases',
    ops: ['create', 'update'],
    lines: [376, 378],
    shape: 'subcollection',
    allowlist: [
      'name', 'startDate', 'earlyFinishDate', 'lateFinishDate',
      'hidden', 'status', 'mostLikelyFinishDate', 'order',
    ],
    appMax: [
      'name', 'startDate', 'earlyFinishDate', 'lateFinishDate',
      'hidden', 'status', 'mostLikelyFinishDate', 'order',
    ],
    // Three conditional spreads: `hidden` (only when defined), `status` (only
    // when set and not 'not-started'), `mostLikelyFinishDate` (only when set).
    // This is the shape that makes an over-REQUIRING rule detectable.
    appMin: ['name', 'startDate', 'earlyFinishDate', 'lateFinishDate', 'order'],
    coincides: true,
    unionOnly: [],
    clearable: [],
    ownerOrthogonal: false,
    source: 'GanttApp/src/shared/utils/firestore-converters.ts:releaseToFirestore',
    minSource: 'GanttApp/src/shared/utils/firestore-converters.ts:releaseToFirestore',
    sourceVersion: 'GanttApp v0.28.10',
    sourceCommit: '73931d1',
  },
  {
    key: 'spertstorymap_projects',
    path: 'spertstorymap_projects/{projectId}',
    collection: 'spertstorymap_projects',
    sub: null,
    ops: ['create', 'update'],
    lines: [494, 509],
    shape: 'project',
    allowlist: [
      'name', 'description', 'createdAt', 'updatedAt', 'schemaVersion',
      'sizeMapping', 'releases', 'sprints', 'sprintCadenceWeeks',
      'themes', 'releaseCardOrder', 'sizingCardOrder', 'cardColorLabels',
      '_originRef', '_changeLog',
      'owner', 'members',
    ],
    // ALL-PATHS: the union over every write path reaching this site, which is
    // the whole allowlist. `doSaveProduct` alone touches only twelve of the
    // seventeen - it builds mergeFields from the product keys, removes owner,
    // members, createdAt, _originRef and _changeLog, and adds updatedAt - and
    // scoping this field to that one symbol is what produced the 2.5.23
    // collision with `clearable`, which was already all-paths.
    //
    // !! THE WIDEST WRITER IS `replaceProduct`, NOT CREATE. Until 2.5.25 this
    // comment said createdAt and _originRef arrived "at create time only".
    // False: replaceProduct does an UNMERGED tx.set on a POSSIBLY-EXISTING
    // document, so it binds `allow update`, and it carries all five of the
    // formerly-excluded keys - owner, members, createdAt and _originRef
    // explicitly, and _changeLog through the `...data` spread of the product.
    // _changeLog also arrives alone via the separate arrayUnion update after
    // each save; owner and members also via createProduct and owner
    // member-management.
    //
    // replaceProduct cannot EXCEED the allowlist, which is why `coincides` is
    // true rather than a live 2.5.15-class defect: it strips only `id`, but
    // both of its production callers feed it products from `parseImportFile`,
    // which runs importProductFromJSON (deleting _storageRef, _exportedBy and
    // _exportedById) over validateProduct (which drops every key outside
    // PRODUCT_FIELDS - a list that omits owner, members, _owner and _members
    // behind a compile-time Omit<> guard).
    //
    // !! STAYS AT 17 AFTER STORY MAP v0.53.7. DO NOT RE-DERIVE FROM PAYLOAD KEYS.
    // v0.53.7 made replaceProduct CARRY FORWARD any _owner/_members a document
    // already stores, so its tx.set payload can now literally contain two names
    // that are not in the allowlist. Deriving appMax from payload keys therefore
    // yields 19, which reds `keeps appMax and appMin within the allowlist` with
    // the identical assertion that made shape C unshippable, and flips
    // `coincides` to false (the target 176/21/197 would become 177/20/197).
    //
    // It stays at 17 because appMax is the app-side pre-image of a RULES
    // PREDICATE, and the two ops have different predicates. create is keys() -
    // payload keys, and v0.53.7 strips all five alias/export fields, so <= 17.
    // update is diff().affectedKeys(), and a value CARRIED FORWARD UNCHANGED is
    // not an affected key. Neither predicate ever sees the two aliases. Union =
    // 17, coincides stays true.
    appMax: [
      'name', 'description', 'createdAt', 'updatedAt', 'schemaVersion',
      'sizeMapping', 'releases', 'sprints', 'sprintCadenceWeeks',
      'themes', 'releaseCardOrder', 'sizingCardOrder', 'cardColorLabels',
      '_originRef', '_changeLog',
      'owner', 'members',
    ],
    // Optional on Product: sprintCadenceWeeks, releaseCardOrder,
    // sizingCardOrder, cardColorLabels. sanitizeForFirestore drops undefined,
    // so a product that never used them emits none of the four.
    //
    // NOT rescoped with `appMax`, deliberately: the all-paths minimum here is
    // `['_changeLog']` - the lone arrayUnion update - and a shape 2 built from
    // one key would assert almost nothing. Anchored at `doSaveProduct`.
    // owner + members are NOT a rescope of the doSaveProduct anchor - they are
    // required by `allow create` itself (owner == caller, members[caller] ==
    // 'owner'), so shape 2 on create is denied without them for a reason that
    // has nothing to do with any allowlist. All six other create-bearing project
    // contracts carry both. Verified against the generator rather than against
    // that precedent: targetValue() returns `uid` and
    // {[uid]:'owner',[EXTRA]:'viewer'}, satisfying both legs.
    appMin: [
      'name', 'description', 'updatedAt', 'schemaVersion',
      'sizeMapping', 'releases', 'sprints', 'themes',
      'owner', 'members',
    ],
    coincides: true,
    unionOnly: [],
    // firestoreDriver.ts removeCollaborator drops members.<uid>.
    clearable: ['members.<editor>'],
    ownerOrthogonal: false,
    source: 'spert-story-map/src/lib/firestoreDriver.ts:doSaveProduct',
    minSource: 'spert-story-map/src/lib/firestoreDriver.ts:doSaveProduct',
    sourceVersion: 'spert-story-map v0.53.7',
    sourceCommit: '395ecbc',
    notes:
      'CREATE + UPDATE since landing 2.5.39 (the create and update rules in the ' +
      'spertstorymap_projects match block - named, not numbered, since 2.5.40). This entry ' +
      'read "UPDATE-only by design" until then, because createProduct stripped only ' +
      '`id` and a keys().hasOnly() on create would have rejected a legitimate create ' +
      'still carrying an _owner/_members alias. THE CLIENT WAS FIXED FIRST: Story Map ' +
      'v0.53.7 strips all five alias/export fields at create, and only then did the ' +
      'clause land - rules are global and instant, the client is a static bundle. ' +
      'The old note cited firestore.rules:363-372, which was already stale when ' +
      'written: it pointed at the profiles paragraph, not the create argument.',
  },
  {
    key: 'spertscheduler_projects',
    path: 'spertscheduler_projects/{projectId}',
    collection: 'spertscheduler_projects',
    sub: null,
    ops: ['create', 'update'],
    lines: [604, 628],
    shape: 'project',
    allowlist: [
      'name', 'owner', 'members',
      'schemaVersion', 'createdAt', 'updatedAt',
      'scenarios', 'globalCalendarOverride', 'convertedWorkDays',
      'forcedWorkDays', 'targetFinishDate', 'showTargetOnGantt',
      'showActivityIds', 'ganttAppearance', 'archived', 'tileColor',
    ],
    // create() spreads the whole Project minus `id`, then adds schemaVersion,
    // owner, members and updatedAt - so the Project interface IS the field set.
    appMax: [
      'name', 'owner', 'members',
      'schemaVersion', 'createdAt', 'updatedAt',
      'scenarios', 'globalCalendarOverride', 'convertedWorkDays',
      'forcedWorkDays', 'targetFinishDate', 'showTargetOnGantt',
      'showActivityIds', 'ganttAppearance', 'archived', 'tileColor',
    ],
    // Required on Project: name, createdAt, schemaVersion, owner, scenarios.
    // Everything else is optional and stripped by sanitizeForFirestore when
    // undefined. `members` and `updatedAt` are added by the driver.
    appMin: [
      'name', 'owner', 'members', 'schemaVersion', 'createdAt', 'updatedAt', 'scenarios',
    ],
    coincides: true,
    unionOnly: [],
    // firestore-driver.ts removeCollaborator drops members.<uid>.
    clearable: ['members.<editor>'],
    ownerOrthogonal: false,
    source:
      'spert-scheduler/src/infrastructure/firebase/firestore-driver.ts:create ' +
      '(field set governed by src/domain/models/types.ts:Project)',
    // NOT `create`: the minimum is the REQUIRED keys of the Project interface
    // - name, createdAt, schemaVersion, owner, scenarios - which `create`
    // spreads; `members` and `updatedAt` are then added by the driver.
    minSource: 'spert-scheduler/src/domain/models/types.ts:Project (required keys)',
    sourceVersion: 'spert-scheduler v0.64.4',
    sourceCommit: 'ee43bec',
  },
  {
    key: 'myscrumbudget_projects',
    path: 'myscrumbudget_projects/{projectId}',
    collection: 'myscrumbudget_projects',
    sub: null,
    ops: ['create', 'update'],
    lines: [884, 954],
    shape: 'project',
    allowlist: [
      'name', 'startDate', 'endDate',
      'reforecasts', 'activeReforecastId', 'color', 'archived',
      'owner', 'members', 'order',
      '_teamSnapshot', '_costSnapshot', '_originRef', '_changeLog',
      'schemaVersion', 'createdAt', 'updatedAt',
    ],
    // Exactly `keyof FirestoreProjectDoc` at MyScrumBudget v0.42.0 - fourteen
    // keys, the set createProject and importAll write in full. `color`,
    // `archived` and `order` left it in that release: they became per-user,
    // stored in the reader's own settings document, not on the shared project.
    appMax: [
      'name', 'startDate', 'endDate',
      'reforecasts', 'activeReforecastId',
      'owner', 'members',
      '_teamSnapshot', '_costSnapshot', '_originRef', '_changeLog',
      'schemaVersion', 'createdAt', 'updatedAt',
    ],
    // createProject has no conditional spreads, so the genuinely smaller real
    // write is saveProject's non-owner mask, SAVE_PROJECT_MERGE_SET: seven
    // fields since v0.42.0 (nine before it - `color` and `archived` left with
    // the document fields). An owner's save adds `_costSnapshot` when there is
    // a rate card to publish, so the non-owner mask is the minimum. `owner` and
    // `members` are added here because the create rule binds them.
    appMin: [
      'name', 'startDate', 'endDate',
      'reforecasts', 'activeReforecastId',
      '_teamSnapshot', 'updatedAt',
      'owner', 'members',
    ],
    // FALSE ON PURPOSE since 2.5.40, the first entry where it is: the three
    // fields the app stopped writing are KEPT on the allowlist. See `notes`.
    coincides: false,
    unionOnly: ['archived', 'color', 'order'],
    // invitations.ts removeCollaborator drops members.<uid>.
    clearable: ['members.<editor>'],
    ownerOrthogonal: false,
    source: 'MyScrumBudget/src/lib/storage/firestoreRepo.ts:createProject / saveProject',
    minSource: 'MyScrumBudget/src/lib/storage/firestoreRepo.ts:saveProject',
    // Re-read at a8ba417 - a8ba417443ec41aeafa620d462f51837cbcd9283, the squash
    // commit of MyScrumBudget v0.42.0 on its main - which is what this stamp
    // names. Until 2.5.40 it named 725a147 (v0.38.5), at which `_costSnapshot`
    // was allowlisted AHEAD of the app that writes it; the field reached
    // FirestoreProjectDoc at v0.39.0 and is present at this stamp.
    sourceVersion: 'MyScrumBudget v0.42.0',
    sourceCommit: 'a8ba417',
    notes:
      'KEPT ON PURPOSE since landing 2.5.40: color, archived and order stay on this ' +
      'allowlist although MyScrumBudget v0.42.0 writes none of them - they are per-user ' +
      'now, in the reader\'s own settings document. Documents written by earlier versions ' +
      'still STORE them, and a removed key is an affected key: dropping the three before ' +
      'those documents are cleaned would deny any full replace of such a document ' +
      '(importAll keeping an id) and leave the fields undeletable by clients. A pre-release ' +
      'tab, v0.41.0 or earlier, also still writes all three. WI-E4 is PLANNED: clean ' +
      'the stored documents first, then drop the three here ' +
      'and in the Scheduler mirror, changing the KEEP cases in ' +
      'myscrumbudget-provenance-fields.test.ts on purpose. Until then coincides is false ' +
      'here, so shape 4 runs for it. (It was the one such entry until landing 2.14.3, when ' +
      'spertcfd_settings joined it on purpose, and is again since 2.15.1, when CFD v0.21.0 ' +
      'began writing projectPrefs - see that entry.)',
  },
  {
    key: 'spertcfd_projects',
    path: 'spertcfd_projects/{projectId}',
    collection: 'spertcfd_projects',
    sub: null,
    ops: ['create', 'update'],
    lines: [1049, 1072],
    shape: 'project',
    allowlist: [
      'name', 'owner', 'members',
      'createdAt', 'updatedAt',
      'workflow', 'snapshots', 'settings',
      '_version', 'schemaVersion',
      '_originRef', '_changeLog',
    ],
    appMax: [
      'name', 'createdAt', 'updatedAt',
      'workflow', 'snapshots', 'settings',
      '_version', 'owner', 'members', 'schemaVersion',
      '_originRef', '_changeLog',
    ],
    // saveProject's mergeFields are exactly six keys; owner and members are
    // added because the create rule binds them.
    appMin: [
      'name', 'updatedAt', 'workflow', 'snapshots', 'settings', '_version',
      'owner', 'members',
    ],
    coincides: true,
    unionOnly: [],
    // firestore-driver.ts removeCollaborator drops members.<uid>.
    clearable: ['members.<editor>'],
    ownerOrthogonal: false,
    source: 'spert-cfd/src/lib/firestore-driver.ts:createProject / saveProject',
    minSource: 'spert-cfd/src/lib/firestore-driver.ts:saveProject',
    sourceVersion: 'spert-cfd v0.15.1',
    sourceCommit: 'a29dbd0',
  },
  {
    key: 'spertforecaster_projects',
    path: 'spertforecaster_projects/{projectId}',
    collection: 'spertforecaster_projects',
    sub: null,
    ops: ['create', 'update'],
    lines: [765, 780],
    shape: 'project',
    // Exactly `keyof FirestoreProjectDoc` (types.ts). Every full write routes
    // through projectToFirestoreDoc, which emits these sixteen and nothing else;
    // sanitizeForFirestore then drops the undefined ones.
    allowlist: [
      'name', 'unitOfMeasure', 'sprints',
      'sprintCadenceWeeks', 'projectStartDate', 'projectFinishDate',
      'firstSprintStartDate', 'productivityAdjustments', 'milestones',
      'createdAt', 'updatedAt', 'owner', 'members',
      '_originRef', '_changeLog', 'schemaVersion',
    ],
    appMax: [
      'name', 'unitOfMeasure', 'sprints',
      'sprintCadenceWeeks', 'projectStartDate', 'projectFinishDate',
      'firstSprintStartDate', 'productivityAdjustments', 'milestones',
      'createdAt', 'updatedAt', 'owner', 'members',
      '_originRef', '_changeLog', 'schemaVersion',
    ],
    // The always-present set. The four CLEARABLE_PROJECT_FIELDS are optional on
    // `Project` itself; _originRef and _changeLog are optional PARAMETERS of
    // projectToFirestoreDoc, so a caller that passes neither emits neither.
    // productivityAdjustments and milestones survive because the converter
    // defaults them to [] rather than leaving them undefined.
    appMin: [
      'name', 'unitOfMeasure', 'sprints',
      'productivityAdjustments', 'milestones',
      'createdAt', 'updatedAt', 'owner', 'members', 'schemaVersion',
    ],
    coincides: true,
    unionOnly: [],
    // saveProject writes deleteField() sentinels for the four clearable scalars
    // (firestore-driver.ts CLEARABLE_PROJECT_FIELDS); firestore-sharing.ts
    // removeProjectMember removes a member.
    clearable: [
      'sprintCadenceWeeks', 'projectStartDate', 'projectFinishDate',
      'firstSprintStartDate', 'members.<editor>',
    ],
    ownerOrthogonal: true,
    source:
      'spert-forecaster/src/shared/firebase/firestore-driver.ts:' +
      '_PROJECT_WRITE_KEYS_GUARD (+ owner/members, which that guard Omits by ' +
      'construction and firestore-sharing.ts writes)',
    // NOT `_PROJECT_WRITE_KEYS_GUARD`, which is a Record<..., true> key set
    // with no conditional fields and so cannot anchor a minimum. The
    // optionality lives in projectToFirestoreDoc's optional PARAMETERS
    // (_originRef, _changeLog) and in CLEARABLE_PROJECT_FIELDS being optional
    // on Project itself.
    // CORRECTED 2.5.31. This cell used to read `firestore-driver.ts:
    // projectToFirestoreDoc (optional parameters) + CLEARABLE_PROJECT_FIELDS`
    // and was wrong twice over. `projectToFirestoreDoc` is not in
    // firestore-driver.ts at all - it is exported from firestore-converters.ts
    // - and `CLEARABLE_PROJECT_FIELDS` does not establish appMin in the first
    // place: it is what puts the four cleared scalars BACK as deleteField()
    // sentinels, which is `clearable`'s business and is already recorded in
    // the comment beside it. The duplicate was deleted rather than relocated.
    // What actually makes the minimum is the converter's optional parameters
    // plus sanitizeForFirestore dropping undefined values, so both are named
    // with resolvable paths and `npm run check:pointers` verifies both at the
    // pin. Found by that script on its first run.
    minSource:
      'spert-forecaster/src/shared/firebase/firestore-converters.ts:' +
      'projectToFirestoreDoc (its optional parameters; undefined values dropped by ' +
      'spert-forecaster/src/shared/firebase/firestore-sanitize.ts:sanitizeForFirestore)',
    sourceVersion: 'spert-forecaster v0.40.2',
    sourceCommit: '4223e1d',
    notes:
      'Five write sites: firestore-driver.ts saveProject (masked merge, ' +
      'PROJECT_MERGE_FIELDS) and saveProjectImmediate (UNMASKED full document - the ' +
      'reason the allowlist must cover every key the type can carry, not just what ' +
      'a routine save touches); firestore-sharing.ts shareProject, ' +
      'removeProjectMember and updateMemberRole, all touching members.<uid> only. ' +
      'ownerOrthogonal because Forecaster alone keeps `owner` out of the members map.',
  },
  {
    key: 'spertahp_projects',
    path: 'spertahp_projects/{modelId}',
    collection: 'spertahp_projects',
    sub: null,
    ops: ['create', 'update'],
    lines: [1231, 1253],
    shape: 'project',
    // Exactly `keyof FirestoreModelDoc` (FirestoreAdapter.ts).
    allowlist: [
      'owner', 'members', 'title', 'goal', 'createdBy',
      'createdAt', 'updatedAt', 'status', 'completionTier',
      'synthesisStatus', 'disagreementConfig', 'publishedSynthesisId',
      'criteria', 'alternatives', 'structureVersion',
      'collaborators', 'responses', 'synthesis',
      'resultsVisibility', 'order',
      '_originRef', '_changeLog', 'schemaVersion',
    ],
    // Every one of the 23 is written by at least one of the thirteen sites, so
    // this equals `allowlist` and `unionOnly` is empty. `resultsVisibility` is
    // the one that looks absent and is not: it never appears in a write-payload
    // LITERAL because it arrives through updateModel's Object.entries spread
    // (FirestoreAdapter.ts), driven from ManagePanel.tsx updateVisibility via
    // useAHP.ts updateModel. `order` is written outright by createModel,
    // createModelFromBundle and reorderModels.
    appMax: [
      'owner', 'members', 'title', 'goal', 'createdBy',
      'createdAt', 'updatedAt', 'status', 'completionTier',
      'synthesisStatus', 'disagreementConfig', 'publishedSynthesisId',
      'criteria', 'alternatives', 'structureVersion',
      'collaborators', 'responses', 'synthesis',
      'resultsVisibility', 'order',
      '_originRef', '_changeLog', 'schemaVersion',
    ],
    // updateStructure (FirestoreAdapter.ts) is the smallest multi-field real
    // write; owner and members are added because the create rule binds them.
    appMin: [
      'criteria', 'alternatives', 'structureVersion',
      'updatedAt', 'schemaVersion', 'owner', 'members',
    ],
    coincides: true,
    unionOnly: [],
    // removeCollaborator (FirestoreAdapter.ts) clears members.<uid>.
    clearable: ['members.<editor>'],
    ownerOrthogonal: false,
    source: 'spert-ahp/src/storage/FirestoreAdapter.ts:FirestoreModelDoc',
    minSource: 'spert-ahp/src/storage/FirestoreAdapter.ts:updateStructure',
    sourceVersion: 'spert-ahp v0.18.23',
    sourceCommit: 'a3a6254',
    notes:
      'Thirteen write sites, THREE of them full-document: setDoc in createModel ' +
      'and createModelFromBundle, tx.set in replaceModelFromBundle. Partial: ' +
      'updateDoc in updateModel, updateStructure, createResponse, updateResponse, ' +
      'saveComparisons and saveSynthesis; batch.update in reorderModels; ' +
      'tx.update in addCollaborator, updateCollaborator and removeCollaborator. ' +
      'All four transaction and batch sites are invisible to a setDoc/updateDoc ' +
      'search. Create IS guarded: all three full writes build explicit ' +
      'FirestoreModelDoc literals, the only conditional being ' +
      'replaceModelFromBundle spreading `order` when the existing doc has one. ' +
      'The allowlist rests on keyof ModelDoc being a subset of ' +
      'keyof FirestoreModelDoc, which spert-ahp v0.18.24 (bf6fe97) now enforces ' +
      'at compile time via the _relationHolds subset assertion below ' +
      'FirestoreModelDoc - see the note above spertAhpProjectFields() in ' +
      'firestore.rules for the two residuals that guard does NOT close.',
  },
  {
    key: 'spertscheduler_settings',
    path: 'spertscheduler_settings/{userId}',
    collection: 'spertscheduler_settings',
    sub: null,
    ops: ['write'],
    lines: [692],
    shape: 'selfOwned',
    // `projectOrder` since 2.16.2 (ACCT26 stage 4, R-a), allowlisted ahead of
    // Scheduler v0.93.0; written since v0.93.0. See `notes`.
    allowlist: [
      'defaultTrialCount', 'defaultDistributionType', 'defaultConfidenceLevel',
      'defaultActivityTarget', 'defaultProjectTarget', 'dateFormat',
      'autoRunSimulation', 'theme', 'storeFullSimulationData',
      'defaultHeuristicEnabled', 'defaultHeuristicMinPercent',
      'defaultHeuristicMaxPercent', 'defaultDependencyMode', 'globalCalendar',
      'ganttViewMode', 'ganttShowToday', 'ganttShowCriticalPath',
      'ganttShowProjectName', 'ganttShowArrows', 'defaultHolidayCountry',
      'workDays', 'defaultParkinsonsLawEnabled', 'targetFinishGreenPct',
      'targetFinishAmberPct', 'suppressLocalStorageWarning', 'projectOrder',
    ],
    // Re-read at the stamp below (2.16.3, ACCT26 stage 4, R-b). v0.93.0 writes
    // this document only in firestore-settings.ts, five ways, each
    // `setDoc(..., { merge: true })`: mergeSettings (the account keys a person
    // changed, from the preferences store's updatePreferences - an import's
    // preferences included; the driver's deprecated savePreferences wrapper
    // also merges, but has no non-test caller), resetSettings (Reset),
    // appendProjectOrder (arrayUnion),
    // removeFromProjectOrder (arrayRemove) and writeProjectOrder (a drag's
    // whole array). Neither settings writer sends a per-device key (`theme`,
    // `suppressLocalStorageWarning`, `storeFullSimulationData`: PER_DEVICE_KEYS,
    // ruling 49, E7), so this is the 22 account keys of UserPreferencesSchema
    // plus `projectOrder`: 23. The whole-document write is retired. Until 2.16.3
    // this held v0.92.3's 25 keys and no `projectOrder`.
    appMax: [
      'defaultTrialCount', 'defaultDistributionType', 'defaultConfidenceLevel',
      'defaultActivityTarget', 'defaultProjectTarget', 'dateFormat',
      'autoRunSimulation',
      'defaultHeuristicEnabled', 'defaultHeuristicMinPercent',
      'defaultHeuristicMaxPercent', 'defaultDependencyMode',
      'defaultParkinsonsLawEnabled', 'globalCalendar', 'ganttViewMode',
      'ganttShowToday', 'ganttShowCriticalPath', 'ganttShowProjectName',
      'ganttShowArrows', 'defaultHolidayCountry', 'workDays',
      'targetFinishGreenPct', 'targetFinishAmberPct',
      'projectOrder',
    ],
    // ONE key. Every v0.93.0 write is a merge, so any of the five can CREATE
    // the document, and the smallest carries one key: an order write, or a
    // one-setting merge. Anchored, as CFD's entry is, at the create path's
    // arrayUnion append (see `minSource`). Until 2.16.3 this was the seven keys
    // not marked `.optional()` on UserPreferencesSchema, the floor of v0.92.x's
    // whole-document write, which v0.93.0 no longer makes.
    appMin: ['projectOrder'],
    // FALSE ON PURPOSE, for a new reason since 2.16.3 (R-b). From 2.16.2 it was
    // `projectOrder`, allowlisted before v0.93.0 wrote it. Now it is the three
    // per-device keys: v0.93.0 never writes them here, but v0.92.x's
    // whole-document write carries all three and stored documents still hold
    // them. They stay allowlisted: under `keys()`, dropping one refuses every
    // v0.92.x save and every v0.93.0 merge onto a document that still holds it.
    coincides: false,
    unionOnly: ['theme', 'storeFullSimulationData', 'suppressLocalStorageWarning'],
    // resetSettings (firestore-settings.ts) clears RESET_DELETED_KEYS with
    // `deleteField()`, in the same merge as the defaults. mergeSettings would
    // clear a key whose changed value is `undefined`, but no v0.93.0 caller
    // sends one: every updatePreferences call passes a value, and an import's
    // preferences come from JSON through validatePreferences. Shape 5 runs on
    // this `write` site since 2.16.3. Empty until then.
    clearable: [
      'globalCalendar', 'defaultHolidayCountry',
      'targetFinishGreenPct', 'targetFinishAmberPct',
    ],
    ownerOrthogonal: false,
    source:
      'spert-scheduler/src/infrastructure/firebase/firestore-settings.ts:mergeSettings / ' +
      'spert-scheduler/src/infrastructure/firebase/firestore-settings.ts:resetSettings / ' +
      'spert-scheduler/src/infrastructure/firebase/firestore-settings.ts:appendProjectOrder / ' +
      'spert-scheduler/src/infrastructure/firebase/firestore-settings.ts:removeFromProjectOrder / ' +
      'spert-scheduler/src/infrastructure/firebase/firestore-settings.ts:writeProjectOrder ' +
      '(keys: spert-scheduler/src/domain/schemas/preferences.schema.ts:UserPreferencesSchema less ' +
      'spert-scheduler/src/infrastructure/persistence/preferences-repository.ts:PER_DEVICE_KEYS)',
    // Until 2.16.3 this named UserPreferencesSchema (the keys not marked
    // .optional()), v0.92.x's whole-document floor.
    minSource:
      'spert-scheduler/src/infrastructure/firebase/firestore-settings.ts:appendProjectOrder ' +
      '(the arrayUnion append, one key, from the create path)',
    // Re-read at 201734c - 201734c0d26e980fe91551a0f8a1ff828b3dc7d6, the squash
    // commit of spert-scheduler v0.93.0 on its main (PR #498). Until 2.16.3 this
    // named ee43bec (v0.64.4), though 2.16.2's comments described v0.92.3.
    sourceVersion: 'spert-scheduler v0.93.0',
    sourceCommit: '201734c',
    notes:
      'ALSO pinned app-side, and the two checks are COMPLEMENTARY - do not delete ' +
      'either as redundant. spert-scheduler/src/infrastructure/persistence/' +
      'preferences-firestore-sync.test.ts reads firestore.rules from disk and asserts ' +
      'every UserPreferencesSchema key appears in this allowlist: that proves ' +
      'SCHEMA-to-ALLOWLIST agreement, statically. The cases here prove the RULE ' +
      'BEHAVES - that a document carrying those keys is actually accepted by the ' +
      'emulator, which a text scan of the rules file cannot show. ' +
      'projectOrder, a string[] of the person\'s account project ids, was allowlisted ' +
      'ahead of the app in landing 2.16.2 (ACCT26 stage 4, R-a); 2.16.3 (R-b) re-read this ' +
      'entry at Scheduler v0.93.0, the first release that writes it, with arrayUnion, ' +
      'arrayRemove and a drag\'s whole array, each a merge. v0.93.0 keeps theme, ' +
      'suppressLocalStorageWarning and storeFullSimulationData per device and never writes ' +
      'them here, so coincides stays false and shape 4 runs (the 23 keys v0.93.0 writes); ' +
      'the three stay allowlisted for v0.92.x\'s whole-document write and the documents that ' +
      'hold them. The rule checks keys only. ROLLBACK: on a document holding projectOrder the ' +
      'old rule refuses every merge v0.93.0 makes here; it accepts deleting the field, so a ' +
      'rule rollback works only after every person\'s projectOrder is deleted, which forgets ' +
      'their order. Rolling Scheduler back to v0.92.x first strands no one: its settings save, ' +
      'a whole-document set, is accepted under either rule and erases that person\'s ' +
      'projectOrder. v0.92.x also merges here in migrateLocalToCloud\'s settings step; on a ' +
      'document still holding projectOrder the old rule refuses that merge, so the migration ' +
      'does not carry local settings up until the next save erases the order (corrected in ' +
      'R-b\'s review, B-01). Held by spertscheduler-settings-project-order.test.ts, whose cases ' +
      'do not read this register; the re-read values are pinned there too (B-02).',
  },
  {
    key: 'spertcfd_settings',
    path: 'spertcfd_settings/{userId}',
    collection: 'spertcfd_settings',
    sub: null,
    ops: ['write'],
    lines: [1143],
    shape: 'selfOwned',
    // `projectPrefs` since 2.14.3 (DASH26 R2a), allowlisted AHEAD of the CFD
    // release that writes it; written since spert-cfd v0.21.0. See `notes`.
    allowlist: ['projectOrder', 'projectPrefs'],
    // Re-read at the stamp below (2.15.1, DASH26 R2c): CFD writes this document
    // five ways, and each write carries ONE top-level key. Four carry
    // `projectOrder` alone, each `setDoc(..., { projectOrder }, { merge: true })`
    // - createProject's arrayUnion append, placedProjectWrite's whole order (a
    // positioned create, from createProject), deleteProject's arrayRemove and
    // moveProject's whole order (writeWholeOrder; moveProject replaced
    // reorderProjects in v0.20.2). The fifth carries `projectPrefs` alone:
    // writeProjectPrefs, `setDoc` with `mergeFields` of one
    // `FieldPath('projectPrefs', id, field)` per change and `deleteField()` to
    // clear, called by the driver's debounced setProjectPref and by the
    // upload's writeUploadedPref. Until 2.15.1 this said "four ways ...
    // Nothing writes `projectPrefs` yet", true at v0.20.1.
    appMax: ['projectOrder', 'projectPrefs'],
    // ONE key, not both: `appMin` is the minimal realistic write, anchored at
    // one write path (see `minSource`), and no CFD write carries both keys -
    // every one of the five above carries exactly one. Anchored where it was,
    // at the create's append. Making it both would describe a write CFD never
    // makes.
    appMin: ['projectOrder'],
    // TRUE AGAIN since 2.15.1 (DASH26 R2c): CFD v0.21.0 writes `projectPrefs`.
    // From 2.14.3 to 2.15.0 this was false on purpose, `projectPrefs` being
    // allowlisted before CFD wrote it.
    coincides: true,
    unionOnly: [],
    // CFD does clear with `deleteField()` here since v0.21.0, but NESTED, one
    // `projectPrefs.<projectId>.<field>` at a time, which this cell's two forms
    // (a top-level name, or the `members.<editor>` token) cannot express. The
    // nested removal is held by spertcfd-settings-project-prefs.test.ts ("R2's
    // nested deleteField()") instead. No top-level removal path exists.
    // (CORRECTED 2.16.3, ACCT26 R-b: this also said shape 5 ran only for
    // `update` ops; since 2.16.3 it runs on `write` sites too, so a top-level
    // path recorded here would now get its case.)
    clearable: [],
    ownerOrthogonal: false,
    source:
      'spert-cfd/src/lib/firestore-driver.ts:createProject (its arrayUnion append, and placedProjectWrite) / ' +
      'spert-cfd/src/lib/firestore-driver.ts:deleteProject / ' +
      'spert-cfd/src/lib/firestore-driver.ts:moveProject (writeWholeOrder) / ' +
      'spert-cfd/src/lib/firestore-prefs.ts:writeProjectPrefs (from the driver\'s setProjectPref, and ' +
      'spert-cfd/src/lib/firestore-prefs.ts:writeUploadedPref for the upload)',
    // Every write path sends one key, so the narrowest is any of them; anchored
    // at the routine one, the create's append, re-read at the stamp below.
    // Until 2.14.3 this read "no derivation - single-field allowlist", true
    // while the allowlist had one field and no longer.
    minSource: 'spert-cfd/src/lib/firestore-driver.ts:createProject (its arrayUnion append, one key)',
    // Re-read at f206425 - f2064258d1f3ffbf3e478d4d042dc6fd4f33468a, the squash
    // commit of spert-cfd v0.21.0 on its main (PR #115) - which is what this
    // stamp names. 2.14.3 to 2.15.0 named 522ad9c (v0.20.1), before CFD wrote
    // `projectPrefs`; until 2.14.3 it named a29dbd0 (v0.15.1), before the
    // arrayUnion and arrayRemove writes existed (they arrived in v0.15.9).
    sourceVersion: 'spert-cfd v0.21.0',
    sourceCommit: 'f206425',
    notes:
      'projectPrefs, a person\'s own tile colour and archive per project ({ [projectId]: ' +
      '{ color?, archived? } }, the key SPERT Forecaster, Story Map, GanttApp and ' +
      'MyScrumBudget use), was allowlisted AHEAD OF THE APP in landing 2.14.3 (DASH26 R2a), ' +
      'coincides false and shape 4 running until 2.15.1 (DASH26 R2c), which re-read appMax ' +
      'at spert-cfd v0.21.0, the first CFD release that writes it, and flipped this entry ' +
      'back to coincides: true. The rule checks keys only. It is NOT a dead key and is NOT ' +
      'free to remove: on a document holding it, even as an empty map, the old rule refuses ' +
      'every projectOrder write CFD makes (all four are merges; measured). The old rule ' +
      'does accept deleting the whole projectPrefs field, after which those writes work ' +
      'again, so a rollback works only after every person\'s projectPrefs, an empty one ' +
      'included, is deleted, which erases everyone\'s colours and archive. Held by ' +
      'spertcfd-settings-project-prefs.test.ts, whose cases do not read this register.',
  },
  {
    key: 'users_tos',
    path: 'users/{uid}',
    collection: 'users',
    sub: null,
    ops: ['write'],
    lines: [1378],
    shape: 'selfOwned',
    allowlist: ['acceptedAt', 'tosVersion', 'privacyPolicyVersion', 'appId', 'authProvider'],
    appMax: ['acceptedAt', 'tosVersion', 'privacyPolicyVersion', 'authProvider', 'appId'],
    // Re-acceptance of an updated ToS omits `appId` on purpose, to preserve
    // the app that recorded the FIRST acceptance.
    appMin: ['acceptedAt', 'tosVersion', 'privacyPolicyVersion', 'authProvider'],
    coincides: true,
    unionOnly: [],
    clearable: [],
    ownerOrthogonal: false,
    source: 'spert-story-map/src/lib/tosHelpers.ts:writeTosAcceptance',
    // A POLICY, not a reading: writeTosAcceptance emits `appId` only when the
    // document does not yet exist, so a re-acceptance deliberately omits it to
    // preserve the app that recorded the FIRST acceptance. The minimum is that
    // branch, not a conditional-field analysis.
    minSource:
      'policy - re-acceptance omits `appId` on purpose ' +
      '(spert-story-map/src/lib/tosHelpers.ts:writeTosAcceptance, the exists branch)',
    sourceVersion: 'spert-story-map v0.52.3',
    sourceCommit: '8f0cfb2',
    notes:
      'WIDEST BLAST RADIUS IN THE RULESET. This is the ToS acceptance record shared ' +
      'by all seven Firebase-using apps, and ToS acceptance gates first run. Every ' +
      'other site fails one app; a tightening here fails every app at once. Same ' +
      'v0.22.2 provenance as the two settings sites. The writer named above is Story ' +
      "Map's, read as representative - all seven apps write the same shape.",
  },
  {
    key: 'anonymous_sessions_create',
    path: 'anonymous_sessions/{sessionId}',
    collection: 'anonymous_sessions',
    sub: null,
    ops: ['create'],
    lines: [1426],
    shape: 'anonymous',
    allowlist: [
      'createdAt', 'lastActiveAt', 'expiresAt', 'browserConnectedAt',
      'openProductId', 'consentWrite', 'consentRead', 'lastSeq',
      'appVersion', 'appId',
    ],
    appMax: [
      'createdAt', 'lastActiveAt', 'expiresAt', 'browserConnectedAt',
      'openProductId', 'consentWrite', 'consentRead', 'lastSeq',
      'appVersion', 'appId',
    ],
    // The create rule pairs hasOnly() with a hasAll() over the same list minus
    // `appId`, so the minimal legal document is exactly the nine required
    // fields. That rollout-window case - an older browser build that omits
    // appId - is the one this site can most plausibly regress on.
    appMin: [
      'createdAt', 'lastActiveAt', 'expiresAt', 'browserConnectedAt',
      'openProductId', 'consentWrite', 'consentRead', 'lastSeq', 'appVersion',
    ],
    coincides: true,
    unionOnly: [],
    clearable: [],
    ownerOrthogonal: false,
    source: 'spert-story-map/src/hooks/useAiConnectivity.ts:startSession (setDoc on session create)',
    // NO APP SYMBOL EXISTS for this minimum. It is read off the RULE: the
    // create rule pairs hasOnly() with a hasAll() over the same list minus
    // `appId`, so the smallest legal document is those nine required fields.
    // The app itself has only one create payload, which sends all ten.
    minSource: "the create rule's own hasAll() bound, minus `appId` (firestore.rules)",
    sourceVersion: 'spert-story-map v0.52.3',
    sourceCommit: '8f0cfb2',
    notes:
      'BROWSER-WRITTEN, not Admin-SDK-only. Verified at the call site, which carries a ' +
      'comment noting aiLastSeenAt is omitted BECAUSE hasOnly() would reject it. ' +
      'Unauthenticated by design: the sessionId is the capability token, so there is ' +
      'no membership concept and no non-member case to assert. The rule also pins ' +
      'lastSeq == 0 and requires consentWrite/consentRead to be bools.',
  },
  {
    key: 'anonymous_sessions_update',
    path: 'anonymous_sessions/{sessionId}',
    collection: 'anonymous_sessions',
    sub: null,
    ops: ['update'],
    lines: [1450],
    shape: 'anonymous',
    allowlist: [
      'browserConnectedAt', 'lastActiveAt', 'expiresAt',
      'openProductId', 'consentRead',
    ],
    // Union across the four client update call sites (337 heartbeat, 360
    // visibilitychange, 371 product-change, 515 changePermissions). No SINGLE
    // call site emits all five - the heartbeat emits four and
    // changePermissions emits two - but the allowlist must accept the union.
    appMax: [
      'browserConnectedAt', 'lastActiveAt', 'expiresAt',
      'openProductId', 'consentRead',
    ],
    // The openProductId product-change effect, the smallest real update.
    appMin: ['openProductId', 'lastActiveAt'],
    coincides: true,
    unionOnly: [],
    clearable: [],
    ownerOrthogonal: false,
    source:
      'spert-story-map/src/hooks/useAiConnectivity.ts:startHeartbeat, the ' +
      'visibilitychange and openProductId effects, and changePermissions ' +
      '(the four updateDoc call sites)',
    // The smallest of those four call sites: the openProductId product-change
    // effect, which emits two keys. Unlike every other entry this minimum IS
    // all-paths already - it is a minimum across the same four paths `source`
    // names - and it still asserts something, because two of the five keys is
    // not one.
    minSource:
      'spert-story-map/src/hooks/useAiConnectivity.ts:' +
      'the openProductId product-change effect (smallest of the four)',
    sourceVersion: 'spert-story-map v0.52.3',
    sourceCommit: '8f0cfb2',
    notes:
      'Browser-written. aiLastSeenAt and lastSeq are deliberately absent from the ' +
      'allowlist - they are MCP-server-owned, and the rule is what stops a ' +
      'sessionId-holder advancing the op sequence.',
  },
];
