// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

/**
 * The most object keys and array elements, in total and at every depth, that
 * one request may hold outside a tool call's own arguments. Those have their
 * own limit, MAX_TOOL_INPUT_ELEMENTS in tools/shared.ts.
 */
export const MAX_REQUEST_ELEMENTS = 1_000;

/**
 * Whether a request holds more than MAX_REQUEST_ELEMENTS. What is inside
 * `params.arguments` of a tools/call is left out; on any other method it is
 * counted like the rest. Counting stops at the first element past the limit.
 * @param {unknown} body The parsed JSON body.
 * @return {boolean} True when the request is over the limit.
 */
export function isRequestTooLarge(body: unknown): boolean {
  const request = body as {
    method?: unknown;
    params?: {arguments?: unknown} | null;
  } | null | undefined;
  const toolArguments = request?.method === "tools/call" ?
    request.params?.arguments : undefined;

  let count = 0;
  const pending: unknown[] = [body];
  while (pending.length > 0) {
    const node = pending.pop();
    if (typeof node !== "object" || node === null) continue;
    if (node === toolArguments) continue;
    const keys = Array.isArray(node) ? null : Object.keys(node);
    const size = keys === null ? (node as unknown[]).length : keys.length;
    count += size;
    if (count > MAX_REQUEST_ELEMENTS) return true;
    for (let i = 0; i < size; i++) {
      pending.push(keys === null ?
        (node as unknown[])[i] :
        (node as Record<string, unknown>)[keys[i]]);
    }
  }
  return false;
}
