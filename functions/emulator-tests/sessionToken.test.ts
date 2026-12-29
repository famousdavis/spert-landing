// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

// The session token, end to end: the real tool handlers against the Firestore
// emulator. An assistant holds a token, the browser and the server hold the
// session's document id, and neither works in the other's place.

import {randomUUID} from "crypto";
import {readFileSync} from "fs";
import {join} from "path";
import {getApps, initializeApp} from "firebase-admin/app";
import {FieldValue, getFirestore, Timestamp} from "firebase-admin/firestore";
import type {DocumentData} from "firebase-admin/firestore";
import type {ZodTypeAny} from "zod";
import {generatePairingCode} from "../src/mcp/pairing";
import {writeOpBatch} from "../src/mcp/session";
import {deleteSessionTree} from "../src/mcp/teardown";
import {registerCfdTools} from "../src/mcp/tools/cfd";
import {registerForecasterTools} from "../src/mcp/tools/forecaster";
import {registerSchedulerTools} from "../src/mcp/tools/scheduler";
import {registerSharedSessionTools} from "../src/mcp/tools/shared";
import {registerStorymapTools} from "../src/mcp/tools/storymap";

if (!process.env.FIRESTORE_EMULATOR_HOST) {
  throw new Error("Run with `npm run test:emulator`: no emulator is set.");
}
if (getApps().length === 0) initializeApp();
const db = getFirestore();
const sessions = db.collection("anonymous_sessions");
const codes = db.collection("pairing_codes");

type Body = Record<string, unknown>;
type Handler = (a: Body) => Promise<{content: Array<{text: string}>}>;
type Shape = Record<string, ZodTypeAny>;
const tools = new Map<string, {shape: Shape; handler: Handler}>();
const server = {
  tool: (name: string, _d: string, shape: Shape, handler: Handler) => {
    tools.set(name, {shape, handler});
  },
} as never;
registerSharedSessionTools(server, db);
registerStorymapTools(server, db);
registerSchedulerTools(server, db);
registerForecasterTools(server, db);
registerCfdTools(server, db);
const sessionTools =
  [...tools].filter(([, t]) => "sessionId" in t.shape).map(([name]) => name);

const HOUR = 3_600_000;
const at = (ms: number) => Timestamp.fromMillis(Date.now() + ms);
const REPLACED = "This connection was replaced by a newer pairing, so this " +
  "sessionId no longer works. If you have a newer sessionId from " +
  "resolve_session_code, use it. Otherwise ask the user to open the AI " +
  "panel in their SPERT Suite app (the button reads AI or Connect AI) and " +
  "give you a new code. A new code disconnects whichever assistant or chat " +
  "is paired now.";
const REFUSED = "This sessionId doesn't work. The session may have ended, " +
  "or SPERT Suite may have been updated since you paired. Ask the user to " +
  "open the AI panel in their SPERT Suite app (the button reads AI or " +
  "Connect AI) and give you a new code.";
const NEW_CODE = "Ask the user to close and reopen the AI panel in their " +
  "SPERT Suite app and give you the new code.";
const USED_EXPIRED = "This code was already used, and a used code stops " +
  "working about a minute after that. " + NEW_CODE;
const ENDED = "The session behind this code has ended. Ask the user to open " +
  "the AI panel in their SPERT Suite app (the button reads AI or Connect AI) " +
  "and give you a new code.";
const DISCONNECTED = "An assistant or chat paired earlier is now " +
  "disconnected. If the user doesn't recognise it, tell them.";

const replies: string[] = [];
/** Call a tool and parse its reply, keeping the text for the id check. */
async function call(name: string, args: Body): Promise<Body> {
  const reply = await (tools.get(name) as {handler: Handler}).handler(args);
  replies.push(reply.content[0].text);
  return JSON.parse(reply.content[0].text);
}

const CFD_PROJECT = JSON.parse(readFileSync(
  join(__dirname, "../src/__tests__/fixtures/cfdSnapshot.json"), "utf8"));

