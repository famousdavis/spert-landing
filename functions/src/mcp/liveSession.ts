// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

import type {
  DocumentData,
  DocumentReference,
} from "firebase-admin/firestore";

/** A session a tool call may use, found from the token it was given. */
export interface LiveSession {
  /** The session document. The write limit is counted per `ref.id`. */
  ref: DocumentReference;
  data: DocumentData;
}

/**
 * What a token leads to: a live session; "replaced" when a later resolve of a
 * pairing code gave the session a newer token; "none" for anything else.
 */
export type SessionLookup =
  | {kind: "live"; session: LiveSession}
  | {kind: "replaced"}
  | {kind: "none"};

/**
 * The Read Mode snapshot of a session. The one place its path is built, so
 * every read tool starts from the session that was found, never from a value
 * in the call.
 *
 * @param {LiveSession} session The session.
 * @return {DocumentReference} The snapshot document.
 */
export function snapshotRef(session: LiveSession): DocumentReference {
  return session.ref.collection("snapshot").doc("current");
}
