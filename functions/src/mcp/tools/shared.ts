// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

import {z} from "zod";
import type {
  McpServer,
  ToolCallback,
} from "@modelcontextprotocol/sdk/server/mcp.js";
import type {DocumentData, Firestore} from "firebase-admin/firestore";
import {claimPairingCode} from "../claim";
import type {ClaimResult} from "../claim";
import {logCaught, SessionError} from "../errors";
import type {LiveSession} from "../liveSession";
import {resolveSession, touchSession, isBrowserConnected} from "../session";
import {RESOLVABLE_CODE} from "../pairingCode";
import {repeatable} from "../sessionFields";

// ── Shared response-envelope helpers ─────────────────────────────────────────
// Every SPERT Suite MCP tool wraps its JSON body in this envelope. Extracted so
// both registerStorymapTools and registerSchedulerTools reuse one definition.

export const ok = (data: object) => ({
  content: [{type: "text" as const, text: JSON.stringify(data)}],
});

export const sessionNotFound = () =>
  ok({
    status: "error",
    error: "session_not_found",
    message:
      "This sessionId doesn't work. The session may have ended, or SPERT " +
      "Suite may have been updated since you paired. Ask the user to open " +
      "the AI panel in their SPERT Suite app (the button reads AI or Connect " +
      "AI) and give you a new code.",
  });

export const sessionReplaced = () =>
  ok({
    status: "error",
    error: "session_replaced",
    message:
      "This connection was replaced by a newer pairing, so this sessionId " +
      "no longer works. If you have a newer sessionId from " +
      "resolve_session_code, use it. Otherwise ask the user to open the AI " +
      "panel in their SPERT Suite app (the button reads AI or Connect AI) " +
      "and give you a new code. A new code disconnects whichever assistant " +
      "or chat is paired now.",
  });

export const temporaryError = () =>
  ok({
    status: "error",
    error: "internal",
    message: "Temporary error; retry.",
  });

export const readNotPermitted = () =>
  ok({
    status: "read_not_permitted",
    message:
      "The user has not granted Read Mode. Ask them to enable Read " +
      "Mode in the Connect AI panel.",
  });

export const rateLimited = () =>
  ok({
    status: "error",
    error: "rate_limited",
    message: "Too many operations this minute. Wait 60 seconds.",
  });

export type Envelope = ReturnType<typeof ok>;

/**
 * Envelope for a write attempted against a read-only session.
 *
 * Distinct from the generic internal error because the condition is
 * permanent: retrying cannot make a read-only session writable, and an AI
 * told to "retry" will loop until the user gives up.
 *
 * @return {Envelope} The refusal envelope.
 */
export const writeNotPermitted = () =>
  ok({
    status: "write_not_permitted",
    message:
      "This session was created by a read-only SPERT app and cannot be " +
      "written to. Do not retry. Ask the user which app they have open.",
  });

/** Why a SPERT CFD session cannot read. It has no Read Mode to turn on. */
export const CFD_READ_NOT_PERMITTED =
  "This session cannot read the project. Ask the user to disconnect in " +
  "SPERT CFD and connect again.";

/**
 * Envelope for a failed op write. This server's own errors say what they are;
 * anything else is logged by status and answered with one fixed sentence, so
 * Firestore's text (which can name a document) never reaches a reply.
 *
 * @param {unknown} e The caught error.
 * @return {Envelope} The refusal envelope.
 */
export function writeFailure(e: unknown): Envelope {
  if (e instanceof SessionError) {
    if (e.code === "session_not_found") return sessionNotFound();
    if (e.code === "write_not_permitted") return writeNotPermitted();
    return ok({
      status: "error",
      error: "internal",
      message: `Op write failed: ${e.message}`,
    });
  }
  logCaught("op write", e);
  return ok({
    status: "error",
    error: "internal",
    message: "Op write failed; retry.",
  });
}

/**
 * Envelope for a tool called against another app's session.
 *
 * @param {string} expected The calling app's id.
 * @param {string | null} actual The session's app id, or null if absent.
 * @return {Envelope} The refusal envelope.
 */
export const wrongApp = (expected: string, actual: string | null) =>
  ok({
    status: "wrong_app",
    message:
      `This session belongs to ${actual ?? "an unknown app"}, not ` +
      `${expected}. Use that app's tools, or ask the user to pair from ` +
      `${expected}.`,
  });

