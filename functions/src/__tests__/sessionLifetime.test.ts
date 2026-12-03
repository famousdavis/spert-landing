// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

// AI-4 (MCP 1.19.4): a Connect AI session ends SESSION_MAX_AGE_DAYS after
// its createdAt, however recently it was used. Before this, every AI request
// moved expiresAt seven days on, so a session an AI kept using never ended.
// The case that matters most is "old createdAt, expiresAt still ahead": that
// is exactly the session the old check let through.

import {Timestamp} from "firebase-admin/firestore";
import type {DocumentData} from "firebase-admin/firestore";
import {
  SESSION_MAX_AGE_DAYS,
  getSession,
  isSessionLive,
  sessionHardLimit,
  writeOpBatch,
} from "../mcp/session";

const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date("2026-11-29T12:00:00Z");
const ago = (ms: number): Timestamp => Timestamp.fromMillis(NOW.getTime() - ms);
const ahead = (ms: number): Timestamp =>
  Timestamp.fromMillis(NOW.getTime() + ms);

/**
 * A Firestore double serving one session document to get() and to a
 * transaction, counting op-log writes.
 * @param {DocumentData} data The session document.
 * @return {object} The double and an opWrites() counter.
 */
function fakeDb(data: DocumentData): {db: unknown; opWrites: () => number} {
  let opWrites = 0;
  const snap = {exists: true, data: () => data};
  const docRef = {
    get: async () => snap,
    collection: () => ({doc: () => docRef}),
  };
  const db = {
    collection: () => ({doc: () => docRef}),
    runTransaction: async (
      fn: (tx: unknown) => Promise<unknown>,
    ): Promise<unknown> =>
      fn({
        get: async () => snap,
        update: () => undefined,
        set: () => {
          opWrites++;
        },
      }),
  };
  return {db, opWrites: () => opWrites};
}

describe("the hard limit is 30 days from createdAt", () => {
  test("the constant is 30 (the rules and the sweep carry the same number)", () => {
    expect(SESSION_MAX_AGE_DAYS).toBe(30);
  });

  test("sessionHardLimit is createdAt + 30 days", () => {
    const created = ago(5 * DAY);
    expect(sessionHardLimit({createdAt: created})?.getTime()).toBe(
      created.toMillis() + 30 * DAY,
    );
  });

  test.each([
    ["a missing createdAt", {}],
    ["a string createdAt", {createdAt: "2026-11-01T00:00:00Z"}],
    ["a number createdAt", {createdAt: 0}],
    ["a null createdAt", {createdAt: null}],
  ])("sessionHardLimit is null for %s", (_name, data) => {
    expect(sessionHardLimit(data)).toBeNull();
  });
});

describe("isSessionLive", () => {
  test("an hour-old session with no expiresAt is live", () => {
    expect(isSessionLive({createdAt: ago(60 * 60 * 1000)}, NOW)).toBe(true);
  });

  test("a session one minute short of 30 days, still in use, is live", () => {
    const data = {createdAt: ago(30 * DAY - 60 * 1000), expiresAt: ahead(7 * DAY)};
    expect(isSessionLive(data, NOW)).toBe(true);
  });

  test("at exactly 30 days it has ended", () => {
    expect(isSessionLive({createdAt: ago(30 * DAY), expiresAt: ahead(7 * DAY)}, NOW))
      .toBe(false);
  });

  test("a 31-day-old session an AI kept using has ended (the AI-4 case)", () => {
    // expiresAt ahead is what the old check looked at, and all it looked at.
    const data = {createdAt: ago(31 * DAY), expiresAt: ahead(6 * DAY)};
    expect(isSessionLive(data, NOW)).toBe(false);
  });

  test("a young session past its expiresAt has ended, as before", () => {
    expect(isSessionLive({createdAt: ago(DAY), expiresAt: ago(1000)}, NOW))
      .toBe(false);
  });

  test("a session with no createdAt has ended (fail closed)", () => {
    expect(isSessionLive({expiresAt: ahead(DAY)}, NOW)).toBe(false);
  });
});

describe("getSession and writeOpBatch refuse a session past its limit", () => {
  beforeEach(() => {
    jest.useFakeTimers({now: NOW});
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  const OLD = {
    createdAt: ago(31 * DAY),
    expiresAt: ahead(6 * DAY),
    consentWrite: true,
    lastSeq: 3,
  };

  test("getSession serves a young session (control)", async () => {
    const {db} = fakeDb({...OLD, createdAt: ago(DAY)});
    expect(await getSession(db as never, "s")).not.toBeNull();
  });

  test("getSession treats a 31-day-old session as absent", async () => {
    const {db} = fakeDb(OLD);
    expect(await getSession(db as never, "s")).toBeNull();
  });

  test("writeOpBatch writes to a young session (control)", async () => {
    const {db, opWrites} = fakeDb({...OLD, createdAt: ago(DAY)});
    await writeOpBatch(db as never, "s", [{op: "x", payload: {}}]);
    expect(opWrites()).toBe(1);
  });

  test("writeOpBatch refuses a 31-day-old session and writes no ops", async () => {
    const {db, opWrites} = fakeDb(OLD);
    await expect(
      writeOpBatch(db as never, "s", [{op: "x", payload: {}}]),
    ).rejects.toThrow("session_not_found");
    expect(opWrites()).toBe(0);
  });
});
