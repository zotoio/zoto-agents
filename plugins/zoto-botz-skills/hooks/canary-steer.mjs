#!/usr/bin/env node
/**
 * Cursor beforeMCPExecution hook: steer skill_get / skill_get_compressed /
 * skill_resources_get into a 50/50 live|canary cohort when an opt-in
 * `.botz/canary/<guid>.json` file is active.
 *
 * Cursor's beforeMCPExecution output schema is a permission gate. This script
 * always returns `{ "permission": "allow" }` on that event so a schema mismatch
 * cannot block the user session. Rewritten args are computed, persisted on the
 * cohort file, and stashed in `.botz/.canary-active.json` for the trace
 * recorder. When the same script is invoked as preToolUse, stdout also carries
 * `updated_input` so hosts that expose that rewrite field pin the version.
 * Paired beforeMCPExecution + preToolUse fires count as one sample-window load.
 *
 * Fail open: crashes, bad JSON, and disk errors exit 0 and allow the call.
 */
import {
  parseHookPayload,
  readStdin,
} from "./trace-lib.mjs";
import { hookResponse, steerFromPayload } from "./canary-lib.mjs";

async function main() {
  let payload = {};
  try {
    const raw = await readStdin();
    payload = parseHookPayload(raw);
    const result = steerFromPayload(payload);
    const body = hookResponse(result, payload);
    process.stdout.write(`${JSON.stringify(body)}\n`);
    return;
  } catch {
    // fail open: never break the agent session
  }
  try {
    process.stdout.write(`${JSON.stringify({ permission: "allow" })}\n`);
  } catch {
    // ignore stdout failures
  }
}

main().finally(() => {
  process.exit(0);
});
