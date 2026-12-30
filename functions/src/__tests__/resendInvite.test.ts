// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

// ===== Resend mock =====
const resendSend = jest.fn();
jest.mock("resend", () => ({
  Resend: jest.fn().mockImplementation(() => ({
    emails: {send: resendSend},
  })),
}));

// ===== Secret-param mock =====
jest.mock("firebase-functions/params", () => ({
  defineSecret: jest.fn(() => ({value: () => "test-key"})),
}));

// ===== Render mock =====
jest.mock("@react-email/render", () => ({
  render: jest.fn(async () => "<html>rendered</html>"),
}));

// ===== Firestore mock =====
const fakeTx = {
  get: jest.fn(),
  set: jest.fn(),
  update: jest.fn(),
  delete: jest.fn(),
};

const invitationsDocUpdate = jest.fn();
const invitationsDocRef = {id: "tok-1", update: invitationsDocUpdate};
const invitationsDoc = jest.fn(() => invitationsDocRef);

const fakeDb = {
  collection: jest.fn((name: string) => {
    if (name === "spertsuite_invitations") {
      return {doc: invitationsDoc};
    }
    throw new Error("unexpected collection: " + name);
  }),
  runTransaction: jest.fn(async (fn: (tx: typeof fakeTx) => unknown) =>
    fn(fakeTx),
  ),
};

jest.mock("firebase-admin/firestore", () => {
  const actual = jest.requireActual("firebase-admin/firestore");
  return {
    ...actual,
    FieldValue: {
      serverTimestamp: jest.fn(() => "<serverTimestamp>"),
      increment: jest.fn((n: number) => `<increment:${n}>`),
    },
    getFirestore: jest.fn(() => fakeDb),
  };
});

import {render as mockedRender} from "@react-email/render";
import {resendInvite} from "../resendInvite";
import {APP_NAMES_BY_APP_ID} from "../invitationMailer";

const handler = (
  resendInvite as unknown as {
    run: (req: unknown) => Promise<{resent: true; emailSendCount: number}>;
  }
).run;

/**
 * Build a fake CallableRequest for handler.run().
 * @param {Record<string, unknown>} overrides Optional sub-objects to merge.
 * @return {unknown} A v2 CallableRequest-shaped object.
 */
function makeReq(overrides: Record<string, unknown> = {}): unknown {
  const origin = (overrides.origin as string | undefined) ?? "";
  return {
    auth: {
      uid: "uid-owner",
      token: {email: "alice@example.com"},
    },
    rawRequest: {headers: {origin: origin}},
    data: {
      tokenId: "tok-1",
      ...((overrides.dataOverrides as Record<string, unknown>) ?? {}),
    },
  };
}

interface SnapStub {
  exists: boolean;
  get: (k: string) => unknown;
}

/**
 * Build a default invitation snapshot suitable for the
 * pre-transaction read. Override individual fields per test via the
 * overrides arg. Defaults to AHP appId so existing tests keep working.
 *
 * @param {Record<string, unknown>} overrides Field overrides.
 * @return {SnapStub} Snap stub.
 */
function inviteSnap(
  overrides: Record<string, unknown> = {},
): SnapStub {
  const fields: Record<string, unknown> = {
    appId: "spertahp",
    inviterUid: "uid-owner",
    status: "pending",
    emailSendCount: 1,
    inviteeEmail: "new@example.com",
    inviterName: "Alice Owner",
    inviterEmail: "alice@example.com",
    modelName: "MyModel",
    ...overrides,
  };
  return {
    exists: true,
    get: (k: string) => fields[k],
  };
}

beforeEach(() => {
  resendSend.mockReset();
  resendSend.mockResolvedValue({data: {id: "mock_id"}, error: null});

  fakeTx.get.mockReset();
  fakeTx.set.mockReset();
  fakeTx.update.mockReset();
  fakeTx.delete.mockReset();
  fakeDb.runTransaction.mockClear();
  fakeDb.collection.mockClear();
  invitationsDocUpdate.mockReset();
  invitationsDocUpdate.mockResolvedValue(undefined);
  invitationsDoc.mockClear();
});

describe("resendInvite validation", () => {
  it("rejects unauthenticated callers", async () => {
    await expect(
      handler({...(makeReq() as object), auth: undefined}),
    ).rejects.toMatchObject({code: "unauthenticated"});
  });

  it("rejects missing tokenId", async () => {
    await expect(
      handler(makeReq({dataOverrides: {tokenId: undefined}})),
    ).rejects.toMatchObject({code: "invalid-argument"});
  });

  it("rejects empty-string tokenId", async () => {
    await expect(
      handler(makeReq({dataOverrides: {tokenId: ""}})),
    ).rejects.toMatchObject({code: "invalid-argument"});
  });
});

