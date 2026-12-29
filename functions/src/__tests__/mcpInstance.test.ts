// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

// What mcpSpertSuite is deployed as. The figures were measured together, so
// neither changes without the other being looked at again. Read through the
// entry point, which sets the most instances there can be.

import {mcpSpertSuite} from "../index";

it("mcpSpertSuite has 2 GiB and takes 8 requests at once, on 10 instances",
  () => {
    const {__endpoint: endpoint} =
      mcpSpertSuite as unknown as {__endpoint: Record<string, unknown>};
    expect(endpoint).toMatchObject({
      platform: "gcfv2",
      region: ["us-central1"],
      availableMemoryMb: 2048,
      concurrency: 8,
      maxInstances: 10,
    });
  });
