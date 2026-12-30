#!/usr/bin/env node
/**
 * Validates the Open Game Studio plugin against:
 * 1. Agent Plugins Specification v1.1.0 (plugin.json, hooks.json, assets/, path containment)
 * 2. Agent Skills Specification (skills/<name>/SKILL.md frontmatter, naming, references, zero vendor lock-in)
 * 3. The library catalog (schema, and agreement with the notices, security review, skills and docs)
 * 4. Security hygiene (zero embedded credentials, zero hidden Unicode bidi/zero-width chars, no Claude-only directives)
 */

import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { validateSchema } from "./lib/mini-schema.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = realpathSync(path.resolve(__dirname, ".."));

const errors = [];
const warnings = [];
const SKILL_MD_HARD_LINE_LIMIT = 300;
const SKILL_MD_TARGET_LINES = 150;

function fail(msg) {
  errors.push(msg);
}

function warn(msg) {
  warnings.push(msg);
}

function checkContainment(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === ".git" || entry.name === "node_modules") continue;
    const full = path.join(dir, entry.name);
    const resolved = realpathSync(full);
    if (resolved !== ROOT && !resolved.startsWith(ROOT + path.sep)) {
      fail(`Path escapes plugin root: ${path.relative(ROOT, full)} -> ${resolved}`);
    }
    if (entry.isDirectory()) {
      checkContainment(full);
    }
  }
}

function validateManifest() {
  const manifestPath = path.join(ROOT, "plugin.json");
  if (!existsSync(manifestPath) || !lstatSync(manifestPath).isFile()) {
    fail("Missing regular file plugin.json at plugin root");
    return;
  }

  let manifest;
  try {
    manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  } catch (err) {
    fail(`plugin.json is not valid JSON: ${err.message}`);
    return;
  }

  const ALLOWED_KEYS = new Set([
    "$schema",
    "name",
    "displayName",
    "version",
    "description",
    "author",
    "homepage",
    "repository",
    "license",
    "privacyPolicyUrl",
    "termsOfServiceUrl",
    "keywords",
    "extensions",
  ]);

  for (const key of Object.keys(manifest)) {
    if (!ALLOWED_KEYS.has(key)) {
      fail(`plugin.json contains unrecognized top-level field: ${key}`);
    }
  }

  if (manifest.$schema !== "https://agent-plugins.org/schemas/1.1.0/plugin.schema.json") {
    fail(`plugin.json $schema must be Agent Plugins 1.1.0 canonical URI, got ${manifest.$schema}`);
  }

  const name = manifest.name;
  if (
    typeof name !== "string" ||
    name.length < 1 ||
    name.length > 64 ||
    !/^[a-z0-9]/.test(name) ||
    /[^a-z0-9.-]|[.-]$|--|\.\./.test(name)
  ) {
    fail(`plugin.json invalid name: ${JSON.stringify(name)}`);
  }

  if (manifest.keywords !== undefined) {
    if (!Array.isArray(manifest.keywords) || !manifest.keywords.every((k) => typeof k === "string")) {
      fail("plugin.json keywords must be an array of strings");
    }
  }
}

function validateRootAssets() {
  const assetsDir = path.join(ROOT, "assets");
  if (!existsSync(assetsDir)) return;
  for (const entry of readdirSync(assetsDir, { withFileTypes: true })) {
    if (!entry.isFile() || !/^icon\.[a-z0-9]+$/.test(entry.name)) {
      fail(`Root assets/ must only contain portable icon candidates (icon.<ext>), found: assets/${entry.name}`);
    }
  }
  if (!existsSync(path.join(assetsDir, "icon.png"))) {
    warn("assets/ exists without recommended assets/icon.png");
  }
}

