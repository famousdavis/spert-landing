// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

// resolve_session_code is an unexported inline closure registered via
// server.tool() inside registerSharedSessionTools. These tests use a capture
// shim: a fake McpServer records each tool handler by name, then we call
// the resolve_session_code handler directly with a configurable mock db.
//
// The db double serves one code, one session and the session's other codes to
// the claim transaction, and records its writes. The same behaviour against a
// real Firestore, with the token used afterwards, is in
// functions/emulator-tests/.

jest.mock("firebase-functions/logger", () => ({
  warn: jest.fn(),
  info: jest.fn(),
  error: jest.fn(),
  log: jest.fn(),
  debug: jest.fn(),
}));

import {hashToken} from "../mcp/session";
import {registerSharedSessionTools} from "../mcp/tools/shared";
import {Timestamp} from "firebase-admin/firestore";
import {mintCode} from "../mcp/pairingCode";

type ToolResult = {content: Array<{type: string; text: string}>};
type Handler = (args: {code: string}) => Promise<ToolResult>;
type Data = Record<string, unknown>;
type Write = [string, string, Data?];

/**
 * A db double for the claim transaction. It throws on a read after a write,
 * as Firestore does.
 * @param {object} opts The code, the session, and other codes' ids.
 * @return {{db: object, writes: Array}} The double and the writes made.
 */
function makeDb(opts: {
  code?: Data;
  session?: Data;
  siblings?: string[];
  fails?: Error;
}): {db: object; writes: Write[]} {
  const writes: Write[] = [];
  const tx = {
    get: async (ref: {path?: string}) => {
      if (opts.fails) throw opts.fails;
      if (writes.length) throw new Error("read after write");
      if (!ref.path) {
        return {docs: (opts.siblings ?? []).map((id) => (
          {id, ref: {path: `pairing_codes/${id}`}}))};
      }
      const isCode = ref.path.startsWith("pairing_codes/");
      return {data: () => isCode ? opts.code : opts.session};
    },
    update: (ref: {path: string}, data: Data) => {
      writes.push(["update", ref.path, data]);
    },
    delete: (ref: {path: string}) => {
      writes.push(["delete", ref.path]);
    },
  };
  const db = {
    collection: (name: string) => ({
      doc: (id: string) => ({path: `${name}/${id}`}),
      where: () => ({}),
    }),
    runTransaction: async (fn: (t: typeof tx) => unknown) => fn(tx),
  };
  return {db, writes};
}

/**
 * Register the shared session tools against a capturing fake McpServer and
 * return the resolve_session_code handler bound to the given db.
 * @param {object} db Mock db injected into registerSharedSessionTools.
 * @return {Handler} The resolve_session_code tool handler.
 */
function resolveHandler(db: object): Handler {
  const handlers: Record<string, Handler> = {};
  const fakeServer = {
    tool: (...toolArgs: unknown[]) => {
      const name = toolArgs[0] as string;
      handlers[name] = toolArgs[toolArgs.length - 1] as Handler;
    },
  };
  registerSharedSessionTools(
    fakeServer as unknown as Parameters<typeof registerSharedSessionTools>[0],
    db as Parameters<typeof registerSharedSessionTools>[1],
  );
  return handlers["resolve_session_code"];
}

/**
 * Invoke the resolve_session_code handler and parse its JSON payload.
 * @param {object} db Mock db for the handler.
 * @param {string} code The pairing code argument.
 * @return {Promise<Record<string, unknown>>} The parsed response body.
 */
async function call(
  db: object,
  code: string,
): Promise<Record<string, unknown>> {
  const result = await resolveHandler(db)({code});
  return JSON.parse(result.content[0].text);
}

const FUTURE = {toDate: () => new Date(Date.now() + 60_000)};
const PAST = {toDate: () => new Date(Date.now() - 60_000)};
const SID = "11111111-1111-1111-1111-111111111111";
const SUCCESS_MSG =
  "Session resolved. Call get_session_info to learn what is open. Use this " +
  "sessionId from now on. Any earlier one stops working.";
const NEW_CODE = "Ask the user to close and reopen the AI panel in their " +
  "SPERT Suite app and give you the new code.";
const USED_EXPIRED = "This code was already used, and a used code stops " +
  "working about a minute after that. Ask the user to close and reopen the " +
  "AI panel in their SPERT Suite app and give you the new code.";