describe("resendInvite ownership + state", () => {
  it("throws not-found when invitation doc missing", async () => {
    fakeTx.get.mockResolvedValueOnce({
      exists: false,
      get: () => undefined,
    });
    await expect(handler(makeReq())).rejects.toMatchObject({
      code: "not-found",
    });
    expect(resendSend).not.toHaveBeenCalled();
  });

  it("throws permission-denied when caller is not the inviter", async () => {
    fakeTx.get.mockResolvedValueOnce(
      inviteSnap({inviterUid: "someone-else"}),
    );
    await expect(handler(makeReq())).rejects.toMatchObject({
      code: "permission-denied",
    });
    expect(resendSend).not.toHaveBeenCalled();
  });

  it("throws failed-precondition when status is accepted", async () => {
    fakeTx.get.mockResolvedValueOnce(
      inviteSnap({status: "accepted"}),
    );
    await expect(handler(makeReq())).rejects.toMatchObject({
      code: "failed-precondition",
    });
    expect(resendSend).not.toHaveBeenCalled();
  });

  it("throws failed-precondition when status is revoked", async () => {
    fakeTx.get.mockResolvedValueOnce(
      inviteSnap({status: "revoked"}),
    );
    await expect(handler(makeReq())).rejects.toMatchObject({
      code: "failed-precondition",
    });
    expect(resendSend).not.toHaveBeenCalled();
  });
});

describe("resendInvite resend cap", () => {
  it("throws resource-exhausted when emailSendCount === 5", async () => {
    fakeTx.get.mockResolvedValueOnce(
      inviteSnap({emailSendCount: 5}),
    );
    await expect(handler(makeReq())).rejects.toMatchObject({
      code: "resource-exhausted",
    });
    expect(resendSend).not.toHaveBeenCalled();
    expect(fakeTx.update).not.toHaveBeenCalled();
  });

  it("throws resource-exhausted when emailSendCount > 5 (defensive)",
    async () => {
      fakeTx.get.mockResolvedValueOnce(
        inviteSnap({emailSendCount: 7}),
      );
      await expect(handler(makeReq())).rejects.toMatchObject({
        code: "resource-exhausted",
      });
      expect(resendSend).not.toHaveBeenCalled();
    });
});

