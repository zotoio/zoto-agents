#!/usr/bin/env node
// Measures SKILL.md size before and after a refactor and estimates tokens loaded for a scenario.
// Token estimate is chars / 4 (rounded up), the same approximation used in the release notes.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

const USAGE = `Usage: node scripts/skill-token-report.mjs [--before <git-ref>] [--scenario <file.json>] [--json]

Options:
  --before <ref>     git ref holding the old layout (default: origin/main)
  --scenario <file>  JSON scenario describing one typical run (see scripts/fixtures/token-scenario-fast-track.json)
  --json             print JSON instead of markdown tables
  -h, --help         show this help

Exit codes: 0 report printed, 2 usage error or git ref not found.
No environment variables are read.`;

export function estimateTokens(text) {
  return Math.ceil(text.length / 4);
}

export function countLines(text) {
  if (text.length === 0) return 0;
  return text.endsWith("\n") ? text.split("\n").length - 1 : text.split("\n").length;
}

function readAtRef(ref, rel) {
  try {
    return execFileSync("git", ["-C", ROOT, "show", `${ref}:${rel}`], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  } catch {
    return null;
  }
}

export function listSkills(root = ROOT) {
  return readdirSync(path.join(root, "skills"), { withFileTypes: true })
    .filter((d) => d.isDirectory() && existsSync(path.join(root, "skills", d.name, "SKILL.md")))
    .map((d) => d.name)
    .sort();
}

export function skillRows(ref, root = ROOT) {
  return listSkills(root).map((name) => {
    const rel = `skills/${name}/SKILL.md`;
    const before = readAtRef(ref, rel);
    const after = readFileSync(path.join(root, rel), "utf8");
    const refsDir = path.join(root, "skills", name, "references");
    let referenceTokens = 0;
    if (existsSync(refsDir)) {
      for (const f of readdirSync(refsDir)) {
        if (!f.endsWith(".md")) continue;
        referenceTokens += estimateTokens(readFileSync(path.join(refsDir, f), "utf8"));
      }
    }
    return {
      skill: name,
      beforeLines: before === null ? null : countLines(before),
      beforeTokens: before === null ? null : estimateTokens(before),
      afterLines: countLines(after),
      afterTokens: estimateTokens(after),
      referenceTokensOnDemand: referenceTokens,
    };
  });
}

export function scenarioTotals(scenario, ref, root = ROOT) {
  const beforeFiles = new Set(scenario.before.map((s) => `skills/${s}/SKILL.md`));
  let beforeTokens = 0;
  for (const rel of beforeFiles) {
    const text = readAtRef(ref, rel);
    if (text === null) throw new Error(`${rel} not found at ${ref}`);
    beforeTokens += estimateTokens(text);
  }
  const afterFiles = [...new Set([...scenario.after.skills.map((s) => `skills/${s}/SKILL.md`), ...scenario.after.files])];
  let afterTokens = 0;
  const afterDetail = [];
  for (const rel of afterFiles) {
    const full = path.join(root, rel);
    if (!existsSync(full)) throw new Error(`${rel} missing in working tree`);
    const tokens = estimateTokens(readFileSync(full, "utf8"));
    afterTokens += tokens;
    afterDetail.push({ file: rel, tokens });
  }
  return { beforeTokens, afterTokens, afterDetail, beforeFiles: [...beforeFiles] };
}

function table(headers, rows) {
  const line = (cells) => `| ${cells.join(" | ")} |`;
  return [line(headers), line(headers.map(() => "---")), ...rows.map(line)].join("\n");
}

function main(argv) {
  let ref = "origin/main";
  let scenarioPath = null;
  let json = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "-h" || a === "--help") {
      console.log(USAGE);
      return 0;
    } else if (a === "--before") ref = argv[++i];
    else if (a === "--scenario") scenarioPath = argv[++i];
    else if (a === "--json") json = true;
    else {
      console.error(`unknown option ${a}\n\n${USAGE}`);
      return 2;
    }
  }
  if (!ref) {
    console.error(USAGE);
    return 2;
  }
  try {
    execFileSync("git", ["-C", ROOT, "rev-parse", "--verify", "--quiet", `${ref}^{commit}`], { stdio: "ignore" });
  } catch {
    console.error(`git ref not found: ${ref}`);
    return 2;
  }
  const rows = skillRows(ref);
  const scenario = scenarioPath ? JSON.parse(readFileSync(path.resolve(scenarioPath), "utf8")) : null;
  const totals = scenario ? scenarioTotals(scenario, ref) : null;
  if (json) {
    console.log(JSON.stringify({ before: ref, skills: rows, scenario: scenario ? { name: scenario.name, ...totals } : null }, null, 2));
    return 0;
  }
  const sum = (key) => rows.reduce((acc, r) => acc + (r[key] ?? 0), 0);
  console.log(`## SKILL.md size (before = \`${ref}\`, after = working tree; tokens = ceil(chars / 4))\n`);
  console.log(
    table(
      ["Skill", "Lines before", "Lines after", "Tokens before", "Tokens after", "Reference tokens (on demand)"],
      rows.map((r) => [r.skill, r.beforeLines ?? "new", r.afterLines, r.beforeTokens ?? "new", r.afterTokens, r.referenceTokensOnDemand]),
    ),
  );
  console.log(
    `| **Total** | **${sum("beforeLines")}** | **${sum("afterLines")}** | **${sum("beforeTokens")}** | **${sum("afterTokens")}** | **${sum("referenceTokensOnDemand")}** |`,
  );
  if (scenario) {
    console.log(`\n## Typical run: ${scenario.name}\n`);
    console.log(`${scenario.description ?? ""}\n`.trimStart());
    console.log(
      table(
        ["Layout", "Files loaded", "Estimated tokens"],
        [
          ["Before (whole SKILL.md per skill)", totals.beforeFiles.length, totals.beforeTokens],
          ["After (SKILL.md + only the references the run needs)", totals.afterDetail.length, totals.afterTokens],
        ],
      ),
    );
    const saved = totals.beforeTokens - totals.afterTokens;
    const pct = totals.beforeTokens ? Math.round((saved / totals.beforeTokens) * 100) : 0;
    console.log(`\nSaved ~${saved} tokens per run (${pct}%).`);
  }
  return 0;
}

if (process.argv[1] && realpathIs(process.argv[1])) {
  process.exitCode = main(process.argv.slice(2));
}

function realpathIs(p) {
  return path.resolve(p) === fileURLToPath(import.meta.url);
}
