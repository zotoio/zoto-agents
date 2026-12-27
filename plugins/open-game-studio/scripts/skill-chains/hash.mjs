/**
 * Deterministic hashing helpers (Node crypto). Used for run fingerprints and
 * reproducible memory snapshots — never for secrets.
 */
import { createHash, randomUUID } from "node:crypto";

export function sha256Hex(input) {
  return createHash("sha256").update(typeof input === "string" ? input : JSON.stringify(input)).digest("hex");
}

/** Stable JSON stringify with sorted object keys (arrays keep order). */
export function stableStringify(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  const keys = Object.keys(value).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(value[k])}`).join(",")}}`;
}

export function fingerprint(parts) {
  return sha256Hex(stableStringify(parts)).slice(0, 16);
}

export function newAssetRef(label = "img") {
  return `${randomUUID()}-${String(label).replace(/[^A-Za-z0-9_-]/g, "").slice(0, 24) || "img"}`;
}
