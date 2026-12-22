// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

import {onCall, HttpsError} from "firebase-functions/v2/https";
import {initializeApp, getApps} from "firebase-admin/app";
import {getFirestore, FieldValue} from "firebase-admin/firestore";
import * as logger from "firebase-functions/logger";
import {WORD_LIST} from "./wordList";
import {mintCode} from "./pairingCode";
import {checkPairingCodeLimit} from "./rateLimit";
import {isSessionLive, SESSION_COLLECTION} from "./session";

if (getApps().length === 0) initializeApp();

export const generatePairingCode = onCall(
  {region: "us-central1", cors: true},
  async (request) => {
    const isEmulator = process.env.FUNCTIONS_EMULATOR === "true";
    if (WORD_LIST.length < 2000 && !isEmulator) {
      // Handler-level guard only (no module-level throw — that would
      // brick discovery of every function in this codebase).
      throw new HttpsError(
        "failed-precondition",
        `Word list too small (${WORD_LIST.length}; need >= 2000).`,
      );
    }
    if (WORD_LIST.length < 2000 && isEmulator) {
      logger.warn(`[Dev] Word list stub (${WORD_LIST.length} entries).`);
    }

    const {sessionId} = (request.data ?? {}) as {sessionId?: string};
    if (!sessionId || !/^[0-9a-f-]{36}$/i.test(sessionId)) {
      throw new HttpsError("invalid-argument", "Invalid sessionId");
    }
    if (!checkPairingCodeLimit(sessionId)) {
      throw new HttpsError(
        "resource-exhausted",
        "Too many requests this minute. Wait 60 seconds.",
      );
    }

    const db = getFirestore();
    const sessionRef = db.collection(SESSION_COLLECTION).doc(sessionId);
    const exp = new Date(Date.now() + 15 * 60_000);
    for (let attempt = 0; attempt < 5; attempt++) {
      const code = mintCode();
      const ref = db.collection("pairing_codes").doc(code);
      try {
        await db.runTransaction(async (tx) => {
          // The session is read in the transaction that stores the code, so a
          // teardown either finds the code or leaves no session to make it for.
          const [existing, sessionDoc] = await tx.getAll(ref, sessionRef);
          // A session past its limits could not be claimed, so it gets no code.
          const session = sessionDoc.data();
          if (!session || !isSessionLive(session, new Date())) {
            throw new HttpsError("not-found", "Session not found or expired");
          }
          if (existing.exists) {
            const d = existing.data();
            if (d && !d.used && d.expiresAt?.toDate() > new Date()) {
              throw Object.assign(new Error(), {isCollision: true});
            }
          }
          tx.set(ref, {
            sessionId,
            createdAt: FieldValue.serverTimestamp(),
            expiresAt: exp,
            used: false,
          });
        });
        return {code, expiresAt: exp.toISOString()};
      } catch (e: unknown) {
        if (e instanceof HttpsError) throw e;
        const typed = e as {isCollision?: boolean};
        // Distinguish collision exhaustion from a transient Firestore
        // error so the client message is accurate.
        if (typed.isCollision && attempt < 4) continue;
        if (typed.isCollision) {
          throw new HttpsError(
            "internal",
            "Could not generate a unique pairing code; retry.",
          );
        }
        throw new HttpsError(
          "internal",
          "Temporary error generating pairing code; retry.",
        );
      }
    }
    // Unreachable (loop always returns or throws), but satisfies
    // noImplicitReturns.
    throw new HttpsError("internal", "Could not generate pairing code");
  },
);
