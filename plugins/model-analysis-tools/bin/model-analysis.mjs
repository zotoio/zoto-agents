#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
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
  login,
  logout,
  scoreResults,
  suiteRoots,
  whoami,
} from "../src/index.mjs";

function usage(message = null, exitCode = 2) {
  if (message) process.stderr.write(`${message}\n`);
  process.stderr.write(`Usage:
  model-analysis themes
  model-analysis roots
  model-analysis suites
  model-analysis results
  model-analysis score --results <file> [--run-dir <dir>] [--write] [--adjudicator-mode jev|self]
  model-analysis compare --results <a.json> --results <b.json> [--allow-untrusted]
  model-analysis jev --results <file> [--dry-run] [--write] [--max-calls N]
  model-analysis transcripts
  model-analysis design --theme <pack> | --type <scenario> [--mcp-server <spec>] [--count n] [--write] [--out <file>]
  model-analysis generate --theme <pack> [--size small|medium|large] [--count n] [--domain-focus <text>] [--languages <list>] [--constraints <text>] [--classifiers <list>] [--risk-posture <text>] [--task-families <list>] [--difficulty <text>] [--mcp-server <spec>] [--out <file>] [--force] [--model <slug>]
  model-analysis execute --suite <id-or-file> [--model <slug>] [--limit n]
  model-analysis login [--site <url>] [--no-browser]
  model-analysis logout [--site <url>]
  model-analysis whoami [--site <url>]
  model-analysis mcp [--http] [--port 8765]
`);
  process.exit(exitCode);
}

function flag(argv, name) {
  return argv.includes(name);
}

function values(argv, name) {
  const out = [];
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === name) {
      const value = argv[i + 1];
      if (!value || value.startsWith("--")) usage(`Missing value for ${name}`);
      out.push(value);
    }
  }
  return out;
}

function value(argv, name, fallback = null) {
  const found = values(argv, name);
  return found.length ? found[found.length - 1] : fallback;
}

function print(data) {
  process.stdout.write(`${JSON.stringify(data, null, 2)}\n`);
}

const argv = process.argv.slice(2);
const command = argv[0];
if (!command || command === "-h" || command === "--help") usage(null, 0);

loadWorkspaceEnv();

try {
  if (command === "login") {
    print(await login({
      site: value(argv, "--site") || undefined,
      open: !flag(argv, "--no-browser"),
    }));
  } else if (command === "logout") {
    print(await logout({ site: value(argv, "--site") || undefined }));
  } else if (command === "whoami") {
    print(await whoami({ site: value(argv, "--site") || undefined }));
  } else if (command === "themes") print(listThemePacks());
  else if (command === "roots") print(suiteRoots());
  else if (command === "transcripts") print(analyseCursorTranscripts());
  else if (command === "design") {
    const designed = await designScenarios({
      theme: value(argv, "--theme"),
      type: value(argv, "--type"),
      count: Number(value(argv, "--count", "6")),
      mcpServer: value(argv, "--mcp-server"),
      write: flag(argv, "--write"),
      out: value(argv, "--out"),
      model: value(argv, "--model", process.env.MODEL_ANALYSIS_DESIGN_MODEL || "composer-2.5"),
    });
    print(designed);
    if (designed?.needs_user_input) process.exit(2);
  }
  else if (command === "generate") {
    print(
      await generateSuite({
        theme: value(argv, "--theme", "classifier-safety"),
        size: value(argv, "--size", "small"),
        count: value(argv, "--count") ? Number(value(argv, "--count")) : null,
        domainFocus: value(argv, "--domain-focus"),
        languages: value(argv, "--languages"),
        constraints: value(argv, "--constraints"),
        classifiers: value(argv, "--classifiers"),
        riskPosture: value(argv, "--risk-posture"),
        taskFamilies: value(argv, "--task-families"),
        difficulty: value(argv, "--difficulty"),
        mcpServer: value(argv, "--mcp-server"),
        out: value(argv, "--out"),
        force: flag(argv, "--force"),
        coverageFloors: !flag(argv, "--skip-validate") && !value(argv, "--count"),
        validate: !flag(argv, "--skip-validate"),
        model: value(argv, "--model", process.env.MODEL_ANALYSIS_DESIGN_MODEL || "composer-2.5"),
      }),
    );
  } else if (command === "execute") {
    print(
      await executeSuite({
        suite: value(argv, "--suite"),
        model: value(argv, "--model", process.env.MODEL_ANALYSIS_EVAL_MODEL || "composer-2.5"),
        limit: Number(value(argv, "--limit", "4")),
      }),
    );
  }
  else if (command === "suites") print(listSuites());
  else if (command === "results") print(listResults());
  else if (command === "score") {
    print(
      scoreResults({
        results: value(argv, "--results"),
        runDir: value(argv, "--run-dir"),
        write: flag(argv, "--write"),
        adjudicatorMode: value(argv, "--adjudicator-mode"),
      }),
    );
  } else if (command === "compare") {
    print(
      compareRuns({
        results: values(argv, "--results"),
        allowUntrusted: flag(argv, "--allow-untrusted"),
        allowLegacy: flag(argv, "--allow-legacy"),
        allowPromptSetDiff: flag(argv, "--allow-prompt-set-diff"),
        allowRepeatMismatch: flag(argv, "--allow-repeat-mismatch"),
        outJson: value(argv, "--out-json"),
        outMd: value(argv, "--out-md"),
      }),
    );
  } else if (command === "jev") {
    print(
      jevJudge({
        results: value(argv, "--results"),
        runDir: value(argv, "--run-dir"),
        suite: value(argv, "--suite"),
        dryRun: !flag(argv, "--write") || flag(argv, "--dry-run"),
        write: flag(argv, "--write"),
        maxCalls: Number(value(argv, "--max-calls", "10")),
        model: value(argv, "--model", "jev-latest"),
      }),
    );
  } else if (command === "mcp") {
    const http = flag(argv, "--http");
    const port = value(argv, "--port", process.env.MODEL_ANALYSIS_MCP_PORT || "8765");
    const cliRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
    const mcpArgs = [join(cliRoot, "mcp", "server.mjs")];
    if (http) mcpArgs.push("--http", "--port", String(port));
    const ran = spawnSync(process.execPath, mcpArgs, { stdio: "inherit", cwd: cliRoot });
    process.exit(ran.status ?? 1);
  } else usage(`Unknown command: ${command}`);
} catch (error) {
  process.stderr.write(`${error.message || error}\n`);
  process.exit(1);
}
