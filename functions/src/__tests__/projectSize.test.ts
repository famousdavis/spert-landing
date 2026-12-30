// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

// The three tools that return a whole project return one of up to 900,000
// characters as JSON, which is the most their apps send. The figure is written
// out here rather than read from the source, so a changed limit fails.
// functions/emulator-tests/projectSize.test.ts checks it on stored projects.

import {registerForecasterTools} from "../mcp/tools/forecaster";
import {registerSchedulerTools} from "../mcp/tools/scheduler";
import {registerStorymapTools} from "../mcp/tools/storymap";
import {whereToken} from "./fixtures/liveSession";

type Handler = (a: object) => Promise<{content: Array<{text: string}>}>;

const LIMIT = 900_000;
const CREATED_AT = {toDate: () => new Date(Date.now() - 60 * 60 * 1000)};

/**
 * Call a read tool against a stored copy.
 * @param {Function} register The app's register function.
 * @param {string} name The tool.
 * @param {object} session The session's app and permissions.
 * @param {object} copy The stored copy.
 * @return {Promise<Record<string, unknown>>} The parsed reply.
 */
async function read(
  register: (server: never, db: never) => void,
  name: string, session: object, copy: object,
): Promise<Record<string, unknown>> {
  const tools = new Map<string, Handler>();
  const server = {tool: (...a: unknown[]) => {
    tools.set(a[0] as string, a[a.length - 1] as Handler);
  }};
  const copyDoc = {get: async () => ({exists: true, data: () => copy})};
  const sessionDoc = {
    id: "doc-id", update: async () => undefined,
    collection: () => ({doc: () => copyDoc}),
  };
  const db = {collection: () => ({
    doc: () => sessionDoc,
    where: whereToken(() => sessionDoc, () => ({
      exists: true, data: () => ({createdAt: CREATED_AT, ...session}),
    })),
  })};
  register(server as never, db as never);
  const reply = await (tools.get(name) as Handler)(
    {sessionId: "00000000-0000-4000-8000-000000000000"});
  return JSON.parse(reply.content[0].text);
}

/** A project of exactly `size` characters as JSON. */
const sized = (size: number) =>
  ({name: "x".repeat(size - JSON.stringify({name: ""}).length)});

const FORECASTER = "This project is too large to read here. Ask the user to " +
  "reload SPERT Forecaster, then retry. If that doesn't help, tell them the " +
  "project can't be read through Connect AI.";
const SCHEDULER = "This project is too large to read here. Ask the user to " +
  "reload SPERT Scheduler, then retry. If that doesn't help, tell them the " +
  "project can't be read through Connect AI.";
const STORY_MAP = "This story map is too large to read here. Ask the user to " +
  "reload SPERT Story Map, then retry. If that doesn't help, tell them the " +
  "story map can't be read through Connect AI.";

describe.each([
  ["forecaster_get_project", "forecaster", "project", registerForecasterTools,
    FORECASTER],
  ["scheduler_get_project", "scheduler", "project", registerSchedulerTools,
    SCHEDULER],
  ["storymap_get_product", "storymap", "product", registerStorymapTools,
    STORY_MAP],
] as const)("%s", (name, appId, key, register, message) => {
  const get = (value: unknown) =>
    read(register as never, name, {appId, consentRead: true}, {[key]: value});

  test("returns a project of 900,000 characters unchanged", async () => {
    const project = sized(LIMIT);
    expect(JSON.stringify(project)).toHaveLength(LIMIT);
    const reply = await get(project);
    expect(reply.status).toBe("ok");
    expect(reply[key]).toEqual(project);
  });

  test("answers one character more with project_too_large", async () => {
    expect(await get(sized(LIMIT + 1))).toEqual(
      {status: "error", error: "project_too_large", message});
  });

  test("counts what a list holds, not its names and texts alone", async () => {
    // 5 characters each as JSON, "null" and a comma.
    expect((await get({x: Array(200_000).fill(null)})).error)
      .toBe("project_too_large");
    expect((await get({x: Array(100_000).fill(null)})).status).toBe("ok");
  });

  test("a small project still comes back as it was", async () => {
    expect((await get({name: "P"}))[key]).toEqual({name: "P"});
  });
});