/**
 * Refuse a session that is not the calling app's, one with no appId included.
 * Every app tool runs this; get_session_info, which belongs to no app, does
 * not. The refusal names the session's app only when it is a known one.
 *
 * @param {DocumentData} session The loaded session document.
 * @param {string} expectedAppId The calling app's id.
 * @return {Envelope | null} A refusal envelope, or null to proceed.
 */
export function checkSessionAppId(
  session: DocumentData,
  expectedAppId: string,
): Envelope | null {
  return session.appId === expectedAppId ?
    null : wrongApp(expectedAppId, repeatable(session, "appId"));
}

// ── Session tools ───────────────────────────────────────────────────────────

/** Finds the session a tool call is for, or the refusal to answer with. */
export type SessionLoader =
  () => Promise<{session: LiveSession} | {refusal: Envelope}>;

type SessionShape = {sessionId: z.ZodString} & z.ZodRawShape;

/**
 * Register a tool that takes a sessionId. Every such tool goes through here.
 *
 * The published schema keeps `sessionId`, but the handler never receives it:
 * it gets a loader for the session the value belongs to, and the other
 * arguments. A handler calls the loader when it is ready to, so a size check
 * can still refuse a call before any session is read.
 *
 * The outer catch is needed because the MCP SDK answers a thrown error with
 * that error's own text.
 *
 * @param {McpServer} server MCP server to register on.
 * @param {Firestore} db Admin Firestore instance.
 * @param {string} name Tool name.
 * @param {string} description Tool description.
 * @param {SessionShape} shape Input shape, sessionId included.
 * @param {Function} handler Receives the loader and the other arguments.
 * @return {void}
 */
export function sessionTool<S extends SessionShape>(
  server: McpServer,
  db: Firestore,
  name: string,
  description: string,
  shape: S,
  handler: (
    lookup: SessionLoader,
    args: Omit<z.infer<z.ZodObject<S>>, "sessionId">,
  ) => Promise<Envelope>,
): void {
  const callback = async (
    {sessionId, ...args}: {sessionId: string} & Record<string, unknown>,
  ): Promise<Envelope> => {
    const lookup: SessionLoader = async () => {
      try {
        const found = await resolveSession(db, sessionId);
        if (found.kind === "live") return {session: found.session};
        return {
          refusal: found.kind === "replaced" ?
            sessionReplaced() : sessionNotFound(),
        };
      } catch (e: unknown) {
        logCaught("session lookup", e);
        return {refusal: temporaryError()};
      }
    };
    try {
      return await handler(
        lookup, args as Omit<z.infer<z.ZodObject<S>>, "sessionId">,
      );
    } catch (e: unknown) {
      logCaught(name, e);
      return temporaryError();
    }
  };
  server.tool(name, description, shape, callback as unknown as ToolCallback<S>);
}

// ── Op size ──────────────────────────────────────────────────────────────────
// writeOpBatch writes each op as ONE Firestore document, and a document cannot
// exceed 1 MiB (1,048,576 bytes): a larger op fails as "Op write failed" after
// the call has passed every schema check. BULK_BYTE_LIMIT is measured on a JSON
// proxy of {op, payload}. Measured on the Firestore emulator through the real
// writeOpBatch (2026-11-12): the emulator refuses at 1,048,577 bytes, a payload
// of exactly 800,000 JSON bytes is an 800,174-byte document (writeOpBatch adds
// the document name, seq, two timestamps and source), and for text-heavy
// payloads JSON over-counts (quotes, key syntax). That leaves about 248 KB.
// The proxy counts numbers as their digits where Firestore counts 8 bytes, so
// re-measure before guarding an op made mostly of numbers.
export const BULK_BYTE_LIMIT = 800_000;

/**
 * Byte guard for an op. Pure: no Firestore read and no rate token, so tools
 * run it before loading the session, and an oversized call reports
 * payload_too_large ahead of any session or gate refusal (Scheduler F3-11).
 * @param {string} op Op name.
 * @param {object} payload Op payload, exactly as it would be written.
 * @param {Function} message Builds the refusal text from the measured size.
 * @return {Envelope | null} Refusal envelope when too large, else null.
 */
