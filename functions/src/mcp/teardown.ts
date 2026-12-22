// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

import {onCall, HttpsError} from "firebase-functions/v2/https";
import {initializeApp, getApps} from "firebase-admin/app";
import {getFirestore} from "firebase-admin/firestore";
import type {DocumentReference, Firestore} from "firebase-admin/firestore";
import {checkTeardownLimit} from "./rateLimit";

if (getApps().length === 0) initializeApp();

// Firestore batch hard limit is 500 ops; leave headroom at 499.
const CHUNK = 499;

/**
 * Delete a session document, then every op and snapshot document under it and
 * every pairing code made for it. Shared by teardownAiSession (the user's
 * Disconnect or sign-out) and the expireAiSessions sweep (the AI-4 hard limit).
 *
 * The session goes first because everything that adds to it needs it: an op, a
 * snapshot and a pairing code are each stored only while the session document
 * exists. So what is listed afterwards is all there will be.
 *
 * A session that is already gone is no reason to stop: an app retries a
 * teardown, and the first attempt may have ended between the two steps. What
 * is left then (ops, the snapshot, codes) goes with that retry, or by the TTL
 * policy on its own `expiresAt`. The sweep does not find it, because the sweep
 * looks for session documents.
 *
 * @param {Firestore} db Admin Firestore instance.
 * @param {DocumentReference} sessionRef The session document.
 * @return {Promise<number>} How many documents were deleted, counting the
 *   session document whether or not it was still there.
 */
export async function deleteSessionTree(
  db: Firestore,
  sessionRef: DocumentReference,
): Promise<number> {
  await sessionRef.delete();
  // listDocuments() returns refs for every op/snapshot doc (no reads).
  const [opRefs, snapRefs, codes] = await Promise.all([
    sessionRef.collection("ops").listDocuments(),
    sessionRef.collection("snapshot").listDocuments(),
    db.collection("pairing_codes").where("sessionId", "==", sessionRef.id)
      .get(),
  ]);
  const refs = [...opRefs, ...snapRefs, ...codes.docs.map((d) => d.ref)];
  for (let i = 0; i < refs.length; i += CHUNK) {
    const batch = db.batch();
    for (const ref of refs.slice(i, i + CHUNK)) batch.delete(ref);
    await batch.commit();
  }
  return refs.length + 1;
}

export const teardownAiSession = onCall(
  {region: "us-central1", cors: true},
  async (request) => {
    const {sessionId} = (request.data ?? {}) as {sessionId?: string};
    if (!sessionId || !/^[0-9a-f-]{36}$/i.test(sessionId)) {
      throw new HttpsError("invalid-argument", "Invalid sessionId");
    }
    if (!checkTeardownLimit(sessionId)) {
      throw new HttpsError(
        "resource-exhausted",
        "Too many requests this minute. Wait 60 seconds.",
      );
    }
    const db = getFirestore();
    const sessionRef = db.collection("anonymous_sessions").doc(sessionId);
    const deletedDocs = await deleteSessionTree(db, sessionRef);
    return {status: "ok", deletedDocs};
  },
);
