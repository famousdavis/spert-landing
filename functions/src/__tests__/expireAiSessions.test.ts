// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

// AI-4: the hourly sweep that deletes Connect AI sessions older than
// SESSION_MAX_AGE_DAYS, with their op and snapshot documents and their pairing
// codes. It is what lets an app that reuses a stored session start a fresh one.

import {Timestamp} from "firebase-admin/firestore";

const batchDelete = jest.fn();
const batchCommit = jest.fn().mockResolvedValue(undefined);

const queryChain = {
  where: jest.fn().mockReturnThis(),
  limit: jest.fn().mockReturnThis(),
  get: jest.fn(),
};

const sessionDelete = jest.fn();
/** The pairing codes stored for a session id: one, named after it. */
const codesQuery = {
  where: (_field: string, _op: string, id: string) => ({
    get: async () => ({docs: [{ref: {id: `${id}-code`}}]}),
  }),
};

const fakeDb = {
  collection: jest.fn((name: string) =>
    name === "pairing_codes" ? codesQuery : queryChain),
  batch: jest.fn(() => ({delete: batchDelete, commit: batchCommit})),
};

jest.mock("firebase-admin/firestore", () => {
  const actual = jest.requireActual("firebase-admin/firestore");
  return {...actual, getFirestore: jest.fn(() => fakeDb)};
});

import {expireAiSessions, SWEEP_LIMIT} from "../mcp/expireAiSessions";

const handler = (
  expireAiSessions as unknown as {run: (event: unknown) => Promise<void>}
).run;

/**
 * A session document ref with `ops` op docs and one snapshot doc.
 * @param {string} id Session id.
 * @param {number} ops How many op docs it holds.
 * @return {object} The ref.
 */
function sessionRef(id: string, ops: number): object {
  return {
    id,
    delete: async () => sessionDelete(id),
    collection: (name: string) => ({
      listDocuments: async () =>
        name === "ops" ?
          Array.from({length: ops}, (_, i) => ({id: `${id}-op${i}`})) :
          [{id: `${id}-snapshot`}],
    }),
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  batchCommit.mockResolvedValue(undefined);
});

describe("expireAiSessions", () => {
  it("queries anonymous_sessions for createdAt older than 30 days, bounded", async () => {
    queryChain.get.mockResolvedValueOnce({size: 0, docs: []});
    const before = Date.now();
    await handler({});
    expect(fakeDb.collection).toHaveBeenCalledWith("anonymous_sessions");
    expect(queryChain.where).toHaveBeenCalledTimes(1);
    const [field, op, cutoff] = queryChain.where.mock.calls[0];
    expect(field).toBe("createdAt");
    expect(op).toBe("<");
    expect(cutoff).toBeInstanceOf(Timestamp);
    const age = before - (cutoff as Timestamp).toMillis();
    expect(Math.abs(age - 30 * 24 * 60 * 60 * 1000)).toBeLessThan(5000);
    expect(queryChain.limit).toHaveBeenCalledWith(SWEEP_LIMIT);
  });

  it("deletes each matched session with its ops, snapshot and codes", async () => {
    const a = sessionRef("a", 2);
    const b = sessionRef("b", 0);
    queryChain.get.mockResolvedValueOnce({size: 2, docs: [{ref: a}, {ref: b}]});
    await handler({});
    expect(sessionDelete.mock.calls).toEqual([["a"], ["b"]]);
    const deleted = batchDelete.mock.calls.map((c) => c[0]);
    expect(deleted.map((r: {id: string}) => r.id).sort()).toEqual([
      "a-code", "a-op0", "a-op1", "a-snapshot", "b-code", "b-snapshot",
    ]);
  });

  it("deletes nothing when no session is past the limit", async () => {
    queryChain.get.mockResolvedValueOnce({size: 0, docs: []});
    await handler({});
    expect(sessionDelete).not.toHaveBeenCalled();
    expect(batchDelete).not.toHaveBeenCalled();
  });
});
