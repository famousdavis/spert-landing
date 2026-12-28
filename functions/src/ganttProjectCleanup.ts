// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

/**
 * Deleting a GanttApp project also deletes its releases and saved snapshots.
 *
 * GanttApp keeps both in subcollections of the project's document, and
 * Firestore does not delete those with the document. Two functions do:
 *
 *   onGanttProjectDeleted      when a project's document is deleted
 *   sweepDeletedGanttProjects  daily, for whatever the first one missed
 *
 * Both hold to the same rules:
 *   - only `releases` and `snapshots`, and only under an id with no project
 *     document, which is looked for again in the transaction that deletes;
 *   - nothing written since the project was deleted (the first function), and
 *     nothing under an id written to in the last 24 hours (the sweep);
 *   - logs and errors carry counts and an error code, never an id or a path.
 *
 * Anything that writes a project with its releases and snapshots must write
 * the project first, as GanttApp and the admin tool's restore do.
 */

import {getFirestore} from "firebase-admin/firestore";
import type {
  DocumentReference,
  Firestore,
  QueryDocumentSnapshot,
} from "firebase-admin/firestore";
import * as logger from "firebase-functions/logger";
import {onDocumentDeleted} from "firebase-functions/v2/firestore";
import {onSchedule} from "firebase-functions/v2/scheduler";

const PROJECTS = "ganttapp_projects";
const CONTENTS = ["releases", "snapshots"];

/** The sweep leaves an id alone until this long after its last write. */
const SWEEP_MIN_AGE_MS = 24 * 60 * 60 * 1000;

/**
 * More ids than this in one sweep means something other than deleted projects
 * (a half-finished import, say), so the sweep deletes nothing and logs an
 * error.
 */
export const MAX_PROJECTS_PER_SWEEP = 20;

const DELETES_PER_TRANSACTION = 200;
const PROJECTS_PER_READ = 100;

/** Asks for one field no project has, so that no content is read. */
const NO_CONTENT = {fieldMask: ["_none"]};

/**
 * Cut a list into runs of at most `size`.
 *
 * @param {T[]} list The list.
 * @param {number} size The longest run.
 * @return {T[][]} The runs, in order.
 */