function validateHooks() {
  const hooksPath = path.join(ROOT, "hooks.json");
  if (!existsSync(hooksPath)) return;

  let cfg;
  try {
    cfg = JSON.parse(readFileSync(hooksPath, "utf8"));
  } catch (err) {
    fail(`hooks.json is not valid JSON: ${err.message}`);
    return;
  }

  const topKeys = Object.keys(cfg);
  if (topKeys.length !== 2 || !("$schema" in cfg) || !("hooks" in cfg)) {
    fail(`hooks.json must contain only $schema and hooks, found: ${topKeys.join(", ")}`);
  }
  if (cfg.$schema !== "https://agent-plugins.org/schemas/1.1.0/hooks.schema.json") {
    fail(`hooks.json $schema mismatch: ${cfg.$schema}`);
  }

  const VALID_EVENTS = new Set(["SessionStart", "UserPromptSubmit", "Stop", "PreToolUse", "PostToolUse"]);
  for (const [ev, handlers] of Object.entries(cfg.hooks || {})) {
    if (!VALID_EVENTS.has(ev)) {
      fail(`hooks.json contains non-standard hook event: ${ev}`);
      continue;
    }
    if (!Array.isArray(handlers) || handlers.length === 0) {
      fail(`hooks.json event ${ev} must be a non-empty array`);
      continue;
    }
    for (const h of handlers) {
      for (const k of Object.keys(h)) {
        if (!["command", "args", "extensions"].includes(k)) {
          fail(`hooks.json handler for ${ev} has disallowed key: ${k}`);
        }
      }
      if (typeof h.command !== "string" || !h.command || /\s/.test(h.command) || h.command.includes("${")) {
        fail(`hooks.json handler command must be a single token without placeholders: ${JSON.stringify(h.command)}`);
      }
      if (h.command.startsWith("./")) {
        const resolved = path.resolve(ROOT, h.command);
        if (!existsSync(resolved)) fail(`hooks.json command target missing: ${h.command}`);
      }
      if (h.args) {
        for (const a of h.args) {
          if (typeof a !== "string") fail(`hooks.json arg must be string in ${ev}`);
          if (a.startsWith("${PLUGIN_ROOT}/")) {
            const rel = a.slice("${PLUGIN_ROOT}/".length);
            if (!existsSync(path.join(ROOT, rel))) {
              fail(`hooks.json references missing plugin file: ${rel}`);
            }
          }
        }
      }
    }
  }
}

