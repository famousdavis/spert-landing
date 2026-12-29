// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

// MCP 1.21.3: Connect AI limits the size of a request. mcpSpertSuite answers
// 413 when a body holds more than 1,000 object keys and array elements in
// total. Only what is inside params.arguments of a tools/call is left out: it
// has its own limit, held by toolInputElements.test.ts.
//
// getFirestore is the handler's first step after this check, so a sentinel
// thrown from it proves a request got past, as in mcpBatchReject.test.ts. The
// numbers are written out rather than read from the source, so a changed
// limit fails here.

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
jest.mock("../mcp/rateLimit", () => ({
  checkIpRateLimit: jest.fn(() => true),
}));

import {getFirestore} from "firebase-admin/firestore";
import {mcpSpertSuite} from "../mcp/index";
import {isRequestTooLarge} from "../mcp/requestSize";

type Res = {
  status: jest.Mock;
  json: jest.Mock;
  set: jest.Mock;
};

/**
 * Invoke the handler with a POST carrying the given body.
 * @param {unknown} body The parsed JSON body.
 * @return {Promise<Res>} The fake response, and whether setup was reached.
 */
async function post(body: unknown): Promise<{res: Res; passed: boolean}> {
  (getFirestore as jest.Mock).mockClear();
  const res = {} as Res;
  res.status = jest.fn(() => res);
  res.json = jest.fn(() => res);
  res.set = jest.fn(() => res);
  const req = {
    method: "POST",
    headers: {"x-forwarded-for": "203.0.113.7"},
    socket: {remoteAddress: "203.0.113.7"},
    body,
  };
  try {
    await (mcpSpertSuite as unknown as
      (q: unknown, s: unknown) => Promise<void>)(req, res);
  } catch (e) {
    if ((e as Error).message !== SENTINEL) throw e;
    return {res, passed: true};
  }
  return {res, passed: false};
}

/**
 * Expect a body to be answered 413 before any server setup.
 * @param {unknown} body The parsed JSON body.
 */
async function expectRefused(body: unknown): Promise<void> {
  const {res, passed} = await post(body);
  expect(passed).toBe(false);
  expect(res.status.mock.calls).toEqual([[413]]);
  expect(res.json.mock.calls).toEqual([[{error: "Request is too large"}]]);
  expect(getFirestore).not.toHaveBeenCalled();
}

/**
 * Expect a body to get past the check with nothing sent.
 * @param {unknown} body The parsed JSON body.
 */
async function expectAccepted(body: unknown): Promise<void> {
  const {res, passed} = await post(body);
  expect(passed).toBe(true);
  expect(res.status).not.toHaveBeenCalled();
}

const list = (n: number): number[] => Array.from({length: n}, () => 0);
const record = (n: number): Record<string, number> =>
  Object.fromEntries(list(n).map((v, i) => [`k${i}`, v]));

// 4 keys at the top, 3 in params, 2 in clientInfo: 9 with no extras.
const initialize = (
  clientInfo: object = {}, capabilities: object = {}, params: object = {},
) => ({
  jsonrpc: "2.0",
  id: 1,
  method: "initialize",
  params: {
    protocolVersion: "2025-06-18",
    capabilities,
    clientInfo: {name: "test", version: "0", ...clientInfo},
    ...params,
  },
});

// 4 keys at the top and 2 in params: 6 with no extras.
const toolCall = (args: object, params: object = {}) => ({
  jsonrpc: "2.0",
  id: 1,
  method: "tools/call",
  params: {name: "resolve_session_code", arguments: args, ...params},
});

describe("Connect AI limits the size of a request", () => {
  it("control: ordinary requests get past the check", async () => {
    await expectAccepted(initialize());
    await expectAccepted(toolCall({code: "CRANE-0384216791"}));
    await expectAccepted({jsonrpc: "2.0", id: 1, method: "tools/list"});
  });

  it("refuses oversized clientInfo.icons", async () => {
    await expectRefused(initialize({icons: list(5_000)}));
  });

  it("refuses oversized capabilities.experimental", async () => {
    await expectRefused(initialize({}, {experimental: record(5_000)}));
  });

  it("refuses an oversized _meta on a tools/call", async () => {
    await expectRefused(toolCall({}, {_meta: {items: list(5_000)}}));
  });

  it("counts \"arguments\" on a method other than tools/call", async () => {
    await expectRefused(initialize({}, {}, {arguments: record(5_000)}));
  });

  it("counts \"arguments\" outside params on a tools/call", async () => {
    await expectRefused({...toolCall({}), arguments: record(5_000)});
    await expectRefused(toolCall({}, {_meta: {arguments: record(5_000)}}));
  });

  it("accepts exactly 1,000 and refuses 1,001", async () => {
    // 9 + the icons key + 990 = 1,000.
    await expectAccepted(initialize({icons: list(990)}));
    await expectRefused(initialize({icons: list(991)}));
  });

  it("counts keys and elements at every depth", async () => {
    // 9 + the icons key + 330 icons of one key and one element = 1,000.
    const icons = Array.from({length: 330}, () => ({sizes: ["any"]}));
    await expectAccepted(initialize({icons}));
    await expectRefused(initialize({icons, title: "x"}));
  });

  it("lets a tools/call with 5,999 argument elements through", async () => {
    await expectAccepted(toolCall({items: list(5_998)}));
    // The rest of that call is still counted: 6 + 2 keys + 992 = 1,000.
    await expectAccepted(
      toolCall({items: list(5_998)}, {_meta: {items: list(992)}}));
    await expectRefused(
      toolCall({items: list(5_998)}, {_meta: {items: list(993)}}));
  });

  it("handles a body nested 200,000 deep", async () => {
    let nested: unknown = 0;
    for (let i = 0; i < 200_000; i++) nested = [nested];
    await expectRefused(initialize({icons: nested}));
  });

  it("stops counting once the limit is passed", () => {
    let visits = 0;
    const watched = (items: unknown[]) => new Proxy(items, {
      get: (target, key, receiver) => {
        if (key === "length") visits++;
        return Reflect.get(target, key, receiver);
      },
    });
    // The groups key and 100 groups make 101, so the ninth group of 100
    // passes the limit.
    const groups = Array.from({length: 100}, () => watched(list(100)));
    expect(isRequestTooLarge({groups})).toBe(true);
    expect(visits).toBe(9);
  });

  it("accepts a missing or non-object body", () => {
    for (const body of [undefined, null, "", "text", 0, true, {}]) {
      expect(isRequestTooLarge(body)).toBe(false);
    }
    expect(isRequestTooLarge({method: "tools/call", params: null}))
      .toBe(false);
  });
});
