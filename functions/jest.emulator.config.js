// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

// Needs the Firestore emulator: run with `npm run test:emulator`, which starts
// one. `npm test` does not match this folder.
module.exports = {
  preset: "ts-jest",
  testEnvironment: "node",
  testMatch: ["**/emulator-tests/**/*.test.ts"],
  testTimeout: 30_000,
  // One file at a time: they all share one emulator.
  maxWorkers: 1,
};
