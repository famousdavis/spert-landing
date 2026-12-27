// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

// Deleting a GanttApp project also deletes its releases and saved snapshots:
// the real handlers against the Firestore emulator. Nothing here shows that a
// delete fires the trigger (the runner starts no Functions emulator); its
// path and options are pinned in src/__tests__/ganttProjectCleanup.test.ts.

import {getApps, initializeApp} from "firebase-admin/app";
import {getFirestore} from "firebase-admin/firestore";
import {
  MAX_PROJECTS_PER_SWEEP,
  onGanttProjectDeleted,
  sweepDeletedGanttProjects,
  sweepDeletedProjects,
} from "../src/ganttProjectCleanup";

/** Every line the functions log, whatever the level; errors also apart. */
const logged: string[] = [];
const errors: string[] = [];
jest.mock("firebase-functions/logger", () => {
  const line = (...args: unknown[]) => {
    logged.push(JSON.stringify(args));
  };
  const error = (...args: unknown[]) => {
    line(...args);
    errors.push(JSON.stringify(args));
  };
  return {debug: line, log: line, info: line, warn: line, write: line, error};
});

if (!process.env.FIRESTORE_EMULATOR_HOST) {
  throw new Error("Run with `npm run test:emulator`: no emulator is set.");
}
if (getApps().length === 0) initializeApp();
const db = getFirestore();
const projects = db.collection("ganttapp_projects");

const HOUR = 3_600_000;
/** A clock at which everything the test has just written is over a day old. */
const later = () => Date.now() + 25 * HOUR;

type Run = (event: unknown) => Promise<void>;
const runDelete = (id: string, time = new Date().toISOString()) =>
  (onGanttProjectDeleted as unknown as {run: Run})
    .run({params: {projectId: id}, time});
const runSweep = () =>
  (sweepDeletedGanttProjects as unknown as {run: Run}).run({});

/** Write a project's releases and snapshots, and the project if asked. */
async function seed(
  id: string,
  {exists = false, releases = 2, snapshots = 1} = {},
): Promise<void> {
  const batch = db.batch();
  const project = projects.doc(id);
  if (exists) batch.set(project, {name: "P", owner: "u"});
  for (let i = 0; i < releases; i++) {
    batch.set(project.collection("releases").doc(`r${i}`), {name: `R${i}`});
  }
  for (let i = 0; i < snapshots; i++) {
    batch.set(project.collection("snapshots").doc(`s${i}`), {name: `S${i}`});
  }
  await batch.commit();
}

/** How many documents a project's collection holds. */
async function count(id: string, name: string): Promise<number> {
  return (await projects.doc(id).collection(name).get()).size;
}
const held = async (id: string) =>
  [await count(id, "releases"), await count(id, "snapshots")];

/** Run `step` just before the nth transaction starts. */
function beforeTransaction(nth: number, step: () => Promise<unknown>): void {
  const real = db.runTransaction.bind(db);
  let calls = 0;
  jest.spyOn(db, "runTransaction").mockImplementation((async (
    ...args: Parameters<typeof real>
  ) => {
    calls += 1;
    if (calls === nth) await step();
    return real(...args);
  }) as never);
}

beforeEach(async () => {
  await db.recursiveDelete(projects);
  logged.length = 0;
  errors.length = 0;
});
afterEach(() => {
  jest.restoreAllMocks();
});

