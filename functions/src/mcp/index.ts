// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

import {onRequest} from "firebase-functions/v2/https";
import {initializeApp, getApps} from "firebase-admin/app";
import {getFirestore} from "firebase-admin/firestore";
import {McpServer} from "@modelcontextprotocol/sdk/server/mcp.js";
import {
  StreamableHTTPServerTransport,
} from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import {registerStorymapTools} from "./tools/storymap";
import {registerSchedulerTools} from "./tools/scheduler";
import {registerForecasterTools} from "./tools/forecaster";
import {registerCfdTools} from "./tools/cfd";
import {
  registerSharedSessionTools,
  MAX_TOOL_INPUT_ELEMENTS,
} from "./tools/shared";
import {checkIpRateLimit} from "./rateLimit";
import {clientAddress} from "./clientAddress";
import {isRequestTooLarge} from "./requestSize";
import {
  BROWSER_PAGE_HEADERS,
  BROWSER_PAGE_HTML,
  wantsBrowserPage,
} from "./browserPage";

if (getApps().length === 0) initializeApp();

// MCP 1.19.0 (landing 2.13.1): the server's `instructions`, which a client
// shows its AI assistant on initialize. They point an assistant asked how to
// USE an app (rather than about the open project's data) to that app's guides
// in the SPERT® Suite Help Center. The addresses are a published contract:
// they are the slugs in the landing page's src/data/help.ts, pinned by G1 in
// src/guards/help-center.test.ts. Pinned here by serverInstructions.test.ts,
// which compares them as literals. MCP 1.19.1 (landing 2.15.3) adds the
// Connect AI setup page, for an assistant asked how to connect. MCP 1.21.1
// (landing 2.20.1) names SPERT® CFD and its guides.
const SERVER_INSTRUCTIONS =
  "This server connects you to the project a user has open in SPERT® " +
  "Story Map, SPERT® Scheduler, SPERT® Forecaster or SPERT® CFD, once they " +
  "pair it with a session code. For questions about how to use an app, " +
  "rather than about the open project's data, point the user to that app's " +
  "guides in the SPERT® Suite Help Center: " +
  "https://spertsuite.com/help/storymap, " +
  "https://spertsuite.com/help/scheduler, " +
  "https://spertsuite.com/help/forecaster or " +
  "https://spertsuite.com/help/cfd. To add SPERT® Suite to an " +
  "assistant, or if the connection isn't working, point the user to " +
  "https://spertsuite.com/help/connect-ai. Guides for every SPERT® Suite " +
  "app are at https://spertsuite.com/help.";

export const mcpSpertSuite = onRequest(
  // Requests on one instance share its memory, so the two figures were measured
  // together. Taking `memory` out does not undo it: a deploy that states none
  // keeps what is deployed.
  {region: "us-central1", cors: true, memory: "2GiB", concurrency: 8},
  async (req, res) => {
    // MCP 1.19.2: a person who clicks the address (in a guide, an email, a
    // chat) gets a page saying what it is, not the 405 below. Only a GET that
    // asks for HTML and not for an SSE stream; see browserPage.ts.
    if (wantsBrowserPage(req.method, req.headers.accept)) {
      res.set(BROWSER_PAGE_HEADERS);
      res.status(200).send(BROWSER_PAGE_HTML);
      return;
    }
    if (req.method !== "POST") {
      res.status(405).json({error: "Method not allowed"});
      return;
    }
    const ip =
      clientAddress(req.headers["x-forwarded-for"], req.socket.remoteAddress);
    if (!checkIpRateLimit(ip)) {
      res.set("Retry-After", "60");
      res.status(429).json({error: "Too many requests"});
      return;
    }
    // AI-1 (2026-10-24 audit): reject JSON-RPC batch arrays. The MCP SDK
    // transport executes every call in a batch, but checkIpRateLimit above
    // counts one HTTP request — so a single POST carrying hundreds of
    // resolve_session_code calls was hundreds of pairing-code guesses for one
    // rate-limit tick. No SPERT client batches; one request per call is the
    // normal MCP shape.
    if (Array.isArray(req.body)) {
      res.status(400).json({error: "Batch requests are not supported"});
      return;
    }
    // MCP 1.21.3: Connect AI limits the size of a request (requestSize.ts).
    if (isRequestTooLarge(req.body)) {
      res.status(413).json({error: "Request is too large"});
      return;
    }
    const db = getFirestore();
    // maxToolInputElements refuses an over-large call before zod parses it
    // (see MAX_TOOL_INPUT_ELEMENTS in tools/shared.ts).
    const server = new McpServer(
      {name: "spert-suite", version: "1.21.4"},
      {
        maxToolInputElements: MAX_TOOL_INPUT_ELEMENTS,
        instructions: SERVER_INSTRUCTIONS,
      },
    );
    // Shared session tools (resolve_session_code, get_session_info) register
    // exactly once; each app's register*Tools adds only its own tools.
    registerSharedSessionTools(server, db);
    registerStorymapTools(server, db);
    registerSchedulerTools(server, db);
    registerForecasterTools(server, db);
    registerCfdTools(server, db);
    // Stateless: one fresh McpServer + transport per POST. Validated via
    // emulator POC (tools/call works with no prior initialize; cross-POST
    // session continuity is not required).
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
    });
    res.on("close", () => {
      transport.close().catch(() => undefined);
      server.close().catch(() => undefined);
    });
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  },
);
