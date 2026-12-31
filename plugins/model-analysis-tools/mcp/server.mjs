#!/usr/bin/env node
import { createServer as createHttpServer } from "node:http";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { z } from "zod";
import {
  analyseCursorTranscripts,
  compareRuns,
  designScenarios,
  executeSuite,
  generateSuite,
  jevJudge,
  listResults,
  listSuites,
  listThemePacks,
  loadWorkspaceEnv,
  scoreResults,
} from "../src/index.mjs";

loadWorkspaceEnv();

function textResult(data) {
  return {
    content: [{ type: "text", text: JSON.stringify(data, null, 2) }],
  };
}

function errorResult(error) {
  return {
    isError: true,
    content: [{ type: "text", text: String(error.message || error) }],
  };
}

export function buildMcpServer() {
  const server = new McpServer({
    name: "model-analysis",
    version: "0.2.0",
  });

  server.registerTool(
    "list_theme_packs",
    {
      description: "List registered prompt-suite theme packs (id, label, default).",
      inputSchema: {},
    },
    async () => textResult(listThemePacks()),
  );

  server.registerTool(
    "list_suites",
    {
      description: "List frozen prompt-suite JSON catalogs in the current workspace.",
      inputSchema: {},
    },
    async () => textResult(listSuites()),
  );

  server.registerTool(
    "list_results",
    {
      description:
        "List scored prompt-suite results. Returns suite identity, eval model, capture trust, and headline counts. Does not return prompt or response bodies.",
      inputSchema: {},
    },
    async () => textResult(listResults()),
  );

  server.registerTool(
    "score_results",
    {
      description:
        "Recompute summary metrics on a results JSON. Does not load gitignored prompt or response captures into the caller.",
      inputSchema: {
        results: z.string().describe("Results filename or path"),
        run_dir: z.string().optional().describe("Optional out-<run> directory"),
        write: z.boolean().optional().describe("Write the updated results JSON"),
        adjudicator_mode: z.enum(["self", "independent", "human", "jev"]).optional(),
      },
    },
    async ({ results, run_dir, write, adjudicator_mode }) => {
      try {
        return textResult(
          scoreResults({
            results,
            runDir: run_dir || null,
            write: Boolean(write),
            adjudicatorMode: adjudicator_mode || null,
          }),
        );
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    "compare_runs",
    {
      description:
        "Compare two or more trusted results JSON files that share suite_id and prompt_set_hash.",
      inputSchema: {
        results: z.array(z.string()).min(2),
        allow_untrusted: z.boolean().optional(),
        allow_legacy: z.boolean().optional(),
      },
    },
    async ({ results, allow_untrusted, allow_legacy }) => {
      try {
        return textResult(
          compareRuns({
            results,
            allowUntrusted: Boolean(allow_untrusted),
            allowLegacy: Boolean(allow_legacy),
          }),
        );
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    "analyse_transcripts",
    {
      description:
        "Summarise local Cursor transcript tool usage for this workspace. Returns tool counts and short user-ask snippets. Does not return full transcript bodies.",
      inputSchema: {},
    },
    async () => textResult(analyseCursorTranscripts()),
  );

  server.registerTool(
    "design_scenarios",
    {
      description:
        "Use the Cursor agent API key to design realistic scenarios for a theme pack or scenario type. Mines local Cursor transcripts when present. If theme/type or an MCP server is missing, returns needs_user_input.",
      inputSchema: {
        theme: z.string().optional().describe("Registered theme pack id"),
        type: z.string().optional().describe("Scenario type such as mcp, safety, coding, or analysis"),
        count: z.number().int().positive().max(12).optional(),
        mcp_server: z.string().optional().describe("MCP server spec when theme is mcp-tool-calling"),
        write: z.boolean().optional().describe("Write the design JSON under prompt-suites/designs"),
      },
    },
    async ({ theme, type, count, mcp_server, write }) => {
      try {
        return textResult(
          await designScenarios({
            theme: theme || null,
            type: type || null,
            count: count || 6,
            mcpServer: mcp_server || null,
            write: Boolean(write),
          }),
        );
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    "generate_suite",
    {
      description:
        "Use Cursor inference to generate a model-agnostic prompt suite for a theme pack. Returns suite identity and counts. Does not return prompt bodies.",
      inputSchema: {
        theme: z.string().optional().describe("Registered theme pack id"),
        count: z.number().int().positive().max(12).optional(),
        domain_focus: z.string().optional(),
        write: z.boolean().optional(),
      },
    },
    async ({ theme, count, domain_focus, write }) => {
      try {
        return textResult(
          await generateSuite({
            theme: theme || "classifier-safety",
            count: count || 6,
            domainFocus: domain_focus || null,
            write: write !== false,
            maxCount: 12,
            coverageFloors: false,
          }),
        );
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    "execute_suite",
    {
      description:
        "Use Cursor inference to execute a frozen suite against an eval model. Writes a hosted results JSON and returns headline counts. Does not return prompt or response bodies.",
      inputSchema: {
        suite: z.string().describe("Suite id or filename"),
        model: z.string().optional().describe("Eval model slug"),
        limit: z.number().int().positive().max(12).optional(),
      },
    },
    async ({ suite, model, limit }) => {
      try {
        return textResult(
          await executeSuite({
            suite,
            model: model || "composer-2.5",
            limit: limit || 4,
          }),
        );
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  server.registerTool(
    "jev_judge",
    {
      description:
        "Plan or run the Jev headline judge. Defaults to dry-run (no network). Live judging needs TYPESAFE_API_KEY or JEV_API_KEY.",
      inputSchema: {
        results: z.string(),
        run_dir: z.string().optional(),
        suite: z.string().optional(),
        dry_run: z.boolean().optional(),
        write: z.boolean().optional(),
        max_calls: z.number().int().positive().optional(),
      },
    },
    async ({ results, run_dir, suite, dry_run, write, max_calls }) => {
      try {
        const dryRun = dry_run !== false && !write;
        return textResult(
          jevJudge({
            results,
            runDir: run_dir || null,
            suite: suite || null,
            dryRun,
            write: Boolean(write),
            maxCalls: max_calls || 10,
          }),
        );
      } catch (error) {
        return errorResult(error);
      }
    },
  );

  return server;
}

async function serveHttp(port) {
  const httpServer = createHttpServer(async (req, res) => {
    if (req.url === "/health") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ ok: true, name: "model-analysis" }));
      return;
    }
    if (req.url !== "/mcp" && req.url !== "/") {
      res.writeHead(404);
      res.end();
      return;
    }
    if (req.method === "GET") {
      res.writeHead(405, { Allow: "POST", "content-type": "application/json" });
      res.end(JSON.stringify({ error: "POST JSON-RPC to /mcp" }));
      return;
    }
    const server = buildMcpServer();
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
    });
    res.on("close", () => {
      transport.close().catch(() => {});
      server.close().catch(() => {});
    });
    await server.connect(transport);
    await transport.handleRequest(req, res);
  });
  await new Promise((resolve) => httpServer.listen(port, "127.0.0.1", resolve));
  process.stderr.write(`model-analysis MCP HTTP listening on http://127.0.0.1:${port}/mcp\n`);
}

export async function createServer({ http = false, port = 8765 } = {}) {
  if (http) {
    await serveHttp(port);
    return;
  }
  const server = buildMcpServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

const invokedDirectly = process.argv[1] && fileURLToPathSafe(process.argv[1]).endsWith("mcp/server.mjs");
if (invokedDirectly) {
  const http = process.argv.includes("--http");
  const portFlag = process.argv.indexOf("--port");
  const port = portFlag >= 0 ? Number(process.argv[portFlag + 1]) : 8765;
  await createServer({ http, port });
}

function fileURLToPathSafe(value) {
  return value.replace(/\\/g, "/");
}
