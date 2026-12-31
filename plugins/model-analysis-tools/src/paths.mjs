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

function isDir(path) {
  return Boolean(path) && existsSync(path);
}

export function workspaceRoot(env = process.env) {
  if (env.MODEL_ANALYSIS_WORKSPACE) return resolve(env.MODEL_ANALYSIS_WORKSPACE);
  const cwd = resolve(process.cwd());
  if (existsSync(join(cwd, "prompt-suites"))) return cwd;
  const toolkit = toolkitRoot(env);
  const project = env.CURSOR_PROJECT_DIR ? resolve(env.CURSOR_PROJECT_DIR) : null;
  // Plugin MCP cwd is the plugin root, which has no prompt-suites/. Prefer the
  // open project so a consumer repo such as D20 can host packs, suites, and evals.
  if (project && isDir(project) && cwd === toolkit) return project;
  if (project && existsSync(join(project, "prompt-suites"))) return project;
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

export function workspaceThemePacksRoot(workspace = workspaceRoot()) {
  const sourceThemes = join(workspace, ".cursor", "skills", "prompt-suite-themes");
  if (existsSync(sourceThemes)) return sourceThemes;
  return join(workspace, "prompt-suites", "themes");
}

export function writableThemePacksRoot(
  workspace = workspaceRoot(),
  toolkit = toolkitRoot(),
) {
  if (resolve(workspace) === resolve(toolkit)) return themePacksRoot(toolkit);
  return workspaceThemePacksRoot(workspace);
}

export function themePackSearchRoots({
  toolkit = toolkitRoot(),
  workspace = workspaceRoot(),
} = {}) {
  const roots = [];
  const workspaceThemes = workspaceThemePacksRoot(workspace);
  if (existsSync(workspaceThemes)) roots.push(workspaceThemes);
  const toolkitThemes = themePacksRoot(toolkit);
  if (!roots.includes(toolkitThemes)) roots.push(toolkitThemes);
  return roots;
}

export function resolveThemePackDir(themeId, options = {}) {
  for (const root of themePackSearchRoots(options)) {
    const dir = join(root, themeId);
    if (existsSync(join(dir, "pack.json"))) return dir;
  }
  return join(themePacksRoot(options.toolkit), themeId);
}

export function suiteRoots(env = process.env) {
  const toolkit = toolkitRoot(env);
  const workspace = workspaceRoot(env);
  return {
    toolkit,
    workspace,
    toolkitThemes: themePacksRoot(toolkit),
    workspaceThemes: workspaceThemePacksRoot(workspace),
    writableThemes: writableThemePacksRoot(workspace, toolkit),
    suites: join(workspace, "prompt-suites", "suites"),
    results: join(workspace, "prompt-suites", "results"),
  };
}
