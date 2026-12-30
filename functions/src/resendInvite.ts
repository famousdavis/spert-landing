// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

import {
  FieldValue,
  getFirestore,
} from "firebase-admin/firestore";
import type {DocumentSnapshot} from "firebase-admin/firestore";
import {HttpsError, onCall} from "firebase-functions/v2/https";
import {defineSecret} from "firebase-functions/params";
import * as logger from "firebase-functions/logger";
import {Resend} from "resend";

import {
  denormalizeLastFirst,
  sanitizeDisplayName,
  stripCrlf,
} from "./mailHeaders";
import {
  getAppName,
  resolveUrlBase,
  sendInvitationToNewUser,
} from "./invitationMailer";
import {redactToken} from "./logging";

const resendApiKey = defineSecret("RESEND_API_KEY");

// Counts every email for an invitation, the first one included.
const MAX_RESEND_COUNT = 5;

interface ResendRequest {
  tokenId: string;
}

interface ResendResponse {
  resent: true;
  emailSendCount: number;
}

/**
 * Refuse an invitation that may not be sent again.
 *
 * @param {DocumentSnapshot} snap The invitation.
 * @param {string} callerUid Who asks.
 * @return {number} How many emails were sent for it so far.
 */
function checkResendable(snap: DocumentSnapshot, callerUid: string): number {
  if (!snap.exists) {
    throw new HttpsError("not-found", "Invitation not found.");
  }
  if (snap.get("inviterUid") !== callerUid) {
    throw new HttpsError(
      "permission-denied",
      "Only the model owner can resend this invitation.",
    );
  }
  if (snap.get("status") !== "pending") {
    throw new HttpsError(
      "failed-precondition",
      "This invitation can no longer be resent.",
    );
  }
  const count = (snap.get("emailSendCount") as number | undefined) ?? 0;
  if (count >= MAX_RESEND_COUNT) {
    throw new HttpsError(
      "resource-exhausted",
      "This invitation has reached its resend limit (5). " +
        "Revoke and re-invite to start over.",
    );
  }
  return count;
}

const notSent = () => new HttpsError(
  "internal",
  "Could not resend the invitation right now. Please try again.",
);

const logFailure = (what: string, tokenId: string, err: unknown): void =>
  logger.error(what, {
    tokenId: redactToken(tokenId),
    reason: err instanceof Error ? err.message : String(err),
  });

export const resendInvite = onCall(
  {
    cors: true,
    secrets: [resendApiKey],
    region: "us-central1",
    timeoutSeconds: 120,
    memory: "512MiB",
  },
  async (request): Promise<ResendResponse> => {
    logger.info("resendInvite invoked");

    if (!request.auth) {
      throw new HttpsError("unauthenticated", "Sign in required.");
    }

    const data = (request.data ?? {}) as ResendRequest;
    const {tokenId} = data;
    if (typeof tokenId !== "string" || tokenId.length === 0) {
      throw new HttpsError(
        "invalid-argument",
        "tokenId must be a non-empty string.",
      );
    }

    const callerUid = request.auth.uid;
    const db = getFirestore();
    const ref = db.collection("spertsuite_invitations").doc(tokenId);

    // The email is counted before it is sent, in the transaction that checks
    // the limit.
    let reserved: {snap: DocumentSnapshot; count: number};
    try {
      reserved = await db.runTransaction(async (tx) => {
        const fresh = await tx.get(ref);
        const count = checkResendable(fresh, callerUid) + 1;
        tx.update(ref, {
          emailSendCount: count,
          updatedAt: FieldValue.serverTimestamp(),
        });
        return {snap: fresh, count};
      });
    } catch (err) {
      if (err instanceof HttpsError) throw err;
      logFailure("resendInvite: count not stored", tokenId, err);
      throw notSent();
    }
    const {snap, count} = reserved;

    try {
      const inviteeEmail = snap.get("inviteeEmail") as string;
      // Defensive: legacy invitation docs (created before the Phase 3.1
      // fix) may still have the unnormalized "Last, First" form stored
      // in inviterName. Re-normalize at every send so resends produce
      // clean From headers regardless of doc age.
      const rawInviterName =
        (snap.get("inviterName") as string | undefined) ?? "";
      const inviterEmail =
        (snap.get("inviterEmail") as string | undefined) ?? "";
      const modelName =
        (snap.get("modelName") as string | undefined) ?? "Untitled";
      // Defensive: legacy invitations created before the multi-app
      // generalization may have no appId field — assume spertahp.
      const inviteAppId =
        (snap.get("appId") as string | undefined) ?? "spertahp";
      const appName = getAppName(inviteAppId);

      // Origin allowlist — same pattern as sendInvitationEmail. Spoofed
      // or unknown origins fall back to the per-app prod domain so
      // resend emails never ship a localhost or attacker-controlled URL.
      const requestOrigin =
        (request.rawRequest.headers.origin as string | undefined) ?? "";
      const urlBase = resolveUrlBase(requestOrigin, inviteAppId);

      const ownerName = denormalizeLastFirst(rawInviterName);
      // displayOwnerName / displayModelName: visible-text safe (CRLF stripped
      // only). safeOwnerName: RFC 5322-quoted form for the From header. We keep
      // both pairs because mixing them caused the v0.29 double-quoted project
      // name regression — see invitationMailer.tsx sendInvitationToNewUser.
      const displayOwnerName = (() => {
        const stripped = stripCrlf(ownerName);
        return stripped.length > 0 ? stripped : `${appName} user`;
      })();
      const safeOwnerName = sanitizeDisplayName(displayOwnerName);
      const displayModelName = stripCrlf(modelName);

      const resend = new Resend(resendApiKey.value());
      await sendInvitationToNewUser(
        resend,
        inviteeEmail,
        safeOwnerName,
        displayOwnerName,
        inviterEmail,
        displayModelName,
        tokenId,
        urlBase,
        appName,
        inviteAppId,
      );
    } catch (err) {
      logFailure("resendInvite Resend failed", tokenId, err);
      // Nothing was sent, so it does not count.
      try {
        await ref.update({
          emailSendCount: FieldValue.increment(-1),
          updatedAt: FieldValue.serverTimestamp(),
        });
      } catch (undoErr) {
        logFailure("resendInvite: count not given back", tokenId, undoErr);
      }
      throw notSent();
    }

    try {
      await ref.update({
        lastEmailSentAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
    } catch (err) {
      // The email is sent and counted; only its time is missing.
      logFailure("resendInvite: send time not stored", tokenId, err);
    }

    logger.info("resendInvite done", {emailSendCount: count});
    return {resent: true, emailSendCount: count};
  },
);