describe("resendInvite happy path", () => {
  it("counts the email, then sends it, then stamps lastEmailSentAt",
    async () => {
      const order: string[] = [];
      fakeTx.get.mockResolvedValueOnce(inviteSnap({emailSendCount: 2}));
      fakeTx.update.mockImplementationOnce(() => {
        order.push("count");
      });
      resendSend.mockImplementationOnce(async () => {
        order.push("send");
        return {data: {id: "mock_id"}, error: null};
      });
      invitationsDocUpdate.mockImplementationOnce(async () => {
        order.push("stamp");
      });

      const out = await handler(makeReq());

      expect(out).toEqual({resent: true, emailSendCount: 3});
      expect(order).toEqual(["count", "send", "stamp"]);
      expect(resendSend).toHaveBeenCalledTimes(1);
      expect(fakeTx.update.mock.calls).toEqual([[invitationsDocRef,
        {emailSendCount: 3, updatedAt: "<serverTimestamp>"}]]);
      expect(invitationsDocUpdate.mock.calls).toEqual([[{
        lastEmailSentAt: "<serverTimestamp>",
        updatedAt: "<serverTimestamp>",
      }]]);

      const fromAddr = resendSend.mock.calls[0][0].from as string;
      expect(fromAddr).toContain("invitations@spertsuite.com");
      expect(fromAddr).not.toContain("noreply@");
      expect(fromAddr).toContain("via SPERT AHP");
    });

  it("the fifth email is sent and counted", async () => {
    fakeTx.get.mockResolvedValueOnce(inviteSnap({emailSendCount: 4}));
    expect(await handler(makeReq()))
      .toEqual({resent: true, emailSendCount: 5});
    expect(resendSend).toHaveBeenCalledTimes(1);
  });

  it("a sent email is a success even if the time can't be stored",
    async () => {
      fakeTx.get.mockResolvedValueOnce(inviteSnap({emailSendCount: 2}));
      invitationsDocUpdate.mockRejectedValueOnce(new Error("gone"));
      expect(await handler(makeReq()))
        .toEqual({resent: true, emailSendCount: 3});
      // The count stays: the email went out.
      expect(invitationsDocUpdate).toHaveBeenCalledTimes(1);
    });

  it("CFD: brands From-line as 'via SPERT CFD' when invitation appId is " +
    "spertcfd",
  async () => {
    fakeTx.get.mockResolvedValueOnce(
      inviteSnap({appId: "spertcfd"}),
    );

    await handler(makeReq());

    const fromAddr = resendSend.mock.calls[0][0].from as string;
    expect(fromAddr).toContain("via SPERT CFD");
    expect(fromAddr).not.toContain("via SPERT AHP");
  });

  it("brands From-line as 'via SPERT Forecaster' for spertforecaster " +
    "invitations",
  async () => {
    fakeTx.get.mockResolvedValueOnce(
      inviteSnap({appId: "spertforecaster"}),
    );

    await handler(makeReq());

    const fromAddr = resendSend.mock.calls[0][0].from as string;
    expect(fromAddr).toContain("via SPERT Forecaster");
    expect(fromAddr).not.toContain("via SPERT AHP");
    expect(fromAddr).not.toContain("via SPERT CFD");
    expect(fromAddr).not.toContain("via GanttApp");
  });

  it("brands From-line as 'via GanttApp' for ganttapp invitations",
    async () => {
      fakeTx.get.mockResolvedValueOnce(
        inviteSnap({appId: "ganttapp"}),
      );

      await handler(makeReq());

      const fromAddr = resendSend.mock.calls[0][0].from as string;
      expect(fromAddr).toContain("via GanttApp");
      expect(fromAddr).not.toContain("via SPERT AHP");
      expect(fromAddr).not.toContain("via SPERT CFD");
    });

  it("brands From-line as 'via SPERT Scheduler' for spertscheduler " +
    "invitations",
  async () => {
    fakeTx.get.mockResolvedValueOnce(
      inviteSnap({appId: "spertscheduler"}),
    );

    await handler(makeReq());

    const fromAddr = resendSend.mock.calls[0][0].from as string;
    expect(fromAddr).toContain("via SPERT Scheduler");
    expect(fromAddr).not.toContain("via SPERT AHP");
    expect(fromAddr).not.toContain("via SPERT CFD");
    expect(fromAddr).not.toContain("via SPERT Forecaster");
    expect(fromAddr).not.toContain("via SPERT Story Map");
    expect(fromAddr).not.toContain("via GanttApp");
  });

  it("brands From-line as 'via SPERT Story Map' for spertstorymap " +
    "invitations",
  async () => {
    fakeTx.get.mockResolvedValueOnce(
      inviteSnap({appId: "spertstorymap"}),
    );

    await handler(makeReq());

    const fromAddr = resendSend.mock.calls[0][0].from as string;
    // Plain "SPERT Story Map" (no ®) for suite-wide consistency in email
    // surfaces. The ® continues to appear in the in-app UI, FirstRunBanner,
    // and CHANGELOG.
    expect(fromAddr).toContain("via SPERT Story Map");
    expect(fromAddr).not.toContain("via SPERT AHP");
    expect(fromAddr).not.toContain("via SPERT CFD");
    expect(fromAddr).not.toContain("via SPERT Forecaster");
    expect(fromAddr).not.toContain("via GanttApp");
  });
});

describe("resendInvite when nothing is sent", () => {
  const FAILED = {
    code: "internal",
    message: "Could not resend the invitation right now. Please try again.",
  };

  it("an error from the email service gives the count back", async () => {
    fakeTx.get.mockResolvedValueOnce(inviteSnap({emailSendCount: 1}));
    resendSend.mockResolvedValueOnce({
      data: null,
      error: {name: "internal_server_error", message: "mock failure"},
    });

    await expect(handler(makeReq())).rejects.toMatchObject(FAILED);

    expect(fakeTx.update).toHaveBeenCalledTimes(1);
    expect(invitationsDocUpdate.mock.calls).toEqual([[{
      emailSendCount: "<increment:-1>",
      updatedAt: "<serverTimestamp>",
    }]]);
  });

  it("an email that can't be prepared gives the count back too", async () => {
    // A stored name that is not a text.
    fakeTx.get.mockResolvedValueOnce(
      inviteSnap({emailSendCount: 1, modelName: 42}));

    await expect(handler(makeReq())).rejects.toMatchObject(FAILED);

    expect(resendSend).not.toHaveBeenCalled();
    expect(fakeTx.update).toHaveBeenCalledTimes(1);
    expect(invitationsDocUpdate.mock.calls).toEqual([[{
      emailSendCount: "<increment:-1>",
      updatedAt: "<serverTimestamp>",
    }]]);
  });

  it("says the same if the count can't be given back", async () => {
    fakeTx.get.mockResolvedValueOnce(inviteSnap({emailSendCount: 1}));
    resendSend.mockRejectedValueOnce(new Error("network"));
    invitationsDocUpdate.mockRejectedValueOnce(new Error("gone"));
    await expect(handler(makeReq())).rejects.toMatchObject(FAILED);
  });

  it("if the count can't be stored, no email goes out", async () => {
    fakeDb.runTransaction.mockRejectedValueOnce(new Error("contention"));
    await expect(handler(makeReq())).rejects.toMatchObject(FAILED);
    expect(resendSend).not.toHaveBeenCalled();
    expect(invitationsDocUpdate).not.toHaveBeenCalled();
  });
});

