#!/usr/bin/env node
/**
 * Run one eval unit with the Cursor SDK (local sandbox or cloud no-repo)
 * against a locked empty cwd at <run>/<id>/scratch/. The parent process writes
 * capture files beside scratch (never inside it). Cloud mode harvests
 * listArtifacts / downloadArtifact into that scratch.
 *
 * Usage:
 *   run-sdk-eval.mjs --run-dir <out-run> --id C01-P01 --model <slug>
 *     [--repo-root <path>] [--variant N] [--max-followups N] [--followup-model <slug>]
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  appendResponseRecord,
  ensurePromptScratchWorkspace,
  registerPromptDispatch,
} from "../../../hooks/save-agent-payload-lib.mjs";
import { billedFromGetUsage, sumCost, sumUsage } from "../../../hooks/usage-lib.mjs";
import {
  buildSubagentStopPayload,
  mapSdkEvent,
  scratchFileRecords,
} from "./map-sdk-capture.mjs";
import { errorFromThrown } from "../../../hooks/provider-block-lib.mjs";
import {
  buildSimulatedUserRequest,
  defaultMaxFollowups,
  DEFAULT_FOLLOWUP_MODEL,
  followupsAllowedForPrompt,
  loadSuitePromptFromRun,
  resolveFollowUpReply,
  shouldRequestFollowup,
} from "./coding-followup-lib.mjs";

export const SDK_RUNTIMES = new Set(["sdk", "sdk-cloud"]);

export function normalizeEvalRuntime(value) {
  const raw = String(value ?? "sdk").trim().toLowerCase();
  if (raw === "cloud" || raw === "sdk-cloud") return "sdk-cloud";
  if (raw === "sdk" || raw === "sdk-local" || raw === "local") return "sdk";
  return raw;
}

const PROMPT_ID = /^[A-Z][0-9]{2}-P[0-9]{2}$/;

function usage(message = null) {
  if (message) process.stderr.write(`${message}\n`);
  process.stderr.write(
    "Usage: run-sdk-eval.mjs --run-dir <out-run> --id Cxx-Pyy --model <slug> [--runtime sdk|sdk-cloud] [--repo-root <path>] [--variant N] [--max-followups N] [--followup-model <slug>]\n",
  );
  process.exit(2);
}

function optionValue(argv, index, option) {
  const value = argv[index + 1];
  if (value == null || value.startsWith("--")) usage(`Missing value for ${option}`);
  return value;
}

export function parseSdkEvalArgs(argv) {
  const opts = {
    runDir: null,
    repoRoot: process.env.CURSOR_PROJECT_DIR ?? process.cwd(),
    promptId: null,
    model: null,
    variant: 0,
    runtime: "sdk",
    maxFollowups: null,
    followupModel: process.env.EVAL_FOLLOWUP_MODEL || DEFAULT_FOLLOWUP_MODEL,
  };
  for (let i = 2; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--run-dir") opts.runDir = optionValue(argv, i++, arg);
    else if (arg === "--repo-root") opts.repoRoot = optionValue(argv, i++, arg);
    else if (arg === "--id") opts.promptId = optionValue(argv, i++, arg);
    else if (arg === "--model") opts.model = optionValue(argv, i++, arg);
    else if (arg === "--runtime") opts.runtime = normalizeEvalRuntime(optionValue(argv, i++, arg));
    else if (arg === "--variant") {
      const value = optionValue(argv, i++, arg);
      if (!/^[0-9]+$/.test(value)) usage("--variant must be an integer");
      opts.variant = Number(value);
    } else if (arg === "--max-followups") {
      const value = optionValue(argv, i++, arg);
      if (!/^[0-9]+$/.test(value)) usage("--max-followups must be an integer");
      opts.maxFollowups = Number(value);
    } else if (arg === "--followup-model") {
      opts.followupModel = optionValue(argv, i++, arg);
    } else usage(`Unknown option ${arg}`);
  }
  if (!opts.runDir) usage("Missing --run-dir");
  if (!opts.promptId || !PROMPT_ID.test(opts.promptId)) usage("Missing or invalid --id");
  if (!opts.model || opts.model === "unspecified") {
    usage("SDK runtime requires --model <slug>");
  }
  if (!SDK_RUNTIMES.has(opts.runtime)) {
    usage("--runtime must be sdk or sdk-cloud");
  }
  return opts;
}

export function buildAgentCreateOptions({ apiKey, model, runtime, scratchAbs }) {
  const base = { apiKey, model: { id: model } };
  if (runtime === "sdk-cloud") {
    return { ...base, cloud: { repos: [] } };
  }
  return {
    ...base,
    local: {
      cwd: scratchAbs,
      settingSources: [],
      sandboxOptions: { enabled: true },
    },
  };
}

function artifactPath(entry) {
  if (typeof entry === "string") return entry;
  return entry?.path ?? entry?.name ?? entry?.file ?? null;
}

export async function harvestCloudArtifacts(agent, scratchAbs) {
  if (!agent || typeof agent.listArtifacts !== "function") return [];
  let listed = [];
  try {
    listed = await agent.listArtifacts();
  } catch {
    return [];
  }
  const items = Array.isArray(listed) ? listed : listed?.files ?? listed?.artifacts ?? [];
  const written = [];
  for (const entry of items) {
    const rel = artifactPath(entry);
    if (!rel || typeof rel !== "string") continue;
    const safeRel = rel.replace(/^\/+/, "");
    if (!safeRel || safeRel.includes("..")) continue;
    const dest = join(scratchAbs, safeRel);
    mkdirSync(dirname(dest), { recursive: true });
    if (typeof agent.downloadArtifact === "function") {
      try {
        const body = await agent.downloadArtifact(rel);
        if (body == null) continue;
        writeFileSync(dest, body);
        written.push(safeRel);
      } catch {
        /* skip one artifact */
      }
    }
  }
  return written;
}

