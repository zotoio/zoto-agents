import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));

export function toolkitRoot(env = process.env) {
  const hinted = [
    env.MODEL_ANALYSIS_ROOT,
    env.CURSOR_PLUGIN_ROOT,
    env.CLAUDE_PLUGIN_ROOT,
    env.PLUGIN_ROOT,
  ].find((value) => value && existsSync(value));
  if (hinted) return resolve(hinted);
  const fromSrc = resolve(HERE, "..");
  if (existsSync(join(fromSrc, "package.json"))) return fromSrc;
  return fromSrc;
}

export function workspaceRoot(env = process.env) {
  if (env.MODEL_ANALYSIS_WORKSPACE) return resolve(env.MODEL_ANALYSIS_WORKSPACE);
  const cwd = process.cwd();
  if (existsSync(join(cwd, "prompt-suites"))) return cwd;
  if (env.CURSOR_PROJECT_DIR && existsSync(join(env.CURSOR_PROJECT_DIR, "prompt-suites"))) {
    return resolve(env.CURSOR_PROJECT_DIR);
  }
  return cwd;
}

export function skillsRoot(root = toolkitRoot()) {
  const pluginSkills = join(root, "skills");
  if (existsSync(join(pluginSkills, "prompt-suite-analyse-results", "SKILL.md"))) {
    return pluginSkills;
  }
  return join(root, ".cursor", "skills");
}

export function hooksRoot(root = toolkitRoot()) {
  const pluginHooks = join(root, "hooks");
  if (existsSync(join(pluginHooks, "capture-complete-lib.mjs"))) return pluginHooks;
  return join(root, ".cursor", "hooks");
}

export function analyseScripts(root = toolkitRoot()) {
  return join(skillsRoot(root), "prompt-suite-analyse-results", "scripts");
}

export function themePacksRoot(root = toolkitRoot()) {
  return join(skillsRoot(root), "prompt-suite-themes");
}