export function checkPayloadSize(
  op: string,
  payload: object,
  message: (bytes: number) => string = () =>
    "Split this call into smaller batches.",
): Envelope | null {
  const bytes = Buffer.byteLength(JSON.stringify({op, payload}), "utf8");
  if (bytes > BULK_BYTE_LIMIT) {
    return ok({
      status: "error",
      error: "payload_too_large",
      message: message(bytes),
    });
  }
  return null;
}

// ── Project size ─────────────────────────────────────────────────────────────
// The most a tool that returns a whole project returns, in characters of its
// JSON. Forecaster keeps its copy to this many characters, and Story Map and
// Scheduler keep theirs to this many bytes, which is never more characters. So
// a copy one of them made is returned whole; emulator-tests/projectSize.test.ts
// stores one of each to show it.
export const MAX_PROJECT_CHARACTERS = 900_000;

/**
 * Refuse a stored project that is too large to return.
 * @param {unknown} project The stored value.
 * @param {string} message What to tell the assistant.
 * @return {Envelope | null} Refusal envelope when too large, else null.
 */
export function checkProjectSize(
  project: unknown,
  message: string,
): Envelope | null {
  const json = JSON.stringify(project ?? null);
  return json.length > MAX_PROJECT_CHARACTERS ?
    ok({status: "error", error: "project_too_large", message}) : null;
}

// ── Tool input size ──────────────────────────────────────────────────────────
// index.ts passes this to McpServer as maxToolInputElements (SDK 1.32.0, the
// fix for GHSA-46jr-4wx8-v453; the option is off unless set). Before zod runs,
// the SDK counts every own key of every object and every element of every
// array in a call's arguments, at every depth, and refuses a call whose count
// exceeds this. String length is not counted. Measured 2026-11-15: the
// largest legal call of any tool is scheduler_bulk_import's at 5,406 (6 keys,
// 100 activities x 10, 100 milestones x 4, 500 assignments x 3, 500
// dependencies x 5). toolInputElements.test.ts derives every tool's largest
// legal call from its schema and fails if one exceeds this, so a cap raised
// past it is caught there.
export const MAX_TOOL_INPUT_ELEMENTS = 6_000;

// ── Shared session tools ─────────────────────────────────────────────────────
// resolve_session_code and get_session_info are app-agnostic and MUST be
// registered exactly once per server (the MCP SDK throws on a duplicate tool
// name, and the server is constructed fresh per request). Every app's
// register*Tools registers only its own app-specific tools.

// What get_session_info says for three of the four apps with MCP tools: the
// word for the work that is open, and the tool that reads it. Looked up as an
// own property. SPERT CFD has its own words (cfdSessionMessage). A session
// whose appId is not a known one gets the neutral reply naming every read tool.
const OPEN_WORK_BY_APP_ID: Record<string, {noun: string; readTool: string}> = {
  storymap: {noun: "product", readTool: "storymap_get_product"},
  scheduler: {noun: "project", readTool: "scheduler_get_project"},
  forecaster: {noun: "project", readTool: "forecaster_get_project"},
};
const READ_TOOLS =
  "storymap_get_product, scheduler_get_project, forecaster_get_project or " +
  "cfd_get_flow_summary";

/**
 * What get_session_info says for a SPERT CFD session, which only reads and
 * stays with one project.
 *
 * @param {DocumentData} session The session's data.
 * @return {string} The message.
 */
function cfdSessionMessage(session: DocumentData): string {
  return session.consentRead === true ?
    "This session is connected to one project in SPERT CFD. It is " +
      "read-only: nothing can be changed. Call cfd_get_flow_summary first; " +
      "it says whether that project is open now and how old the copy is." :
    CFD_READ_NOT_PERMITTED;
}

/**
 * What the assistant is told when a pairing code gives it no session.
 *
 * @param {ClaimResult} claim The refused claim.
 * @return {Envelope} The refusal envelope.
 */
function claimRefused(
  claim: Exclude<ClaimResult, {kind: "ok"}>,
): Envelope {
  switch (claim.kind) {
  case "session_ended":
    return ok({
      status: "error",
      error: "session_not_found",
      message:
        "The session behind this code has ended. Ask the user to open the " +
        "AI panel in their SPERT Suite app (the button reads AI or Connect " +
        "AI) and give you a new code.",
    });
  case "code_not_found":
  case "code_expired":
    return ok({
      status: "error",
      error: claim.kind,
      message:
        (claim.kind === "code_expired" && claim.used ?
          "This code was already used, and a used code stops working about " +
            "a minute after that. " : "") +
        "Ask the user to close and reopen the AI panel in their SPERT Suite " +
        "app and give you the new code.",
    });
  }
}