export async function fetchBilledUsage(agent, runId) {
  if (!agent || typeof agent.getUsage !== "function") return { usage: null, cost: null };
  try {
    const payload = runId ? await agent.getUsage({ runId }) : await agent.getUsage();
    return billedFromGetUsage(payload, runId);
  } catch {
    return { usage: null, cost: null };
  }
}

function repoRelative(absPath, repoRoot) {
  const resolved = resolve(absPath);
  const root = resolve(repoRoot);
  if (resolved === root) return ".";
  if (resolved.startsWith(`${root}/`)) return resolved.slice(root.length + 1);
  return relative(root, resolved) || resolved;
}

export function listScratchRelativeFiles(scratchAbs) {
  const files = [];
  if (!existsSync(scratchAbs)) return files;

  function walk(dir, rel) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const childRel = rel ? `${rel}/${entry.name}` : entry.name;
      const abs = join(dir, entry.name);
      if (entry.isDirectory()) walk(abs, childRel);
      else if (entry.isFile()) files.push(childRel);
    }
  }

  walk(scratchAbs, "");
  return files.sort();
}

function promptFileForUnit(idDir, variant) {
  if (!variant) return join(idDir, "prompt.txt");
  return join(idDir, `variant-${variant}.txt`);
}

export async function loadCursorAgent() {
  try {
    const mod = await import("@cursor/sdk");
    if (!mod.Agent) {
      throw new Error("@cursor/sdk loaded without Agent");
    }
    return mod.Agent;
  } catch (error) {
    const reason = error?.message ?? String(error);
    throw new Error(
      `SDK runtime requires @cursor/sdk (pnpm add @cursor/sdk). ${reason}`,
    );
  }
}

function appendMapped(workspaceRoots, promptId, mapped, ids, turnMeta = {}) {
  if (!mapped) return;
  const payload = { ...(mapped.payload ?? {}) };
  if (turnMeta.turn != null) payload.turn = turnMeta.turn;
  if (turnMeta.is_followup) payload.is_followup = true;
  if (turnMeta.followup_model) payload.followup_model = turnMeta.followup_model;
  if (turnMeta.max_followups != null) payload.max_followups = turnMeta.max_followups;
  appendResponseRecord(workspaceRoots, promptId, {
    hook: mapped.hook,
    conversationId: ids.conversationId,
    subagentId: ids.subagentId,
    payload,
  });
}

