// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

import type {DocumentData} from "firebase-admin/firestore";

/** The app ids firestore.rules accepts when a browser creates a session. */
const KNOWN_APP_IDS = ["storymap", "scheduler", "forecaster", "cfd"];

// Which stored values may be repeated to an assistant. firestore.rules lets
// openProductId be longer (1500, Firestore's own limit for a document id) on
// purpose: refusing a browser's write would end its session, while leaving a
// long id out of a reply costs nothing.
const REPEATABLE = {
  appId: (v: string) => KNOWN_APP_IDS.includes(v),
  openProductId: (v: string) => v.length <= 128,
  appVersion: (v: string) => v.length <= 64,
};

/**
 * A session field as a tool reply may repeat it. The browser wrote it, so
 * anything but a short string of the expected kind is left out.
 *
 * @param {DocumentData} session Session document data.
 * @param {string} field Which field.
 * @return {string | null} The value, or null when it is not repeatable.
 */
export function repeatable(
  session: DocumentData,
  field: keyof typeof REPEATABLE,
): string | null {
  const value: unknown = session[field];
  return typeof value === "string" && REPEATABLE[field](value) ? value : null;
}
