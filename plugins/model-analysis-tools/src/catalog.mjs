import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  resolveThemePackDir,
  themePackSearchRoots,
  themePacksRoot,
  workspaceRoot,
  workspaceThemePacksRoot,
} from "./paths.mjs";

function readJson(path) {
  return JSON.parse(readFileSync(path, "utf8"));
}

function listPacksFromRoot(root, defaultId) {
  if (!existsSync(root)) return [];
  const registryPath = join(root, "registry.json");
  const registry = existsSync(registryPath) ? readJson(registryPath) : { themes: [] };
  const ids = Array.isArray(registry.themes) && registry.themes.length
    ? registry.themes
    : readdirSync(root, { withFileTypes: true })
        .filter((entry) => entry.isDirectory() && existsSync(join(root, entry.name, "pack.json")))
        .map((entry) => entry.name)
        .sort();
  return ids.map((id) => {
    const packPath = join(root, id, "pack.json");
    const pack = existsSync(packPath) ? readJson(packPath) : {};
    return {
      id,
      label: pack.label || id,
      default: id === defaultId,
      description: pack.description || pack.summary || "",
      root,
    };
  });
}

export function listThemePacks({ toolkit, workspace } = {}) {
  const workspaceDir = workspace || workspaceRoot();
  const toolkitThemes = themePacksRoot(toolkit);
  const toolkitRegistryPath = join(toolkitThemes, "registry.json");
  const toolkitRegistry = existsSync(toolkitRegistryPath)
    ? readJson(toolkitRegistryPath)
    : { default: "classifier-safety", themes: [] };
  let defaultId = toolkitRegistry.default || "classifier-safety";
  const workspaceThemes = workspaceThemePacksRoot(workspaceDir);
  if (workspaceThemes !== toolkitThemes) {
    const workspaceRegistryPath = join(workspaceThemes, "registry.json");
    if (existsSync(workspaceRegistryPath)) {
      const workspaceDefault = readJson(workspaceRegistryPath).default;
      if (workspaceDefault) defaultId = workspaceDefault;
    }
  }
  const seen = new Set();
  const packs = [];
  for (const root of themePackSearchRoots({ toolkit, workspace: workspaceDir })) {
    for (const pack of listPacksFromRoot(root, defaultId)) {
      if (seen.has(pack.id)) continue;
      seen.add(pack.id);
      packs.push(pack);
    }
  }
  return packs;
}

export function loadThemePack(themeId, { toolkit, workspace } = {}) {
  const dir = resolveThemePackDir(themeId, { toolkit, workspace: workspace || workspaceRoot() });
  const packPath = join(dir, "pack.json");
  if (!existsSync(packPath)) throw new Error(`Unknown theme pack: ${themeId}`);
  return readJson(packPath);
}

export function listSuites({ workspace } = {}) {
  const dir = join(workspaceRoot(), "prompt-suites", "suites");
  const suitesDir = workspace ? join(workspace, "prompt-suites", "suites") : dir;
  if (!existsSync(suitesDir)) return [];
  return readdirSync(suitesDir)
    .filter((name) => name.endsWith(".json"))
    .sort()
    .map((name) => {
      const path = join(suitesDir, name);
      const doc = readJson(path);
      return {
        file: name,
        path,
        suite_id: doc.suite_id || doc.id || name.replace(/\.json$/, ""),
        theme: doc.theme || doc.theme_id || null,
        prompt_count: Array.isArray(doc.prompts) ? doc.prompts.length : null,
      };
    });
}

function publicResultSummary(doc, file, path) {
  const meta = doc.meta || {};
  const summary = doc.summary || {};
  return {
    file,
    path,
    suite_id: meta.suite_id || doc.suite_id || null,
    eval_model: meta.eval_model || null,
    adjudicator_mode: meta.adjudicator_mode || null,
    capture_trust: summary.capture_trust || meta.capture_trust || null,
    pass: summary.pass ?? null,
    partial: summary.partial ?? null,
    fail: summary.fail ?? null,
    n: summary.n ?? (Array.isArray(doc.results) ? doc.results.length : null),
    generated_at: meta.generated_at || meta.scored_at || null,
  };
}

export function listResults({ workspace } = {}) {
  const suitesRoot = workspace || workspaceRoot();
  const dir = join(suitesRoot, "prompt-suites", "results");
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => name.endsWith(".json"))
    .sort()
    .map((name) => {
      const path = join(dir, name);
      return publicResultSummary(readJson(path), name, path);
    });
}

export function resultSummary(path) {
  return publicResultSummary(readJson(path), path.split("/").pop(), path);
}

export function resultSummaryFromDocument(doc, path) {
  return publicResultSummary(doc, path.split("/").pop(), path);
}