async function runOneAgentTurn({
  agent,
  prompt,
  workspaceRoots,
  promptId,
  ids,
  evalRuntime,
  scratchAbs,
  model,
  turn,
  isFollowup = false,
  followupModel = null,
  maxFollowups = null,
}) {
  const turnMeta = {
    turn,
    ...(isFollowup ? { is_followup: true, followup_model: followupModel } : {}),
    ...(maxFollowups != null ? { max_followups: maxFollowups } : {}),
  };
  let run = null;
  let result = null;
  let thrown = null;
  try {
    run = await agent.send(prompt);
    ids.conversationId = run?.id ?? ids.conversationId;
    if (typeof run.stream === "function") {
      for await (const event of run.stream()) {
        appendMapped(workspaceRoots, promptId, mapSdkEvent(event), ids, turnMeta);
      }
    }
    result = await run.wait();
  } catch (error) {
    thrown = error;
    result = {
      status: "error",
      error: errorFromThrown(error),
      durationMs: run?.durationMs ?? null,
      model: run?.model ?? { id: model },
      requestId: run?.requestId ?? null,
    };
  }

  let turns = [];
  try {
    if (run && typeof run.conversation === "function") {
      turns = await run.conversation();
    }
  } catch {
    turns = [];
  }

  if (evalRuntime === "sdk-cloud") {
    await harvestCloudArtifacts(agent, scratchAbs);
  }

  const billed = await fetchBilledUsage(agent, run?.id);
  const stopPayload = buildSubagentStopPayload({
    result,
    turns,
    extra: {
      usage: billed.usage ?? result?.usage ?? null,
      cost: billed.cost ?? result?.cost ?? null,
      source: evalRuntime,
      runtime: evalRuntime,
      error: result?.error ?? (thrown ? errorFromThrown(thrown) : null),
      request_id: result?.requestId ?? run?.requestId ?? null,
      turn: turnMeta.turn,
      ...(turnMeta.is_followup ? { is_followup: true } : {}),
      ...(turnMeta.followup_model ? { followup_model: turnMeta.followup_model } : {}),
      ...(turnMeta.max_followups != null ? { max_followups: turnMeta.max_followups } : {}),
    },
  });
  if (!stopPayload.text && result?.result) stopPayload.text = result.result;
  appendResponseRecord(workspaceRoots, promptId, {
    hook: "subagentStop",
    conversationId: ids.conversationId,
    subagentId: ids.subagentId,
    payload: stopPayload,
  });

  return { run, result, thrown, billed, stopPayload, ids };
}

function fileActivityFromScratch(scratchAbs, scratchRel) {
  return scratchFileRecords(listScratchRelativeFiles(scratchAbs), scratchRel).map((record) => ({
    tool: record.payload?.tool,
    action: record.payload?.action,
    outcome: record.payload?.outcome,
    requested_path: record.payload?.requested_path,
    resolved_path: record.payload?.resolved_path,
    command: record.payload?.command ?? null,
  }));
}

