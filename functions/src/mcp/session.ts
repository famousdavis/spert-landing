// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

import {FieldValue} from "firebase-admin/firestore";
import type {DocumentData, Firestore} from "firebase-admin/firestore";

const SESSION_COLLECTION = "anonymous_sessions";

/**
 * AI-4: the hard limit on a Connect AI session's life, counted from its
 * `createdAt`. Every AI request moves `expiresAt` seven days on (see
 * touchSession), so without this a session an AI keeps using never ends.
 *
 * firestore.rules carries the same number (it refuses a browser update to
 * an older session), and src/guards/ai-session-lifetime.test.ts holds the
 * two equal. The hourly expireAiSessions sweep imports this constant and
 * deletes an older session.
 */
export const SESSION_MAX_AGE_DAYS = 30;

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * The moment a session reaches its hard limit, or null when its `createdAt`
 * is missing or not a Timestamp (callers treat that as already over it).
 *
 * @param {DocumentData} data Session document data.
 * @return {Date | null} createdAt + SESSION_MAX_AGE_DAYS, or null.
 */
export function sessionHardLimit(data: DocumentData): Date | null {
  const created = data.createdAt?.toDate?.();
  if (!(created instanceof Date) || isNaN(created.getTime())) return null;
  return new Date(created.getTime() + SESSION_MAX_AGE_DAYS * DAY_MS);
}

/**
 * Whether a session may still be used: not past its `expiresAt` (a missing
 * one counts as live, as before) and not past its hard limit (a missing or
 * malformed `createdAt` counts as past it: fail closed).
 *
 * @param {DocumentData} data Session document data.
 * @param {Date} now The time to judge by.
 * @return {boolean} True if the session is live.
 */
export function isSessionLive(data: DocumentData, now: Date): boolean {
  const exp = data.expiresAt?.toDate?.();
  if (exp && exp < now) return false;
  const limit = sessionHardLimit(data);
  return !!limit && now < limit;
}

/**
 * Compute a fresh 7-day expiry timestamp from now.
 *
 * @return {Date} A Date 7 days in the future.
 */
function newExpiry(): Date {
  const d = new Date();
  d.setDate(d.getDate() + 7);
  return d;
}

/**
 * Load a session document, treating logically-expired sessions as absent
 * (TTL deletion can lag up to 72h behind expiresAt, and the hard-limit sweep
 * runs hourly).
 *
 * @param {Firestore} db Admin Firestore instance.
 * @param {string} sessionId Session document id.
 * @return {Promise<DocumentData | null>} Session data, or null if missing,
 *   past its expiresAt, or past its hard limit (see isSessionLive).
 */
export async function getSession(
  db: Firestore,
  sessionId: string,
): Promise<DocumentData | null> {
  const snap = await db.collection(SESSION_COLLECTION).doc(sessionId).get();
  if (!snap.exists) return null;
  const data = snap.data();
  if (!data) return null;
  if (!isSessionLive(data, new Date())) return null;
  return data;
}

/**
 * Refresh a session's activity timestamps and extend its expiry. Records
 * AI presence via aiLastSeenAt (the field the browser reads to show the
 * "AI connected" indicator).
 *
 * @param {Firestore} db Admin Firestore instance.
 * @param {string} sessionId Session document id.
 * @return {Promise<void>} Resolves when the update commits.
 */
export async function touchSession(
  db: Firestore,
  sessionId: string,
): Promise<void> {
  await db.collection(SESSION_COLLECTION).doc(sessionId).update({
    lastActiveAt: FieldValue.serverTimestamp(),
    aiLastSeenAt: FieldValue.serverTimestamp(),
    expiresAt: newExpiry(),
  });
}

/**
 * Whether the browser sent a heartbeat within the last 90 seconds.
 *
 * @param {DocumentData} session Session document data.
 * @return {boolean} True if a recent browserConnectedAt exists.
 */
export function isBrowserConnected(session: DocumentData): boolean {
  const t = session.browserConnectedAt?.toDate?.();
  return !!t && Date.now() - t.getTime() < 90_000;
}

/**
 * Throw unless the session granted write consent.
 *
 * The Firestore create rule no longer pins consentWrite to true — read-only
 * apps create sessions with consentWrite: false — so this is the enforcement
 * point for every AI-originated write in the suite.
 *
 * @param {DocumentData | undefined} data Session document data.
 * @return {void}
 */
export function assertWriteAllowed(data: DocumentData | undefined): void {
  if (data?.consentWrite !== true) throw new Error("write_not_permitted");
}

/**
 * Append AI ops to a session's op-log inside a transaction, assigning a
 * gap-free monotonic seq to each. The browser's onSnapshot listener
 * replays ops in seq order; the transaction also refreshes the session's
 * activity timestamps and expiry.
 *
 * @param {Firestore} db Admin Firestore instance.
 * @param {string} sessionId Target session.
 * @param {Array<{op: string, payload: object}>} ops Ops to append.
 * @return {Promise<{firstSeq: number, lastSeq: number}>} The inclusive seq
 *   range assigned to the batch. An empty batch resolves to {firstSeq: 0,
 *   lastSeq: 0} (unreachable from any tool — they guard on op count first).
 */
export async function writeOpBatch(
  db: Firestore,
  sessionId: string,
  ops: Array<{op: string; payload: object}>,
): Promise<{firstSeq: number; lastSeq: number}> {
  if (!ops.length) return {firstSeq: 0, lastSeq: 0};
  if (ops.length > 400) {
    throw new Error(`Op batch too large: ${ops.length} (max 400)`);
  }
  const sessionRef = db.collection(SESSION_COLLECTION).doc(sessionId);
  const exp = newExpiry();
  return await db.runTransaction(async (tx) => {
    const sessionDoc = await tx.get(sessionRef);
    if (!sessionDoc.exists) throw new Error("session_not_found");
    const data = sessionDoc.data();
    // The tools call getSession first, but this re-read is the one the write
    // commits against: a session that passed its limit in between ends here.
    if (!data || !isSessionLive(data, new Date())) {
      throw new Error("session_not_found");
    }
    assertWriteAllowed(data);
    const currentSeq: number = (data?.lastSeq as number) ?? 0;
    tx.update(sessionRef, {
      lastSeq: currentSeq + ops.length,
      lastActiveAt: FieldValue.serverTimestamp(),
      aiLastSeenAt: FieldValue.serverTimestamp(),
      expiresAt: exp,
    });
    let seq = currentSeq;
    for (const {op, payload} of ops) {
      seq++;
      tx.set(sessionRef.collection("ops").doc(), {
        seq,
        op,
        payload,
        createdAt: FieldValue.serverTimestamp(),
        expiresAt: exp,
        source: "ai",
      });
    }
    return {firstSeq: currentSeq + 1, lastSeq: currentSeq + ops.length};
  });
}
