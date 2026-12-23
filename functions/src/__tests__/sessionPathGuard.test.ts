// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

// A tool handler reaches a session only through the loader sessionTool gives
// it. No file under mcp/tools/ may name the sessions collection, read a raw
// sessionId argument, or register a sessionId tool some other way: a string is
// a string to the compiler, so a path built from the wrong one would compile.

import {readdirSync, readFileSync} from "fs";
import {join} from "path";

const DIR = join(__dirname, "../mcp/tools");
const files = readdirSync(DIR).filter((f) => f.endsWith(".ts"));

/**
 * What a tool file does that it should not.
 * @param {string} source The file's text.
 * @return {string[]} The offences found.
 */
function offences(source: string): string[] {
  const code = source.replace(/^\s*(\/\/|\*|\/\*).*$/gm, "");
  const found: string[] = [];
  if (/anonymous_sessions|SESSION_COLLECTION/.test(code)) {
    found.push("names the sessions collection");
  }
  if (/collection\(\s*"snapshot"/.test(code)) {
    found.push("builds a snapshot path");
  }
  for (const block of code.split(/(?=server\.tool\()/).slice(1)) {
    const own = block.split("sessionTool(")[0];
    if (/^server\.tool\(\s*"/.test(own) &&
      /sessionId: (z\.|sid\b)|\{\s*sessionId\b/.test(own)) {
      found.push("registers a sessionId tool directly");
    }
  }
  return found;
}

test("the scan reads the five tool files", () => {
  expect(files.sort()).toEqual([
    "cfd.ts", "forecaster.ts", "scheduler.ts", "shared.ts", "storymap.ts"]);
});

test.each(files)("%s reaches sessions only through the loader", (file) => {
  expect(offences(readFileSync(join(DIR, file), "utf8"))).toEqual([]);
});

test("control: the scan finds each offence", () => {
  expect(offences(
    "db.collection(\"anonymous_sessions\").doc(id)" +
    ".collection(\"snapshot\")\nserver.tool(\n \"x\", \"d\", " +
    "{sessionId: z.string().uuid()}, async ({sessionId}) => 1)",
  )).toHaveLength(3);
});
