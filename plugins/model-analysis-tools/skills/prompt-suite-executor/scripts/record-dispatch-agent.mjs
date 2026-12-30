#!/usr/bin/env node
/**
 * Persist a Task Agent ID against a prompt id so later backfill can pin
 * transcripts without guessing the executor parent conversation.
 *
 * Usage: record-dispatch-agent.mjs <run-dir> <prompt-id> <agent-id>
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

const PROMPT_ID = /^[A-Z][0-9]{2}-P[0-9]{2}$/;
const AGENT_ID = /^[A-Za-z0-9._-]+$/;

function usage(message = null) {
  if (message) process.stderr.write(`${message}\n`);
  process.stderr.write(
    "Usage: record-dispatch-agent.mjs <run-dir> <prompt-id> <agent-id>\n",
  );
  process.exit(2);
}

const [, , runDirArg, promptId, agentId] = process.argv;
if (!runDirArg || !promptId || !agentId) usage();
if (!PROMPT_ID.test(promptId)) usage(`Invalid prompt id: ${promptId}`);
if (!AGENT_ID.test(agentId) || agentId.endsWith(".jsonl")) {
  usage(`Invalid agent id: ${agentId}`);
}

const runDir = resolve(runDirArg);
if (!existsSync(runDir)) {
  process.stderr.write(`Run dir not found: ${runDir}\n`);
  process.exit(1);
}

const outPath = resolve(runDir, "dispatch-agents.json");
let doc = { updated_at: null, agents: {} };
if (existsSync(outPath)) {
  try {
    const parsed = JSON.parse(readFileSync(outPath, "utf8"));
    if (parsed && typeof parsed === "object") doc = { agents: {}, ...parsed };
    if (!doc.agents || typeof doc.agents !== "object") doc.agents = {};
  } catch {
    process.stderr.write(`Malformed dispatch-agents.json in ${runDir}\n`);
    process.exit(1);
  }
}

const entry = {
  agent_id: agentId,
  recorded_at: new Date().toISOString(),
};
const prior = Array.isArray(doc.agents[promptId]) ? doc.agents[promptId] : [];
doc.agents[promptId] = [...prior, entry];
doc.updated_at = entry.recorded_at;

mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(outPath, `${JSON.stringify(doc, null, 2)}\n`, "utf8");
process.stdout.write(`${JSON.stringify({ prompt_id: promptId, agent_id: agentId })}\n`);