/** What a browser writes: a session, and its Read Mode snapshot. */
async function browserSession(
  appId: string, over: DocumentData = {}, id: string = randomUUID(),
): Promise<string> {
  await sessions.doc(id).set({
    appId, createdAt: at(-HOUR), lastActiveAt: at(0), expiresAt: at(24 * HOUR),
    browserConnectedAt: at(0), openProductId: "p", consentWrite: true,
    consentRead: true, lastSeq: 0, appVersion: "0",
    ...(appId === "cfd" ?
      {openProductId: CFD_PROJECT.paired.id, consentWrite: false} : {}),
    ...over,
  });
  if (appId === "cfd") {
    await sessions.doc(id).collection("snapshot").doc("current").set({
      project: CFD_PROJECT, updatedAt: FieldValue.serverTimestamp(),
      expiresAt: at(7 * 24 * HOUR),
    });
    return id;
  }
  await sessions.doc(id).collection("snapshot").doc("current").set({
    product: {name: "P"},
    project: {scenarios: [
      {id: "s1", dependencyMode: true, activities: [{id: "x"}]},
    ]},
  });
  return id;
}

/** Store a live code for a session, as generatePairingCode does. */
async function codeFor(id: string): Promise<string> {
  const digits = Math.floor(Math.random() * 1e10).toString().padStart(10, "0");
  await codes.doc(`CRANE-${digits}`)
    .set({sessionId: id, used: false, expiresAt: at(15 * 60_000)});
  return `CRANE-${digits}`;
}
const resolve = (code: string) => call("resolve_session_code", {code});
const pair = async (id: string) =>
  (await resolve(await codeFor(id))).sessionId as string;
const info = (sessionId: string) => call("get_session_info", {sessionId});
const theme = (sessionId: string) => call(
  "storymap_create_theme", {sessionId, themeId: randomUUID(), name: "T"});

/** The smallest value a tool's schema accepts. */
function minimal(key: string, type: ZodTypeAny): unknown {
  const def = type._def;
  switch (def.typeName) {
  case "ZodOptional":
    return key === "scenarioId" ? "s1" : undefined;
  case "ZodCatch": case "ZodDefault": case "ZodNullable":
    return minimal(key, def.innerType);
  case "ZodEffects": return minimal(key, def.schema);
  case "ZodObject": return minimalArgs(def.shape());
  case "ZodArray":
    return Array.from({length: Math.max(1, def.minLength?.value ?? 0)},
      () => minimal(key, def.type));
  case "ZodEnum": return def.values[0];
  case "ZodBoolean": return true;
  case "ZodNumber": return 1;
  case "ZodLiteral": return def.value;
  case "ZodUnion": return minimal(key, def.options[0]);
  default:
    return key === "scenarioId" ? "s1" :
      ["x", "2026-12-22", randomUUID()]
        .find((v) => type.safeParse(v).success);
  }
}
const minimalArgs = (shape: Shape): Body => Object.fromEntries(
  Object.entries(shape).filter(([k]) => k !== "sessionId")
    .map(([k, t]) => [k, minimal(k, t)]).filter(([, v]) => v !== undefined));

const appOf = (tool: string) =>
  /^(storymap|scheduler|forecaster|cfd)_/.exec(tool)?.[1] ?? "storymap";

describe("every tool that takes a sessionId", () => {
  test("56 of 60 do, each as a UUID string", () => {
    expect([tools.size, sessionTools.length]).toEqual([60, 56]);
    for (const name of sessionTools) {
      const s = (tools.get(name) as {shape: Shape}).shape.sessionId;
      expect([name, s._def.typeName, s.safeParse(randomUUID()).success,
        s.safeParse("x").success]).toEqual([name, "ZodString", true, false]);
    }
  });

  test("works with the token and is refused with the document id", async () => {
    const ids: Record<string, string> = {};
    const tokens: Record<string, string> = {};
    for (const app of ["storymap", "scheduler", "forecaster", "cfd"]) {
      ids[app] = await browserSession(app);
      tokens[app] = await pair(ids[app]);
    }
    const bad: unknown[] = [];
    for (const name of sessionTools) {
      const {shape} = tools.get(name) as {shape: Shape};
      const args = minimalArgs(shape);
      const app = appOf(name);
      const good = await call(name, {...args, sessionId: tokens[app]});
      if (["session_not_found", "session_replaced", "no_snapshot", "internal"]
        .includes(good.error as string) ||
        ["no_snapshot", "wrong_app"].includes(good.status as string) ||
        (app === "cfd" && good.status !== "ok")) {
        bad.push([name, "token", good]);
      }
      const raw = await call(name, {...args, sessionId: ids[app]});
      if (raw.error !== "session_not_found" || raw.message !== REFUSED) {
        bad.push([name, "document id", raw]);
      }
    }
    expect(bad).toEqual([]);
  });
});

