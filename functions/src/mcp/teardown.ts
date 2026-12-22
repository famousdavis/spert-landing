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
 * Delete a session document with every op and snapshot document under it.
 * Shared by teardownAiSession (the user's Disconnect or sign-out) and the
 * expireAiSessions sweep (the AI-4 hard limit).
 *
 * @param {Firestore} db Admin Firestore instance.
 * @param {DocumentReference} sessionRef The session document.
 * @return {Promise<number>} How many documents were deleted.
 */
export async function deleteSessionTree(
  db: Firestore,
  sessionRef: DocumentReference,
): Promise<number> {
  // listDocuments() returns refs for every op/snapshot doc (no reads).
  const [opRefs, snapRefs] = await Promise.all([
    sessionRef.collection("ops").listDocuments(),
    sessionRef.collection("snapshot").listDocuments(),
  ]);
  const allRefs = [...opRefs, ...snapRefs, sessionRef];
  for (let i = 0; i < allRefs.length; i += CHUNK) {
    const batch = db.batch();
    for (const ref of allRefs.slice(i, i + CHUNK)) batch.delete(ref);
    await batch.commit();
  }
  return allRefs.length;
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
