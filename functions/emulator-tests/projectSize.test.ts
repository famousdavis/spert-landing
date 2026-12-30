// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

// Each app measures a project before it stores it, and the server measures it
// after reading it back. A project at the app's own limit must still be
// returned, whole. Forecaster counts characters; Story Map and Scheduler count
// bytes. Their limits are written out here, because the repositories share no
// code.

import {createHash, randomUUID} from "crypto";
import {getApps, initializeApp} from "firebase-admin/app";
import {getFirestore, Timestamp} from "firebase-admin/firestore";
import {registerForecasterTools} from "../src/mcp/tools/forecaster";
import {registerSchedulerTools} from "../src/mcp/tools/scheduler";
import {registerStorymapTools} from "../src/mcp/tools/storymap";

if (!process.env.FIRESTORE_EMULATOR_HOST) {
  throw new Error("Run with `npm run test:emulator`: no emulator is set.");
}
if (getApps().length === 0) initializeApp();
const db = getFirestore();
const APP_LIMIT = 900_000;
const HOUR = 3_600_000;
const at = (ms: number) => Timestamp.fromMillis(Date.now() + ms);

type Handler = (a: object) => Promise<{content: Array<{text: string}>}>;
const tools = new Map<string, Handler>();
const server = {tool: (name: string, _d: string, _s: object, h: Handler) => {
  tools.set(name, h);
}} as never;
registerForecasterTools(server, db);
registerSchedulerTools(server, db);
registerStorymapTools(server, db);

const characters = (v: unknown) => JSON.stringify(v).length;
const bytes = (v: unknown) => Buffer.byteLength(JSON.stringify(v), "utf8");

/** Every kind of value an app sends, in the order an app might send them. */
const row = (i: number, text: string) => ({
  name: text, id: randomUUID(), n: i, share: i / 7, small: 1.5e-9,
  negative: -0.25, big: 9_007_199_254_740_991, done: i % 2 === 0, size: null,
  days: [1, 2.5, 3], none: [], empty: {}, "a key with spaces": "",
});

/** A project that `measure` puts at exactly the app's limit. */
function atLimit(text: string, measure: (v: unknown) => number): object {
  const project = {
    zeta: "last key first", rows: [] as object[], filler: "", alpha: 1,
  };
  const one = measure(row(1000, text)) + 25;
  const count = Math.floor((APP_LIMIT - 2_000) / one);
  project.rows = Array.from({length: count}, (_, i) => row(i, text));
  project.filler = "x".repeat(APP_LIMIT - measure(project));
  return project;
}

/** Store a copy as a browser does, and read it with the app's tool. */
async function storeAndRead(
  appId: string, key: string, tool: string, copy: object,
): Promise<Record<string, unknown>> {
  const token = randomUUID();
  const session = db.collection("anonymous_sessions").doc(randomUUID());
  await session.set({
    appId, createdAt: at(-HOUR), expiresAt: at(HOUR), consentRead: true,
    tokenHash: createHash("sha256").update(token).digest("hex"),
  });
  await session.collection("snapshot").doc("current")
    .set({[key]: copy, updatedAt: at(0), expiresAt: at(HOUR)});
  const reply = await (tools.get(tool) as Handler)({sessionId: token});
  return JSON.parse(reply.content[0].text);
}

const PLAIN = "Release planning";
// Escapes, accents, an emoji and Chinese: 1 to 4 bytes a character, and 1 to 6
// characters each as JSON.
const MIXED = "\"Quoted\" \\ caf\u00e9\n\t\u0001 \u{1F680} \u8ba1\u5212";

describe.each([
  ["Forecaster", "forecaster", "project", "forecaster_get_project", characters],
  ["Scheduler", "scheduler", "project", "scheduler_get_project", bytes],
  ["Story Map", "storymap", "product", "storymap_get_product", bytes],
] as const)("%s", (_app, appId, key, tool, measure) => {
  test.each([["plain", PLAIN], ["mixed", MIXED]])(
    "a project at the app's own limit comes back whole: %s text",
    async (_kind, text) => {
      const project = atLimit(text, measure);
      expect(measure(project)).toBe(APP_LIMIT);
      const reply = await storeAndRead(appId, key, tool, project);
      expect(reply.status).toBe("ok");
      expect(reply[key]).toEqual(project);
      expect(measure(reply[key])).toBe(APP_LIMIT);
    });

  test("one character past 900,000 is refused", async () => {
    const project = atLimit(PLAIN, characters) as {filler: string};
    project.filler += "x";
    const reply = await storeAndRead(appId, key, tool, project);
    expect([reply.status, reply.error]).toEqual(["error", "project_too_large"]);
    expect(reply[key]).toBeUndefined();
  });
});