function parseSimpleFrontmatter(content) {
  if (!content.startsWith("---\n")) return null;
  const end = content.indexOf("\n---\n", 4);
  if (end === -1) return null;
  const block = content.slice(4, end);
  const body = content.slice(end + 5);
  const meta = {};
  let currentMap = null;
  for (const line of block.split("\n")) {
    if (!line.trim()) continue;
    const indent = line.match(/^(\s*)/)[1].length;
    if (indent > 0 && currentMap) {
      const m = line.trim().match(/^([A-Za-z0-9_-]+):\s*(.*)$/);
      if (m) currentMap[m[1]] = m[2].replace(/^["']|["']$/g, "");
      continue;
    }
    const m = line.match(/^([A-Za-z0-9_-]+):\s*(.*)$/);
    if (!m) continue;
    const [, key, rawVal] = m;
    if (rawVal === "") {
      currentMap = {};
      meta[key] = currentMap;
    } else {
      currentMap = null;
      meta[key] = rawVal.replace(/^["']|["']$/g, "");
    }
  }
  return { meta, body };
}

function validateSkills() {
  const skillsDir = path.join(ROOT, "skills");
  if (!existsSync(skillsDir)) {
    fail("Missing skills/ directory");
    return;
  }

  const ALLOWED_FM = new Set(["name", "description", "license", "compatibility", "metadata", "allowed-tools"]);
  const CLAUDE_LOCKIN_RE = /\$\{CLAUDE_[A-Z0-9_]+\}|AskUserQuestion|!\`bash\b|user-invocable:/;
  const HIDDEN_UNICODE_RE = /[\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u2069\u00ad]/;

  const dirs = readdirSync(skillsDir, { withFileTypes: true }).filter((d) => d.isDirectory());
  if (dirs.length === 0) {
    fail("skills/ contains no skill subdirectories");
    return;
  }

  for (const d of dirs) {
    const skillDir = path.join(skillsDir, d.name);
    const skillMd = path.join(skillDir, "SKILL.md");
    if (!existsSync(skillMd) || !lstatSync(skillMd).isFile()) {
      fail(`Skill directory skills/${d.name} is missing regular file SKILL.md`);
      continue;
    }

    const raw = readFileSync(skillMd, "utf8");
    if (HIDDEN_UNICODE_RE.test(raw)) {
      fail(`skills/${d.name}/SKILL.md contains hidden/bidi Unicode characters`);
    }
    if (CLAUDE_LOCKIN_RE.test(raw)) {
      fail(`skills/${d.name}/SKILL.md contains Claude-specific lock-in syntax`);
    }

    const parsed = parseSimpleFrontmatter(raw);
    if (!parsed) {
      fail(`skills/${d.name}/SKILL.md is missing valid YAML frontmatter`);
      continue;
    }
    const { meta, body } = parsed;

    for (const k of Object.keys(meta)) {
      if (!ALLOWED_FM.has(k)) {
        fail(`skills/${d.name}/SKILL.md has non-standard frontmatter key: ${k}`);
      }
    }

    if (meta.name !== d.name) {
      fail(`skills/${d.name}/SKILL.md frontmatter name (${meta.name}) does not match folder name (${d.name})`);
    }
    if (!/^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$/.test(meta.name || "") || (meta.name || "").includes("--")) {
      fail(`skills/${d.name}/SKILL.md invalid skill name: ${meta.name}`);
    }
    if (typeof meta.description !== "string" || meta.description.length < 20 || meta.description.length > 1024) {
      fail(`skills/${d.name}/SKILL.md description must be 20–1024 chars (got ${(meta.description || "").length})`);
    }
    const lineCount = body.split("\n").length;
    if (lineCount >= SKILL_MD_HARD_LINE_LIMIT) {
      fail(`skills/${d.name}/SKILL.md body is ${lineCount} lines (hard limit is under ${SKILL_MD_HARD_LINE_LIMIT})`);
    } else if (lineCount > SKILL_MD_TARGET_LINES) {
      warn(`skills/${d.name}/SKILL.md body is ${lineCount} lines (target 60-${SKILL_MD_TARGET_LINES}; move detail into references/)`);
    }

    const rawLines = raw.split("\n");
    const frontmatterBlock = rawLines.slice(1, rawLines.indexOf("---", 1));
    for (const line of frontmatterBlock) {
      const m = line.match(/^(name|description|license|compatibility):\s*([^"'\s].*)$/);
      if (m && m[2].includes(": ")) {
        fail(`skills/${d.name}/SKILL.md frontmatter ${m[1]} is an unquoted YAML scalar containing ': ' (quote the value)`);
      }
    }

    // Check referenced local files (references/*.md and scripts/*)
    const refs = [...body.matchAll(/`((?:references|scripts|assets)\/[A-Za-z0-9._/-]+)`/g)].map((m) => m[1]);
    for (const ref of refs) {
      const target = path.join(skillDir, ref);
      if (!existsSync(target)) {
        fail(`skills/${d.name}/SKILL.md references missing local path: ${ref}`);
      }
    }
    for (const file of markdownUnder(skillDir)) {
      const text = readFileSync(file, "utf8");
      for (const [, ref] of text.matchAll(/<this-skill-dir>\/((?:references|scripts|assets)\/[A-Za-z0-9._/-]*[A-Za-z0-9])/g)) {
        if (!existsSync(path.join(skillDir, ref))) {
          fail(`${path.relative(ROOT, file)} references missing skill path: ${ref}`);
        }
      }
    }
  }

  console.log(`Validated ${dirs.length} skills under skills/.`);
}

function validateMcpJson() {
  const mcpPath = path.join(ROOT, "mcp.json");
  if (!existsSync(mcpPath) || !lstatSync(mcpPath).isFile()) {
    fail("Missing root mcp.json (Agent Plugins v1.1.0 §6 — client MCP discovery)");
    return;
  }
  let doc;
  try {
    doc = JSON.parse(readFileSync(mcpPath, "utf8"));
  } catch (err) {
    fail(`mcp.json is not valid JSON: ${err.message}`);
    return;
  }
  if (doc.$schema !== "https://agent-plugins.org/schemas/1.1.0/mcp.schema.json") {
    fail(`mcp.json $schema must be Agent Plugins 1.1.0 MCP schema URI`);
  }
  const servers = doc.mcpServers;
  if (!servers || typeof servers !== "object" || !Object.keys(servers).length) {
    fail("mcp.json must define at least one mcpServers entry");
    return;
  }
  for (const [name, srv] of Object.entries(servers)) {
    if (srv.type !== "stdio") {
      fail(`mcpServers.${name}.type must be stdio`);
    }
    if (!srv.command) {
      fail(`mcpServers.${name} missing command`);
    }
    const args = srv.args || [];
    const joined = args.join(" ");
    if (!joined.includes("${PLUGIN_ROOT}")) {
      fail(`mcpServers.${name} args must use ${"${PLUGIN_ROOT}"} for plugin-relative paths`);
    }
    if (srv.env && (Object.prototype.hasOwnProperty.call(srv.env, "PLUGIN_ROOT") || Object.prototype.hasOwnProperty.call(srv.env, "PLUGIN_DATA"))) {
      fail(`mcpServers.${name}.env must not define PLUGIN_ROOT or PLUGIN_DATA keys`);
    }
    if (srv.env && Object.prototype.hasOwnProperty.call(srv.env, "OGS_LOCAL_GPU_ROOT")) {
      fail(
        `mcpServers.${name}.env must not set OGS_LOCAL_GPU_ROOT — use the shared default ~/.local/share/ogs-local-gpu so MCP matches the manual installer`,
      );
    }
  }
  console.log("Validated root mcp.json for MCP discovery.");
}

function markdownUnder(dir) {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile() && e.name.endsWith(".md"))
    .map((e) => path.join(e.parentPath ?? e.path, e.name));
}

function validateCrossSkillPaths() {
  const skillsDir = path.join(ROOT, "skills");
  for (const file of markdownUnder(skillsDir)) {
    for (const [, ref] of readFileSync(file, "utf8").matchAll(/\b([a-z0-9-]+\/(?:references|scripts|assets)\/[A-Za-z0-9._/-]*[A-Za-z0-9])/g)) {
      const skill = ref.split("/")[0];
      if (skill === "this-skill-dir" || !existsSync(path.join(skillsDir, skill))) continue;
      if (!existsSync(path.join(skillsDir, ref))) fail(`${path.relative(ROOT, file)} references missing path: skills/${ref}`);
    }
  }
}

function validateCatalog() {
  const read = (rel) => readFileSync(path.join(ROOT, rel), "utf8");
  const dir = "skills/game-director/references";
  let catalog;
  let schema;
  try {
    catalog = JSON.parse(read(`${dir}/library-catalog.json`));
    schema = JSON.parse(read(`${dir}/library-catalog.schema.json`));
  } catch (err) {
    fail(`library catalog could not be read: ${err.message}`);
    return;
  }
  const problems = validateSchema(catalog, schema);
  for (const p of problems) fail(`library-catalog.json ${p}`);
  if (problems.length > 0) return;

  const { libraries } = catalog;
  const version = JSON.parse(read("plugin.json")).version;
  if (JSON.parse(read("package.json")).version !== version) fail("package.json and plugin.json versions differ");
  const skills = readdirSync(path.join(ROOT, "skills"), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
  const notices = read("THIRD_PARTY_NOTICES.md");
  const review = read("SECURITY-REVIEW.md");

  for (const key of ["id", "repo"]) {
    const values = libraries.map((l) => l[key].toLowerCase());
    for (const v of new Set(values.filter((x, i) => values.indexOf(x) !== i))) fail(`library-catalog.json repeats ${key} ${v}`);
  }
  for (const lib of libraries) {
    // Require backtick-wrapped commit tokens so a longer optional-install SHA
    // (e.g. `e1c219c99b4b`) cannot satisfy a short catalog pin (`e1c219c9`).
    if (!notices.includes(`\`${lib.repo}\``) || !notices.includes(`\`${lib.commit}\``)) {
      fail(`THIRD_PARTY_NOTICES.md is missing ${lib.repo} at ${lib.commit}`);
    }
    if (!review.includes(lib.repo) || !review.includes(lib.commit)) fail(`SECURITY-REVIEW.md is missing ${lib.repo} at ${lib.commit}`);
    if (lib.kind === "model" && !lib.license.weights) fail(`library-catalog.json ${lib.id} is a model without a weights licence`);
    if (lib.commercial.status === "check" && !lib.commercial.note) fail(`library-catalog.json ${lib.id} needs a commercial note`);
    if (!skills.includes(lib.skill)) {
      fail(`library-catalog.json ${lib.id} points at missing skill ${lib.skill}`);
      continue;
    }
    const names = [lib.repo.split("/")[1], lib.package?.name].filter(Boolean).map((n) => n.toLowerCase());
    const text = markdownUnder(path.join(ROOT, "skills", lib.skill)).map((f) => readFileSync(f, "utf8")).join("\n").toLowerCase();
    if (!names.some((n) => text.includes(n))) fail(`skills/${lib.skill} never mentions ${lib.repo}`);
  }

  const claims = {
    "README.md": `All ${libraries.length} Repositories → ${skills.length} Cohesive Skills`,
    "AGENTS.md": `${libraries.length} open-source`,
    "THIRD_PARTY_NOTICES.md": `${libraries.length} upstream`,
  };
  for (const [file, claim] of Object.entries(claims)) if (!read(file).includes(claim)) fail(`${file} should say "${claim}"`);
  for (const skill of skills) {
    for (const file of ["README.md", "AGENTS.md"]) if (!read(file).includes(skill)) fail(`${file} does not list skill ${skill}`);
    const skillVersion = parseSimpleFrontmatter(read(`skills/${skill}/SKILL.md`))?.meta.metadata?.version;
    if (skillVersion !== version) fail(`skills/${skill}/SKILL.md is version ${skillVersion}, expected ${version}`);
  }
  console.log(`Validated ${libraries.length} catalog entries against the schema, notices, security review and skills.`);
}

function validateSecurityHygiene() {
  const HIDDEN_UNICODE_RE = /[\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u2069\u00ad\ufeff\u{E0000}-\u{E007F}]/u;
  const LIVE_SECRET_RE = /\b(hf_[A-Za-z0-9]{20,}|sk-(?:proj-|ant-[A-Za-z0-9]+-)?[A-Za-z0-9_-]{20,}|ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|AKIA[0-9A-Z]{16})\b/;
  const TEXT_EXT = new Set([".md", ".mdc", ".mjs", ".cjs", ".js", ".ts", ".tsx", ".py", ".sh", ".bash", ".json", ".yml", ".yaml", ".txt", ".toml", ".html"]);

  function walk(dir) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === ".git" || entry.name === "node_modules" || entry.name === "__pycache__" || entry.name === ".venv") continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
        continue;
      }
      if (!entry.isFile()) continue;
      const ext = path.extname(entry.name).toLowerCase();
      if (!TEXT_EXT.has(ext) && !["hooks.json", "AGENTS.md", "mcp.json"].includes(entry.name)) continue;
      const rel = path.relative(ROOT, full);
      const raw = readFileSync(full, "utf8");
      if (HIDDEN_UNICODE_RE.test(raw)) fail(`${rel} contains hidden/bidi Unicode characters`);
      if (LIVE_SECRET_RE.test(raw) && !rel.startsWith(`scripts${path.sep}tests`) && rel !== path.join("scripts", "test-hooks.mjs")) {
        fail(`${rel} contains an embedded credential-like token`);
      }
    }
  }

  walk(ROOT);
  console.log("Validated repo-wide hidden Unicode and embedded credential hygiene.");
}

