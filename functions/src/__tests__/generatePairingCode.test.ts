// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

// The two callables a browser uses without signing in: generatePairingCode,
// and teardownAiSession's request limit and order of work.

jest.mock("firebase-admin/app", () => ({
  initializeApp: jest.fn(),
  getApps: () => [{}],
}));
jest.mock("firebase-admin/firestore", () => ({
  ...jest.requireActual("firebase-admin/firestore"),
  getFirestore: jest.fn(),
}));
jest.mock("../mcp/pairingCode", () => ({
  ...jest.requireActual("../mcp/pairingCode"),
  mintCode: jest.fn(),
}));

import {getFirestore, Timestamp} from "firebase-admin/firestore";
import type {DocumentData} from "firebase-admin/firestore";
import {generatePairingCode} from "../mcp/pairing";
import {mintCode} from "../mcp/pairingCode";
import {teardownAiSession} from "../mcp/teardown";

const HOUR = 60 * 60 * 1000;
const NOW = Date.parse("2026-12-22T12:00:00Z");
const ago = (ms: number) => Timestamp.fromMillis(NOW - ms);
const LIVE = {createdAt: ago(HOUR), expiresAt: ago(-HOUR)};

// The limiters are module-level, so every test uses session ids of its own.
let nextId = 0;
const newId = () =>
  `00000000-0000-4000-8000-${String(nextId++).padStart(12, "0")}`;

let docs: Map<string, DocumentData>;
let reads: number;
/** The paths read through a transaction. */
let txReads: string[];
/** What a teardown did, in order. */
let steps: string[];
/** Runs once, before the next transaction starts. */
let beforeTransaction: () => Promise<unknown>;

/**
 * A document double over `docs`.
 * @param {string} path The document's path.
 * @return {object} The double.
 */
function docAt(path: string) {
  return {
    path,
    id: path.split("/").pop(),
    get: async () => {
      reads++;
      // Taken now: a snapshot does not change with a later write or delete.
      const data = docs.get(path);
      return {exists: data !== undefined, data: () => data};
    },
    delete: async () => {
      // Takes effect a step later, so a caller that does not wait for it is
      // seen to go on first.
      await Promise.resolve();
      steps.push(`delete ${path}`);
      docs.delete(path);
    },
    collection: (name: string) => ({
      listDocuments: async () => {
        steps.push(`list ${name}`);
        return [...docs.keys()]
          .filter((p) => p.startsWith(`${path}/${name}/`)).map(docAt);
      },
    }),
  };
}

type DocDouble = ReturnType<typeof docAt>;

beforeEach(() => {
  docs = new Map();
  reads = 0;
  txReads = [];
  steps = [];
  beforeTransaction = async () => undefined;
  jest.useFakeTimers({now: NOW});
  let n = 0;
  (mintCode as jest.Mock).mockReset()
    .mockImplementation(() => `CRANE-${String(n++).padStart(10, "0")}`);
  (getFirestore as jest.Mock).mockReturnValue({
    collection: (name: string) => ({
      doc: (id: string) => docAt(`${name}/${id}`),
      where: (field: string, _op: string, value: unknown) => ({
        get: async () => {
          steps.push(`list ${name}`);
          return {docs: [...docs]
            .filter(([p, d]) => p.startsWith(`${name}/`) && d[field] === value)
            .map(([p]) => ({ref: docAt(p)}))};
        },
      }),
    }),
    runTransaction: async (fn: (tx: unknown) => Promise<void>) => {
      const before = beforeTransaction;
      beforeTransaction = async () => undefined;
      await before();
      return fn({
        getAll: (...refs: DocDouble[]) => {
          txReads.push(...refs.map((r) => r.path));
          return Promise.all(refs.map((r) => r.get()));
        },
        set: (ref: DocDouble, data: DocumentData) => docs.set(ref.path, data),
      });
    },
    batch: () => ({
      delete: (ref: DocDouble) => {
        steps.push(`delete ${ref.path}`);
        docs.delete(ref.path);
      },
      commit: async () => undefined,
    }),
  });
});
afterEach(() => jest.useRealTimers());

const call = (fn: typeof generatePairingCode, sessionId?: unknown) =>
  fn.run({data: {sessionId}} as never) as Promise<Record<string, unknown>>;
const refusedWith = (code: string) => expect.objectContaining({code});

