#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import assert from "node:assert/strict";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "..");
const TEMPLATE = join(ROOT, "skills/d20-inception/templates/d20-game-inception.template.yml");
const ENSURE = join(ROOT, "skills/d20-inception/scripts/ensure-spec-system.mjs");

const SPEC_PLUGIN =
  process.env.ZOTO_SPEC_PLUGIN_ROOT ?? join(ROOT, "..", "plugins", "zoto-spec-system");

function runPlan(brief, extraArgs = []) {
  const planCli = join(SPEC_PLUGIN, "scripts", "spec-inception-plan.ts");
  const runMjs = join(SPEC_PLUGIN, "scripts", "spec-run.mjs");
  const args = [
    "--template",
    TEMPLATE,
    "--brief",
    brief,
    ...extraArgs,
  ];
  const res = existsSync(runMjs)
    ? spawnSync(process.execPath, [runMjs, "spec-inception-plan", "--", ...args], {
        cwd: SPEC_PLUGIN,
        encoding: "utf-8",
      })
  : spawnSync("pnpm", ["exec", "tsx", planCli, ...args], {
      cwd: SPEC_PLUGIN,
      encoding: "utf-8",
    });
  assert.equal(res.status, 0, res.stderr || res.stdout);
  return JSON.parse(res.stdout);
}

test("d20-game-inception template file exists", () => {
  assert.ok(existsSync(TEMPLATE));
  const raw = readFileSync(TEMPLATE, "utf-8");
  assert.match(raw, /^apiVersion: spec-inception-template\/v1/m);
  assert.match(raw, /^id: d20-game-inception/m);
  assert.match(raw, /^minSpecSystemVersion: "0.10.0"/m);
  assert.match(raw, /title: Lighting and reflections/m);
  assert.match(raw, /userStopAfterStages: \[2, 4, 5\]/m);
  assert.match(raw, /assetPipelineAfterStageNumber: 3/m);
  const stageNums = [...raw.matchAll(/stageNumber: (\d+)/g)].map((m) => Number(m[1]));
  assert.deepEqual(stageNums, [2, 3, 4, 5, 6, 7, 8]);
});

test("ensure-spec-system reports ok when compatible plugin is set", () => {
  if (!existsSync(join(SPEC_PLUGIN, "package.json"))) return;
  const res = spawnSync(process.execPath, [ENSURE, "--required", "0.10.0", "--no-install"], {
    cwd: ROOT,
    env: { ...process.env, ZOTO_SPEC_PLUGIN_ROOT: SPEC_PLUGIN },
    encoding: "utf-8",
  });
  const json = JSON.parse(res.stdout);
  assert.equal(json.status, "ok");
  assert.equal(res.status, 0);
});

test("ensure-spec-system dry-run install from source dir", () => {
  if (!existsSync(join(SPEC_PLUGIN, "package.json"))) return;
  const res = spawnSync(
    process.execPath,
    [ENSURE, "--required", "0.10.0", "--dry-run"],
    {
      cwd: ROOT,
      env: {
        ...process.env,
        ZOTO_SPEC_INSTALL_SOURCE_DIR: SPEC_PLUGIN,
        ZOTO_SPEC_PLUGIN_ROOT: "",
      },
      encoding: "utf-8",
    },
  );
  assert.ok(res.stdout.includes("install") || res.stdout.includes("Would"));
});

test("spec-template-validate accepts D20 template when spec-system checkout present", () => {
  const validate = join(SPEC_PLUGIN, "scripts/spec-template-validate.ts");
  if (!existsSync(validate)) return;
  const runMjs = join(SPEC_PLUGIN, "scripts", "spec-run.mjs");
  const res = existsSync(runMjs)
    ? spawnSync(process.execPath, [runMjs, "spec-template-validate", "--", "--template", TEMPLATE], {
        cwd: SPEC_PLUGIN,
        encoding: "utf-8",
      })
    : spawnSync("pnpm", ["exec", "tsx", validate, "--template", TEMPLATE], {
        cwd: SPEC_PLUGIN,
        encoding: "utf-8",
      });
  assert.equal(res.status, 0, res.stderr || res.stdout);
  const json = JSON.parse(res.stdout);
  assert.equal(json.ok, true);
  assert.equal(json.id, "d20-game-inception");
});

