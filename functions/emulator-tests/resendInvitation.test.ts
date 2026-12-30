// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

// Resending an invitation: the real handler against the Firestore emulator.
// Only the email service is replaced, so no email is sent.

const send = jest.fn();
jest.mock("resend", () => ({
  Resend: jest.fn(() => ({emails: {send}})),
}));
jest.mock("firebase-functions/params", () => ({
  defineSecret: () => ({value: () => "test-key"}),
}));
jest.mock("@react-email/render", () => ({render: async () => "<html/>"}));

import {randomUUID} from "crypto";
import {getApps, initializeApp} from "firebase-admin/app";
import {getFirestore, Timestamp} from "firebase-admin/firestore";
import type {DocumentData} from "firebase-admin/firestore";
import {resendInvite} from "../src/resendInvite";

if (!process.env.FIRESTORE_EMULATOR_HOST) {
  throw new Error("Run with `npm run test:emulator`: no emulator is set.");
}
if (getApps().length === 0) initializeApp();
const db = getFirestore();
const invitations = db.collection("spertsuite_invitations");
const HOUR = 3_600_000;

type Run<T> = {run: (request: object) => Promise<T>};
const resend = (uid: string, tokenId: string) =>
  (resendInvite as unknown as Run<{resent: true; emailSendCount: number}>).run({
    auth: {uid, token: {}}, data: {tokenId}, rawRequest: {headers: {}},
  });

/** What sendInvitationEmail stores for someone without an account. */
async function invite(over: DocumentData = {}) {
  const id = randomUUID();
  await invitations.doc(id).set({
    appId: "spertcfd", modelId: randomUUID(), modelName: "Sent Project",
    inviteeEmail: `${id}@example.com`, role: "editor", isVoting: false,
    inviterUid: "sender", inviterName: "Sender", inviterEmail: "s@example.com",
    status: "pending", createdAt: Timestamp.now(),
    expiresAt: Timestamp.fromMillis(Date.now() + HOUR),
    lastEmailSentAt: Timestamp.now(), emailSendCount: 1,
    updatedAt: Timestamp.now(), ...over,
  });
  return id;
}
const stored = async (id: string) =>
  (await invitations.doc(id).get()).data() as DocumentData;

describe("resending an invitation", () => {
  const codes = (results: PromiseSettledResult<unknown>[]) => results.map((r) =>
    r.status === "fulfilled" ? "sent" : (r.reason as {code: string}).code);

  beforeEach(() => {
    send.mockReset();
    send.mockResolvedValue({data: {id: "x"}, error: null});
  });

  // See the note on locks in sessionToken.test.ts for the limit of 90 seconds.
  test("three requests at once for the fifth email send one", async () => {
    const id = await invite({emailSendCount: 4});
    const results = await Promise.allSettled(
      [1, 2, 3].map(() => resend("sender", id)));
    expect(send).toHaveBeenCalledTimes(1);
    expect(codes(results).sort())
      .toEqual(["resource-exhausted", "resource-exhausted", "sent"]);
    expect((await stored(id)).emailSendCount).toBe(5);
  }, 90_000);

  test("five emails in all, the first included", async () => {
    const id = await invite();
    const counts: number[] = [];
    for (let i = 0; i < 4; i++) {
      counts.push((await resend("sender", id)).emailSendCount);
    }
    expect(counts).toEqual([2, 3, 4, 5]);
    await expect(resend("sender", id))
      .rejects.toMatchObject({code: "resource-exhausted"});
    expect(send).toHaveBeenCalledTimes(4);
  });

  test("an email that could not be sent does not count", async () => {
    const id = await invite({emailSendCount: 4});
    const before = await stored(id);
    send.mockResolvedValueOnce(
      {data: null, error: {name: "x", message: "refused"}});
    await expect(resend("sender", id)).rejects.toMatchObject({code: "internal"});
    const after = await stored(id);
    expect(after.emailSendCount).toBe(4);
    expect(after.lastEmailSentAt).toEqual(before.lastEmailSentAt);
    // So the fifth can still be sent.
    expect((await resend("sender", id)).emailSendCount).toBe(5);
    expect((await stored(id)).lastEmailSentAt.toMillis())
      .toBeGreaterThan(before.lastEmailSentAt.toMillis());
  });
});
