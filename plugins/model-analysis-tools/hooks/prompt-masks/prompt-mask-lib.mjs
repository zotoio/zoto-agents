/**
 * Registry for pluggable prompt-path masks.
 *
 * Core composes only ids listed in registry.json. Pack-owned examples and
 * optional mask.test.mjs files join the test suite only when registered.
 */
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  MASK_ID,
  assertMaskExamples,
  definePromptMask,
  defineRegexPromptMask,
} from "./prompt-mask-interface.mjs";

export { MASK_ID, assertMaskExamples, definePromptMask, defineRegexPromptMask };

const DEFAULT_DIR = dirname(fileURLToPath(import.meta.url));

export function createPromptMaskRegistry(options = {}) {
  const masksDir = options.masksDir ?? DEFAULT_DIR;
  const registryPath = options.registryPath ?? join(masksDir, "registry.json");

  function readRegistry() {
    if (!existsSync(registryPath)) return { masks: [] };
    const raw = JSON.parse(readFileSync(registryPath, "utf8"));
    return { masks: Array.isArray(raw.masks) ? raw.masks : [] };
  }

  function listOnDiskMaskIds() {
    if (!existsSync(masksDir)) return [];
    return readdirSync(masksDir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && existsSync(join(masksDir, entry.name, "mask.mjs")))
      .map((entry) => entry.name)
      .sort();
  }

  function listRegisteredMaskIds() {
    return readRegistry().masks.filter((id) => MASK_ID.test(String(id)));
  }

  async function loadPromptMask(id) {
    const path = join(masksDir, id, "mask.mjs");
    if (!existsSync(path)) {
      throw new Error(`Unknown prompt mask: ${id} (${path})`);
    }
    const mod = await import(pathToFileURL(path).href);
    const spec = mod.default ?? mod.mask;
    if (!spec || spec.id !== id) {
      throw new Error(`prompt mask ${id} must default-export { id: "${id}", ... }`);
    }
    return definePromptMask(spec);
  }

  async function loadRegisteredMasks() {
    const masks = [];
    for (const id of listRegisteredMaskIds()) {
      masks.push(await loadPromptMask(id));
    }
    return masks;
  }

  async function matchesCapturePath(filePath) {
    const masks = await loadRegisteredMasks();
    return masks.some((mask) => mask.match(filePath));
  }

  async function extractPromptIdFromPath(filePath) {
    const masks = await loadRegisteredMasks();
    for (const mask of masks) {
      if (!mask.match(filePath)) continue;
      return mask.extractPromptId(filePath);
    }
    return null;
  }

  function registerMask(id) {
    if (!MASK_ID.test(id || "")) {
      throw new Error("mask id must match ^[a-z][a-z0-9-]*$");
    }
    if (!existsSync(join(masksDir, id, "mask.mjs"))) {
      throw new Error(`mask.mjs missing for ${id}`);
    }
    const registry = readRegistry();
    if (registry.masks.includes(id)) {
      return { already: true, id };
    }
    registry.masks.push(id);
    writeFileSync(registryPath, `${JSON.stringify(registry, null, 2)}\n`);
    return { already: false, id };
  }

  return {
    masksDir,
    registryPath,
    listOnDiskMaskIds,
    listRegisteredMaskIds,
    loadPromptMask,
    loadRegisteredMasks,
    matchesCapturePath,
    extractPromptIdFromPath,
    registerMask,
  };
}

export const defaultRegistry = createPromptMaskRegistry();

const registeredMasks = await defaultRegistry.loadRegisteredMasks();

export function matchesCapturePath(filePath) {
  return registeredMasks.some((mask) => mask.match(filePath));
}

export function extractPromptIdFromPath(filePath) {
  for (const mask of registeredMasks) {
    if (mask.match(filePath)) return mask.extractPromptId(filePath);
  }
  return null;
}

export function listRegisteredMaskIds() {
  return defaultRegistry.listRegisteredMaskIds();
}

function invokedDirectly() {
  try {
    return fileURLToPath(import.meta.url) === process.argv[1];
  } catch {
    return false;
  }
}

if (invokedDirectly()) {
  const [command, id] = process.argv.slice(2);
  if (command === "register") {
    const result = defaultRegistry.registerMask(id);
    process.stdout.write(`${result.already ? "already registered" : "registered"}: ${result.id}\n`);
  } else if (command === "list") {
    for (const maskId of defaultRegistry.listRegisteredMaskIds()) {
      process.stdout.write(`${maskId}\n`);
    }
  } else {
    process.stderr.write("Usage: prompt-mask-lib.mjs list|register <id>\n");
    process.exit(2);
  }
}