function validateNoCannedStarterIdeas() {
  const BANNED_PATTERNS = [
    {
      label: "instruction to offer canned/multi-pitch starter lists",
      re: /\b(?:offer|suggest|propose|give|present)\s+(?:\d+\s*[–-]\s*\d+|\d+|two|three|a few|some)\s+(?:novel\s+)?(?:one-line\s+)?(?:starter\s+)?pitches\b/i,
    },
    {
      label: "starter/example game idea menu wording",
      re: /\b(?:here are|pick from|choose from)\s+(?:some\s+)?(?:starter|example)\s+(?:game\s+)?ideas\b/i,
    },
    {
      label: "defaulting to a canned game genre or runner",
      re: /\bdefault\s+to\s+(?:a\s+)?(?:dodge-the-rows|runner|platformer|shooter|dungeon|rpg|puzzle|racer)\b/i,
    },
    {
      label: "canned /D20-inception example pitch",
      re: /\/D20-inception\s+"You\s+(?:pilot|play|drive|fight|build)/i,
    },
    {
      label: "canned open-ended genre prompt examples",
      re: /"a survivors-like"|"a 3D racer"|\bExamples \(intent only/i,
    },
  ];

  const scanTargets = [
    path.join(ROOT, "README.md"),
    path.join(ROOT, "AGENTS.md"),
    ...(existsSync(path.join(ROOT, "commands")) ? markdownUnder(path.join(ROOT, "commands")) : []),
    ...(existsSync(path.join(ROOT, "skills")) ? markdownUnder(path.join(ROOT, "skills")) : []),
  ];

  for (const file of scanTargets) {
    if (!existsSync(file)) continue;
    const rel = path.relative(ROOT, file);
    const text = readFileSync(file, "utf8");
    for (const { label, re } of BANNED_PATTERNS) {
      if (re.test(text)) {
        fail(`${rel} contains forbidden canned starter-idea guidance (${label})`);
      }
    }
  }

  const read = (rel) => readFileSync(path.join(ROOT, rel), "utf8");
  const requiredChecks = [
    ["skills/game-director/SKILL.md", /never propose, invent, or default to a canned example game concept/i, "user-first no-canned-concept rule"],
    ["skills/game-director/SKILL.md", /multi-select/i, "multi-select elicitation/refinement rule"],
    ["skills/game-director/SKILL.md", /free-text \*\*other\*\*|free-text `other`/i, "free-text other option"],
    ["skills/game-director/SKILL.md", /one verb.*one goal.*one feedback moment/is, "quick-win core loop definition"],
    ["skills/game-director/SKILL.md", /try it now/i, "try-it-now checkpoint"],
    ["skills/game-director/SKILL.md", /Core Loop Feel/, "refinement rung: Core Loop Feel"],
    ["skills/game-director/SKILL.md", /Objectives & Clarity/, "refinement rung: Objectives & Clarity"],
    ["skills/game-director/SKILL.md", /Content & Levels/, "refinement rung: Content & Levels"],
    ["skills/game-director/SKILL.md", /Art Direction & Audio/, "refinement rung: Art Direction & Audio"],
    ["skills/game-director/SKILL.md", /UX, Onboarding & Mobile/, "refinement rung: UX, Onboarding & Mobile"],
    ["skills/game-director/SKILL.md", /Polish & Perf/, "refinement rung: Polish & Perf"],
    ["skills/game-director/SKILL.md", /Intro Video, Security & Release/, "refinement rung: Intro Video, Security & Release"],
    ["skills/game-director/SKILL.md", /Ultra 60 fps/i, "Ultra 60 fps default rule"],
    ["skills/game-director/SKILL.md", /no Docker Hub/i, "no Docker Hub publish rule"],
    ["skills/d20-inception/SKILL.md", /Never propose or default to a canned example game concept/i, "inception no-canned-concept rule"],
    ["skills/d20-inception/SKILL.md", /multi-select/i, "inception multi-select rule"],
    ["skills/d20-inception/SKILL.md", /one verb.*one goal.*one feedback moment/is, "inception quick-win loop"],
    ["skills/game-director/references/genre-catalog.md", /DO NOT present this table to the user as a starting-idea menu/i, "genre catalog reference-only warning"],
    ["skills/greybox-and-feel/SKILL.md", /Reference case study \/ technical fixture only/i, "greybox overlay reference-only label"],
  ];
  for (const [rel, re, label] of requiredChecks) {
    if (!existsSync(path.join(ROOT, rel)) || !re.test(read(rel))) {
      fail(`${rel} is missing required guidance: ${label}`);
    }
  }
  console.log("Validated user-first elicitation (no canned starter-idea lists) and refinement ladder guidance.");
}

function validateV140Directives() {
  const read = (rel) => readFileSync(path.join(ROOT, rel), "utf8");

  // 1. All three build modes must be documented consistently across key docs, skills, and templates.
  const modeDocs = [
    "AGENTS.md",
    "README.md",
    "commands/D20-inception.md",
    "skills/game-director/SKILL.md",
    "skills/game-director/references/production-gates.md",
    "skills/game-director/references/studio-roles.md",
    "skills/d20-inception/SKILL.md",
    "skills/d20-inception/templates/d20-game-inception.template.yml",
    "skills/d20-orchestrator/SKILL.md",
    "skills/skill-chain-orchestrator/SKILL.md",
  ];
  for (const rel of modeDocs) {
    const full = path.join(ROOT, rel);
    if (!existsSync(full)) {
      fail(`Missing build-mode doc/template: ${rel}`);
      continue;
    }
    const text = read(rel);
    for (const mode of ["Fast Track", "Staged", "Full Studio"]) {
      if (!text.includes(mode)) {
        fail(`${rel} is missing build mode documentation: ${mode}`);
      }
    }
  }

  // Classifier script & unit tests present
  for (const rel of ["scripts/classify-build-mode.mjs", "scripts/test-build-mode.mjs"]) {
    if (!existsSync(path.join(ROOT, rel))) {
      fail(`Missing build-mode script: ${rel}`);
    }
  }

  // 2. Inception template must define build_mode, mode_reason, and mode_switch_history.
  const templatePath = "skills/d20-inception/templates/d20-game-inception.template.yml";
  if (existsSync(path.join(ROOT, templatePath))) {
    const tpl = read(templatePath);
    for (const field of ["build_mode", "mode_reason", "mode_switch_history"]) {
      if (!new RegExp(`^\\s*-\\s*id:\\s*${field}\\s*$`, "m").test(tpl)) {
        fail(`${templatePath} is missing briefField id: ${field}`);
      }
    }
  }

  // 3. Onboarding/help and hero viewmodel gates in production-gates.md and specialist skills.
  const requiredChecks = [
    ["skills/game-director/references/production-gates.md", /Mechanic Onboarding & Always-Available Help/i, "onboarding/help production gate heading"],
    ["skills/game-director/references/production-gates.md", /@demos\/guidance/, "@demos/guidance reference in production gates"],
    ["skills/game-director/references/production-gates.md", /skippable/i, "skippable show-how rule in production gates"],
    ["skills/game-director/references/production-gates.md", /struggle/i, "re-offer on struggle rule in production gates"],
    ["skills/game-director/references/production-gates.md", /desktop.*touch.*gamepad/is, "help codex desktop/touch/gamepad parity in production gates"],
    ["skills/game-director/references/production-gates.md", /Hero-Quality First-Person Viewmodels/i, "viewmodel production gate heading"],
    ["skills/game-director/references/production-gates.md", /sculpted hands/i, "sculpted hands requirement in production gates"],
    ["skills/game-director/references/production-gates.md", /hero PBR/i, "hero PBR requirement in production gates"],
    ["skills/game-director/references/production-gates.md", /near plane/i, "separate viewmodel near plane in production gates"],
    ["skills/game-director/references/production-gates.md", /FOV/, "separate viewmodel FOV in production gates"],
    ["skills/game-director/references/production-gates.md", /mobile/i, "aspect-aware mobile viewmodel placement in production gates"],
    ["skills/greybox-and-feel/SKILL.md", /@demos\/guidance/, "@demos/guidance reference in greybox-and-feel"],
    ["skills/package-and-ship/SKILL.md", /@demos\/guidance/, "@demos/guidance reference in package-and-ship"],
    ["skills/game-director/SKILL.md", /@demos\/guidance/, "@demos/guidance reference in game-director"],
    ["skills/ai-asset-pipeline/SKILL.md", /Hero-Quality First-Person Viewmodels/i, "viewmodel rule in ai-asset-pipeline"],
    ["skills/characters-and-animation/SKILL.md", /Hero-Quality First-Person Viewmodel/i, "viewmodel rule in characters-and-animation"],
    ["skills/engine-3d-threejs/SKILL.md", /Hero-Quality First-Person Viewmodels/i, "viewmodel rule in engine-3d-threejs"],
    ["skills/engine-3d-threejs/SKILL.md", /separate viewmodel layer/i, "separate viewmodel layer in engine-3d-threejs"],
  ];
  for (const [rel, re, label] of requiredChecks) {
    if (!existsSync(path.join(ROOT, rel)) || !re.test(read(rel))) {
      fail(`${rel} is missing required v1.4.0 directive: ${label}`);
    }
  }

  console.log("Validated v1.4.0 build modes, inception build_mode fields, onboarding/help, and hero viewmodel gates.");
}

function validateV150Directives() {
  const read = (rel) => readFileSync(path.join(ROOT, rel), "utf8");
  const requiredChecks = [
    ["skills/game-director/references/production-gates.md", /Adaptive Quality \(Capability-Based Browser Performance\)/i, "adaptive quality production gate heading"],
    ["skills/game-director/references/production-gates.md", /@demos\/quality/, "@demos/quality reference in production gates"],
    ["skills/game-director/references/production-gates.md", /6× throttle|6x throttle/i, "mobile 6x throttle QA matrix"],
    ["skills/game-director/references/production-gates.md", /4× throttle|4x throttle/i, "laptop 4x throttle QA matrix"],
    ["skills/game-director/references/production-gates.md", /Ultra at 60 fps locked|Ultra 60 fps locked/i, "Ultra 60 fps locked QA matrix"],
    ["skills/game-director/references/production-gates.md", /quality-first/, "quality-first fps policy"],
    ["skills/game-director/references/production-gates.md", /p90 within 10%/i, "mobile p90 fps gate"],
    ["skills/game-director/references/production-gates.md", /no quality drop below the starting tier/i, "mobile quality floor"],
    ["skills/game-director/references/production-gates.md", /manual override/i, "manual override requirement"],
    ["skills/game-director/references/production-gates.md", /LOD0/, "viewmodel LOD0 requirement"],
    ["skills/game-director/references/adaptive-quality.md", /@demos\/quality/, "adaptive quality reference API"],
    ["skills/game-director/references/adaptive-quality.md", /ResolutionGovernor/, "ResolutionGovernor API"],
    ["skills/game-director/references/adaptive-quality.md", /fpsPolicy/, "fpsPolicy API"],
    ["skills/game-director/references/adaptive-quality.md", /quality-first/, "quality-first mobile default"],
    ["skills/engine-3d-threejs/assets/threejs-vite-starter/src/quality/types.ts", /fpsPolicy/, "starter fpsPolicy field"],
    ["skills/engine-3d-threejs/assets/threejs-vite-starter/src/quality/preset.ts", /quality-first/, "starter quality-first default"],
    ["skills/game-director/references/adaptive-quality.md", /Auto \/ Mobile \/ Low \/ Medium \/ High \/ Ultra/, "quality override labels"],
    ["skills/game-director/SKILL.md", /adaptive quality/i, "adaptive quality rule in game-director"],
    ["skills/engine-3d-threejs/SKILL.md", /adaptive quality/i, "adaptive quality default in engine-3d-threejs"],
    ["skills/engine-2d-phaser/SKILL.md", /Adaptive Quality/i, "adaptive quality default in engine-2d-phaser"],
    ["skills/package-and-ship/SKILL.md", /Adaptive quality checklist/i, "adaptive quality ship checklist"],
    ["AGENTS.md", /adaptive quality/i, "adaptive quality standing rule"],
    ["README.md", /adaptive quality/i, "adaptive quality README rule"],
    ["skills/d20-inception/templates/d20-game-inception.template.yml", /adaptive-quality-gate/, "inception adaptive quality checkpoint"],
    ["skills/engine-3d-threejs/assets/threejs-vite-starter/src/quality/index.ts", /probeQualityPreset/, "starter quality API"],
    ["skills/engine-3d-threejs/assets/threejs-vite-starter/src/main.ts", /createAdaptiveQuality/, "starter wires adaptive quality"],
    ["skills/engine-3d-threejs/assets/greybox-overlay/src/main.ts", /createAdaptiveQuality/, "greybox overlay wires adaptive quality"],
  ];
  for (const [rel, re, label] of requiredChecks) {
    if (!existsSync(path.join(ROOT, rel)) || !re.test(read(rel))) {
      fail(`${rel} is missing required v1.5.0 directive: ${label}`);
    }
  }
  console.log("Validated v1.5.0 adaptive quality template default and production gate.");
}

checkContainment(ROOT);
validateManifest();
validateMcpJson();
validateRootAssets();
validateHooks();
validateSkills();
validateCrossSkillPaths();
validateCatalog();
validateNoCannedStarterIdeas();
validateV140Directives();
validateV150Directives();
validateSecurityHygiene();

for (const w of warnings) console.warn(`WARN  ${w}`);
for (const e of errors) console.error(`FAIL  ${e}`);

if (errors.length > 0) {
  console.error(`\nPlugin validation FAILED with ${errors.length} error(s).`);
  process.exit(1);
}
console.log("Plugin validation PASSED (Agent Plugins v1.1.0 + Agent Skills spec).");