const ENDED = "The session behind this code has ended. Ask the user to open " +
  "the AI panel in their SPERT Suite app (the button reads AI or Connect AI) " +
  "and give you a new code.";
const DISCONNECTED = " An assistant or chat paired earlier is now " +
  "disconnected. If the user doesn't recognise it, tell them.";
const LIVE = {createdAt: {toDate: () => new Date(Date.now() - 3_600_000)}};
const CODE = "CRANE-0384216791";

describe("resolve_session_code", () => {
  test.each([
    ["an unknown code", undefined, "code_not_found", NEW_CODE],
    ["an expired unused code", {expiresAt: PAST, used: false}, "code_expired",
      NEW_CODE],
    ["an expired used code", {expiresAt: PAST, used: true}, "code_expired",
      USED_EXPIRED],
    ["a code with no expiresAt", {used: false}, "code_expired", NEW_CODE],
    ["a malformed expiresAt", {expiresAt: "2026-01-01"}, "code_expired",
      NEW_CODE],
    ["a code naming no session", {expiresAt: FUTURE}, "session_not_found",
      ENDED],
  ])("refuses %s and writes nothing", async (_name, code, error, message) => {
    const {db, writes} = makeDb({
      code: code && {sessionId: _name.includes("naming") ? undefined : SID,
        ...code},
      session: LIVE,
    });
    const body = await call(db, CODE);
    expect(body).toEqual({status: "error", error, message});
    expect(writes).toEqual([]);
  });

  test.each([
    ["gone", undefined],
    ["past its expiresAt", {...LIVE, expiresAt: PAST}],
    ["past its hard limit", {createdAt: {toDate: () => new Date(0)}}],
  ])("a session that is %s refuses the claim and leaves the code unused",
    async (_name, session) => {
      const {db, writes} = makeDb({
        code: {expiresAt: FUTURE, used: false, sessionId: SID}, session,
      });
      expect(await call(db, CODE)).toEqual(
        {status: "error", error: "session_not_found", message: ENDED});
      expect(writes).toEqual([]);
    });

  test("first use: a new token, its hash stored, a 60 s window, and the " +
    "session's other codes deleted", async () => {
    const {db, writes} = makeDb({
      code: {expiresAt: FUTURE, used: false, sessionId: SID},
      session: {...LIVE, tokenHash: "old"},
      siblings: [CODE, "OTTER-1111111111"],
    });
    const before = Date.now();
    const body = await call(db, CODE.toLowerCase());
    expect([body.status, body.message])
      .toEqual(["ok", SUCCESS_MSG + DISCONNECTED]);
    expect(body.sessionId).toMatch(/^[0-9a-f-]{36}$/);
    expect(body.sessionId).not.toBe(SID);
    expect(writes).toEqual([
      ["update", `pairing_codes/${CODE}`,
        {used: true, expiresAt: expect.any(Timestamp)}],
      ["update", `anonymous_sessions/${SID}`, {
        tokenHash: hashToken(body.sessionId as string),
        prevTokenHash: "old",
      }],
      ["delete", "pairing_codes/OTTER-1111111111"],
    ]);
    const expiry = (writes[0][2]?.expiresAt as Timestamp).toMillis();
    expect(expiry).toBeGreaterThanOrEqual(before + 60_000);
    expect(expiry).toBeLessThanOrEqual(Date.now() + 60_000);
  });

  test("a retry within the window: another new token, and the code is not " +
    "written again", async () => {
    const {db, writes} = makeDb({
      code: {expiresAt: FUTURE, used: true, sessionId: SID}, session: LIVE,
    });
    const body = await call(db, CODE);
    expect(body.status).toBe("ok");
    expect(writes).toEqual([["update", `anonymous_sessions/${SID}`, {
      tokenHash: hashToken(body.sessionId as string), prevTokenHash: null,
    }]]);
  });

  test.each([
    ["the session's first pairing", false, undefined, ""],
    ["a new code that replaces a token", false, "old", DISCONNECTED],
    ["a second resolve of the same code", true, "old", ""],
  ])("%s: whether the reply says an earlier assistant is disconnected",
    async (_name, used, tokenHash, extra) => {
      const {db} = makeDb({
        code: {expiresAt: FUTURE, used, sessionId: SID},
        session: tokenHash ? {...LIVE, tokenHash} : LIVE,
      });
      expect((await call(db, CODE)).message).toBe(SUCCESS_MSG + extra);
    });

  describe("a transaction Firestore has already closed", () => {
    const refusal = (text: string) =>
      Object.assign(new Error(`3 INVALID_ARGUMENT: ${text}`), {code: 3});
    const CLOSED = "Transaction is invalid or closed.";

    /**
     * Claim a code while the given errors are thrown, one per run.
     * @param {string} where The step that fails: a read, or the commit.
     * @param {Error[]} errors The errors, in order.
     * @return {Promise<object>} The reply and how many runs it took.
     */
    async function claimWith(where: "read" | "commit", errors: Error[]) {
      const left = [...errors];
      let runs = 0;
      const opts = {
        code: {expiresAt: FUTURE, used: false, sessionId: SID}, session: LIVE,
      };
      const {db} = makeDb(opts);
      const run = async (fn: (t: unknown) => unknown) => {
        runs++;
        const fails = left.shift();
        const once = makeDb(where === "read" ? {...opts, fails} : opts).db as
          {runTransaction: (f: typeof fn) => Promise<unknown>};
        const result = await once.runTransaction(fn);
        if (fails) throw fails;
        return result;
      };
      const body = await call({...db, runTransaction: run}, CODE);
      return {body, runs};
    }
    const FAILED = {
      status: "error", error: "internal", message: "Temporary error; retry.",
    };

    test("on a read: the claim is run again and gives a token", async () => {
      const {body, runs} = await claimWith("read", [refusal(CLOSED)]);
      expect([body.status, runs]).toEqual(["ok", 2]);
      expect(body.sessionId).toMatch(/^[0-9a-f-]{36}$/);
    });

    test("on a read every time: three runs, then the fixed sentence",
      async () => {
        const always = Array.from({length: 9}, () => refusal(CLOSED));
        expect(await claimWith("read", always))
          .toEqual({body: FAILED, runs: 3});
      });

    test("on the commit: not run again", async () => {
      expect(await claimWith("commit", [refusal(CLOSED)]))
        .toEqual({body: FAILED, runs: 1});
    });

    test("any other refusal of a read: not run again", async () => {
      expect(await claimWith("read", [refusal("something else")]))
        .toEqual({body: FAILED, runs: 1});
    });
  });

  test("a Firestore error gets the fixed sentence", async () => {
    const {db} = makeDb({fails: new Error(`5 NOT_FOUND: ${SID}`)});
    expect(await call(db, CODE)).toEqual({
      status: "error", error: "internal", message: "Temporary error; retry.",
    });
  });
});