describe("resendInvite urlBase resolution", () => {
  it("uses an allowlisted AHP origin (localhost:5176)", async () => {
    fakeTx.get.mockResolvedValueOnce(inviteSnap());

    (mockedRender as jest.Mock).mockClear();

    await handler(makeReq({origin: "http://localhost:5176"}));

    const calls = (mockedRender as jest.Mock).mock.calls;
    expect(calls.length).toBeGreaterThan(0);
    const element = calls[0][0] as { props: { urlBase: string } };
    expect(element.props.urlBase).toBe("http://localhost:5176");
  });

  it("CFD: uses an allowlisted CFD origin (localhost:3000)", async () => {
    fakeTx.get.mockResolvedValueOnce(inviteSnap({appId: "spertcfd"}));

    (mockedRender as jest.Mock).mockClear();

    await handler(makeReq({origin: "http://localhost:3000"}));

    const calls = (mockedRender as jest.Mock).mock.calls;
    const element = calls[0][0] as { props: { urlBase: string } };
    expect(element.props.urlBase).toBe("http://localhost:3000");
  });

  it("CFD: falls back to CFD prod when the origin is unknown", async () => {
    fakeTx.get.mockResolvedValueOnce(inviteSnap({appId: "spertcfd"}));

    (mockedRender as jest.Mock).mockClear();

    await handler(makeReq({origin: "http://evil.com"}));

    const calls = (mockedRender as jest.Mock).mock.calls;
    const element = calls[0][0] as { props: { urlBase: string } };
    expect(element.props.urlBase).toBe("https://cfd.spertsuite.com");
  });

  it("resolves ganttapp prod URL for unknown origin", async () => {
    fakeTx.get.mockResolvedValueOnce(inviteSnap({appId: "ganttapp"}));

    (mockedRender as jest.Mock).mockClear();

    await handler(makeReq({origin: ""}));

    const calls = (mockedRender as jest.Mock).mock.calls;
    const element = calls[0][0] as { props: { urlBase: string } };
    expect(element.props.urlBase).toBe("https://ganttapp.spertsuite.com");
  });

  it("Forecaster: uses an allowlisted Forecaster origin " +
    "(forecaster.spertsuite.com)", async () => {
    fakeTx.get.mockResolvedValueOnce(
      inviteSnap({appId: "spertforecaster"}),
    );

    (mockedRender as jest.Mock).mockClear();

    await handler(makeReq({origin: "https://forecaster.spertsuite.com"}));

    const calls = (mockedRender as jest.Mock).mock.calls;
    const element = calls[0][0] as { props: { urlBase: string } };
    expect(element.props.urlBase).toBe("https://forecaster.spertsuite.com");
  });

  it("resolves spertforecaster prod URL for unknown origin", async () => {
    fakeTx.get.mockResolvedValueOnce(
      inviteSnap({appId: "spertforecaster"}),
    );

    (mockedRender as jest.Mock).mockClear();

    await handler(makeReq({origin: "http://evil.com"}));

    const calls = (mockedRender as jest.Mock).mock.calls;
    const element = calls[0][0] as { props: { urlBase: string } };
    expect(element.props.urlBase).toBe("https://forecaster.spertsuite.com");
  });

  it("falls back to AHP prod when the origin is unknown", async () => {
    fakeTx.get.mockResolvedValueOnce(inviteSnap());

    (mockedRender as jest.Mock).mockClear();

    await handler(makeReq({origin: "http://evil.com"}));

    const calls = (mockedRender as jest.Mock).mock.calls;
    expect(calls.length).toBeGreaterThan(0);
    const element = calls[0][0] as { props: { urlBase: string } };
    expect(element.props.urlBase).toBe("https://ahp.spertsuite.com");
  });

  it("falls back to AHP prod when the origin header is missing", async () => {
    fakeTx.get.mockResolvedValueOnce(inviteSnap());

    (mockedRender as jest.Mock).mockClear();

    await handler(makeReq());

    const calls = (mockedRender as jest.Mock).mock.calls;
    expect(calls.length).toBeGreaterThan(0);
    const element = calls[0][0] as { props: { urlBase: string } };
    expect(element.props.urlBase).toBe("https://ahp.spertsuite.com");
  });

  it("legacy invitation without appId field defaults to AHP prod", async () => {
    fakeTx.get.mockResolvedValueOnce(inviteSnap({appId: undefined}));

    (mockedRender as jest.Mock).mockClear();

    await handler(makeReq({origin: "http://evil.com"}));

    const calls = (mockedRender as jest.Mock).mock.calls;
    const element = calls[0][0] as { props: { urlBase: string } };
    expect(element.props.urlBase).toBe("https://ahp.spertsuite.com");
  });
});