describe("when a project is deleted", () => {
  it("deletes its releases and snapshots", async () => {
    await seed("gone");
    await runDelete("gone");
    expect(await held("gone")).toEqual([0, 0]);
  });

  it("deletes more than one transaction's worth", async () => {
    await seed("gone", {releases: 250, snapshots: 3});
    await runDelete("gone");
    expect(await held("gone")).toEqual([0, 0]);
  });

  it("leaves every other project's documents", async () => {
    await seed("gone");
    await seed("alive", {exists: true});
    await runDelete("gone");
    expect(await held("alive")).toEqual([2, 1]);
  });

  it("does nothing the second time", async () => {
    await seed("gone");
    await runDelete("gone");
    await runDelete("gone");
    expect(await held("gone")).toEqual([0, 0]);
  });

  it("deletes nothing while the project exists", async () => {
    await seed("alive", {exists: true});
    await runDelete("alive");
    expect(await held("alive")).toEqual([2, 1]);
  });

  it("looks for the project again as it deletes", async () => {
    await seed("late");
    beforeTransaction(1, () => projects.doc("late").set({name: "P"}));
    await runDelete("late");
    expect(await held("late")).toEqual([2, 1]);
  });

  it("looks for the project again in each transaction", async () => {
    await seed("late", {releases: 250, snapshots: 0});
    beforeTransaction(2, () => projects.doc("late").set({name: "P"}));
    await runDelete("late");
    expect(await count("late", "releases")).toBe(50);
  });

  it("keeps a document written after the delete", async () => {
    await seed("gone");
    const deletedAt = new Date().toISOString();
    await new Promise((r) => setTimeout(r, 50));
    await projects.doc("gone").collection("releases").doc("new").set({a: 1});
    await runDelete("gone", deletedAt);
    expect(await held("gone")).toEqual([1, 0]);
  });

  it("deletes nothing when the event has no readable time", async () => {
    await seed("gone-private-id");
    await runDelete("gone-private-id", "");
    expect(await held("gone-private-id")).toEqual([2, 1]);
    // An error, so that it does not read like an ordinary run.
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain("kept 3");
    expect(logged.join()).not.toContain("private-id");
  });

  it("touches only releases and snapshots", async () => {
    await seed("gone");
    await projects.doc("gone").collection("notes").doc("n").set({a: 1});
    await runDelete("gone");
    expect(await held("gone")).toEqual([0, 0]);
    expect(await count("gone", "notes")).toBe(1);
  });

  it("logs counts and never an id", async () => {
    await seed("gone-private-id");
    await runDelete("gone-private-id");
    expect(logged.join()).toContain("3 documents");
    expect(logged.join()).not.toContain("private-id");
  });

  it("fails, so that it is retried, without the document's path", async () => {
    await seed("gone-private-id");
    jest.spyOn(db, "runTransaction").mockRejectedValue(Object.assign(
      new Error("10 ABORTED: ganttapp_projects/gone-private-id/releases/r0"),
      {code: 10},
    ));
    const failure = await runDelete("gone-private-id").then(
      () => null, (e: Error) => e);
    expect(failure).toBeInstanceOf(Error);
    expect(failure?.message).toContain("10");
    expect(`${failure?.stack} ${JSON.stringify(failure)} ${logged.join()}`)
      .not.toContain("private-id");
    expect(failure?.cause).toBeUndefined();
  });
});

