// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

import {getFirestore, Timestamp} from "firebase-admin/firestore";
import {onSchedule} from "firebase-functions/v2/scheduler";
import * as logger from "firebase-functions/logger";
import {SESSION_MAX_AGE_DAYS} from "./session";
import {deleteSessionTree} from "./teardown";

/** Sessions deleted per run. A backlog clears over the next hourly runs. */
export const SWEEP_LIMIT = 200;

/**
 * AI-4: delete every Connect AI session older than SESSION_MAX_AGE_DAYS,
 * however recently it was used, with its op and snapshot documents and its
 * pairing codes.
 *
 * The MCP server already refuses such a session (isSessionLive) and the
 * rules refuse the browser's updates to it, so this is not what ends the
 * session. It is what lets every app start a fresh one: an app reuses a
 * stored session while its document exists and its `expiresAt` is ahead,
 * and the browser's own heartbeats keep `expiresAt` up to seven days ahead.
 * Once the document is gone, all three apps create a new session on the next
 * Connect AI. SPERT Forecaster needs this most: it does not fall back to a
 * new session when a resume is refused.
 *
 * The query is a single-field range on `createdAt`, served by Firestore's
 * automatic index (firestore.indexes.json exempts only `expiresAt`). A
 * session whose `createdAt` is not a Timestamp never matches it; the MCP
 * server refuses such a session anyway, and the TTL policy removes it.
 */
export const expireAiSessions = onSchedule(
  {
    schedule: "every 60 minutes",
    timeZone: "Etc/UTC",
    region: "us-central1",
  },
  async () => {
    const db = getFirestore();
    const cutoff = Timestamp.fromMillis(
      Date.now() - SESSION_MAX_AGE_DAYS * 24 * 60 * 60 * 1000,
    );
    const snap = await db
      .collection("anonymous_sessions")
      .where("createdAt", "<", cutoff)
      .limit(SWEEP_LIMIT)
      .get();
    let docs = 0;
    for (const session of snap.docs) {
      docs += await deleteSessionTree(db, session.ref);
    }
    logger.info(
      `expireAiSessions: ended ${snap.size} sessions (${docs} documents)`,
    );
  },
);
