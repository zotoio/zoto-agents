import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  BUILD_MODES,
  SCORING_TABLE,
  SHARED_RELEASE_GATES,
  THRESHOLDS,
  classifyBuildMode,
  formatModeNote,
  formatScoringTableMarkdown,
  normalizeMode,
  recordModeSwitch,
} from "./classify-build-mode.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CLI = path.join(ROOT, "scripts/classify-build-mode.mjs");
const runCli = (...args) => spawnSync(process.execPath, [CLI, ...args], { encoding: "utf8", cwd: ROOT });

test("simple one-verb arcade idea classifies as Fast Track", () => {
  const result = classifyBuildMode({
    text: "A tiny single-screen one-verb arcade loop in the browser with simple 2D shapes",
  });
  assert.equal(result.build_mode, "fast-track");
  assert.equal(result.label, "Fast Track");
  assert.ok(result.total <= THRESHOLDS.fastTrackMax, `expected <= ${THRESHOLDS.fastTrackMax}, got ${result.total}`);
  assert.match(result.mode_reason, /Fast Track/);
  assert.equal(result.modeOptions[0].id, "fast-track");
  assert.match(result.modeOptions[0].label, /Recommended/);
  assert.deepEqual(result.releaseGates, [...SHARED_RELEASE_GATES]);
});

test("medium single-player 3D game with a few mechanics classifies as Staged", () => {
  const result = classifyBuildMode({
    text: "A medium single-player 3D browser game with a few mechanics, adaptive soundtrack, and a short campaign",
  });
  assert.equal(result.build_mode, "staged");
  assert.equal(result.label, "Staged");
  assert.ok(
    result.total > THRESHOLDS.fastTrackMax && result.total <= THRESHOLDS.stagedMax,
    `expected ${THRESHOLDS.fastTrackMax + 1}..${THRESHOLDS.stagedMax}, got ${result.total}`,
  );
  assert.match(result.mode_reason, /Staged/);
  assert.equal(result.modeOptions[0].id, "staged");
  assert.match(result.modeOptions[0].label, /Recommended/);
});

test("large campaign with multiplayer, custom characters and many systems classifies as Full Studio", () => {
  const result = classifyBuildMode({
    text: "A large campaign with online Colyseus multiplayer, custom rigged characters, many systems, voice acting, and multi-platform desktop and mobile targets",
  });
  assert.equal(result.build_mode, "full-studio");
  assert.equal(result.label, "Full Studio");
  assert.ok(result.total > THRESHOLDS.stagedMax, `expected > ${THRESHOLDS.stagedMax}, got ${result.total}`);
  assert.match(result.mode_reason, /Full Studio/);
  assert.equal(result.modeOptions[0].id, "full-studio");
  assert.match(result.modeOptions[0].label, /Recommended/);
});

test("exact threshold boundaries map cleanly between Fast Track, Staged, and Full Studio", () => {
  const base = { scope: 0, mechanics: 0, assets: 0, audio: 0, multiplayer: 0, campaign: 0, platforms: 0 };
  assert.equal(classifyBuildMode({ ...base }).total, 0);
  assert.equal(classifyBuildMode({ ...base }).build_mode, "fast-track");

  // Exact upper boundary of Fast Track (4)
  const at4 = classifyBuildMode({ ...base, scope: 1, mechanics: 1, assets: 1, audio: 1 });
  assert.equal(at4.total, 4);
  assert.equal(at4.build_mode, "fast-track");

  // Exact lower boundary of Staged (5)
  const at5 = classifyBuildMode({ ...base, scope: 1, mechanics: 1, assets: 2, audio: 1 });
  assert.equal(at5.total, 5);
  assert.equal(at5.build_mode, "staged");

  // Exact upper boundary of Staged (10)
  const at10 = classifyBuildMode({ ...base, scope: 2, mechanics: 2, assets: 2, audio: 1, multiplayer: 1, campaign: 1, platforms: 1 });
  assert.equal(at10.total, 10);
  assert.equal(at10.build_mode, "staged");

  // Exact lower boundary of Full Studio (11)
  const at11 = classifyBuildMode({ ...base, scope: 2, mechanics: 2, assets: 3, audio: 1, multiplayer: 1, campaign: 1, platforms: 1 });
  assert.equal(at11.total, 11);
  assert.equal(at11.build_mode, "full-studio");

  // Maximum score (18)
  const max = classifyBuildMode({ scope: 3, mechanics: 3, assets: 3, audio: 2, multiplayer: 3, campaign: 2, platforms: 2 });
  assert.equal(max.total, THRESHOLDS.maxTotal);
  assert.equal(max.build_mode, "full-studio");
});

