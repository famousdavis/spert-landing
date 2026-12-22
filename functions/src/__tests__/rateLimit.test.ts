// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

import {
  checkIpRateLimit,
  checkLimit,
  checkPairingCodeLimit,
  checkSessionWriteLimit,
  checkTeardownLimit,
  MAX_KEYS,
} from "../mcp/rateLimit";

// The counters are module-level Maps, so each test uses unique keys to
// avoid cross-test contamination within a single file run.
describe("rate limiting", () => {
  test("allows 150 IP requests per window, blocks the 151st", () => {
    const ip = "203.0.113.1";
    for (let i = 0; i < 150; i++) {
      expect(checkIpRateLimit(ip)).toBe(true);
    }
    expect(checkIpRateLimit(ip)).toBe(false);
  });

  test("allows 100 session writes per window, blocks the 101st", () => {
    const sid = "session-under-test";
    for (let i = 0; i < 100; i++) {
      expect(checkSessionWriteLimit(sid)).toBe(true);
    }
    expect(checkSessionWriteLimit(sid)).toBe(false);
  });

  test("tracks identities independently", () => {
    const a = "203.0.113.2";
    const b = "203.0.113.3";
    for (let i = 0; i < 150; i++) checkIpRateLimit(a);
    expect(checkIpRateLimit(a)).toBe(false);
    expect(checkIpRateLimit(b)).toBe(true);
  });
});

describe("what a counter keeps", () => {
  type Counter = Parameters<typeof checkLimit>[0];
  const at = (ms: number) => jest.setSystemTime(ms);

  beforeEach(() => jest.useFakeTimers({now: 0}));
  afterEach(() => jest.useRealTimers());

  test("drops entries whose window has passed, and only those", () => {
    const map: Counter = new Map();
    checkLimit(map, "a", 5);
    checkLimit(map, "b", 5);
    at(30_000);
    checkLimit(map, "c", 5);
    at(60_001);
    checkLimit(map, "d", 5);
    expect([...map.keys()]).toEqual(["c", "d"]);
  });

  test("at the cap, accepts a new key and drops the oldest window", () => {
    const map: Counter = new Map();
    for (let i = 0; i < MAX_KEYS; i++) checkLimit(map, `k${i}`, 5);
    expect(map.size).toBe(MAX_KEYS);
    expect(checkLimit(map, "new", 5)).toBe(true);
    expect(map.size).toBe(MAX_KEYS);
    expect(map.has("k0")).toBe(false);
    expect(map.has("k1")).toBe(true);
    expect(map.has("new")).toBe(true);
  });

  test("a key that began a new window and reached its limit is not evicted " +
    "in its old place", () => {
    // The clock steps back once, so "x" shields the entries behind it and
    // "busy" is still in the map when its next window begins.
    const map: Counter = new Map();
    at(100_000);
    checkLimit(map, "x", 5);
    at(50_000);
    checkLimit(map, "busy", 5);
    for (let i = 0; i < MAX_KEYS - 2; i++) checkLimit(map, `k${i}`, 5);
    at(111_000);
    for (let i = 0; i < 5; i++) expect(checkLimit(map, "busy", 5)).toBe(true);
    checkLimit(map, "new1", 5);
    checkLimit(map, "new2", 5);
    expect(checkLimit(map, "busy", 5)).toBe(false);
  });

  test("two long addresses that share a prefix are counted apart", () => {
    const prefix = "a".repeat(4096);
    for (let i = 0; i < 150; i++) checkIpRateLimit(prefix + "1");
    expect(checkIpRateLimit(prefix + "1")).toBe(false);
    expect(checkIpRateLimit(prefix + "2")).toBe(true);
  });

  test("pairing codes and teardowns: 10 a minute each, counted apart", () => {
    for (const check of [checkPairingCodeLimit, checkTeardownLimit]) {
      for (let i = 0; i < 10; i++) expect(check("one-session")).toBe(true);
      expect(check("one-session")).toBe(false);
      expect(check("another-session")).toBe(true);
    }
    at(60_001);
    expect(checkPairingCodeLimit("one-session")).toBe(true);
  });
});
