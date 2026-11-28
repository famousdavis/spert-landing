// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, it, expect } from 'vitest';

/**
 * The Firestore TTL policies behind a legal promise (landing 2.15.6, FRAME26 follow-up H3).
 *
 * The AI Privacy Notice and the Privacy Policy say Connect AI relay data expires 7 days after the session's last
 * activity, and that pairing codes last 15 minutes. What deletes them is a TTL policy on `expiresAt`, set per
 * collection group in production:
 *   - anonymous_sessions: the session document;
 *   - ops: the op-log documents under it;
 *   - snapshot: the Read Mode copy of the open project, under it;
 *   - pairing_codes: the short-lived pairing documents.
 * A TTL delete does not cascade to subcollections, so ops and snapshot need their own policies. The browser apps and
 * the MCP server write `expiresAt` on every one of these documents (checked 2026-11-28 in Story Map, Scheduler,
 * Forecaster and functions/src/mcp).
 *
 * Until 2.15.6, `firestore.indexes.json` declared `"fieldOverrides": []`, while production had all four policies
 * (read with `firebase firestore:indexes --project spert-suite` on 2026-11-28). The repo therefore didn't record them,
 * and a forced index deploy from it could have deleted them, quietly breaking that promise. The file now carries them
 * exactly as production reports them, and this guard holds them there.
 *
 * It checks this file, not production. To compare with production, run the command above and diff its
 * `fieldOverrides` with this file's.
 */

type IndexEntry = { order?: string; arrayConfig?: string; queryScope: string };
type FieldOverride = { collectionGroup: string; fieldPath: string; ttl?: boolean; indexes: IndexEntry[] };

const file = JSON.parse(readFileSync(join(process.cwd(), 'firestore.indexes.json'), 'utf8')) as {
  fieldOverrides: FieldOverride[];
};

/** The collection groups whose documents the legal documents promise to expire. */
const EXPIRING = ['anonymous_sessions', 'ops', 'pairing_codes', 'snapshot'];

describe('firestore.indexes.json records the TTL policies production has', () => {
  it.each(EXPIRING)('%s has a TTL policy on expiresAt', (group) => {
    const override = file.fieldOverrides.find((f) => f.collectionGroup === group && f.fieldPath === 'expiresAt');
    expect(override, `${group} has no expiresAt field override`).toBeDefined();
    expect(override?.ttl).toBe(true);
  });

  it('keeps the single-field indexes production has on each, so a deploy changes nothing', () => {
    for (const group of EXPIRING) {
      const override = file.fieldOverrides.find((f) => f.collectionGroup === group);
      expect(override?.indexes).toEqual([
        { order: 'ASCENDING', queryScope: 'COLLECTION' },
        { order: 'DESCENDING', queryScope: 'COLLECTION' },
        { arrayConfig: 'CONTAINS', queryScope: 'COLLECTION' },
      ]);
    }
  });

  it('declares no TTL policy that production lacks', () => {
    const ttlGroups = file.fieldOverrides.filter((f) => f.ttl).map((f) => f.collectionGroup).sort();
    expect(ttlGroups).toEqual([...EXPIRING].sort());
  });
});