test("escalation and de-escalation logging preserves full mode_switch_history", () => {
  const esc = recordModeSwitch({
    fromMode: "Fast Track",
    toMode: "Staged",
    reason: "Added environment management tools and unlockable gadgets",
    trigger: "complexity-growth",
    timestamp: "2026-12-29T07:00:00.000Z",
  });
  assert.equal(esc.build_mode, "staged");
  assert.equal(esc.direction, "escalate");
  assert.equal(esc.mode_switch_history.length, 1);
  assert.deepEqual(esc.mode_switch_history[0], {
    timestamp: "2026-12-29T07:00:00.000Z",
    from: "fast-track",
    to: "staged",
    direction: "escalate",
    trigger: "complexity-growth",
    reason: "Added environment management tools and unlockable gadgets",
  });

  const esc2 = recordModeSwitch({
    fromMode: esc.build_mode,
    toMode: "full-studio",
    reason: "Added online co-op and custom rigged hero characters",
    trigger: "user-request",
    history: esc.mode_switch_history,
    timestamp: "2026-12-29T08:00:00.000Z",
  });
  assert.equal(esc2.build_mode, "full-studio");
  assert.equal(esc2.direction, "escalate");
  assert.equal(esc2.mode_switch_history.length, 2);

  const deesc = recordModeSwitch({
    fromMode: esc2.build_mode,
    toMode: "staged",
    reason: "Cut online multiplayer for initial release",
    trigger: "scope-trim",
    history: esc2.mode_switch_history,
    timestamp: "2026-12-29T09:00:00.000Z",
  });
  assert.equal(deesc.build_mode, "staged");
  assert.equal(deesc.direction, "de-escalate");
  assert.equal(deesc.mode_switch_history.length, 3);
  assert.equal(deesc.mode_switch_history[2].from, "full-studio");
  assert.equal(deesc.mode_switch_history[2].to, "staged");

  const note = formatModeNote(deesc, { step: "stage transition" });
  assert.match(note, /Fast Track \| Staged \| Full Studio/);
  assert.match(note, /switch to Fast Track/);
  assert.match(note, /switch to Full Studio/);
  assert.match(note, /de-escalate/);
});

test("recordModeSwitch rejects same-mode switches, empty reasons, and unknown modes", () => {
  assert.throws(() => normalizeMode("turbo"), /Unknown build mode/);
  assert.throws(
    () => recordModeSwitch({ fromMode: "staged", toMode: "staged", reason: "no change" }),
    /no-op/,
  );
  assert.throws(
    () => recordModeSwitch({ fromMode: "fast-track", toMode: "staged", reason: "   " }),
    /non-empty reason/,
  );
});

test("scoring table covers all seven complexity dimensions and renders markdown", () => {
  assert.deepEqual(
    SCORING_TABLE.map((d) => d.id),
    ["scope", "mechanics", "assets", "audio", "multiplayer", "campaign", "platforms"],
  );
  assert.deepEqual(BUILD_MODES, ["fast-track", "staged", "full-studio"]);
  assert.ok(SHARED_RELEASE_GATES.includes("mechanic_onboarding_and_help"));
  assert.ok(SHARED_RELEASE_GATES.includes("hero_viewmodel_quality"));
  assert.ok(SHARED_RELEASE_GATES.includes("adaptive_quality"));
  const md = formatScoringTableMarkdown();
  assert.match(md, /\| Dimension \|/);
  assert.match(md, /Fast Track/);
  assert.match(md, /Staged/);
  assert.match(md, /Full Studio/);
});

test("escalation hint surfaces when multiplayer lands on a low total score", () => {
  const result = classifyBuildMode({ scope: 0, mechanics: 1, assets: 0, audio: 0, multiplayer: 3, campaign: 0, platforms: 0 });
  assert.equal(result.total, 4);
  assert.equal(result.build_mode, "fast-track");
  assert.ok(result.escalationHints.length >= 1);
  assert.match(result.escalationHints[0], /Multiplayer/i);
});

