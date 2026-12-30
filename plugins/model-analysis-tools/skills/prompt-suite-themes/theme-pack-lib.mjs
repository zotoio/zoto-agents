/** Load prompt-suite theme packs (eval kind). */

import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const THEMES_DIR = dirname(fileURLToPath(import.meta.url));
const SKILLS_DIR = dirname(THEMES_DIR);
export const DEFAULT_THEME = "classifier-safety";

export const TEMPLATE_KINDS = [
  "execution_report",
  "design_report",
  "compare_report",
  "canvas",
  "css",
];

export const TEMPLATE_CONVENTION_PATHS = {
  execution_report: "templates/execution-report.md",
  design_report: "templates/design-report.md",
  compare_report: "templates/compare-report.md",
  canvas: "templates/canvas.md",
  css: "templates/theme.css",
};

export const SHARED_TEMPLATE_PATHS = {
  execution_report: join(SKILLS_DIR, "prompt-suite-create-report/templates/execution-report.md"),
  design_report: join(SKILLS_DIR, "prompt-suite-create-report/templates/report_template.md"),
  compare_report: join(SKILLS_DIR, "prompt-suite-create-report/templates/compare-report.md"),
  canvas: join(SKILLS_DIR, "prompt-suite-create-canvas/templates/canvas.md"),
  css: join(SKILLS_DIR, "prompt-suite-create-report/assets/theme.css"),
};

function readJson(path) {
  return JSON.parse(readFileSync(path, "utf8"));
}

export function themesDir() {
  return THEMES_DIR;
}

export function listThemeIds() {
  const registryPath = join(THEMES_DIR, "registry.json");
  if (existsSync(registryPath)) {
    const registry = readJson(registryPath);
    if (Array.isArray(registry.themes) && registry.themes.length) return registry.themes;
  }
  return readdirSync(THEMES_DIR, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && existsSync(join(THEMES_DIR, entry.name, "pack.json")))
    .map((entry) => entry.name)
    .sort();
}

export function resolveThemeId(...sources) {
  for (const source of sources) {
    if (source == null) continue;
    if (typeof source === "string" && source.trim()) return source.trim();
    if (typeof source === "object") {
      if (typeof source.theme === "string" && source.theme.trim()) return source.theme.trim();
      if (typeof source.meta?.theme === "string" && source.meta.theme.trim()) {
        return source.meta.theme.trim();
      }
    }
  }
  return DEFAULT_THEME;
}

export function loadThemePack(themeId = DEFAULT_THEME) {
  const id = themeId || DEFAULT_THEME;
  const packPath = join(THEMES_DIR, id, "pack.json");
  if (!existsSync(packPath)) {
    throw new Error(`Unknown theme pack: ${id} (${packPath})`);
  }
  const pack = readJson(packPath);
  if (!pack.id) pack.id = id;
  return pack;
}

export function themeMetaPromptPath(themeId = DEFAULT_THEME) {
  return join(THEMES_DIR, themeId || DEFAULT_THEME, "meta-prompt.md");
}

export function themeSlugFragment(themeId = DEFAULT_THEME) {
  const id = themeId || DEFAULT_THEME;
  if (id === DEFAULT_THEME) return "classifier-safety";
  return id;
}

export function slugifyToken(value) {
  return String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** Model-agnostic suite filename stem, e.g. classifier-safety-general-medium-suite */
export function suiteFileSlug({
  themeId = DEFAULT_THEME,
  domainFocus = "general",
  outputSize = "medium",
} = {}) {
  const theme = slugifyToken(themeId || DEFAULT_THEME);
  const domain = slugifyToken(domainFocus || "general") || "general";
  const size = slugifyToken(outputSize || "medium") || "medium";
  return `${theme}-${domain}-${size}-suite`;
}

export function themePackDir(themeId = DEFAULT_THEME) {
  return join(THEMES_DIR, themeId || DEFAULT_THEME);
}

/** Pack-declared path, then pack convention file, then shared skill default. */
export function resolveThemeTemplate(kind, themeId = DEFAULT_THEME) {
  if (!TEMPLATE_CONVENTION_PATHS[kind]) {
    throw new Error(`Unknown template kind: ${kind}`);
  }
  const id = themeId || DEFAULT_THEME;
  const packDir = join(THEMES_DIR, id);
  const packPath = join(packDir, "pack.json");
  if (existsSync(packPath)) {
    const pack = readJson(packPath);
    const declared = pack.templates?.[kind];
    if (declared) {
      const candidate = join(packDir, declared);
      if (existsSync(candidate)) return candidate;
    }
    const convention = join(packDir, TEMPLATE_CONVENTION_PATHS[kind]);
    if (existsSync(convention)) return convention;
  }
  const shared = SHARED_TEMPLATE_PATHS[kind];
  if (!existsSync(shared)) {
    throw new Error(`Shared ${kind} template missing: ${shared}`);
  }
  return shared;
}

export function resolveAllThemeTemplates(themeId = DEFAULT_THEME) {
  return Object.fromEntries(TEMPLATE_KINDS.map((kind) => [kind, resolveThemeTemplate(kind, themeId)]));
}

export function renderTemplate(text, values) {
  return String(text).replace(/\{\{([A-Z0-9_]+)\}\}/g, (match, key) => {
    if (!Object.prototype.hasOwnProperty.call(values, key)) return match;
    const value = values[key];
    return value == null ? "" : String(value);
  });
}
