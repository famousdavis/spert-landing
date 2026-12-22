// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

import {randomUUID} from "crypto";
import {Timestamp} from "firebase-admin/firestore";
import type {Firestore} from "firebase-admin/firestore";
import {hashToken, isSessionLive, SESSION_COLLECTION} from "./session";

/** How long a used code still resolves, so a client can retry a lost reply. */
export const USED_CODE_MS = 60_000;

export type ClaimResult =
  /** `replaced`: a code's first use took the place of an earlier token. */
  | {kind: "ok"; token: string; replaced: boolean}
  | {kind: "code_not_found"}
  /** `used`: the code was resolved before it expired. */
  | {kind: "code_expired"; used: boolean}
  | {kind: "session_ended"};

/** How many times a claim is run when a read finds its transaction closed. */
const CLAIM_RUNS = 3;

/**
 * Whether Firestore refused a request because its transaction was already
 * closed. The SDK re-runs an aborted or expired transaction, but not this one.
 *
 * @param {unknown} e The caught error.
 * @return {boolean} True for that refusal alone.
 */
function saysClosed(e: unknown): boolean {
  return e instanceof Error && (e as {code?: unknown}).code === 3 &&
    e.message.includes("Transaction is invalid or closed");
}

/**
 * Exchange a pairing code for a new session token.
 *
 * Two claims of one code at the same moment can close one's transaction
 * between its reads. That claim is run again, CLAIM_RUNS times in all. Only a
 * failed read counts, because nothing has been written by then; a failed
 * commit is never run again.
 *
 * @param {Firestore} db Admin Firestore instance.
 * @param {string} code The pairing code, in capitals.
 * @return {Promise<ClaimResult>} The token, or why there is none.
 */
export async function claimPairingCode(
  db: Firestore,
  code: string,
): Promise<ClaimResult> {
  for (let run = 1; ; run++) {
    let readError: unknown;
    try {
      return await claimOnce(db, code, (e) => {
        readError = e;
      });
    } catch (e: unknown) {
      if (run === CLAIM_RUNS || e !== readError || !saysClosed(e)) throw e;
    }
  }
}

/**
 * One run of the claim.
 *
 * Each successful call makes a new token and replaces the session's current
 * one, whether it is the code's first use or a retry within USED_CODE_MS. The
 * session keeps only hashes: the current token's, which every tool call is
 * looked up by, and the one before it, which only chooses the refusal text.
 *
 * One transaction, all reads before all writes (Firestore refuses a read after
 * a write). The first use alone sets `used` and the short expiry, so a retry
 * cannot extend a code's life. The session's other codes are deleted here,
 * found by an equality query on one field, which automatic indexing serves; a
 * range on `expiresAt` would need a composite index.
 *
 * @param {Firestore} db Admin Firestore instance.
 * @param {string} code The pairing code, in capitals.
 * @param {Function} onReadError Told of each read that fails.
 * @return {Promise<ClaimResult>} The token, or why there is none.
 */
async function claimOnce(
  db: Firestore,
  code: string,
  onReadError: (e: unknown) => void,
): Promise<ClaimResult> {
  const read = async <T>(result: Promise<T>): Promise<T> => {
    try {
      return await result;
    } catch (e: unknown) {
      onReadError(e);
      throw e;
    }
  };
  const codes = db.collection("pairing_codes");
  const codeRef = codes.doc(code);
  return await db.runTransaction(async (tx): Promise<ClaimResult> => {
    const codeData = (await read(tx.get(codeRef))).data();
    if (!codeData) return {kind: "code_not_found"};
    // Fail closed: a missing or malformed expiresAt counts as expired.
    const exp = codeData.expiresAt?.toDate?.();
    const now = new Date();
    const used = !!codeData.used;
    if (!(exp instanceof Date) || !(exp > now)) {
      return {kind: "code_expired", used};
    }
    const docId: unknown = codeData.sessionId;
    if (typeof docId !== "string" || !docId) return {kind: "session_ended"};
    const sessionRef = db.collection(SESSION_COLLECTION).doc(docId);
    const session = (await read(tx.get(sessionRef))).data();
    // The code is left unused: nothing was given out.
    if (!session || !isSessionLive(session, now)) {
      return {kind: "session_ended"};
    }
    const siblings =
      await read(tx.get(codes.where("sessionId", "==", docId)));

    const token = randomUUID();
    if (!used) {
      tx.update(codeRef, {
        used: true,
        expiresAt: Timestamp.fromMillis(now.getTime() + USED_CODE_MS),
      });
    }
    tx.update(sessionRef, {
      tokenHash: hashToken(token),
      prevTokenHash: session.tokenHash ?? null,
    });
    for (const other of siblings.docs) {
      if (other.id !== code) tx.delete(other.ref);
    }
    return {kind: "ok", token, replaced: !used && !!session.tokenHash};
  });
}