describe("generatePairingCode", () => {
  test.each([["missing", undefined], ["malformed", "not-a-session-id"]])(
    "refuses a %s session id before any read", async (_name, id) => {
      await expect(call(generatePairingCode, id))
        .rejects.toEqual(refusedWith("invalid-argument"));
      expect(reads).toBe(0);
    });

  test.each([
    ["no session", null],
    ["a session past its expiry", {...LIVE, expiresAt: ago(1)}],
    ["a session past 30 days", {...LIVE, createdAt: ago(31 * 24 * HOUR)}],
  ])("makes no code for %s", async (_name, session) => {
    const id = newId();
    if (session) docs.set(`anonymous_sessions/${id}`, session);
    await expect(call(generatePairingCode, id))
      .rejects.toEqual(refusedWith("not-found"));
    expect([...docs.keys()]).toEqual(session ? [`anonymous_sessions/${id}`] : []);
  });

  test("makes no code when a teardown ends the session just before the " +
    "code is stored", async () => {
    const id = newId();
    docs.set(`anonymous_sessions/${id}`, LIVE);
    beforeTransaction = () => call(
      teardownAiSession as typeof generatePairingCode, id);
    await expect(call(generatePairingCode, id))
      .rejects.toEqual(refusedWith("not-found"));
    expect(steps).toContain(`delete anonymous_sessions/${id}`);
    // A read made beside the transaction would not hold against a teardown.
    expect(txReads).toContain(`anonymous_sessions/${id}`);
    expect(docs.size).toBe(0);
  });

  test("stores an unused code for the session, good for 15 minutes",
    async () => {
      const id = newId();
      docs.set(`anonymous_sessions/${id}`, LIVE);
      const expiresAt = new Date(NOW + 15 * 60_000);
      expect(await call(generatePairingCode, id)).toEqual({
        code: "CRANE-0000000000", expiresAt: expiresAt.toISOString(),
      });
      expect(docs.get("pairing_codes/CRANE-0000000000")).toMatchObject({
        sessionId: id, expiresAt, used: false,
      });
    });

  test("tries again when the code is another session's live one", async () => {
    const id = newId();
    docs.set(`anonymous_sessions/${id}`, LIVE);
    const taken = {sessionId: "other", used: false, expiresAt: ago(-HOUR)};
    docs.set("pairing_codes/CRANE-0000000000", taken);
    const reply = await call(generatePairingCode, id);
    expect(reply.code).toBe("CRANE-0000000001");
    expect(docs.get("pairing_codes/CRANE-0000000000")).toBe(taken);
  });
});

describe.each([
  ["generatePairingCode", generatePairingCode],
  ["teardownAiSession", teardownAiSession as typeof generatePairingCode],
])("%s: 10 requests a minute for one session", (_name, fn) => {
  test("refuses the 11th before any read, and no other session's",
    async () => {
      const [id, other] = [newId(), newId()];
      const start = () => {
        docs.set(`anonymous_sessions/${id}`, LIVE);
        docs.set(`anonymous_sessions/${other}`, LIVE);
      };
      for (let i = 0; i < 10; i++) {
        start();
        await call(fn, id);
      }
      start();
      reads = 0;
      await expect(call(fn, id))
        .rejects.toEqual(refusedWith("resource-exhausted"));
      expect(reads).toBe(0);
      expect(docs.has(`anonymous_sessions/${id}`)).toBe(true);
      await expect(call(fn, other)).resolves.toBeDefined();
      jest.setSystemTime(NOW + 60_001);
      await expect(call(fn, id)).resolves.toBeDefined();
    });
});

describe("teardownAiSession", () => {
  test("has deleted the session document before it lists anything", async () => {
    const id = newId();
    const root = `anonymous_sessions/${id}`;
    docs.set(root, LIVE);
    docs.set(`${root}/ops/o1`, {seq: 1});
    docs.set(`${root}/snapshot/current`, {product: {}});
    docs.set("pairing_codes/CRANE-1", {sessionId: id});
    docs.set("pairing_codes/CRANE-2", {sessionId: "other"});
    expect(await call(teardownAiSession as typeof generatePairingCode, id))
      .toEqual({status: "ok", deletedDocs: 4});
    expect(steps[0]).toBe(`delete ${root}`);
    expect(steps.slice(1, 4).sort()).toEqual(
      ["list ops", "list pairing_codes", "list snapshot"]);
    expect(steps.slice(4).sort()).toEqual([
      `delete ${root}/ops/o1`, `delete ${root}/snapshot/current`,
      "delete pairing_codes/CRANE-1",
    ]);
    expect([...docs.keys()]).toEqual(["pairing_codes/CRANE-2"]);
  });
});