function chunks<T>(list: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

/**
 * What kind of failure an error is, and nothing else it holds.
 *
 * @param {unknown} error What was caught.
 * @return {string} Its code, or "unknown".
 */
function codeOf(error: unknown): string {
  const code = (error as {code?: unknown} | null)?.code;
  return typeof code === "number" ? String(code) : "unknown";
}

/**
 * Do some work, and fail with an error that carries only the code. Firestore's
 * own errors carry the document's path, and a thrown error reaches the logs
 * whole, its cause included, so the original is neither thrown nor attached.
 *
 * @param {string} name The function to name in the error.
 * @param {Function} work The work.
 * @return {Promise<T>} What the work returns.
 */
async function failingWithCodeOnly<T>(
  name: string,
  work: () => Promise<T>,
): Promise<T> {
  let code: string;
  try {
    return await work();
  } catch (error) {
    code = codeOf(error);
  }
  throw new Error(`${name} failed (code ${code})`);
}

/**
 * The releases and snapshots under a project's id: where they are and when
 * they were written, without their content.
 *
 * @param {DocumentReference} project The project's document.
 * @return {Promise<QueryDocumentSnapshot[]>} The documents.
 */
async function contentsOf(
  project: DocumentReference,
): Promise<QueryDocumentSnapshot[]> {
  const found = await Promise.all(
    CONTENTS.map((name) => project.collection(name).select().get()),
  );
  return found.flatMap((snap) => snap.docs);
}

/**
 * Delete documents from under a project that has no document. Each transaction
 * looks for the project first, and once it exists nothing more is deleted.
 *
 * @param {Firestore} db Admin Firestore instance.
 * @param {DocumentReference} project The project's document.
 * @param {QueryDocumentSnapshot[]} docs What to delete.
 * @return {Promise<number>} How many were deleted.
 */
async function deleteContents(
  db: Firestore,
  project: DocumentReference,
  docs: QueryDocumentSnapshot[],
): Promise<number> {
  let deleted = 0;
  for (const group of chunks(docs, DELETES_PER_TRANSACTION)) {
    const gone = await db.runTransaction(async (tx) => {
      const [found] = await tx.getAll(project, NO_CONTENT);
      if (found.exists) return false;
      for (const doc of group) tx.delete(doc.ref);
      return true;
    });
    if (!gone) break;
    deleted += group.length;
  }
  return deleted;
}

export const onGanttProjectDeleted = onDocumentDeleted(
  {
    document: `${PROJECTS}/{projectId}`,
    // The database the handler deletes in. A delete in any other database, a
    // restored copy for one, must not reach it.
    database: "(default)",
    region: "us-central1",
    timeoutSeconds: 300,
    retry: true,
  },
  // A failure is thrown, so that the event is retried.
  (event) => failingWithCodeOnly("onGanttProjectDeleted", async () => {
    const db = getFirestore();
    const project = db.collection(PROJECTS).doc(event.params.projectId);
    // Unreadable, it is NaN, and nothing passes the comparison below.
    const deletedAt = Date.parse(event.time);
    const all = await contentsOf(project);
    const docs = all.filter((d) => d.updateTime.toMillis() <= deletedAt);
    const deleted = await deleteContents(db, project, docs);
    const result =
      `deleted ${deleted} documents, kept ${all.length - deleted}`;
    if (Number.isNaN(deletedAt)) {
      logger.error(
        `onGanttProjectDeleted: the event has no readable time; ${result}`);
    } else {
      logger.info(`onGanttProjectDeleted: ${result}`);
    }
  }),
);

/**
 * Every id in the projects collection that has no project document. Firestore
 * lists an id with no document only while something is stored under it.
 *
 * @param {Firestore} db Admin Firestore instance.
 * @return {Promise<DocumentReference[]>} The ids' document references.
 */
async function idsWithoutProject(db: Firestore): Promise<DocumentReference[]> {
  const listed = await db.collection(PROJECTS).listDocuments();
  const missing: DocumentReference[] = [];
  for (const group of chunks(listed, PROJECTS_PER_READ)) {
    const snaps = await db.getAll(...group, NO_CONTENT);
    missing.push(...snaps.filter((s) => !s.exists).map((s) => s.ref));
  }
  return missing;
}

/**
 * Sweep one id that has no project.
 *
 * @param {Firestore} db Admin Firestore instance.
 * @param {DocumentReference} project The project's document.
 * @param {number} now The time, in milliseconds.
 * @return {Promise<number | "recent" | "unexpected">} How many documents were
 *   deleted, or why the id was left alone.
 */
async function sweepOne(
  db: Firestore,
  project: DocumentReference,
  now: number,
): Promise<number | "recent" | "unexpected"> {
  const collections = await project.listCollections();
  if (collections.some((c) => !CONTENTS.includes(c.id))) return "unexpected";
  const docs = await contentsOf(project);
  const cutoff = now - SWEEP_MIN_AGE_MS;
  if (docs.some((d) => d.updateTime.toMillis() > cutoff)) return "recent";
  return deleteContents(db, project, docs);
}

/**
 * The daily sweep, at a given time.
 *
 * @param {Firestore} db Admin Firestore instance.
 * @param {number} now The time, in milliseconds.
 */
export async function sweepDeletedProjects(
  db: Firestore,
  now: number,
): Promise<void> {
  const missing = await failingWithCodeOnly(
    "sweepDeletedGanttProjects", () => idsWithoutProject(db));
  if (missing.length > MAX_PROJECTS_PER_SWEEP) {
    logger.error(
      `sweepDeletedGanttProjects: found ${missing.length} ids with no ` +
      `project, more than ${MAX_PROJECTS_PER_SWEEP}, so deleted nothing`,
    );
    return;
  }

  let deleted = 0;
  let recent = 0;
  let unexpected = 0;
  const failures: string[] = [];
  for (const project of missing) {
    try {
      const result = await sweepOne(db, project, now);
      if (result === "recent") recent += 1;
      else if (result === "unexpected") unexpected += 1;
      else deleted += result;
    } catch (error) {
      failures.push(codeOf(error));
    }
  }
  logger.info(
    `sweepDeletedGanttProjects: deleted ${deleted} documents, found ` +
    `${missing.length} ids with no project, left ${recent} for a later run`,
  );
  if (unexpected > 0) {
    logger.error(
      `sweepDeletedGanttProjects: left ${unexpected} ids that hold a ` +
      "collection it does not know",
    );
  }
  if (failures.length > 0) {
    throw new Error(
      `sweepDeletedGanttProjects failed for ${failures.length} ids ` +
      `(codes ${failures.join(", ")})`,
    );
  }
}

export const sweepDeletedGanttProjects = onSchedule(
  {
    schedule: "0 4 * * *",
    timeZone: "Etc/UTC",
    region: "us-central1",
    timeoutSeconds: 300,
  },
  () => sweepDeletedProjects(getFirestore(), Date.now()),
);