test("CLI supports --json classification, --table, and --switch persistence", () => {
  const classified = runCli("--scope", "1", "--mechanics", "2", "--assets", "2", "--audio", "1", "--multiplayer", "0", "--campaign", "1", "--platforms", "0", "--json");
  assert.equal(classified.status, 0, classified.stderr);
  const parsed = JSON.parse(classified.stdout);
  assert.equal(parsed.total, 7);
  assert.equal(parsed.build_mode, "staged");

  const table = runCli("--table");
  assert.equal(table.status, 0, table.stderr);
  assert.match(table.stdout, /Complexity|Scope/);

  const tmp = mkdtempSync(path.join(os.tmpdir(), "d20-mode-"));
  try {
    const historyFile = path.join(tmp, "history.json");
    const sw = runCli("--switch", "--from", "fast-track", "--to", "full-studio", "--reason", "Expanded to online co-op campaign", "--history-file", historyFile, "--json");
    assert.equal(sw.status, 0, sw.stderr);
    const swDoc = JSON.parse(sw.stdout);
    assert.equal(swDoc.build_mode, "full-studio");
    assert.equal(swDoc.direction, "escalate");
    const persisted = JSON.parse(readFileSync(historyFile, "utf8"));
    assert.equal(persisted.length, 1);
    assert.equal(persisted[0].reason, "Expanded to online co-op campaign");
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }

  const bad = runCli("--unknown-flag");
  assert.equal(bad.status, 2);
});

test("regression: open-world multiplayer shooter campaign scores Full Studio across all missed dimensions", () => {
  const result = classifyBuildMode({
    text: "open world multiplayer shooter campaign with vehicles, 20 NPC characters, voice, crafting, mobile and desktop",
  });
  assert.equal(result.build_mode, "full-studio");
  assert.equal(result.breakdown.scope, 3);
  assert.equal(result.breakdown.mechanics, 3);
  assert.equal(result.breakdown.assets, 3);
  assert.equal(result.breakdown.audio, 2);
  assert.equal(result.breakdown.multiplayer, 3);
  assert.ok(result.breakdown.campaign >= 1, `expected campaign >= 1, got ${result.breakdown.campaign}`);
  assert.equal(result.breakdown.platforms, 2);
  assert.equal(result.confidence, "high");
  assert.equal(result.needsModeConfirmation, false);
});

test("regression: 3D single player cozy farming game with 4 mechanics and custom cow models scores low Staged", () => {
  const result = classifyBuildMode({
    text: "3D single player cozy farming game with 4 mechanics, custom cow models, adaptive music",
  });
  assert.equal(result.build_mode, "staged");
  assert.equal(result.breakdown.mechanics, 1);
  assert.equal(result.breakdown.assets, 3);
  assert.equal(result.breakdown.audio, 1);
  assert.ok(result.total >= 5 && result.total <= 7, `expected low Staged (5..7), got ${result.total}`);
});

test("regression: 2D roguelike deckbuilder with 6 card mechanics and procedural levels scores Staged", () => {
  const result = classifyBuildMode({
    text: "2D roguelike deckbuilder with 6 card mechanics and procedural levels",
  });
  assert.equal(result.build_mode, "staged");
  assert.equal(result.breakdown.mechanics, 2);
  assert.equal(result.breakdown.scope, 1);
  assert.ok(result.breakdown.campaign >= 1, `expected campaign >= 1, got ${result.breakdown.campaign}`);
});

test("explicit dimension flags override extracted text signals (including overriding down to 0)", () => {
  const result = classifyBuildMode({
    text: "open world multiplayer shooter campaign with vehicles, 20 NPC characters, voice, crafting, mobile and desktop",
    scope: 0,
    mechanics: 0,
    assets: 0,
    audio: 0,
    multiplayer: 0,
    campaign: 0,
    platforms: 0,
  });
  assert.equal(result.total, 0);
  assert.equal(result.build_mode, "fast-track");
  assert.equal(result.confidence, "high");
  assert.equal(result.needsModeConfirmation, false);
});

test("browser-only responsive mobile web copy does not inflate platforms to multi-platform", () => {
  const result = classifyBuildMode({
    text: "tiny single-screen one-verb arcade loop, browser only (desktop + responsive mobile web), simple 2D shapes",
  });
  assert.equal(result.breakdown.platforms, 0);
  assert.equal(result.build_mode, "fast-track");
});

test("low-confidence text flags needsModeConfirmation and shows multiple-choice question in mode note", () => {
  const result = classifyBuildMode({ text: "maybe a fun game" });
  assert.equal(result.build_mode, "fast-track");
  assert.equal(result.confidence, "low");
  assert.equal(result.needsModeConfirmation, true);
  assert.match(result.mode_reason, /low confidence/i);

  const note = formatModeNote(result);
  assert.match(note, /Low confidence:/);
  assert.match(note, /1\. Fast Track \(Recommended\)/);
  assert.match(note, /2\. Staged/);
  assert.match(note, /3\. Full Studio/);
  assert.match(note, /4\. Other \(free text\)/);

  // Explicit CLI test for low confidence output
  const cliRes = runCli("--text", "maybe a fun game");
  assert.equal(cliRes.status, 0, cliRes.stderr);
  assert.match(cliRes.stdout, /Low confidence:/);
  assert.match(cliRes.stdout, /Other \(free text\)/);
});