describe("pairing-code format (AI-1)", () => {
  /** The zod schema resolve_session_code registers for its `code` input. */
  function codeSchema(): {safeParse: (v: unknown) => {success: boolean}} {
    let schema: {code: {safeParse: (v: unknown) => {success: boolean}}} |
      undefined;
    const fakeServer = {
      tool: (...toolArgs: unknown[]) => {
        if (toolArgs[0] === "resolve_session_code") {
          schema = toolArgs[2] as typeof schema;
        }
      },
    };
    registerSharedSessionTools(
      fakeServer as unknown as Parameters<typeof registerSharedSessionTools>[0],
      {} as Parameters<typeof registerSharedSessionTools>[1],
    );
    if (!schema) throw new Error("resolve_session_code not registered");
    return schema.code;
  }

  test("every minted code is WORD-10-digit and passes the resolver", () => {
    const schema = codeSchema();
    for (let i = 0; i < 500; i++) {
      const code = mintCode();
      expect(code).toMatch(/^[A-Z]+-\d{10}$/);
      expect(schema.safeParse(code).success).toBe(true);
    }
  });

  test("resolver accepts the new shape, case-insensitively", () => {
    const schema = codeSchema();
    expect(schema.safeParse("CRANE-0384216791").success).toBe(true);
    expect(schema.safeParse("crane-0384216791").success).toBe(true);
  });

  test("resolver rejects the retired WORD-4-digit shape (v2.6.4)", () => {
    expect(codeSchema().safeParse("CRANE-7842").success).toBe(false);
    expect(codeSchema().safeParse("crane-7842").success).toBe(false);
  });

  test("resolver rejects every other shape", () => {
    const schema = codeSchema();
    for (const bad of [
      "CRANE-038421", "CRANE-12345678901", "CRANE-MAPLE-038421",
      "CRANE 0384216791", "CRANE-", "-0384216791", "", "CRANE-78a2",
    ]) {
      expect(schema.safeParse(bad).success).toBe(false);
    }
  });
});
