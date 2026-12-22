// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

// Which address the per-address limit counts by: the entry the platform wrote,
// which is the last one. First the choice alone, then the real handler with
// the real limiter. In the handler tests Firestore is a sentinel, so a request
// that gets past the limit rejects with SENTINEL and one that does not is a
// 429. The clock is fixed, so no window ends during a test.

const SENTINEL = "reached MCP server setup";

jest.mock("firebase-functions/v2/https", () => ({
  onRequest: (_opts: unknown, handler: unknown) => handler,
}));
jest.mock("firebase-admin/app", () => ({
  getApps: () => [{}],
  initializeApp: jest.fn(),
}));
jest.mock("firebase-admin/firestore", () => ({
  getFirestore: jest.fn(() => {
    throw new Error(SENTINEL);
  }),
}));

import {clientAddress} from "../mcp/clientAddress";
import {mcpSpertSuite} from "../mcp/index";

describe("clientAddress", () => {
  test.each<[string, string | string[] | undefined, string]>([
    ["one entry", "203.0.113.7", "203.0.113.7"],
    ["the last of three", "a, b, c", "c"],
    ["no spaces, and an empty last entry", "a,b, ", "b"],
    ["an array", ["a, b", "c"], "c"],
    ["no header", undefined, "socket"],
    ["an empty header", "", "socket"],
  ])("%s", (_name, header, expected) => {
    expect(clientAddress(header, "socket")).toBe(expected);
  });

  test("\"unknown\" with neither a header nor a socket address", () => {
    expect(clientAddress(undefined, undefined)).toBe("unknown");
  });
});

describe("the handler's limit of 150 requests a minute", () => {
  beforeEach(() => jest.useFakeTimers({now: 0}));
  afterEach(() => jest.useRealTimers());

  /**
   * One POST, as the function sees it.
   * @param {string} forwardedFor The X-Forwarded-For header.
   * @return {Promise<string>} "passed" or the status code.
   */
  async function post(forwardedFor: string): Promise<string> {
    let status = 0;
    const res = {
      status: (s: number) => {
        status = s;
        return res;
      },
      json: () => res,
      set: () => res,
    };
    const req = {
      method: "POST", headers: {"x-forwarded-for": forwardedFor},
      socket: {remoteAddress: "10.0.0.1"}, body: {},
    };
    try {
      await (mcpSpertSuite as unknown as
        (q: unknown, s: unknown) => Promise<void>)(req, res);
    } catch (e: unknown) {
      if ((e as Error).message === SENTINEL) return "passed";
      throw e;
    }
    return String(status);
  }

  test("holds a caller whose first entry differs on every request", async () => {
    for (let i = 0; i < 150; i++) {
      expect(await post(`10.1.0.${i}, 198.51.100.9`)).toBe("passed");
    }
    expect(await post("10.1.0.150, 198.51.100.9")).toBe("429");
    expect(await post("198.51.100.9")).toBe("429");
  });

  test("a caller who writes another address first spends only its own",
    async () => {
      for (let i = 0; i < 150; i++) {
        expect(await post("192.0.2.50, 198.51.100.77")).toBe("passed");
      }
      expect(await post("192.0.2.50, 198.51.100.77")).toBe("429");
      expect(await post("192.0.2.50")).toBe("passed");
    });
});
