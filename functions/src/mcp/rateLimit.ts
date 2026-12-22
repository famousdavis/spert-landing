// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

import {createHash} from "crypto";

interface RateEntry {
  count: number;
  windowStart: number;
}

const ipMap = new Map<string, RateEntry>();
const sessMap = new Map<string, RateEntry>();
const pairingMap = new Map<string, RateEntry>();
const teardownMap = new Map<string, RateEntry>();
const WINDOW = 60_000;

/** The most keys one counter holds. */
export const MAX_KEYS = 10_000;

/**
 * Fixed-window counter shared by every limit in this file.
 *
 * The map stays in the order its windows began, because a key that begins a
 * new window is put back at the end. So expired entries are at the front, and
 * are dropped there on every call; at MAX_KEYS the front entry, the oldest
 * window, makes room. A new key is never refused for lack of room.
 *
 * Known limitation (D2): in-memory and per-instance, so it does not
 * aggregate across scaled function instances. Acceptable at Phase 1
 * volumes; App Check / Cloud Armor is the eventual authoritative limit.
 *
 * @param {Map<string, RateEntry>} map Counter store to mutate.
 * @param {string} key Identity to rate-limit (hashed IP, or session id).
 * @param {number} limit Max requests allowed within the window.
 * @return {boolean} True if the request is allowed; false if over limit.
 */
export function checkLimit(
  map: Map<string, RateEntry>,
  key: string,
  limit: number,
): boolean {
  const now = Date.now();
  for (const [oldKey, old] of map) {
    if (now - old.windowStart <= WINDOW) break;
    map.delete(oldKey);
  }
  const e = map.get(key);
  if (!e || now - e.windowStart > WINDOW) {
    // Still here only if the clock stepped back; `set` would keep its place.
    map.delete(key);
    if (map.size >= MAX_KEYS) {
      for (const oldest of map.keys()) {
        map.delete(oldest);
        break;
      }
    }
    map.set(key, {count: 1, windowStart: now});
    return true;
  }
  if (e.count >= limit) return false;
  e.count++;
  return true;
}

/**
 * Per-IP request limit for the MCP endpoint: 150 requests/minute.
 * Kept above the per-session write cap so it does not become the binding
 * limit during a large single-session fine-grained build. Counted by the
 * address's hash, so what a key costs does not depend on the header's length.
 *
 * @param {string} ip Caller IP (leftmost x-forwarded-for; spoofable, D2).
 * @return {boolean} True if allowed; false if over limit.
 */
export function checkIpRateLimit(ip: string): boolean {
  return checkLimit(ipMap, createHash("sha256").update(ip).digest("hex"), 150);
}

/**
 * Per-session write limit: 100 write ops/minute. Sized so a full
 * fine-grained AI build (one write op per theme/backbone/rib) completes
 * in a single window; bulk_import is a single op and never nears it.
 * Raised from 30 (the PR #50 placeholder) to stop large fine-grained
 * maps from truncating mid-build when a client does not pause-and-retry
 * on a rate_limited response.
 *
 * @param {string} sessionId Target session.
 * @return {boolean} True if allowed; false if over limit.
 */
export function checkSessionWriteLimit(sessionId: string): boolean {
  return checkLimit(sessMap, sessionId, 100);
}

/**
 * Pairing-code requests: 10 a minute for one session. Keyed on the session,
 * never on an address, because a class can share one address. Per instance,
 * and it does not bound a caller who makes many sessions.
 *
 * @param {string} sessionId The session the code is for.
 * @return {boolean} True if allowed; false if over limit.
 */
export function checkPairingCodeLimit(sessionId: string): boolean {
  return checkLimit(pairingMap, sessionId, 10);
}

/**
 * Teardown calls: 10 a minute for one session id, counted apart from the
 * pairing-code requests. Per instance. It does not bound a caller who sends a
 * new id each time, which needs no session at all. An app that retries is
 * safe: a refusal needs an eleventh call in a minute for one id, and an
 * earlier call that was accepted has already deleted the session.
 *
 * @param {string} sessionId The session to end.
 * @return {boolean} True if allowed; false if over limit.
 */
export function checkTeardownLimit(sessionId: string): boolean {
  return checkLimit(teardownMap, sessionId, 10);
}