/**
 * Register the shared, app-agnostic session tools on an MCP server.
 *
 * @param {McpServer} server MCP server to register tools on.
 * @param {Firestore} db Admin Firestore instance (bypasses rules).
 * @return {void}
 */
export function registerSharedSessionTools(
  server: McpServer,
  db: Firestore,
): void {
  server.tool(
    "resolve_session_code",
    `Resolve a human-readable pairing code (e.g. CRANE-0384216791) into a
sessionId for the other tools. CALL THIS FIRST when the user gives you a
pairing code. Codes are case-insensitive and single-use: an unused code
expires in 15 minutes, and a used one stops working about a minute after it
is first resolved. Every resolve returns a new sessionId: use it from now on,
because any earlier one stops working. After resolving, call
get_session_info.`,
    // Shape lives with mintCode: see RESOLVABLE_CODE in ../pairingCode.
    {code: z.string().regex(RESOLVABLE_CODE)},
    async ({code}) => {
      try {
        const claim = await claimPairingCode(db, code.toUpperCase());
        if (claim.kind !== "ok") return claimRefused(claim);
        return ok({
          status: "ok",
          sessionId: claim.token,
          message:
            "Session resolved. Call get_session_info to learn what is " +
            "open. Use this sessionId from now on. Any earlier one stops " +
            "working." + (claim.replaced ?
              " An assistant or chat paired earlier is now disconnected. If " +
              "the user doesn't recognise it, tell them." : ""),
        });
      } catch (e: unknown) {
        logCaught("resolve_session_code", e);
        return temporaryError();
      }
    },
  );

  sessionTool(
    server,
    db,
    "get_session_info",
    `Check session status and learn what is currently open: a product in SPERT
Story Map, a project in SPERT Scheduler, SPERT Forecaster or SPERT CFD. Call
this after resolve_session_code. The response includes an appId identifying
which SPERT Suite app the session belongs to — use that app's tools. To add to
or edit what is open, first call that app's read tool (${READ_TOOLS}) to discover its
structure and entity ids (requires Read Mode — if not enabled, ask the user
to turn it on in the Connect AI panel). Then use the app's fine-grained
tools. SPERT CFD is read-only: its tools read the project, and nothing in it can
be changed.`,
    {sessionId: z.string().uuid()},
    async (lookup) => {
      const found = await lookup();
      if ("refusal" in found) return found.refusal;
      const session = found.session.data;
      try {
        await touchSession(found.session.ref);
      } catch {
        // non-fatal: presence refresh is best-effort
      }
      const appId = repeatable(session, "appId");
      const inApp = appId ? ` in ${appId}` : "";
      const work = appId !== null &&
        Object.prototype.hasOwnProperty.call(OPEN_WORK_BY_APP_ID, appId) ?
        OPEN_WORK_BY_APP_ID[appId] : undefined;
      const readMode = " to discover its entity ids (Read Mode required " +
        "— if off, ask the user to enable it in the Connect AI panel), " +
        "then use the app's fine-grained create/update tools.";
      let message: string;
      // From the stored value, so an id too long to repeat is still "open".
      const stored: unknown = session.openProductId;
      if (appId === "cfd") {
        message = cfdSessionMessage(session);
      } else if (typeof stored === "string" && stored !== "") {
        message = work ?
          `A ${work.noun} is open${inApp}. Use that app's tools to build or ` +
            `edit. To add to or edit the existing ${work.noun}, first call ` +
            `${work.readTool}${readMode}` :
          `Something is open${inApp}. Use that app's tools to build or ` +
            "edit. To add to or edit what is open, first call the app's " +
            `read tool (${READ_TOOLS})${readMode}`;
      } else {
        message = work ?
          `No ${work.noun} is open. Ask the user to open one in their SPERT ` +
            "Suite app." :
          "Nothing is open. Ask the user to open their work in their SPERT " +
            "Suite app.";
      }
      return ok({
        status: "ok",
        appId,
        openProductId: repeatable(session, "openProductId"),
        consentWrite: session.consentWrite,
        consentRead: session.consentRead,
        browserConnected: isBrowserConnected(session),
        appVersion: repeatable(session, "appVersion"),
        message,
      });
    },
  );
}
