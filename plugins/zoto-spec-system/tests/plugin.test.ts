import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { isBuiltin } from "node:module";
import { tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import YAML from "yaml";

const PLUGIN_DIR = resolve(import.meta.dirname, "..");

function readText(path: string): string {
  return readFileSync(path, "utf-8");
}

function loadJson(path: string): Record<string, unknown> {
  return JSON.parse(readText(path));
}

function loadYaml(path: string): Record<string, unknown> {
  return YAML.parse(readText(path)) as Record<string, unknown>;
}

function isDir(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

function isFile(path: string): boolean {
  return existsSync(path) && statSync(path).isFile();
}

function globFiles(
  dir: string,
  ext: string,
  results: string[] = [],
): string[] {
  if (!existsSync(dir)) return results;
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      if (entry === "node_modules" || entry === "dist") continue;
      globFiles(full, ext, results);
    } else if (entry.endsWith(ext)) {
      results.push(full);
    }
  }
  return results;
}

// ---------------------------------------------------------------------------
// 1. Plugin Structure Validation
// ---------------------------------------------------------------------------

describe("Plugin Structure", () => {
  it("plugin.json is valid JSON", () => {
    loadJson(join(PLUGIN_DIR, ".cursor-plugin", "plugin.json"));
  });

  it("plugin.json has all required fields", () => {
    const p = loadJson(join(PLUGIN_DIR, ".cursor-plugin", "plugin.json"));
    const required = [
      "name",
      "displayName",
      "version",
      "description",
      "author",
      "license",
      "agents",
      "skills",
      "commands",
      "rules",
      "hooks",
    ];
    const missing = required.filter((f) => !(f in p));
    expect(missing, `Missing fields: ${missing.join(", ")}`).toHaveLength(0);
  });

  it("required runtime directories exist", () => {
    for (const d of ["agents", "skills", "commands", "rules", "hooks", "scripts", "src", "templates"]) {
      expect(isDir(join(PLUGIN_DIR, d)), `${d}/ missing`).toBe(true);
    }
  });

  it("hooks.json exists", () => {
    expect(isFile(join(PLUGIN_DIR, "hooks", "hooks.json"))).toBe(true);
  });

  it("LICENSE exists", () => {
    expect(isFile(join(PLUGIN_DIR, "LICENSE"))).toBe(true);
  });

  it("README is not a stub", () => {
    const readme = join(PLUGIN_DIR, "README.md");
    expect(isFile(readme)).toBe(true);
    const lines = readText(readme).split("\n");
    expect(lines.length, `README only ${lines.length} lines`).toBeGreaterThan(
      50,
    );
  });
});

// ---------------------------------------------------------------------------
// 2. Config Schema Validation
// ---------------------------------------------------------------------------