test("adaptive plan: detailed brief reduces questions vs vague idea", () => {
  if (!existsSync(join(SPEC_PLUGIN, "scripts", "spec-inception-plan.ts"))) return;

  const detailed =
    "You pilot a salvage drone through a collapsing station while power dies. Browser 3D Three.js. " +
    "Grey box escape route start to finish playable vertical slice. Fun check: third round wants a fourth. " +
    "Game feel: sub-50ms jump, heavy hit stop. Minimal tier rigor. Novel break from roguelike clones.";
  const vague = "maybe a space game";

  const detailedPlan = runPlan(detailed);
  const vaguePlan = runPlan(vague);
  assert.ok(["simple", "medium"].includes(detailedPlan.tier));
  const detailedCovered = detailedPlan.coverage.filter((c) => c.covered).length;
  const vagueCovered = vaguePlan.coverage.filter((c) => c.covered).length;
  assert.ok(detailedCovered > vagueCovered, `covered ${detailedCovered} vs ${vagueCovered}`);
  const detailedIds = detailedPlan.questions.map((q) => q.questionId);
  assert.ok(
    !detailedIds.includes("dimension_q"),
    "dimension should be covered in detailed brief",
  );
  assert.ok(
    !detailedIds.includes("greybox_scope_q"),
    "greybox should be covered in detailed brief",
  );
});

test("complex multiplayer brief adds follow-up branch", () => {
  if (!existsSync(join(SPEC_PLUGIN, "scripts", "spec-inception-plan.ts"))) return;
  const complex =
    "You pilot a salvage drone through a collapsing orbital station while power dies. Browser 3D Three.js. " +
    "Grey box one escape route playable start to finish. Fun check third round replay. Game feel responsive controls. " +
    "Full tier rigor. Colyseus multiplayer co-op online.";
  const plan = runPlan(complex);
  assert.equal(plan.tier, "complex");
  assert.ok(plan.followUpCount >= 1);
});

test("inception handoff binds to spec directory for later execute", () => {
  if (!existsSync(join(SPEC_PLUGIN, "scripts", "spec-inception-bind.ts"))) return;
  const dir = mkdtempSync(join(tmpdir(), "d20-bind-"));
  const handoffRel = ".zoto/spec-system/inception/d20-game-inception.handoff.json";
  const handoffAbs = join(dir, handoffRel);
  mkdirSync(dirname(handoffAbs), { recursive: true });
  const handoffCli = join(SPEC_PLUGIN, "scripts", "spec-inception-handoff.ts");
  const bindCli = join(SPEC_PLUGIN, "scripts", "spec-inception-bind.ts");
  const runMjs = join(SPEC_PLUGIN, "scripts", "spec-run.mjs");
  const handoffRes = spawnSync(
    process.execPath,
    [
      runMjs,
      "spec-inception-handoff",
      "--",
      "--template",
      TEMPLATE,
      "--tier",
      "medium",
      "--answers-json",
      '{"pitch_sentence":"You pilot a drone through a station while power dies"}',
      "--plan-approved",
      "--out",
      handoffAbs,
    ],
    { cwd: dir, encoding: "utf-8" },
  );
  assert.equal(handoffRes.status, 0, handoffRes.stderr || handoffRes.stdout);

  const specDir = "specs/20251227-test-game";
  const bindRes = spawnSync(
    process.execPath,
    [
      runMjs,
      "spec-inception-bind",
      "--",
      "--handoff",
      handoffRel,
      "--spec-dir",
      specDir,
      "--repo-root",
      dir,
    ],
    { cwd: dir, encoding: "utf-8" },
  );
  assert.equal(bindRes.status, 0, bindRes.stderr || bindRes.stdout);
  const bindingPath = join(dir, specDir, ".zoto/spec-system/inception.spec-binding.json");
  assert.ok(existsSync(bindingPath));
  const binding = JSON.parse(readFileSync(bindingPath, "utf-8"));
  assert.equal(binding.templateId, "d20-game-inception");
  assert.ok(binding.executeGuidance?.stages?.length >= 7);
  const updatedHandoff = JSON.parse(readFileSync(handoffAbs, "utf-8")).handoff;
  assert.equal(updatedHandoff.boundSpecDirectory, specDir);
  rmSync(dir, { recursive: true, force: true });
});

test("session save and resume preserves seed brief", () => {
  if (!existsSync(join(SPEC_PLUGIN, "scripts", "spec-inception-plan.ts"))) return;
  const dir = mkdtempSync(join(tmpdir(), "d20-inception-"));
  const sessionFile = join(dir, "session.yml");
  try {
    runPlan("weekend jam spike", ["--save-session", "--session-file", sessionFile]);
    const resumed = runPlan("", ["--resume", "--session-file", sessionFile]);
    assert.equal(resumed.tier, "simple");
    assert.ok(resumed.sessionFile.endsWith("session.yml"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});