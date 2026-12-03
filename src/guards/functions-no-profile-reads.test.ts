// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

/**
 * A-03, residual D-R3: no Cloud Function reads a profile collection.
 *
 * WHY THIS EXISTS
 * ---------------
 * Profiles are self-written. Since A-03 the rules pin each profile's `email`
 * to the writer's own account, but the name and any other field are still
 * whatever the user typed. Functions use the Admin SDK and bypass the rules
 * entirely, so a function that resolved identity from a profile would trust
 * self-asserted data. SH-1 (landing v2.6.3) removed the last such read from
 * sendInvitationEmail. Until now, "no server code resolves identity from a
 * profile" was held by one code path and five unit tests.
 *
 * THE RULE
 * --------
 * No non-comment line of a non-test file under functions/src may contain the
 * token `_profiles`. Comments may name it (the SH-1 note does). A test file is
 * one under a `__tests__/` directory or named `*.test.*` / `*.spec.*`.
 * A line with code AND a trailing `//` comment counts as code: stricter, and a
 * false alarm only means rewording that comment.
 *
 * The scan enumerates `git ls-files --cached --others --exclude-standard`, so a
 * new file fails before it is committed, as copyright-headers.test.ts does.
 * The must-find control runs the same function on planted text.
 */

import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { describe, expect, it } from 'vitest';

const TOKEN = '_profiles';
const CODE_EXTENSIONS = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs']);

interface Finding {
  path: string;
  line: number;
  text: string;
}

export function isTestFile(path: string): boolean {
  return /(^|\/)__tests__\//.test(path) || /\.(test|spec)\.[cm]?[jt]sx?$/.test(path);
}

/** Lines of `text` that carry TOKEN outside a comment. Line numbers are 1-based. */
export function findProfileReferences(path: string, text: string): Finding[] {
  // Blank out /* ... */ comments, keeping their newlines so line numbers hold.
  const noMultiLine = text.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '));
  const findings: Finding[] = [];
  noMultiLine.split('\n').forEach((line, i) => {
    if (line.trim().startsWith('//')) return;
    if (line.includes(TOKEN)) findings.push({ path, line: i + 1, text: line.trim() });
  });
  return findings;
}

function functionSources(): { path: string; text: string }[] {
  const root = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf-8' }).trim();
  return execFileSync(
    'git',
    ['ls-files', '--cached', '--others', '--exclude-standard', '--', 'functions/src'],
    { cwd: root, encoding: 'utf-8' },
  )
    .split('\n')
    .filter((p) => p && CODE_EXTENSIONS.has(extname(p)) && !isTestFile(p))
    .map((p) => ({ path: p, text: readFileSync(join(root, p), 'utf-8') }));
}

describe('A-03 D-R3: no Cloud Function reads a *_profiles collection', () => {
  const sources = functionSources();

  it('scans the real function sources (control: the scan is not empty)', () => {
    expect(sources.length).toBeGreaterThan(10);
    expect(sources.map((s) => s.path)).toContain('functions/src/sendInvitationEmail.tsx');
  });

  it('finds no non-comment line naming a profile collection', () => {
    const findings = sources.flatMap((s) => findProfileReferences(s.path, s.text));
    expect(findings).toEqual([]);
  });

  it('control: the token IS present in the sources, in a comment only (the SH-1 note)', () => {
    // Proves the clean result comes from comment handling, not from a scan that
    // never meets the token. If SH-1's comment is reworded, this needs updating.
    const raw = sources.filter((s) => s.text.includes(TOKEN)).map((s) => s.path);
    expect(raw).toContain('functions/src/sendInvitationEmail.tsx');
  });

  it('must-find control: the same function flags a planted read', () => {
    const planted = [
      '// a comment naming spertsuite_profiles is allowed',
      '/* and so is a multi-line comment',
      '   naming ganttapp_profiles */',
      'const snap = await db.collection("spertsuite_profiles").where("email", "==", email).get();',
      'const ref = db.doc(`spertahp_profiles/${uid}`); // trailing comment',
    ].join('\n');
    const findings = findProfileReferences('functions/src/planted.ts', planted);
    expect(findings.map((f) => f.line)).toEqual([4, 5]);
  });

  it('classifies test files as the rule says', () => {
    expect(isTestFile('functions/src/__tests__/sendInvitationEmail.test.ts')).toBe(true);
    expect(isTestFile('functions/src/mcp/__tests__/helpers.ts')).toBe(true);
    expect(isTestFile('functions/src/emailTrust.spec.ts')).toBe(true);
    expect(isTestFile('functions/src/sendInvitationEmail.tsx')).toBe(false);
    expect(isTestFile('functions/src/mcp/tools/shared.ts')).toBe(false);
  });
});