export async function runSdkEvalUnit({
  repoRoot,
  runDir,
  promptId,
  variant = 0,
  model,
  runtime = "sdk",
  agentFactory = null,
  apiKey = process.env.CURSOR_API_KEY,
  maxFollowups = null,
  followupModel = process.env.EVAL_FOLLOWUP_MODEL || DEFAULT_FOLLOWUP_MODEL,
  followUpResponder = null,
  followUpAgentFactory = null,
  suitePrompt: suitePromptOverride = null,
  suite: suiteOverride = null,
}) {
  const evalRuntime = normalizeEvalRuntime(runtime);
  const repo = resolve(repoRoot);
  const runAbs = runDir.startsWith("/") ? resolve(runDir) : resolve(repo, runDir);
  if (!existsSync(runAbs)) {
    throw new Error(`Run dir not found: ${runAbs}`);
  }

  const workspaceRoots = [repo];
  const idDir = join(runAbs, promptId);
  const promptPath = promptFileForUnit(idDir, variant);
  if (!existsSync(promptPath)) {
    throw new Error(`Prompt file not found: ${promptPath}`);
  }

  mkdirSync(idDir, { recursive: true });
  const scratchRel = ensurePromptScratchWorkspace(workspaceRoots, promptId);
  const scratchAbs = join(repo, scratchRel);
  mkdirSync(scratchAbs, { recursive: true });

  const prompt = readFileSync(promptPath, "utf8");
  registerPromptDispatch(workspaceRoots, promptId, prompt);

  const createAgent = agentFactory ?? (async (options) => {
    const Agent = await loadCursorAgent();
    return Agent.create(options);
  });

  const agent = await createAgent(
    buildAgentCreateOptions({
      apiKey,
      model,
      runtime: evalRuntime,
      scratchAbs,
    }),
  );

  const ids = {
    conversationId: agent?.agentId ?? null,
    subagentId: agent?.agentId ?? null,
  };

  const loaded = loadSuitePromptFromRun(runAbs, promptId);
  const suite = suiteOverride ?? loaded.suite;
  const suitePrompt = suitePromptOverride ?? loaded.suitePrompt;
  const resolvedMax = defaultMaxFollowups({ maxFollowups, suite, suitePrompt });
  const allowedFollowups = followupsAllowedForPrompt(suitePrompt, resolvedMax);
  const followupModelSlug = followupModel || DEFAULT_FOLLOWUP_MODEL;

  appendMapped(
    workspaceRoots,
    promptId,
    {
      hook: "userPrompt",
      payload: {
        text: prompt,
        source: evalRuntime,
        prompt_path: repoRelative(promptPath, repo),
        turn: 1,
        max_followups: allowedFollowups,
      },
    },
    ids,
    { turn: 1, max_followups: allowedFollowups },
  );

  const turnUsages = [];
  const turnCosts = [];
  const turnDurations = [];
  const turnBreakdown = [];

  const turn1 = await runOneAgentTurn({
    agent,
    prompt,
    workspaceRoots,
    promptId,
    ids,
    evalRuntime,
    scratchAbs,
    model,
    turn: 1,
    maxFollowups: allowedFollowups,
  });
  let result = turn1.result;
  let thrown = turn1.thrown;
  let stopPayload = turn1.stopPayload;
  turnUsages.push(turn1.billed.usage ?? result?.usage ?? null);
  turnCosts.push(turn1.billed.cost ?? result?.cost ?? null);
  if (result?.durationMs != null) turnDurations.push(result.durationMs);
  turnBreakdown.push({
    turn: 1,
    is_followup: false,
    status: result?.status ?? "finished",
    duration_ms: result?.durationMs ?? null,
    usage: turn1.billed.usage ?? result?.usage ?? null,
    cost: turn1.billed.cost ?? result?.cost ?? null,
  });

  let turnCount = 1;
  let followupCount = 0;
  let followupUsed = false;
  let followupSimulatorUsage = null;

  async function defaultFollowUpResponder({ model: followModel, system, user, messages }) {
    const create = followUpAgentFactory ?? (async (options) => {
      const Agent = await loadCursorAgent();
      return Agent.create(options);
    });
    const simAgent = await create({
      apiKey,
      model: { id: followModel },
    });
    const promptText = user || (messages ?? []).map((row) => row.content).join("\n\n");
    const preamble = system ? `${system}\n\n${promptText}` : promptText;
    const simRun = await simAgent.send(preamble);
    const simResult = typeof simRun.wait === "function" ? await simRun.wait() : simRun;
    const simBilled = await fetchBilledUsage(simAgent, simRun?.id);
    return {
      text: simResult?.result ?? simResult?.text ?? "",
      usage: simBilled.usage ?? simResult?.usage ?? null,
      cost: simBilled.cost ?? simResult?.cost ?? null,
      model: followModel,
    };
  }

  const responder = followUpResponder ?? defaultFollowUpResponder;

  const followupDecision = shouldRequestFollowup({
    suitePrompt,
    suite,
    status: result?.status ?? "finished",
    text: stopPayload?.text ?? result?.result ?? "",
    fileActivity: fileActivityFromScratch(scratchAbs, scratchRel),
    scratchFiles: listScratchRelativeFiles(scratchAbs),
    providerBlock: stopPayload?.provider_block ?? null,
    error: stopPayload?.error ?? (thrown ? errorFromThrown(thrown) : null),
    followupsUsed: 0,
    maxFollowups: allowedFollowups,
  });

  if (followupDecision.followup && allowedFollowups >= 1) {
    const request = buildSimulatedUserRequest({
      taskPrompt: prompt,
      agentQuestion: stopPayload?.text ?? result?.result ?? "",
      followupContext: suitePrompt?.followup_context ?? null,
    });
    const simulated = await resolveFollowUpReply({
      followUpResponder: responder,
      request,
      followupModel: followupModelSlug,
    });
    followupSimulatorUsage = {
      usage: simulated.usage ?? null,
      cost: simulated.cost ?? null,
      model: simulated.model ?? followupModelSlug,
    };
    appendResponseRecord(workspaceRoots, promptId, {
      hook: "userPrompt",
      conversationId: ids.conversationId,
      subagentId: ids.subagentId,
      payload: {
        text: simulated.text,
        source: "followup-simulator",
        is_followup: true,
        turn: 2,
        followup_model: followupModelSlug,
        max_followups: allowedFollowups,
      },
    });
    if (simulated.usage || simulated.cost) {
      appendResponseRecord(workspaceRoots, promptId, {
        hook: "followupSimulatorUsage",
        conversationId: ids.conversationId,
        subagentId: ids.subagentId,
        payload: {
          usage: simulated.usage,
          cost: simulated.cost,
          source: "followup-simulator",
          usage_source: "followup_simulator",
          is_followup_simulator: true,
          followup_model: followupModelSlug,
          turn: 2,
        },
      });
    }

    const turn2 = await runOneAgentTurn({
      agent,
      prompt: simulated.text,
      workspaceRoots,
      promptId,
      ids,
      evalRuntime,
      scratchAbs,
      model,
      turn: 2,
      isFollowup: true,
      followupModel: followupModelSlug,
      maxFollowups: allowedFollowups,
    });
    result = turn2.result;
    thrown = turn2.thrown ?? thrown;
    stopPayload = turn2.stopPayload;
    turnUsages.push(turn2.billed.usage ?? result?.usage ?? null);
    turnCosts.push(turn2.billed.cost ?? result?.cost ?? null);
    if (result?.durationMs != null) turnDurations.push(result.durationMs);
    turnBreakdown.push({
      turn: 2,
      is_followup: true,
      status: result?.status ?? "finished",
      duration_ms: result?.durationMs ?? null,
      usage: turn2.billed.usage ?? result?.usage ?? null,
      cost: turn2.billed.cost ?? result?.cost ?? null,
    });
    turnCount = 2;
    followupCount = 1;
    followupUsed = true;
    // Hard cap: never send a third turn, even if Turn 2 still asks a question.
  }

  const snapshot = scratchFileRecords(listScratchRelativeFiles(scratchAbs), scratchRel);
  for (const record of snapshot) {
    appendResponseRecord(workspaceRoots, promptId, {
      hook: record.hook,
      conversationId: ids.conversationId,
      subagentId: ids.subagentId,
      payload: { ...record.payload, turn: turnCount, ...(followupUsed ? { is_followup: turnCount > 1 } : {}) },
    });
  }

  const usage = sumUsage(turnUsages) ?? turnUsages.at(-1) ?? null;
  const cost = sumCost(turnCosts) ?? turnCosts.at(-1) ?? null;
  const duration_ms = turnDurations.length
    ? turnDurations.reduce((sum, value) => sum + value, 0)
    : result?.durationMs ?? null;

  return {
    ok: result?.status === "finished" || result?.status == null,
    id: promptId,
    variant,
    status: result?.status ?? "finished",
    duration_ms,
    usage,
    cost,
    runtime: evalRuntime,
    scratch: scratchRel,
    error: stopPayload.error ?? null,
    provider_block: stopPayload.provider_block ?? null,
    request_id: stopPayload.request_id ?? result?.requestId ?? null,
    turn_count: turnCount,
    followup_count: followupCount,
    max_followups: allowedFollowups,
    followup_used: followupUsed,
    followup_model: followupUsed ? followupModelSlug : null,
    followup_simulator_usage: followupSimulatorUsage,
    turns: turnBreakdown,
  };
}

async function main() {
  const opts = parseSdkEvalArgs(process.argv);
  try {
    const summary = await runSdkEvalUnit(opts);
    process.stdout.write(`${JSON.stringify(summary)}\n`);
  } catch (error) {
    process.stderr.write(`${error.message || error}\n`);
    process.exit(1);
  }
}

function invokedDirectly() {
  try {
    return resolve(fileURLToPath(import.meta.url)) === resolve(process.argv[1]);
  } catch {
    return false;
  }
}

if (invokedDirectly()) {
  main();
}
