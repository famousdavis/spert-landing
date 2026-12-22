// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

import {createHash} from "crypto";
import {FieldValue, Timestamp} from "firebase-admin/firestore";
import type {
  DocumentData,
  DocumentReference,
  Firestore,
} from "firebase-admin/firestore";
import * as logger from "firebase-functions/logger";
import {SessionError} from "./errors";
import type {SessionLookup} from "./liveSession";

export const SESSION_COLLECTION = "anonymous_sessions";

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
 * The form in which a session token is stored and looked up.
 *
 * @param {string} token The token an assistant holds.
 * @return {string} Its SHA-256, in hex.
 */
export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/**
 * Find the session a token belongs to. The token is made when a pairing code
 * is resolved (claim.ts) and is separate from the session's document id, which
 * stays between the browser and this server and finds nothing here.
 *
 * A session past its `expiresAt` or its hard limit counts as absent (TTL
 * deletion can lag up to 72h behind expiresAt, and the hard-limit sweep runs
 * hourly). Expiry is not final: a browser heartbeat that moves `expiresAt` on
 * makes the session, and its token, usable again until the document is gone.
 *
 * Nothing is cached, so a replaced token is refused at its next call.
 *
 * @param {Firestore} db Admin Firestore instance.
 * @param {string} token The value a tool call carried as its sessionId.
 * @return {Promise<SessionLookup>} The live session, or why there is none.
 */
export async function resolveSession(
  db: Firestore,
  token: string,
): Promise<SessionLookup> {
  const hash = hashToken(token);
  const sessions = db.collection(SESSION_COLLECTION);
  const now = new Date();
  const current = await sessions.where("tokenHash", "==", hash).limit(2).get();
  if (current.docs.length > 1) {
    logger.error("mcpSpertSuite: one token matched two sessions; refused");
    return {kind: "none"};
  }
  if (current.docs.length === 1) {
    const {ref} = current.docs[0];
    const data = current.docs[0].data();
    return isSessionLive(data, now) ?
      {kind: "live", session: {ref, data}} : {kind: "none"};
  }
  const previous =
    await sessions.where("prevTokenHash", "==", hash).limit(1).get();
  return previous.docs.some((d) => isSessionLive(d.data(), now)) ?
    {kind: "replaced"} : {kind: "none"};
}

/**
 * Refresh a session's activity timestamps and extend its expiry. Records
 * AI presence via aiLastSeenAt (the field the browser reads to show the
 * "AI connected" indicator).
 *
 * @param {DocumentReference} ref The session document.
 * @return {Promise<void>} Resolves when the update commits.
 */
export async function touchSession(ref: DocumentReference): Promise<void> {
  await ref.update({
    lastActiveAt: FieldValue.serverTimestamp(),
    aiLastSeenAt: FieldValue.serverTimestamp(),
    expiresAt: newExpiry(),
  });
}

/**
 * Whether the browser sent a heartbeat within the last 90 seconds. Never
 * throws: the write tools call it after their op is stored, so a stored value
 * that is not a Timestamp reads as not connected.
 *
 * @param {DocumentData} session Session document data.
 * @return {boolean} True if a recent browserConnectedAt exists.
 */
export function isBrowserConnected(session: DocumentData): boolean {
  const t: unknown = session.browserConnectedAt;
  return t instanceof Timestamp && Date.now() - t.toMillis() < 90_000;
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
  if (data?.consentWrite !== true) {
    throw new SessionError("write_not_permitted");
  }
}

/**
 * Append AI ops to a session's op-log inside a transaction, assigning a
 * gap-free monotonic seq to each. The browser's onSnapshot listener
 * replays ops in seq order; the transaction also refreshes the session's
 * activity timestamps and expiry.
 *
 * @param {Firestore} db Admin Firestore instance.
 * @param {DocumentReference} sessionRef The session document.
 * @param {Array<{op: string, payload: object}>} ops Ops to append.
 * @return {Promise<{firstSeq: number, lastSeq: number}>} The inclusive seq
 *   range assigned to the batch. An empty batch resolves to {firstSeq: 0,
 *   lastSeq: 0} (unreachable from any tool — they guard on op count first).
 */
export async function writeOpBatch(
  db: Firestore,
  sessionRef: DocumentReference,
  ops: Array<{op: string; payload: object}>,
): Promise<{firstSeq: number; lastSeq: number}> {
  if (!ops.length) return {firstSeq: 0, lastSeq: 0};
  if (ops.length > 400) {
    throw new SessionError(
      "batch_too_large",
      `Op batch too large: ${ops.length} (max 400)`,
    );
  }
  const exp = newExpiry();
  return await db.runTransaction(async (tx) => {
    const sessionDoc = await tx.get(sessionRef);
    if (!sessionDoc.exists) throw new SessionError("session_not_found");
    const data = sessionDoc.data();
    // The tools call resolveSession first, but this re-read is the one the write
    // commits against: a session that passed its limit in between ends here.
    if (!data || !isSessionLive(data, new Date())) {
      throw new SessionError("session_not_found");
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
