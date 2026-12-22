// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

import type {
  DocumentData,
  DocumentReference,
  Firestore,
} from "firebase-admin/firestore";
import type {SessionLookup} from "../../mcp/liveSession";

/**
 * A stand-in for resolveSession that finds the given session, with a document
 * reference taken from the db double the tool was registered with. These
 * doubles ignore every id, so a suite using them says nothing about WHICH
 * document a tool reached: functions/emulator-tests/ checks that.
 *
 * @param {DocumentData | null} data The session's data, or null for no match.
 * @param {object} fixedRef A reference to use without touching the double.
 * @return {Function} An implementation for a resolveSession mock.
 */
export function finds(
  data: DocumentData | null,
  fixedRef?: object,
): (db: Firestore, token: string) => Promise<SessionLookup> {
  return async (db) => {
    if (!data) return {kind: "none"};
    const ref = fixedRef ??
      db.collection?.("anonymous_sessions")?.doc?.("doc-id") ??
      {id: "doc-id", update: async () => undefined};
    return {kind: "live", session: {ref: ref as DocumentReference, data}};
  };
}

interface SnapDouble {
  exists: boolean;
  data: () => DocumentData | undefined;
}

/**
 * A `where` for a collection double serving one session: the current-token
 * query finds it while it exists, and the previous-token query finds nothing.
 *
 * @param {Function} ref Returns the session's document double.
 * @param {Function} snap Returns its present snapshot.
 * @return {Function} The `where` method.
 */
export function whereToken(ref: () => unknown, snap: () => SnapDouble) {
  return (field: string) => ({
    limit: () => ({
      get: async () => {
        const s = snap();
        return {
          docs: s.exists && field === "tokenHash" ?
            [{ref: ref(), data: s.data}] : [],
        };
      },
    }),
  });
}
