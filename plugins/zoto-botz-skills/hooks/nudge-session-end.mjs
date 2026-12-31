#!/usr/bin/env node
/**
 * Cursor sessionEnd hook: advisory skill-cost nudge after local flush.
 *
 * Reads the current session's local traces, counts skill loads, and emits a
 * user-visible notice when any skill guid meets BOTZ_OPT_NUDGE_LOADS
 * (default 5). Never auto-starts generate. Fail open for the user session.
 */
import { parseHookPayload, readStdin } from "./trace-lib.mjs";
import { runSessionEndNudge } from "./nudge-lib.mjs";

async function main() {
  let body = {};
  try {
    const raw = await readStdin();
    const payload = parseHookPayload(raw);
    body = runSessionEndNudge(payload) || {};
  } catch {
    body = {};
  }
  try {
    process.stdout.write(`${JSON.stringify(body)}\n`);
  } catch {
    // ignore stdout failures
  }
}

const isDirect = process.argv[1] && String(process.argv[1]).endsWith("nudge-session-end.mjs");
if (isDirect) {
  main().finally(() => {
    process.exit(0);
  });
}