describe("one app at a time, from code to write", () => {
  test("Story Map: read, then write", async () => {
    const id = await browserSession("storymap");
    const t = await pair(id);
    expect((await call("storymap_get_product", {sessionId: t})).product)
      .toEqual({name: "P"});
    expect((await theme(t)).status).toBe("success");
    const ops = await sessions.doc(id).collection("ops").get();
    expect(ops.docs.map((d) => d.get("op"))).toEqual(["create_theme"]);
  });

  test("Scheduler: read, write, and a dependency", async () => {
    const id = await browserSession("scheduler");
    const t = await pair(id);
    expect((await call("scheduler_get_project", {sessionId: t})).status)
      .toBe("ok");
    for (const name of ["scheduler_create_milestone",
      "scheduler_create_dependency"]) {
      const {shape} = tools.get(name) as {shape: Shape};
      const body = await call(name, {...minimalArgs(shape), sessionId: t});
      expect([name, body.status]).toEqual([name, "success"]);
    }
    expect((await sessions.doc(id).collection("ops").get()).size).toBe(2);
  });

  test("Forecaster: read", async () => {
    const t = await pair(await browserSession("forecaster"));
    expect((await call("forecaster_get_project", {sessionId: t})).status)
      .toBe("ok");
  });

  test("CFD: each tool reads the copy, and nothing is written", async () => {
    const id = await browserSession("cfd");
    const t = await pair(id);
    const about = {
      status: "ok", copyAgeMinutes: 0, browserConnected: true,
      revision: CFD_PROJECT.revision,
    };
    expect(await call("cfd_get_flow_summary", {sessionId: t})).toMatchObject({
      ...about,
      project: {name: "Sample: 2-Week Sprint", rows: 14},
      metrics: CFD_PROJECT.metrics,
    });
    expect(await call("cfd_get_counts", {
      sessionId: t, from: "2026-06-17", to: "2026-06-18",
    })).toMatchObject({
      ...about,
      rows: [["2026-06-17", 10, 2, 2, 3, 18], ["2026-06-18", 10, 2, 2, 3, 20]],
      nextFrom: null,
    });
    const {states, ...changes} =
      await call("cfd_get_state_changes", {sessionId: t});
    expect(changes).toMatchObject(
      {...about, firstDate: "2026-06-01", lastDate: "2026-06-18"});
    expect((states as Body[]).map((s) => s.change)).toEqual([0, 0, -1, 1, 20]);
    expect((await sessions.doc(id).collection("ops").get()).size).toBe(0);
    // A write tool refuses the session, whichever app it belongs to.
    expect((await theme(t)).status).toBe("wrong_app");
  });

  test("CFD: counts stored as bytes are not a map of counts", async () => {
    const id = await browserSession("cfd");
    const t = await pair(id);
    const copy = sessions.doc(id).collection("snapshot").doc("current");
    const store = (counts: unknown) => copy.update({
      "project.snapshots": [{date: "2026-06-18", counts}],
    });
    const statuses = async () => [
      (await call("cfd_get_flow_summary", {sessionId: t})).status,
      (await call("cfd_get_counts", {sessionId: t})).status,
      (await call("cfd_get_state_changes", {sessionId: t})).status,
    ];
    await store(Buffer.from([1, 2, 3]));
    const stored = (await copy.get()).get("project.snapshots")[0].counts;
    expect(Buffer.isBuffer(stored)).toBe(true);
    expect(await statuses()).toEqual(Array(3).fill("copy_unreadable"));
    // Control: a stored map is read.
    await store({backlog: 1});
    expect(await statuses()).toEqual(["ok", "ok", "ok"]);
  });
});

test("the heartbeat time read back from Firestore says connected", async () => {
  const connected = async (over: DocumentData) =>
    (await info(await pair(await browserSession("scheduler", over))))
      .browserConnected;
  expect(await connected({})).toBe(true);
  expect(await connected({browserConnectedAt: at(-2 * 60_000)})).toBe(false);
  expect(await connected({browserConnectedAt: "now"})).toBe(false);
});

test("no reply carries the document id", async () => {
  const id = await browserSession("storymap");
  replies.length = 0;
  const t = await pair(id);
  await info(t);
  await call("storymap_get_product", {sessionId: t});
  await theme(t);
  expect(replies).toHaveLength(4);
  expect(replies.filter((r) => r.includes(id))).toEqual([]);
  // Controls: the check finds the token, which the first reply does carry, and
  // the document id, once the user's own work is made to contain it.
  expect(replies.filter((r) => r.includes(t))).toHaveLength(1);
  await sessions.doc(id).collection("snapshot").doc("current")
    .set({product: {name: id}});
  await call("storymap_get_product", {sessionId: t});
  expect(replies.filter((r) => r.includes(id))).toHaveLength(1);
});

