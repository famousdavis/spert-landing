// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

// What an assistant is told when something fails: this server's own errors by
// name, anything else in one fixed sentence, with the detail in neither the
// reply nor the log.

jest.mock("../mcp/session", () => ({
  resolveSession: jest.fn(),
  touchSession: jest.fn(),
  writeOpBatch: jest.fn(),
  isBrowserConnected: jest.fn(),
}));
jest.mock("firebase-functions/logger", () => ({error: jest.fn()}));

import * as logger from "firebase-functions/logger";
import {Client} from "@modelcontextprotocol/sdk/client/index.js";
import {InMemoryTransport} from "@modelcontextprotocol/sdk/inMemory.js";
import {McpServer} from "@modelcontextprotocol/sdk/server/mcp.js";
import {SessionError} from "../mcp/errors";
import {resolveSession, writeOpBatch} from "../mcp/session";
import {registerStorymapTools} from "../mcp/tools/storymap";
import {finds} from "./fixtures/liveSession";

const DOC_ID = "9a4f0c1e-0000-4000-8000-00000000abcd";
const FIRESTORE_ERROR = new Error(
  "5 NOT_FOUND: No document to update: projects/p/databases/(default)/" +
  `documents/anonymous_sessions/${DOC_ID}`);

type Handler = (a: object) => Promise<{content: Array<{text: string}>}>;
const handlers = new Map<string, Handler>();
registerStorymapTools({
  tool: (...a: unknown[]) => {
    handlers.set(a[0] as string, a[a.length - 1] as Handler);
  },
} as never, {} as never);

/**
 * Call storymap_create_theme and return the reply's text.
 * @return {Promise<string>} The text.
 */
async function createTheme(): Promise<string> {
  const reply = await (handlers.get("storymap_create_theme") as Handler)(
    {sessionId: DOC_ID, themeId: "t", name: "T"});
  return reply.content[0].text;
}

const logged = () => JSON.stringify((logger.error as jest.Mock).mock.calls);

beforeEach(() => {
  (logger.error as jest.Mock).mockReset();
  (resolveSession as jest.Mock).mockImplementation(
    finds({appId: "storymap"}));
});

test("the server's own error keeps its text", async () => {
  (writeOpBatch as jest.Mock).mockRejectedValue(
    new SessionError("batch_too_large", "Op batch too large: 401 (max 400)"));
  expect(JSON.parse(await createTheme()).message)
    .toBe("Op write failed: Op batch too large: 401 (max 400)");
  expect(logger.error).not.toHaveBeenCalled();
});

test.each([
  ["the write", writeOpBatch, "Op write failed; retry."],
  ["the session lookup", resolveSession, "Temporary error; retry."],
])("a Firestore error in %s: a fixed sentence, logged by status only",
  async (_name, fn, message) => {
    (fn as jest.Mock).mockRejectedValue(FIRESTORE_ERROR);
    const text = await createTheme();
    expect(JSON.parse(text)).toEqual(
      {status: "error", error: "internal", message});
    // Control: the error does carry the id, so its absence means something.
    expect(FIRESTORE_ERROR.message).toContain(DOC_ID);
    expect(logged()).toContain("NOT_FOUND");
    expect(logged()).not.toContain(DOC_ID);
  });

test("an error a handler does not catch never reaches the reply", async () => {
  // A session whose data throws when read stands in for a bug in a handler.
  (resolveSession as jest.Mock).mockResolvedValue({kind: "live", session: {
    ref: {id: "x"},
    get data(): never {
      throw FIRESTORE_ERROR;
    },
  }});
  expect(JSON.parse(await createTheme()).message)
    .toBe("Temporary error; retry.");
});

test("through the SDK's own tools/call, neither does its text", async () => {
  // The SDK answers a thrown error with that error's text, so what is sent is
  // checked on a real server and client, not only on the handler.
  const server = new McpServer({name: "t", version: "0"});
  registerStorymapTools(server, {} as never);
  // Control: a tool outside the wrapper, to show what the SDK sends then.
  server.tool("unwrapped", "", {}, async () => {
    throw FIRESTORE_ERROR;
  });
  const client = new Client({name: "t", version: "0"});
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(a), client.connect(b)]);
  const sent = async (name: string, args = {}) =>
    JSON.stringify(await client.callTool({name, arguments: args}));
  const theme = {sessionId: DOC_ID, themeId: "t", name: "T"};

  expect(await sent("unwrapped")).toContain(DOC_ID);

  (resolveSession as jest.Mock).mockResolvedValue({kind: "live", session: {
    ref: {id: "x"},
    get data(): never {
      throw FIRESTORE_ERROR;
    },
  }});
  const uncaught = await sent("storymap_create_theme", theme);
  expect(uncaught).toContain("Temporary error; retry.");
  expect(uncaught).not.toContain(DOC_ID);

  (resolveSession as jest.Mock).mockImplementation(finds({appId: "storymap"}));
  (writeOpBatch as jest.Mock).mockRejectedValue(FIRESTORE_ERROR);
  const failedWrite = await sent("storymap_create_theme", theme);
  expect(failedWrite).toContain("Op write failed; retry.");
  expect(failedWrite).not.toContain(DOC_ID);
  await client.close();
});
