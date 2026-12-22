// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

import * as logger from "firebase-functions/logger";

/**
 * An error this server raises itself, whose text is safe to show an AI
 * assistant. Anything else caught (a Firestore error, a bug) is answered with
 * one fixed sentence and logged by status only: see logCaught.
 */
export class SessionError extends Error {
  /**
   * @param {string} code What went wrong.
   * @param {string} message The text; the code itself when omitted.
   */
  constructor(
    readonly code:
      | "session_not_found"
      | "write_not_permitted"
      | "batch_too_large",
    message: string = code,
  ) {
    super(message);
    this.name = "SessionError";
  }
}

/**
 * The status name of a caught error, never its message: Firestore's messages
 * can name the document they failed on. A Firestore error's message starts
 * with its gRPC status ("9 FAILED_PRECONDITION: …"); any other error is named
 * by its class.
 *
 * @param {unknown} e The caught value.
 * @return {string} A name that is safe to log.
 */
export function errorStatus(e: unknown): string {
  if (!(e instanceof Error)) return "unknown";
  return /^\d+ ([A-Z_]+):/.exec(e.message)?.[1] ?? e.name;
}

/**
 * Log a caught error by where it happened and its status name.
 *
 * @param {string} where What was being done.
 * @param {unknown} e The caught value.
 * @return {void}
 */
export function logCaught(where: string, e: unknown): void {
  logger.error(`mcpSpertSuite: ${where} failed`, {status: errorStatus(e)});
}