describe("a newer pairing replaces the current token", () => {
  test("at once, with the reason; the one before that is only refused",
    async () => {
      const id = await browserSession("storymap");
      const [first, second] = [await pair(id), await pair(id)];
      expect(await info(first)).toEqual(
        {status: "error", error: "session_replaced", message: REPLACED});
      expect((await theme(first)).error).toBe("session_replaced");
      expect((await info(second)).status).toBe("ok");
      const third = await pair(id);
      expect((await info(first)).message).toBe(REFUSED);
      expect((await info(second)).message).toBe(REPLACED);
      expect((await info(third)).status).toBe("ok");
    });

  test("the reply says so when a new code does it, and only then", async () => {
    const id = await browserSession("storymap");
    const [first, second] = [await codeFor(id), await codeFor(id)];
    const says = async (code: string) => {
      const r = await resolve(code);
      expect(r.status).toBe("ok");
      return (r.message as string).includes(DISCONNECTED);
    };
    expect(await says(first)).toBe(false);
    expect(await says(first)).toBe(false);
    // Claiming the first deleted the second, so a third is made.
    expect((await resolve(second)).message).toBe(NEW_CODE);
    const third = await codeFor(id);
    expect(await says(third)).toBe(true);
    expect(await says(third)).toBe(false);
  });

  // When two transactions meet, the emulator refuses one or both after about 2
  // seconds and the client tries again after about 1 more. That can repeat, so
  // each round is a test with a limit of its own.
  test.each([1, 2, 3, 4, 5])(
    "two resolves of one code at the same moment, round %i", async () => {
      const code = await codeFor(await browserSession("storymap"));
      const both = await Promise.all([resolve(code), resolve(code)]);
      expect(both.map((b) => b.status)).toEqual(["ok", "ok"]);
      const after = await Promise.all(
        both.map(async (b) => {
          const r = await info(b.sessionId as string);
          return r.error ?? r.status;
        }));
      expect(after.sort()).toEqual(["ok", "session_replaced"]);
    }, 90_000);

  test("the write limit is the session's, not the token's", async () => {
    const id = await browserSession("storymap");
    let t = await pair(id);
    for (let i = 0; i < 60; i++) await theme(t);
    t = await pair(id);
    const rest: unknown[] = [];
    for (let i = 0; i < 41; i++) {
      const r = await theme(t);
      rest.push(r.error ?? r.status);
    }
    expect(rest.filter((s) => s === "success")).toHaveLength(40);
    expect(rest[40]).toBe("rate_limited");
  });
});

describe("pairing codes", () => {
  test("a second resolve leaves a used code's expiry alone, and the code " +
    "ends with it", async () => {
    const code = await codeFor(await browserSession("storymap"));
    await resolve(code);
    const used = (await codes.doc(code).get()).data() as DocumentData;
    expect(used.used).toBe(true);
    const left = used.expiresAt.toMillis() - Date.now();
    expect(left).toBeGreaterThan(50_000);
    expect(left).toBeLessThanOrEqual(60_000);
    expect((await resolve(code)).status).toBe("ok");
    expect((await codes.doc(code).get()).get("expiresAt"))
      .toEqual(used.expiresAt);
    await codes.doc(code).update({expiresAt: at(-1)});
    expect(await resolve(code)).toEqual(
      {status: "error", error: "code_expired", message: USED_EXPIRED});
  });

  test("a code that expired unused asks for the new one", async () => {
    const code = await codeFor(await browserSession("storymap"));
    await codes.doc(code).update({expiresAt: at(-1)});
    expect(await resolve(code)).toEqual(
      {status: "error", error: "code_expired", message: NEW_CODE});
  });

  test("claiming one deletes the session's others, and no one else's",
    async () => {
      const id = await browserSession("storymap");
      const mine = [await codeFor(id), await codeFor(id), await codeFor(id)];
      const other = await codeFor(await browserSession("storymap"));
      expect((await resolve(mine[1])).status).toBe("ok");
      expect((await resolve(mine[0])).error).toBe("code_not_found");
      expect((await resolve(mine[2])).error).toBe("code_not_found");
      expect((await resolve(other)).status).toBe("ok");
    });

  const ended: Array<[string, DocumentData]> = [
    ["expired", {expiresAt: at(-1000)}],
    ["over 30 days old", {createdAt: at(-31 * 24 * HOUR)}],
  ];
  test.each(ended)("a session that is %s: its code stays unused, and it " +
    "gets no new one", async (_name, over) => {
    const mint = (sessionId: string) => (generatePairingCode as unknown as {
      run: (r: object) => Promise<{code: string}>;
    }).run({data: {sessionId}});
    const id = await browserSession("storymap", over);
    const code = await codeFor(id);
    expect(await resolve(code)).toEqual(
      {status: "error", error: "session_not_found", message: ENDED});
    expect((await codes.doc(code).get()).get("used")).toBe(false);
    await expect(mint(id)).rejects.toMatchObject({code: "not-found"});
    // Control: a live session gets a code, and the code works.
    const live = await mint(await browserSession("storymap"));
    expect((await resolve(live.code)).status).toBe("ok");
  });
});

