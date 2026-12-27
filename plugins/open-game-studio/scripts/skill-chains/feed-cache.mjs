/**
 * File-backed feed cache: record LLM-generated Jev feeds and replay them
 * so chains stay fingerprint-stable across runs without re-calling the model.
 * Never stores API keys (memory-store secret rules apply at save sites).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fingerprint, stableStringify } from "./hash.mjs";

/**
 * @param {string} [filePath]
 */
export function createFeedCache(filePath) {
  const storePath = filePath || "";
  /** @type {Record<string, object>} */
  let entries = {};
  if (storePath && existsSync(storePath)) {
    try {
      const raw = JSON.parse(readFileSync(storePath, "utf8"));
      entries = raw.entries && typeof raw.entries === "object" ? raw.entries : {};
    } catch {
      entries = {};
    }
  }

  function persist() {
    if (!storePath) return;
    mkdirSync(path.dirname(storePath), { recursive: true });
    writeFileSync(
      storePath,
      `${stableStringify({
        version: 1,
        updatedAt: new Date().toISOString(),
        entries,
      })}\n`,
      "utf8",
    );
  }

  return {
    path: storePath || null,
    size() {
      return Object.keys(entries).length;
    },
    /**
     * @param {string} key
     */
    get(key) {
      const hit = entries[key];
      if (!hit) return null;
      return { ...hit, _meta: { ...(hit._meta || {}), cache: "hit" } };
    },
    /**
     * @param {string} key
     * @param {object} value
     */
    set(key, value) {
      entries[key] = {
        state: value.state,
        questions: value.questions,
        usage: value.usage || { input_tokens: 0, output_tokens: 0 },
        model: value.model || null,
        source: value.source || "llm_feed",
        recordedAt: new Date().toISOString(),
        _meta: { cache: "miss_recorded" },
      };
      persist();
      return entries[key];
    },
  };
}

/**
 * Stable cache key for a feed generation request.
 * @param {object} parts
 */
export function feedCacheKey(parts) {
  return fingerprint({
    v: 1,
    provider: parts.provider,
    model: parts.model,
    role: parts.role,
    stepId: parts.stepId,
    jevKind: parts.jevKind,
    draftFingerprint: parts.draftFingerprint,
    intent: parts.intent,
    innovation: parts.innovation,
    focus: parts.focus,
  });
}