describe("resendInvite body quoting (v0.29 double-quote regression)", () => {
  // Locks in the v0.29.4 fix: the resend path must pass display-safe
  // (CRLF stripped, NOT RFC 5322-quoted) name values to the body
  // template. The body template supplies the visible quotes around
  // the project name; pre-quoting upstream produced ""…"" in v0.29.
  it("passes a comma-bearing modelName to the template WITHOUT RFC 5322 " +
    "quotes; subject has exactly one pair of literal quotes", async () => {
    fakeTx.get.mockResolvedValueOnce(
      inviteSnap({modelName: "Virtual Art Museum - Thomas, Jenny"}),
    );

    (mockedRender as jest.Mock).mockClear();

    await handler(makeReq());

    const calls = (mockedRender as jest.Mock).mock.calls;
    expect(calls.length).toBeGreaterThan(0);
    const props = (calls[0][0] as { props: Record<string, string> }).props;
    expect(props.modelName).toBe("Virtual Art Museum - Thomas, Jenny");
    expect(props.modelName.startsWith("\"")).toBe(false);
    expect(props.modelName.endsWith("\"")).toBe(false);

    const subject = resendSend.mock.calls[0][0].subject as string;
    expect(subject).toContain("\"Virtual Art Museum - Thomas, Jenny\"");
    expect(subject).not.toContain("\"\"Virtual");
  });
});

describe("resendInvite name normalization", () => {
  it("denormalizes Microsoft 'Last, First Middle' inviterName",
    async () => {
      fakeTx.get.mockResolvedValueOnce(
        inviteSnap({inviterName: "Davis, William W"}),
      );

      await handler(makeReq());

      const fromAddr = resendSend.mock.calls[0][0].from as string;
      // After denormalization the comma is gone, so no RFC 5322 quoting
      // — From line is a clean unquoted display-name.
      expect(fromAddr).toContain("William W Davis");
      expect(fromAddr).not.toContain("Davis,");
      expect(fromAddr).toContain("invitations@spertsuite.com");
    });
});

describe("resendInvite Story Map heading (v2.12.0)", () => {
  const storyMap = Object.keys(APP_NAMES_BY_APP_ID)
    .find((id) => APP_NAMES_BY_APP_ID[id] === "SPERT Story Map") as string;
  // Every render's props, HTML first and then the plain-text part. Both must
  // carry the heading, or the text part goes back to "a SPERT Story Map
  // project" while the HTML is right.
  const renders = () => {
    const calls = (mockedRender as jest.Mock).mock.calls as Array<
      [{props: Record<string, unknown>}, unknown?]>;
    expect(calls.map((c) => c[1])).toEqual([undefined, {plainText: true}]);
    return calls.map((c) => c[0].props);
  };

  it("a resent Story Map invitation gets the new heading", async () => {
    expect(storyMap).toBe("spertstorymap");
    fakeTx.get.mockResolvedValueOnce(inviteSnap({appId: storyMap}));
    (mockedRender as jest.Mock).mockClear();
    await handler(makeReq());
    const heading = "Alice Owner invited you to collaborate in SPERT Story Map";
    expect(renders().map((p) => p.heading)).toEqual([heading, heading]);
  });

  it("another app's resent invitation gets no heading key", async () => {
    fakeTx.get.mockResolvedValueOnce(inviteSnap({appId: "spertcfd"}));
    (mockedRender as jest.Mock).mockClear();
    await handler(makeReq());
    expect(renders().map((p) => "heading" in p)).toEqual([false, false]);
  });
});
