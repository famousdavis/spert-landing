// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

// Accepting an invitation: the real handler against the Firestore emulator.

import {randomUUID} from "crypto";
import {getApps, initializeApp} from "firebase-admin/app";
import {getFirestore, Timestamp} from "firebase-admin/firestore";
import type {DocumentData} from "firebase-admin/firestore";
import {claimPendingInvitations} from "../src/claimPendingInvitations";

if (!process.env.FIRESTORE_EMULATOR_HOST) {
  throw new Error("Run with `npm run test:emulator`: no emulator is set.");
}
if (getApps().length === 0) initializeApp();
const db = getFirestore();
const invitations = db.collection("spertsuite_invitations");
const projects = db.collection("spertcfd_projects");
const HOUR = 3_600_000;

type Run<T> = {run: (request: object) => Promise<T>};
const claim = (uid: string, email: string) =>
  (claimPendingInvitations as unknown as Run<{claimed: object[]}>).run({
    auth: {uid, token: {
      email, email_verified: true, firebase: {sign_in_provider: "google.com"},
    }},
    data: {},
  });

/** What sendInvitationEmail stores for someone without an account. */
async function invite(over: DocumentData = {}) {
  const id = randomUUID();
  const email = `${id}@example.com`;
  const modelId = randomUUID();
  await invitations.doc(id).set({
    appId: "spertcfd", modelId, modelName: "Sent Project",
    inviteeEmail: email, role: "editor", isVoting: false,
    inviterUid: "sender", inviterName: "Sender", inviterEmail: "s@example.com",
    status: "pending", createdAt: Timestamp.now(),
    expiresAt: Timestamp.fromMillis(Date.now() + HOUR),
    lastEmailSentAt: Timestamp.now(), emailSendCount: 1,
    updatedAt: Timestamp.now(), ...over,
  });
  return {id, email, project: projects.doc(modelId)};
}
const stored = async (id: string) =>
  (await invitations.doc(id).get()).data() as DocumentData;
const ownedBy = (uid: string) =>
  ({name: "A project", owner: uid, members: {[uid]: "owner"}});

describe("accepting an invitation", () => {
  test("joins the sender's project", async () => {
    const {id, email, project} = await invite();
    await project.set(ownedBy("sender"));
    expect(await claim("guest", email)).toEqual({claimed: [
      {appId: "spertcfd", modelId: project.id, modelName: "Sent Project"},
    ]});
    expect((await project.get()).get("members"))
      .toEqual({sender: "owner", guest: "editor"});
    expect((await stored(id)).status).toBe("accepted");
  });

  test("still does when the sender deleted the project and imported it again",
    async () => {
      const {email, project} = await invite();
      await project.set(ownedBy("sender"));
      await project.delete();
      await project.set(ownedBy("sender"));
      expect((await claim("guest", email)).claimed).toHaveLength(1);
      expect((await project.get()).get("members.guest")).toBe("editor");
    });

  test("leaves a project with another owner as it is, and expires",
    async () => {
      const {id, email, project} = await invite();
      await project.set(ownedBy("sender"));
      await project.delete();
      await project.set(ownedBy("someone-else"));
      const before = await project.get();
      expect(await claim("guest", email)).toEqual({claimed: []});
      const after = await project.get();
      expect(after.data()).toEqual(ownedBy("someone-else"));
      expect(after.updateTime).toEqual(before.updateTime);
      expect((await stored(id)).status).toBe("expired");
      // Nothing is left to accept, even once the sender owns it again.
      await project.set(ownedBy("sender"));
      expect(await claim("guest", email)).toEqual({claimed: []});
    });
});
