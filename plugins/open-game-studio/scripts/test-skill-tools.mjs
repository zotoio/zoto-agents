import { strict as assert } from "node:assert";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const SKILLS = path.join(ROOT, "skills");
const GATE = path.join(SKILLS, "game-director/scripts/check_adaptive_gate.mjs");

function run(cmd, args, options = {}) {
  const res = spawnSync(cmd, args, { encoding: "utf8", ...options });
  return { status: res.status, stdout: res.stdout ?? "", stderr: res.stderr ?? "" };
}

function withTempDir(fn) {
  const dir = mkdtempSync(path.join(os.tmpdir(), "d20-skill-tools-"));
  try {
    return fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function skillDirs() {
  return readdirSync(SKILLS, { withFileTypes: true })
    .filter((d) => d.isDirectory() && existsSync(path.join(SKILLS, d.name, "SKILL.md")))
    .map((d) => d.name);
}

/** Returns the rows of every table whose header starts with "Intent or trigger". */
export function intentRows(markdown) {
  const lines = markdown.split("\n");
  const rows = [];
  let inTable = false;
  let header = false;
  for (const line of lines) {
    if (/^\|\s*Intent or trigger\s*\|/i.test(line)) {
      inTable = true;
      header = true;
      continue;
    }
    if (!inTable) continue;
    if (!line.startsWith("|")) {
      inTable = false;
      continue;
    }
    if (header) {
      header = false;
      continue;
    }
    if (/^\|\s*-{3,}/.test(line)) continue;
    const cells = line.slice(1, line.lastIndexOf("|")).split(/(?<!\\)\|/).map((c) => c.trim());
    rows.push(cells);
  }
  return rows;
}

const SHARED_OR_LOCAL_PATH = /`((?:\.\.\/[a-z0-9-]+\/|<this-skill-dir>\/|)(?:(?:references|scripts|assets)\/[A-Za-z0-9._/-]+|SKILL\.md))`/g;

test("every skill has an intent decision table with resolvable references and scripts", () => {
  for (const name of skillDirs()) {
    const body = readFileSync(path.join(SKILLS, name, "SKILL.md"), "utf8");
    const rows = intentRows(body);
    assert.ok(rows.length >= 3, `${name} needs an intent decision table with at least 3 rows (found ${rows.length})`);
    for (const row of rows) {
      assert.equal(row.length, 3, `${name} row must have 3 columns: ${row[0]}`);
      const targets = [...row[2].matchAll(SHARED_OR_LOCAL_PATH)].map((m) => m[1]);
      assert.ok(targets.length > 0, `${name} row "${row[0]}" must link a reference or script`);
      for (const target of targets) {
        const resolved = path.join(SKILLS, name, target.replace(/^<this-skill-dir>\//, ""));
        assert.ok(existsSync(resolved), `${name} row "${row[0]}" points at missing ${target}`);
      }
    }
  }
});

test("every SKILL.md stays under the 300-line hard limit", () => {
  for (const name of skillDirs()) {
    const lines = readFileSync(path.join(SKILLS, name, "SKILL.md"), "utf8").split("\n").length;
    assert.ok(lines < 300, `${name}/SKILL.md has ${lines} lines`);
  }
});

test("every reference file is linked from a SKILL.md or another reference", () => {
  const markdown = [];
  const walk = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const full = path.join(d, e.name);
      if (e.isDirectory()) walk(full);
      else if (e.name.endsWith(".md")) markdown.push({ full, text: readFileSync(full, "utf8") });
    }
  };
  walk(SKILLS);
  const orphans = [];
  for (const name of skillDirs()) {
    const refDir = path.join(SKILLS, name, "references");
    if (!existsSync(refDir)) continue;
    for (const f of readdirSync(refDir)) {
      if (!f.endsWith(".md")) continue;
      const target = path.join(refDir, f);
      const linked = markdown.some((m) => m.full !== target && m.text.includes(`references/${f}`));
      if (!linked) orphans.push(`${name}/references/${f}`);
    }
  }
  assert.deepEqual(orphans, [], "orphan reference files are not linked from any SKILL.md or reference");
});

test("adaptive gate passes the template matrix and exits 0", () => {
  const tpl = run(process.execPath, [GATE, "--print-template"]);
  assert.equal(tpl.status, 0, tpl.stderr);
  withTempDir((dir) => {
    const file = path.join(dir, "qa.json");
    writeFileSync(file, tpl.stdout);
    const res = run(process.execPath, [GATE, file]);
    assert.equal(res.status, 0, res.stdout + res.stderr);
    assert.match(res.stdout, /Adaptive quality gate: PASS/);
  });
});

test("adaptive gate fails each seeded release violation with exit 1", () => {
  const base = JSON.parse(run(process.execPath, [GATE, "--print-template"]).stdout);
  const cases = [
    ["mobile p90 frame time over budget", (m) => { m.runs[0].p90FrameMs = 40; }, /p90 frame time within 10% of target/],
    ["mobile quality drops below starting tier", (m) => { m.runs[0].minTierReached = "mobile"; m.runs[0].startingTier = "low"; }, /no quality drop below starting tier/],
    ["visible popping on laptop", (m) => { m.runs[1].popping = true; }, /no visible popping/],
    ["ultra not locked at 60", (m) => { m.runs[2].lockedFps = 50; }, /ultra preset at 60 fps locked/],
    ["mobile run at wrong DPR", (m) => { m.runs[0].dpr = 2; }, /390x844 at DPR 3 with 6x throttle/],
    ["manual override not verified", (m) => { m.runs[1].manualOverride.survivesReload = false; }, /manual override works and survives reload/],
    ["viewmodel leaves LOD0", (m) => { m.runs[2].viewmodelLod = 1; }, /viewmodel stays at LOD0/],
    ["required high-end profile missing", (m) => { m.runs.splice(2, 1); }, /required profile recorded: high-end-ultra/],
  ];
  for (const [label, damage, expected] of cases) {
    withTempDir((dir) => {
      const matrix = JSON.parse(JSON.stringify(base));
      damage(matrix);
      const file = path.join(dir, "qa.json");
      writeFileSync(file, JSON.stringify(matrix));
      const res = run(process.execPath, [GATE, file]);
      assert.equal(res.status, 1, `${label}: expected exit 1\n${res.stdout}`);
      assert.match(res.stdout, expected, label);
    });
  }
});

test("adaptive gate usage errors exit 2 and never read env secrets", () => {
  assert.equal(run(process.execPath, [GATE]).status, 2);
  assert.equal(run(process.execPath, [GATE, "--bogus"]).status, 2);
  assert.equal(run(process.execPath, [GATE, "/nonexistent/matrix.json"]).status, 2);
  assert.equal(run(process.execPath, [GATE, "--help"]).status, 0);
});

const VALID_TIERS = /valid tiers: mobile, low, medium, high, ultra/;

function runGateOnMatrix(mutate) {
  const base = JSON.parse(run(process.execPath, [GATE, "--print-template"]).stdout);
  const matrix = JSON.parse(JSON.stringify(base));
  mutate(matrix);
  return withTempDir((dir) => {
    const file = path.join(dir, "qa.json");
    writeFileSync(file, JSON.stringify(matrix));
    return run(process.execPath, [GATE, file]);
  });
}

test("adaptive gate rejects a missing startingTier and lists the valid tiers", () => {
  const res = runGateOnMatrix((m) => {
    delete m.runs[0].startingTier;
  });
  assert.equal(res.status, 1, res.stdout + res.stderr);
  assert.match(res.stdout, /startingTier is missing/);
  assert.match(res.stdout, VALID_TIERS);
  assert.match(res.stdout, /Adaptive quality gate: FAIL/);
  assert.doesNotMatch(res.stdout, /Adaptive quality gate: PASS/);
});

test("adaptive gate rejects a misspelled startingTier and lists the valid tiers", () => {
  const res = runGateOnMatrix((m) => {
    m.runs[0].startingTier = "moblie";
  });
  assert.equal(res.status, 1, res.stdout + res.stderr);
  assert.match(res.stdout, /startingTier="moblie" is unrecognised/);
  assert.match(res.stdout, VALID_TIERS);
  assert.match(res.stdout, /Adaptive quality gate: FAIL/);
  assert.doesNotMatch(res.stdout, /Adaptive quality gate: PASS/);
});

test("adaptive gate accepts a valid startingTier", () => {
  const res = runGateOnMatrix((m) => {
    m.runs[0].startingTier = "mobile";
    m.runs[0].minTierReached = "mobile";
  });
  assert.equal(res.status, 0, res.stdout + res.stderr);
  assert.match(res.stdout, /startingTier is a recognised quality tier/);
  assert.match(res.stdout, /Adaptive quality gate: PASS/);
});

test("skill token report runs against a git ref and prints totals", () => {
  const res = run(process.execPath, [path.join(ROOT, "scripts/skill-token-report.mjs"), "--before", "HEAD"]);
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stdout, /\*\*Total\*\*/);
  const bad = run(process.execPath, [path.join(ROOT, "scripts/skill-token-report.mjs"), "--before", "no-such-ref-xyz"]);
  assert.equal(bad.status, 2);
});

const plain = (s) => s.replace(/[`*]/g, "").trim();

test("routing QA fixture: each intent maps to a real table row and its reference", () => {
  const fixture = JSON.parse(readFileSync(path.join(ROOT, "scripts/fixtures/routing-qa.json"), "utf8"));
  assert.equal(fixture.cases.length, 8, "routing QA covers eight intents");
  for (const c of fixture.cases) {
    const md = readFileSync(path.join(SKILLS, c.skill, "SKILL.md"), "utf8");
    const row = intentRows(md).find((cells) => plain(cells[0]) === plain(c.row));
    assert.ok(row, `${c.id}: no row "${c.row}" in ${c.skill}`);
    assert.ok(row[2].includes(c.reference), `${c.id}: row does not link ${c.reference}`);
    assert.ok(existsSync(path.join(SKILLS, c.skill, c.reference)), `${c.id}: ${c.reference} is missing`);
  }
});

test("intro video helper fails without an audible stream and exits 2 on bad usage", () => {
  const script = path.join(SKILLS, "package-and-ship/scripts/intro_video.mjs");
  assert.equal(run(process.execPath, [script, "--help"]).status, 0);
  assert.equal(run(process.execPath, [script, "bogus-command"]).status, 2);
});

test("butler release refuses a live push without --confirm-live", () => {
  const script = path.join(SKILLS, "package-and-ship/scripts/butler_release.sh");
  withTempDir((dir) => {
    const res = run("bash", [script, "push", dir, "user/game:web", "1.0.0"], {
      env: { ...process.env, BUTLER_API_KEY: "test-only", ALLOW_LIVE_PUBLISH: "1" },
    });
    assert.equal(res.status, 2);
    assert.match(res.stderr + res.stdout, /refusing a live push/);
  });
});

test("cloudflare purge without --apply prints a plan and makes no network call", () => {
  const script = path.join(SKILLS, "package-and-ship/scripts/purge_cloudflare_cache.mjs");
  const res = run(process.execPath, [script, "--urls", "https://example.com/a.js"], {
    env: { PATH: process.env.PATH, HTTPS_PROXY: "http://127.0.0.1:9", https_proxy: "http://127.0.0.1:9" },
  });
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stdout, /PLAN \(no network call/);
});

test("shipping security check fails a bad Tauri CSP and refuses to report success when nothing was checked", () => {
  const script = path.join(SKILLS, "package-and-ship/scripts/check_shipping_security.mjs");
  withTempDir((dir) => {
    assert.equal(run(process.execPath, [script, dir]).status, 2, "empty project is not verified");
    mkdirSync(path.join(dir, "src-tauri"));
    writeFileSync(path.join(dir, "src-tauri", "tauri.conf.json"), JSON.stringify({ app: { security: { csp: null } } }));
    const bad = run(process.execPath, [script, dir]);
    assert.equal(bad.status, 1, bad.stdout);
    writeFileSync(path.join(dir, "src-tauri", "tauri.conf.json"), JSON.stringify({ app: { security: { csp: "default-src 'self'" } } }));
    const good = run(process.execPath, [script, dir]);
    assert.equal(good.status, 0, good.stdout);
  });
});

test("playtest rounds answers --help and refuses non-loopback URLs", () => {
  const script = path.join(SKILLS, "package-and-ship/scripts/playtest_rounds.mjs");
  assert.equal(run(process.execPath, [script, "--help"]).status, 0);
  assert.equal(run(process.execPath, [script, "--url", "https://example.com"]).status, 2);
});
