import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { themePacksRoot, workspaceRoot } from "./paths.mjs";

function readJson(path) {
  return JSON.parse(readFileSync(path, "utf8"));
}

export function listThemePacks({ toolkit } = {}) {
  const root = themePacksRoot(toolkit);
  const registry = readJson(join(root, "registry.json"));
  const defaultId = registry.default || "classifier-safety";
  return (registry.themes || []).map((id) => {
    const packPath = join(root, id, "pack.json");
    const pack = existsSync(packPath) ? readJson(packPath) : {};
    return {
      id,
      label: pack.label || id,
      default: id === defaultId,
      description: pack.description || pack.summary || "",
    };
  });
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
