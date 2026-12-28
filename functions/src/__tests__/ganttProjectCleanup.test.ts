// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

// What the two GanttApp clean-up functions are deployed as. What they do is
// tested against the Firestore emulator, in emulator-tests/.

import {
  onGanttProjectDeleted,
  sweepDeletedGanttProjects,
} from "../ganttProjectCleanup";
import * as index from "../index";

type Endpoint = {__endpoint: Record<string, unknown>};
const endpoint = (fn: unknown) => (fn as Endpoint).__endpoint;

describe("GanttApp project clean-up, as deployed", () => {
  it("runs on the delete of a project document, and is retried", () => {
    expect(endpoint(onGanttProjectDeleted)).toMatchObject({
      platform: "gcfv2",
      region: ["us-central1"],
      timeoutSeconds: 300,
      eventTrigger: {
        eventType: "google.cloud.firestore.document.v1.deleted",
        eventFilters: {database: "(default)", namespace: "(default)"},
        eventFilterPathPatterns: {document: "ganttapp_projects/{projectId}"},
        retry: true,
      },
    });
  });

  it("sweeps once a day", () => {
    expect(endpoint(sweepDeletedGanttProjects)).toMatchObject({
      platform: "gcfv2",
      region: ["us-central1"],
      timeoutSeconds: 300,
      scheduleTrigger: {schedule: "0 4 * * *", timeZone: "Etc/UTC"},
    });
  });

  it("both are exported from the entry point", () => {
    expect(index.onGanttProjectDeleted).toBe(onGanttProjectDeleted);
    expect(index.sweepDeletedGanttProjects).toBe(sweepDeletedGanttProjects);
  });
});