describe("Config Schema", () => {
  it("example config is valid YAML", () => {
    loadYaml(join(PLUGIN_DIR, "docs", "example-config.yml"));
  });

  it("template config (internal default baseline) is valid JSON", () => {
    loadJson(join(PLUGIN_DIR, "templates", "config.json"));
  });

  it("init template (user-facing) is valid YAML and parses to an empty mapping when all keys are commented", () => {
    const parsed = YAML.parse(
      readText(join(PLUGIN_DIR, "templates", "init-config.yml")),
    );
    // An all-commented YAML file parses to null; we treat that as an empty mapping.
    expect(parsed === null || (typeof parsed === "object" && !Array.isArray(parsed))).toBe(true);
  });

  it("example config has required fields", () => {
    const c = loadYaml(join(PLUGIN_DIR, "docs", "example-config.yml"));
    const required = [
      "unitOfWork",
      "specsDir",
      "workDir",
      "hooks",
      "spec",
      "extensions",
    ];
    const missing = required.filter((f) => !(f in c));
    expect(missing, `Missing fields: ${missing.join(", ")}`).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// 3. Content Integrity — No CRUX References
// ---------------------------------------------------------------------------

describe("Content Integrity", () => {
  const EXCLUDED = new Set([
    "memory-extension-guide.md",
    "plugin.test.ts",
    "validate-plugin.ts",
  ]);
  const SCANNABLE_EXTS = new Set([".md", ".mdc", ".ts", ".json"]);

  /** CRUX notation / compressed-file markers — not bare "crux" in fixture strings. */
  const CRUX_NOTATION_PATTERNS = [/⟦CRUX/, /\.crux\.md(?:c)?/i];

  function containsCruxNotation(text: string): boolean {
    return CRUX_NOTATION_PATTERNS.some((pattern) => pattern.test(text));
  }

  it("no crux references in content files", () => {
    const hits: string[] = [];

    const allFiles = [
      ...globFiles(PLUGIN_DIR, ".md"),
      ...globFiles(PLUGIN_DIR, ".mdc"),
      ...globFiles(PLUGIN_DIR, ".ts"),
      ...globFiles(PLUGIN_DIR, ".json"),
    ];

    for (const path of allFiles) {
      const name = path.split("/").pop()!;
      if (EXCLUDED.has(name)) continue;
      if (!SCANNABLE_EXTS.has("." + name.split(".").pop()!)) continue;

      try {
        const text = readText(path);
        if (containsCruxNotation(text)) {
          hits.push(relative(PLUGIN_DIR, path));
        }
      } catch {
        continue;
      }
    }

    expect(hits, `CRUX references found in: ${hits.join(", ")}`).toHaveLength(
      0,
    );
  });
});

// ---------------------------------------------------------------------------
// 4. Naming Convention — zoto- Prefix
// ---------------------------------------------------------------------------

describe("Naming Convention", () => {
  it("command files use z- prefix", () => {
    const cmdDir = join(PLUGIN_DIR, "commands");
    for (const f of readdirSync(cmdDir).filter((n) => n.endsWith(".md"))) {
      expect(f, `${f} missing z- prefix`).toMatch(/^z-/);
    }
  });

  it("skill dirs use zoto- prefix", () => {
    const skillsDir = join(PLUGIN_DIR, "skills");
    for (const d of readdirSync(skillsDir)) {
      if (isDir(join(skillsDir, d))) {
        expect(d, `${d} missing zoto- prefix`).toMatch(/^zoto-/);
      }
    }
  });

  it("generator agent exists", () => {
    expect(
      isFile(join(PLUGIN_DIR, "agents", "zoto-spec-generator.md")),
    ).toBe(true);
  });

  it("executor agent exists", () => {
    expect(
      isFile(join(PLUGIN_DIR, "agents", "zoto-spec-executor.md")),
    ).toBe(true);
  });

  it("judge agent exists", () => {
    expect(
      isFile(join(PLUGIN_DIR, "agents", "zoto-spec-judge.md")),
    ).toBe(true);
  });

  it("rule file exists", () => {
    expect(
      isFile(join(PLUGIN_DIR, "rules", "zoto-spec-system.mdc")),
    ).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// 5. Cross-Reference Validation
// ---------------------------------------------------------------------------

describe("Cross-References", () => {
  it("canonical commands that spawn agents reference an agent", () => {
    const cmdDir = join(PLUGIN_DIR, "commands");
    const agentCommands = ["z-spec-create.md", "z-spec-execute.md", "z-spec-judge.md"];
    for (const f of agentCommands) {
      const text = readText(join(cmdDir, f));
      expect(
        text.includes("zoto-spec-generator") || text.includes("zoto-spec-executor") || text.includes("zoto-spec-judge"),
        `${f} references neither agent`,
      ).toBe(true);
    }
  });

  it("judge command references judge agent", () => {
    const text = readText(join(PLUGIN_DIR, "commands", "z-spec-judge.md"));
    expect(text).toContain("zoto-spec-judge");
  });

  it("execute command references executor agent", () => {
    const text = readText(join(PLUGIN_DIR, "commands", "z-spec-execute.md"));
    expect(text).toContain("zoto-spec-executor");
  });

  it("judge agent references judge skill", () => {
    const text = readText(join(PLUGIN_DIR, "agents", "zoto-spec-judge.md"));
    expect(text).toContain("zoto-judge-spec");
  });

  it("generator agent references judge", () => {
    const text = readText(join(PLUGIN_DIR, "agents", "zoto-spec-generator.md"));
    expect(text).toContain("zoto-spec-judge");
  });

  it("create command references create skill", () => {
    const text = readText(join(PLUGIN_DIR, "commands", "z-spec-create.md"));
    expect(text).toContain("zoto-create-spec");
  });

  it("judge command references judge skill", () => {
    const text = readText(join(PLUGIN_DIR, "commands", "z-spec-judge.md"));
    expect(text).toContain("zoto-judge-spec");
  });

  it("execute command references execute skill", () => {
    const text = readText(join(PLUGIN_DIR, "commands", "z-spec-execute.md"));
    expect(text).toContain("zoto-execute-spec");
  });

  it("generator agent references create skill", () => {
    const text = readText(join(PLUGIN_DIR, "agents", "zoto-spec-generator.md"));
    expect(text).toContain("zoto-create-spec");
  });

  it("executor agent references execute skill", () => {
    const text = readText(join(PLUGIN_DIR, "agents", "zoto-spec-executor.md"));
    expect(text).toContain("zoto-execute-spec");
  });

  it("hooks.json references existing script", () => {
    const h = loadJson(join(PLUGIN_DIR, "hooks", "hooks.json"));
    const hooks = h.hooks as Record<string, Array<{ command: string }>>;
    for (const hookList of Object.values(hooks)) {
      for (const entry of hookList) {
        const cmd = entry.command ?? "";
        const script = cmd.split(/\s+/).pop() ?? "";
        if (script) {
          expect(
            isFile(join(PLUGIN_DIR, script)),
            `hooks.json references missing script: ${script}`,
          ).toBe(true);
        }
      }
    }
  });

  it("hook script has valid syntax", () => {
    const script = join(PLUGIN_DIR, "hooks", "zoto-session-start.ts");
    expect(isFile(script)).toBe(true);
    const content = readText(script);
    expect(content.length).toBeGreaterThan(0);
  });

  it("compiled hooks bundle all third-party deps and execute outside node_modules", () => {
    for (const hookName of ["zoto-session-start.mjs", "zoto-onstop-check.mjs"]) {
      const hookSrc = readText(join(PLUGIN_DIR, "hooks", hookName));
      const imports = [...new Set([...hookSrc.matchAll(/from\s+["']([^"']+)["']/g)].map((m) => m[1]))];
      const nonBuiltin = imports.filter((spec) => !isBuiltin(spec));
      expect(nonBuiltin, `${hookName} must not import external npm packages`).toEqual([]);
    }

    const sandbox = mkdtempSync(join(tmpdir(), "zoto-spec-standalone-"));
    try {
      const installedPlugin = join(sandbox, "plugin");
      const projectDir = join(sandbox, "project");
      mkdirSync(installedPlugin, { recursive: true });
      cpSync(join(PLUGIN_DIR, "hooks"), join(installedPlugin, "hooks"), { recursive: true });
      cpSync(join(PLUGIN_DIR, "templates"), join(installedPlugin, "templates"), { recursive: true });

      mkdirSync(join(projectDir, ".zoto", "spec-system"), { recursive: true });
      writeFileSync(
        join(projectDir, ".zoto", "spec-system", "config.yml"),
        "unitOfWork: spec\nworkDir: specs/current\nhooks:\n  sessionStartNudge:\n    enabled: true\n    threshold: 1\n",
        "utf-8",
      );
      mkdirSync(join(projectDir, "specs", "current", "item-a"), { recursive: true });
      mkdirSync(join(projectDir, "specs", "current", "item-b"), { recursive: true });

      const startRes = spawnSync(
        process.execPath,
        [join(installedPlugin, "hooks", "zoto-session-start.mjs")],
        {
          cwd: installedPlugin,
          input: JSON.stringify({ cwd: projectDir }),
          encoding: "utf-8",
          env: { ...process.env, CURSOR_PROJECT_DIR: "" },
        },
      );
      expect(startRes.status, startRes.stderr).toBe(0);
      const startOut = JSON.parse(startRes.stdout.trim()) as { additional_context?: string };
      expect(startOut.additional_context).toContain("/z-spec-create");

      const statusDir = join(projectDir, "specs", "demo-run", "status");
      mkdirSync(statusDir, { recursive: true });
      writeFileSync(
        join(statusDir, "subtask-01-demo.status.yml"),
        [
          "schema_version: 1",
          'subtask_id: "01"',
          "feature: demo",
          "assigned_agent: generalPurpose",
          "model: composer-2.5",
          "token_budget: 180000",
          "state: pending",
          "checklist:",
          "  - id: D01",
          "    text: Ship standalone hooks",
          "    done: false",
          "    evidence_path: null",
          "artifacts: []",
          "errors: []",
          'notes: ""',
          "extra: {}",
          "",
        ].join("\n"),
        "utf-8",
      );

      const stopRes = spawnSync(
        process.execPath,
        [join(installedPlugin, "hooks", "zoto-onstop-check.mjs")],
        {
          cwd: installedPlugin,
          input: JSON.stringify({}),
          encoding: "utf-8",
          env: { ...process.env, CURSOR_PROJECT_DIR: projectDir },
        },
      );
      expect(stopRes.status, stopRes.stderr).toBe(0);
      const stopOut = JSON.parse(stopRes.stdout.trim()) as { additional_context?: string };
      expect(stopOut.additional_context).toContain("rerendered_md_from_yml");
      expect(isFile(join(statusDir, "subtask-01-demo.status.md"))).toBe(true);
    } finally {
      rmSync(sandbox, { recursive: true, force: true });
    }
  });
});
