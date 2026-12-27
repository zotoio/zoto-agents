/**
 * Local evolution memory for skill chains + branching graph steering.
 * JSON on disk only — never stores API keys or secret values.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { emptyOptimizerMemory } from "./token-optimizer.mjs";
import { fingerprint, stableStringify } from "./hash.mjs";

/**
 * @param {string} filePath
 */
export function loadMemory(filePath) {
  if (!filePath || !existsSync(filePath)) {
    return defaultMemory();
  }
  const raw = JSON.parse(readFileSync(filePath, "utf8"));
  assertNoSecrets(raw);
  return {
    ...defaultMemory(),
    ...raw,
    optimizer: { ...emptyOptimizerMemory(), ...(raw.optimizer || {}) },
  };
}

/**
 * @param {string} filePath
 * @param {object} memory
 */
export function saveMemory(filePath, memory) {
  assertNoSecrets(memory);
  mkdirSync(path.dirname(filePath), { recursive: true });
  const payload = {
    ...memory,
    updatedAt: new Date().toISOString(),
    fingerprint: fingerprint({
      optimizer: memory.optimizer,
      steer: memory.steer,
      chainVersion: memory.chainVersion,
    }),
  };
  writeFileSync(filePath, `${stableStringify(payload)}\n`, "utf8");
  return payload;
}

export function defaultMemory() {
  return {
    version: 1,
    chainVersion: null,
    optimizer: emptyOptimizerMemory(),
    steer: { pins: [], forbid: [], edgeBoost: {}, edgeSuppress: {}, reshapeBias: {} },
    graphSeed: "d20-graph-v1",
    lastRunFingerprint: null,
  };
}

/** Exact secret-shaped keys only — do not match benign fields like avgInputTokens. */
const SECRET_KEY =
  /^(api[_-]?key|.*_api_key|secret|password|authorization|bearer|access_token|auth_token|jev_api_key|typesafe_api_key)$/i;

function assertNoSecrets(obj, at = "$") {
  if (!obj || typeof obj !== "object") return;
  for (const [k, v] of Object.entries(obj)) {
    if (SECRET_KEY.test(k)) {
      throw new Error(`Refusing to persist secret-like key ${at}.${k}`);
    }
    if (typeof v === "string" && /^(sk-|Bearer\s)/i.test(v.trim())) {
      throw new Error(`Refusing to persist secret-like value at ${at}.${k}`);
    }
    if (v && typeof v === "object") assertNoSecrets(v, `${at}.${k}`);
  }
}
