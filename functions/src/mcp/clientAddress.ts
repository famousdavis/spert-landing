// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

/**
 * How many X-Forwarded-For entries, counted from the right, the platform
 * writes itself.
 *
 * Measured in production on 2026-12-22, over 274 requests in one day: a
 * request whose client sends no such header arrives with exactly one entry,
 * at mcp.spertsuite.com and at the cloudfunctions.net address alike. Not
 * measured: what happens to a header the client does send. The last entry is
 * the platform's in either case; any entry before it may be the client's text.
 *
 * What would make this wrong: a proxy or load balancer placed in front of the
 * function adds a hop. The last entry would then be that proxy, and the limit
 * would count every caller as one address. Measure again, and raise this.
 */
export const TRUSTED_HOPS = 1;

/**
 * The address a request is counted by: the X-Forwarded-For entry the platform
 * wrote, or the connection's own address when there is none.
 *
 * @param {string | string[] | undefined} header The header, as Node gives it.
 * @param {string | undefined} socketAddress The connection's remote address.
 * @return {string} The address, or "unknown".
 */
export function clientAddress(
  header: string | string[] | undefined,
  socketAddress: string | undefined,
): string {
  const entries = [header ?? []].flat().join(",").split(",")
    .map((entry) => entry.trim()).filter((entry) => entry !== "");
  return entries[entries.length - TRUSTED_HOPS] ?? socketAddress ?? "unknown";
}