test("a token ends with its session's document, and stays ended when the id " +
  "is used again", async () => {
  const id = await browserSession("storymap");
  const t = await pair(id);
  expect((await info(t)).status).toBe("ok");
  await deleteSessionTree(db, sessions.doc(id));
  expect((await info(t)).error).toBe("session_not_found");
  await browserSession("storymap", {}, id);
  expect((await info(t)).error).toBe("session_not_found");
});

describe("ending a session", () => {
  const under = async (id: string) => [
    (await sessions.doc(id).collection("ops").get()).size,
    (await sessions.doc(id).collection("snapshot").get()).size,
    (await codes.where("sessionId", "==", id).get()).size,
  ];

  test("an op sent once the session document is gone is refused, and " +
    "nothing is stored", async () => {
    const id = await browserSession("storymap");
    const send = () =>
      writeOpBatch(db, sessions.doc(id), [{op: "create_theme", payload: {}}]);
    // Control: the same op lands while the document is there.
    await send();
    expect((await under(id))[0]).toBe(1);
    await sessions.doc(id).delete();
    await expect(send()).rejects.toMatchObject({code: "session_not_found"});
    expect((await under(id))[0]).toBe(1);
    expect((await sessions.doc(id).get()).exists).toBe(false);
  });

  test("a second call removes what a first one left, and its codes",
    async () => {
      const id = await browserSession("storymap");
      await writeOpBatch(db, sessions.doc(id), [{op: "x", payload: {}}]);
      await codeFor(id);
      // As a first call leaves it if it stops after the session document.
      await sessions.doc(id).delete();
      expect(await under(id)).toEqual([1, 1, 1]);
      await deleteSessionTree(db, sessions.doc(id));
      expect(await under(id)).toEqual([0, 0, 0]);
    });

  test("everything under a session with 1,200 ops goes, and nothing of " +
    "another session's", async () => {
    const id = await browserSession("storymap");
    const other = await browserSession("storymap");
    for (let i = 0; i < 3; i++) {
      await writeOpBatch(db, sessions.doc(id),
        Array.from({length: 400}, () => ({op: "x", payload: {}})));
    }
    await writeOpBatch(db, sessions.doc(other), [{op: "x", payload: {}}]);
    await codeFor(id);
    await codeFor(other);
    expect(await under(id)).toEqual([1200, 1, 1]);
    expect(await under(other)).toEqual([1, 1, 1]);
    // 1,202 documents under it, and the session itself.
    expect(await deleteSessionTree(db, sessions.doc(id))).toBe(1203);
    expect(await under(id)).toEqual([0, 0, 0]);
    expect((await sessions.doc(id).get()).exists).toBe(false);
    expect(await under(other)).toEqual([1, 1, 1]);
    expect((await sessions.doc(other).get()).exists).toBe(true);
  });

  test("its codes pair nothing made again at that id, and another " +
    "session's codes still work", async () => {
    const id = await browserSession("storymap");
    const code = await codeFor(id);
    const other = await codeFor(await browserSession("storymap"));
    await deleteSessionTree(db, sessions.doc(id));
    await browserSession("storymap", {}, id);
    expect((await resolve(code)).error).toBe("code_not_found");
    expect((await resolve(other)).status).toBe("ok");
    // Control: the new document can be paired, with a code of its own.
    expect((await resolve(await codeFor(id))).status).toBe("ok");
  });
});

test("a token that matches two sessions is refused", async () => {
  const id = await browserSession("storymap");
  const t = await pair(id);
  const tokenHash = (await sessions.doc(id).get()).get("tokenHash");
  await browserSession("storymap", {tokenHash});
  expect((await info(t)).error).toBe("session_not_found");
});