describe("the daily sweep", () => {
  it("deletes what is under ids that have no project", async () => {
    await seed("gone1");
    await seed("gone2", {releases: 0, snapshots: 2});
    await seed("gone3", {releases: 250, snapshots: 0});
    await sweepDeletedProjects(db, later());
    expect(await held("gone1")).toEqual([0, 0]);
    expect(await held("gone2")).toEqual([0, 0]);
    expect(await held("gone3")).toEqual([0, 0]);
  });

  it("leaves every existing project and its documents", async () => {
    await seed("gone");
    await seed("alive", {exists: true});
    await sweepDeletedProjects(db, later());
    expect(await held("alive")).toEqual([2, 1]);
    expect((await projects.doc("alive").get()).data())
      .toEqual({name: "P", owner: "u"});
  });

  it("looks for the project again as it deletes", async () => {
    await seed("late");
    beforeTransaction(1, () => projects.doc("late").set({name: "P"}));
    await sweepDeletedProjects(db, later());
    expect(await held("late")).toEqual([2, 1]);
  });

  it("run as scheduled, skips an id written in the last 24 hours", async () => {
    await seed("gone");
    await runSweep();
    expect(await held("gone")).toEqual([2, 1]);
  });

  it("the 24 hours are 24 hours", async () => {
    await seed("gone");
    await sweepDeletedProjects(db, Date.now() + 23.9 * HOUR);
    expect(await held("gone")).toEqual([2, 1]);
    await sweepDeletedProjects(db, Date.now() + 24.1 * HOUR);
    expect(await held("gone")).toEqual([0, 0]);
  });

  it("one recent document keeps the whole id", async () => {
    await seed("gone");
    const first = Date.now();
    await new Promise((r) => setTimeout(r, 1500));
    await projects.doc("gone").collection("snapshots").doc("new").set({a: 1});
    await sweepDeletedProjects(db, first + 24 * HOUR + 700);
    expect(await held("gone")).toEqual([2, 2]);
  });

  it("skips an id with any other collection, and logs an error", async () => {
    await seed("odd");
    await projects.doc("odd").collection("notes").doc("n").set({a: 1});
    await seed("gone");
    await sweepDeletedProjects(db, later());
    expect(await held("odd")).toEqual([2, 1]);
    expect(await count("odd", "notes")).toBe(1);
    expect(await held("gone")).toEqual([0, 0]);
    expect(errors).toHaveLength(1);
  });

  it("deletes nothing when it finds too many ids", async () => {
    const ids = Array.from(
      {length: MAX_PROJECTS_PER_SWEEP + 1}, (_, i) => `gone${i}`);
    await Promise.all(ids.map((id) => seed(id, {releases: 1, snapshots: 0})));
    await sweepDeletedProjects(db, later());
    const left = await Promise.all(ids.map((id) => count(id, "releases")));
    expect(left).toEqual(ids.map(() => 1));
    expect(errors).toHaveLength(1);
  });

  it("deletes when it finds exactly the most it may", async () => {
    expect(MAX_PROJECTS_PER_SWEEP).toBe(20);
    const ids = Array.from(
      {length: MAX_PROJECTS_PER_SWEEP}, (_, i) => `gone${i}`);
    await Promise.all(ids.map((id) => seed(id, {releases: 1, snapshots: 0})));
    await sweepDeletedProjects(db, later());
    const left = await Promise.all(ids.map((id) => count(id, "releases")));
    expect(left).toEqual(ids.map(() => 0));
    expect(errors).toHaveLength(0);
  });

  it("does not count existing projects towards that limit", async () => {
    const ids = Array.from(
      {length: MAX_PROJECTS_PER_SWEEP + 1}, (_, i) => `alive${i}`);
    await Promise.all(ids.map((id) =>
      seed(id, {exists: true, releases: 1, snapshots: 0})));
    await seed("gone");
    await sweepDeletedProjects(db, later());
    expect(await held("gone")).toEqual([0, 0]);
    expect(errors).toHaveLength(0);
  });

  it("goes on after one id fails, then fails without its path", async () => {
    await seed("a-private-id");
    await seed("b-private-id");
    beforeTransaction(1, async () => {
      throw Object.assign(
        new Error("ganttapp_projects/a-private-id/releases/r0"), {code: 14});
    });
    const failure = await sweepDeletedProjects(db, later()).then(
      () => null, (e: Error) => e);
    expect(await held("a-private-id")).toEqual([2, 1]);
    expect(await held("b-private-id")).toEqual([0, 0]);
    expect(failure).toBeInstanceOf(Error);
    expect(failure?.message).toContain("14");
    expect(`${failure?.stack} ${JSON.stringify(failure)} ${logged.join()}`)
      .not.toContain("private-id");
    expect(failure?.cause).toBeUndefined();
  });

  it("fails without a path when it cannot list the projects", async () => {
    const real = db.collection.bind(db);
    jest.spyOn(db, "collection").mockImplementation((path: string) =>
      Object.assign(real(path), {listDocuments: async () => {
        throw new Error("ganttapp_projects/x-private-id");
      }}));
    const failure = await sweepDeletedProjects(db, later()).then(
      () => null, (e: Error) => e);
    expect(failure).toBeInstanceOf(Error);
    expect(`${failure?.stack}`).not.toContain("private-id");
  });

  it("logs counts and never an id", async () => {
    await seed("gone-private-id");
    await seed("odd-private-id");
    await projects.doc("odd-private-id").collection("notes").doc("n")
      .set({a: 1});
    await sweepDeletedProjects(db, later());
    expect(logged.join()).toContain("3 documents");
    expect(logged.join()).not.toContain("private-id");
  });
});
