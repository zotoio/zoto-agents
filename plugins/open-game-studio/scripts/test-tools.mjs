import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { validateSchema } from "./lib/mini-schema.mjs";
import { checkStack } from "../skills/game-director/scripts/check_stack.mjs";
import { expandTiles, generateLevel, walkDistances } from "../skills/procedural-levels/assets/tile-solver.mjs";
import {
  buildFfmpegArgs,
  computeKeyframeIndices,
  stripSecretEnv,
} from "../skills/package-and-ship/scripts/capture_webgl_60fps.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const skill = (p) => path.join(ROOT, "skills", p);
const json = (p) => JSON.parse(readFileSync(p, "utf8"));
const run = (script, ...args) => spawnSync(process.execPath, [script, ...args], { encoding: "utf8", cwd: ROOT });

const SCHEMA = json(skill("game-director/references/library-catalog.schema.json"));
const CATALOG = json(skill("game-director/references/library-catalog.json"));
const pick = (...ids) => ids.map((id) => CATALOG.libraries.find((l) => l.id === id) ?? assert.fail(`no ${id}`));
const TOOLS = { python: { found: true }, blender: { found: true }, uv: { found: true }, dotnet: { found: true } };
const machine = (vram, extra = {}) => ({ os: "linux", nvidia: vram ? [{ name: "test", vramGb: vram }] : [], appleSilicon: false, tools: TOOLS, ...extra });

function withTempDir(fn) {
  const dir = mkdtempSync(path.join(os.tmpdir(), "ogs-tools-"));
  try {
    return fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("schema checker reports each kind of mistake and refuses keywords it cannot enforce", () => {
  const schema = {
    type: "object",
    required: ["id"],
    additionalProperties: false,
    properties: { id: { type: "string", pattern: "^[a-z]+$" }, size: { type: "number", minimum: 1 }, tags: { type: "array", minItems: 1, uniqueItems: true, items: { enum: ["a", "b"] } } },
  };
  assert.deepEqual(validateSchema({ id: "ok", size: 2, tags: ["a", "b"] }, schema), []);
  for (const bad of [{}, { id: "NO" }, { id: "ok", size: 0 }, { id: "ok", tags: [] }, { id: "ok", tags: ["a", "a"] }, { id: "ok", tags: ["c"] }, { id: "ok", extra: 1 }, null]) {
    assert.notEqual(validateSchema(bad, schema).length, 0, JSON.stringify(bad));
  }
  assert.throws(() => validateSchema({}, { oneOf: [] }), /unsupported schema keyword/);
});

test("catalog passes its schema, and the schema rejects damaged entries", () => {
  assert.deepEqual(validateSchema(CATALOG, SCHEMA), []);
  assert.equal(CATALOG.libraries.length, 44);
  const damage = [
    (l) => delete l.license,
    (l) => delete l.hardware,
    (l) => (l.commit = "main"),
    (l) => (l.repo = "https://github.com/a/b"),
    (l) => (l.commercial.status = "maybe"),
    (l) => (l.hardware.gpu = "big"),
    (l) => (l.surprise = true),
    (l) => (l.confirm = ["anything"]),
  ];
  for (const change of damage) {
    const copy = structuredClone(CATALOG);
    change(copy.libraries[0]);
    assert.notEqual(validateSchema(copy, SCHEMA).length, 0, change.toString());
  }
});

test("catalog flags the libraries that need special care", () => {
  const [kimodo, unirig, blender, img, hyMotion, trellis, trellis2, unityMcp, unrealMcp, jsfxr, kokoro] = pick(
    "kimodo", "unirig", "mcp-for-blender", "img2threejs", "hy-motion", "trellis", "trellis-2", "unity-mcp", "unreal-mcp", "jsfxr", "kokoro"
  );
  assert.match(kimodo.license.weights, /NVIDIA/);
  assert.match(kimodo.license.weights, /non-commercial/);
  assert.equal(kimodo.hardware.minVramGb, 17);
  assert.equal(kimodo.hardware.lowVramGb, 3);
  assert.equal(unirig.hardware.minVramGb, 8);
  assert.match(unirig.license.code, /GPL-3\.0/);
  assert.match(blender.license.code, /GPL-3\.0/);
  assert.ok(blender.confirm.includes("runs-code"));
  assert.ok(img.confirm.includes("paid-api"));
  assert.ok(!img.hardware.os.includes("win32"));
  assert.equal(hyMotion.commercial.status, "check");
  assert.match(hyMotion.commercial.note, /EU, UK, and South Korea/);
  assert.ok(hyMotion.confirm.includes("model-license"));
  assert.equal(trellis.commercial.status, "check");
  assert.equal(trellis2.commercial.status, "check");
  assert.ok(trellis2.confirm.includes("model-license"));
  assert.ok(unityMcp.confirm.includes("runs-code"));
  assert.ok(unrealMcp.confirm.includes("runs-code"));
  assert.equal(jsfxr.license.code, "Unlicense");
  assert.equal(kokoro.license.code, "Apache-2.0");
  assert.equal(kokoro.license.weights, "Apache-2.0");
  for (const id of ["weedsjs", "pixelfx"]) assert.notEqual(pick(id)[0].package?.source, "npm");
});

test("check_stack stops picks the machine cannot run", () => {
  assert.match(checkStack(pick("kimodo"), { hardware: machine(0) }).problems.join(), /NVIDIA/);
  const low = checkStack(pick("kimodo"), { hardware: machine(6) });
  assert.equal(low.ok, true);
  assert.match(low.warnings.join(), /TEXT_ENCODER_DEVICE=cpu/);
  assert.equal(checkStack(pick("kimodo"), { hardware: machine(2) }).ok, false);
  assert.equal(checkStack(pick("unirig"), { hardware: machine(6) }).ok, false);
  assert.equal(checkStack(pick("unirig"), { hardware: machine(8) }).ok, true);
  assert.match(checkStack(pick("img2threejs"), { hardware: machine(0, { os: "win32" }) }).problems.join(), /win32/);
  const noTools = machine(0, { tools: { ...TOOLS, blender: { found: false } } });
  assert.match(checkStack(pick("mcp-for-blender"), { hardware: noTools }).problems.join(), /blender/);
});

test("check_stack finds clashes and the shared three.js version", () => {
  const hardware = machine(0);
  assert.equal(checkStack(pick("postprocessing", "weedsjs"), { hardware }).three.scaffold, "0.187");
  assert.equal(checkStack(pick("postprocessing", "procedural-terrains"), { hardware }).three.scaffold, "0.185");
  assert.equal(checkStack(pick("rapier", "ez-tree"), { hardware }).three.scaffold, "latest");
  assert.match(checkStack(pick("ultra-water", "procedural-terrains"), { hardware }).problems.join(), /Drop one/);
  assert.match(checkStack(pick("ultra-water", "postprocessing"), { hardware }).problems.join(), /tone mapping twice/);
  assert.equal(checkStack(pick("postprocessing"), { hardware, renderer: "webgpu" }).ok, false);
  assert.match(checkStack(pick("rapier", "yuka", "tone", "three-quarks", "weedsjs"), { hardware }).warnings.join(), /Two to four/);
});

test("check_stack asks before spending, model licences and running outside code", () => {
  const asks = (id, options = {}) => checkStack(pick(id), { hardware: machine(24), ...options }).approvals.join();
  assert.match(asks("img2threejs"), /spend money/);
  assert.match(asks("kimodo"), /terms/);
  assert.match(asks("mcp-for-blender"), /runs code/);
  assert.match(asks("kimodo", { commercial: true }), /SMPLX/);
  assert.equal(asks("postprocessing", { commercial: true }), "");
});

test("check_stack and probe_hardware work from the command line, also through a link", () => {
  const checker = skill("game-director/scripts/check_stack.mjs");
  assert.equal(run(checker).status, 2);
  assert.equal(run(checker, "no-such-library").status, 2);
  assert.equal(run(checker, "ultra-water", "procedural-terrains").status, 1);
  const list = run(checker, "--list").stdout;
  for (const l of CATALOG.libraries) assert.ok(list.includes(`${l.id}: `), l.id);

  withTempDir((dir) => {
    const link = path.join(dir, "skills");
    symlinkSync(path.join(ROOT, "skills"), link, "junction");
    const res = run(path.join(link, "game-director/scripts/probe_hardware.mjs"), "--json");
    assert.equal(res.status, 0, res.stderr);
    const report = JSON.parse(res.stdout);
    assert.equal(report.os, process.platform);
    assert.ok(Array.isArray(report.nvidia));
    assert.equal(report.tools.node.found, true);
  });
});

test("three.js ranges in the edit hook match the catalog", () => {
  const source = readFileSync(path.join(ROOT, "hooks/post-edit-check.mjs"), "utf8");
  const rows = [...source.matchAll(/^ {2}\["([\w.-]+)", (\d+), (\d+|Infinity)\],$/gm)];
  assert.equal(rows.length, 4);
  for (const [, name, from, below] of rows) {
    const lib = CATALOG.libraries.find((l) => l.package?.name === name || l.id === name);
    assert.ok(lib, name);
    assert.equal(Number(lib.three.min.split(".")[1]), Number(from), name);
    assert.equal(lib.three.below ? Number(lib.three.below.split(".")[1]) : Infinity, Number(below), name);
  }
});

test("tile solver is repeatable, keeps edges matched and always connects start to exit", () => {
  const tileset = json(skill("procedural-levels/assets/example-tiles.json"));
  const variants = expandTiles(tileset);
  const socketsOf = (c) => variants.find((v) => v.name === c.name && v.turn === c.turn).sockets;
  for (let seed = 1; seed <= 40; seed++) {
    const level = generateLevel(tileset, { width: 14, height: 9, seed });
    assert.deepEqual(level, generateLevel(tileset, { width: 14, height: 9, seed }));
    assert.ok(level.walkLength > 0);
    level.cells.forEach((cell, i) => {
      const [x, y] = [i % level.width, Math.floor(i / level.width)];
      const [north, east, south, west] = socketsOf(cell);
      if (x + 1 < level.width) assert.equal(east, socketsOf(level.cells[i + 1])[3]);
      else assert.equal(east, tileset.edge);
      if (y + 1 < level.height) assert.equal(south, socketsOf(level.cells[i + level.width])[0]);
      else assert.equal(south, tileset.edge);
      if (x === 0) assert.equal(west, tileset.edge);
      if (y === 0) assert.equal(north, tileset.edge);
    });
  }
  assert.equal(typeof walkDistances, "function");
});

test("tile solver refuses bad tilesets and impossible levels", () => {
  assert.throws(() => expandTiles({ tiles: [] }), /non-empty/);
  assert.throws(() => expandTiles({ open: ["a"], tiles: [{ name: "x", sockets: ["a"] }] }), /4 sockets/);
  assert.throws(() => generateLevel({ open: ["a"], edge: "wall", tiles: [{ name: "x", sockets: ["a", "a", "a", "a"] }] }, { width: 4, height: 4, seed: 1 }));
  const cli = skill("procedural-levels/scripts/generate_level.mjs");
  assert.equal(run(cli).status, 2);
  assert.equal(run(cli, skill("procedural-levels/assets/example-tiles.json"), "--seed", "7", "--preview").status, 0);
});

test("run_bots rejects bad input and incomplete rules", () => {
  const cli = skill("greybox-and-feel/scripts/run_bots.mjs");
  assert.equal(run(cli).status, 2);
  assert.equal(run(cli, "/no/such/rules.mjs").status, 2);
  withTempDir((dir) => {
    const file = path.join(dir, "rules.mjs");
    writeFileSync(file, "export const createSim = () => ({});\nexport const bots = { idle() {}, careful() {} };\n");
    const res = run(cli, file);
    assert.equal(res.status, 2);
    assert.match(res.stderr, /greedy/);
  });
});

const [major, minorVersion] = process.versions.node.split(".").map(Number);
const runsTypeScript = major > 22 || (major === 22 && minorVersion >= 18);

test("scaffolded grey box passes every bot gate, and fails when doing nothing never loses", { skip: !runsTypeScript && "needs Node 22.18 or later" }, () => {
  const cli = skill("greybox-and-feel/scripts/run_bots.mjs");
  withTempDir((dir) => {
    const game = path.join(dir, "game");
    assert.equal(run(skill("engine-3d-threejs/scripts/scaffold_game.mjs"), game, "--greybox").status, 0);
    const rules = path.join(game, "src/game/sim.ts");
    const good = run(cli, rules, "--json");
    assert.equal(good.status, 0, good.stdout + good.stderr);

    const wrapped = path.join(dir, "rules.mjs");
    const source = JSON.stringify(pathToFileURL(rules).href);
    writeFileSync(wrapped, `import { createSim, bots as real } from ${source};\nexport { createSim };\nexport const bots = { ...real, idle: real.careful };\n`);
    assert.equal(run(cli, wrapped).status, 1);
  });
});

test("scaffold writes the grey box and keeps the three.js line it was given", () => {
  const cli = skill("engine-3d-threejs/scripts/scaffold_game.mjs");
  withTempDir((dir) => {
    const grey = path.join(dir, "grey");
    const res = run(cli, grey, "--greybox", "--three", "0.187");
    assert.equal(res.status, 0, res.stderr);
    const pkg = json(path.join(grey, "package.json"));
    assert.equal(pkg.dependencies.three, "~0.187.0");
    assert.equal(pkg.devDependencies["@types/three"], "~0.187.0");
    const rules = readFileSync(path.join(grey, "src/game/sim.ts"), "utf8");
    assert.doesNotMatch(rules, /from ["']three|Math\.random|Date\.now|performance\.now/);

    const plain = path.join(dir, "plain");
    assert.equal(run(cli, plain).status, 0);
    assert.equal(existsSync(path.join(plain, "src/game/sim.ts")), false);
    assert.equal(existsSync(path.join(plain, "src/quality/index.ts")), true);
    assert.match(readFileSync(path.join(plain, "src/main.ts"), "utf8"), /createAdaptiveQuality/);
    assert.match(readFileSync(path.join(grey, "src/main.ts"), "utf8"), /createAdaptiveQuality/);
    assert.match(json(path.join(plain, "package.json")).dependencies.three, /^\^0\.188/);
    assert.equal(run(cli, path.join(dir, "bad"), "--three", "latest; rm -rf /").status, 2);
    assert.equal(run(cli, plain).status, 1);
  });
});

test("playtest_rounds only opens local addresses", () => {
  const cli = skill("package-and-ship/scripts/playtest_rounds.mjs");
  for (const args of [[], ["--url", "https://example.com"], ["--url", "file:///etc/passwd"], ["--url", "http://127.0.0.1:1", "--seconds", "1"], ["--url", "http://localhost.example.com"], ["--nope", "1"]]) {
    assert.equal(run(cli, ...args).status, 2, args.join(" "));
  }
});

test("browser checks ask for the real GPU and never force the software renderer", () => {
  for (const name of ["playtest_rounds.mjs", "inspect_canvas.mjs", "capture_webgl_60fps.mjs"]) {
    const launch = /chromium\.launch\(\{[\s\S]*?\}\)/.exec(readFileSync(skill(`package-and-ship/scripts/${name}`), "utf8"))?.[0] ?? assert.fail(`${name} has no launch call`);
    assert.match(launch, /"--enable-gpu"/, name);
    assert.doesNotMatch(launch, /swiftshader/i, name);
  }
});

test("capture_webgl_60fps enforces loopback URLs, strips secrets, builds ffmpeg hooks, and runs mock + QA", () => {
  const cli = skill("package-and-ship/scripts/capture_webgl_60fps.mjs");
  for (const badArgs of [
    ["--url", "https://example.com", "--dry-run"],
    ["--url", "file:///etc/passwd", "--dry-run"],
    ["--url", "http://localhost.example.com", "--dry-run"],
    ["--nope", "1"],
  ]) {
    assert.equal(run(cli, ...badArgs).status, 2, badArgs.join(" "));
  }

  const stripped = stripSecretEnv({
    PATH: "/usr/bin",
    JEV_API_KEY: "secret_jev",
    TYPESAFE_API_KEY: "secret_ts",
    HF_TOKEN: "hf_secret",
    OPENAI_API_KEY: "sk_secret",
  });
  assert.equal(stripped.PATH, "/usr/bin");
  assert.equal(stripped.JEV_API_KEY, undefined);
  assert.equal(stripped.TYPESAFE_API_KEY, undefined);
  assert.equal(stripped.HF_TOKEN, undefined);
  assert.equal(stripped.OPENAI_API_KEY, undefined);

  const kf = computeKeyframeIndices(
    600,
    { hud_frame: 580 },
    [{ frame: 210, keyframe: "wide_shot" }],
  );
  assert.equal(kf.hero_closeup, 90);
  assert.equal(kf.wide_shot, 210);
  assert.equal(kf.action_frame, 390);
  assert.equal(kf.hud_frame, 580);

  const ff = buildFfmpegArgs({
    framesPattern: "/tmp/frames/frame_%06d.png",
    videoOut: "/tmp/out.mp4",
    fps: 60,
    width: 1920,
    height: 1080,
    nvenc: true,
    tiltShift: true,
    subtitles: "/tmp/subs.srt",
    subtitlesMode: "burn",
    audio: "/tmp/music.wav",
    loudnorm: true,
  });
  assert.ok(ff.includes("h264_nvenc"));
  assert.ok(ff.includes("-filter_complex"));
  assert.match(ff[ff.indexOf("-filter_complex") + 1], /gblur=sigma=/);
  assert.match(ff[ff.indexOf("-filter_complex") + 1], /subtitles='/);
  assert.ok(ff.includes("loudnorm=I=-14:TP=-1.5:LRA=11"));

  withTempDir((dir) => {
    const outDir = path.join(dir, "cap");
    const styleRef = path.join(dir, "org1.jpg");
    writeFileSync(styleRef, Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]));

    const dry = run(cli, "--url", "http://127.0.0.1:5188", "--out", outDir, "--tilt-shift", "--dry-run");
    assert.equal(dry.status, 0, dry.stderr);
    const dryDoc = JSON.parse(dry.stdout);
    assert.equal(dryDoc.dryRun, true);
    assert.equal(dryDoc.fps, 60);
    assert.equal(dryDoc.hooks.tiltShift, true);

    const ok = run(
      cli,
      "--url",
      "http://127.0.0.1:5188",
      "--out",
      outDir,
      "--frames",
      "12",
      "--style-ref",
      styleRef,
      "--run-qa",
      "--mock",
    );
    assert.equal(ok.status, 0, ok.stderr + ok.stdout);
    const okDoc = JSON.parse(ok.stdout);
    assert.equal(okDoc.ok, true);
    assert.equal(okDoc.visualQa.pass, true);
    assert.equal(existsSync(okDoc.poster), true);
    assert.equal(existsSync(okDoc.video), true);
    for (const slot of ["hero_closeup", "wide_shot", "action_frame", "hud_frame"]) {
      assert.equal(existsSync(okDoc.keyframes[slot]), true, slot);
    }

    const fail = run(
      cli,
      "--url",
      "http://127.0.0.1:5188",
      "--out",
      path.join(dir, "cap-fail"),
      "--frames",
      "12",
      "--style-ref",
      styleRef,
      "--run-qa",
      "--qa-mock-verdict",
      "fail",
      "--mock",
    );
    assert.equal(fail.status, 1);
    const failDoc = JSON.parse(fail.stdout);
    assert.equal(failDoc.ok, false);
    assert.equal(failDoc.visualQa.pass, false);
    assert.ok(failDoc.visualQa.fix_instructions.length > 0);
  });
});

test("starter page names an icon, so the browser does not log a missing favicon.ico", () => {
  assert.match(readFileSync(skill("engine-3d-threejs/assets/threejs-vite-starter/index.html"), "utf8"), /<link rel="icon"/);
});

test("validator catches a repository whose catalog, documents and skills disagree", () => {
  const edit = (file, from, to) => (dir) => {
    const target = path.join(dir, file);
    const text = readFileSync(target, "utf8");
    assert.ok(text.includes(from), `${file} no longer contains ${from}`);
    writeFileSync(target, text.replaceAll(from, to));
  };
  const currentVersion = json(path.join(ROOT, "plugin.json")).version;
  const mismatchedVersion = currentVersion === "9.9.9" ? "9.9.8" : "9.9.9";
  const setPluginVersion = (version) => (dir) => {
    const target = path.join(dir, "plugin.json");
    const doc = json(target);
    assert.notEqual(doc.version, version, `plugin.json already has version ${version}`);
    doc.version = version;
    writeFileSync(target, `${JSON.stringify(doc, null, 2)}\n`);
  };
  const cases = [
    [() => {}, null],
    [edit("THIRD_PARTY_NOTICES.md", "`e1c219c9`", "`00000000`"), /THIRD_PARTY_NOTICES\.md is missing nv-tlabs\/kimodo/],
    [edit("SECURITY-REVIEW.md", "VAST-AI-Research/UniRig", "removed"), /SECURITY-REVIEW\.md is missing VAST-AI-Research\/UniRig/],
    [edit("README.md", "`gesture-controls`", "`removed`"), /README\.md does not list skill gesture-controls/],
    [setPluginVersion(mismatchedVersion), new RegExp(`expected ${mismatchedVersion.replaceAll(".", "\\.")}`)],
    [edit("skills/game-director/references/library-catalog.json", '"commit": "ed60f22a"', '"commit": "latest"'), /must match/],
    [edit("skills/game-director/SKILL.md", "check_adaptive_gate.mjs --help", "missing_file.mjs --help"), /missing_file\.mjs/],
    [edit("skills/game-director/SKILL.md", "User-First Elicitation", "Offer 2–3 novel one-line pitches — User-First Elicitation"), /canned starter-idea guidance/],
    [edit("commands/D20-inception.md", "/D20-inception @design/notes.md", '/D20-inception "You pilot a drone through a cave"\n/D20-inception @design/notes.md'), /canned \/D20-inception example pitch/],
    [edit("README.md", "Never propose or default to a canned example game concept.", "Here are some starter game ideas — Never propose or default to a canned example game concept."), /starter\/example game idea menu wording/],
    [edit("skills/game-director/references/genre-catalog.md", "DO NOT present this table to the user as a starting-idea menu", "Menu"), /genre catalog reference-only warning/],
    [edit("skills/d20-inception/templates/d20-game-inception.template.yml", "id: build_mode", "id: removed_mode"), /missing briefField id: build_mode/],
    [edit("skills/d20-orchestrator/SKILL.md", "Full Studio", "Removed Mode"), /missing build mode documentation: Full Studio/],
    [edit("skills/game-director/references/production-gates.md", "@demos/guidance", "removed-kit"), /@demos\/guidance reference in production gates/],
    [edit("skills/game-director/references/production-gates.md", "Sculpted hands", "Simple mitts"), /sculpted hands requirement in production gates/],
  ];
  for (const [damage, expected] of cases) {
    withTempDir((dir) => {
      const copy = path.join(dir, "repo");
      cpSync(ROOT, copy, { recursive: true, filter: (from) => ![".git", "node_modules", "artifacts"].includes(path.basename(from)) });
      damage(copy);
      const res = run(path.join(copy, "scripts/validate-plugin.mjs"));
      if (expected === null) assert.equal(res.status, 0, res.stdout + res.stderr);
      else {
        assert.equal(res.status, 1);
        assert.match(res.stdout + res.stderr, expected);
      }
    });
  }
});

test("release --apply commits version and changelog edits before pinning marketplace and tagging", () => {
  const gitIn = (cwd, ...args) => {
    const res = spawnSync("git", args, { cwd, encoding: "utf8" });
    assert.equal(res.status, 0, `git ${args.join(" ")} failed: ${res.stderr || res.stdout}`);
    return (res.stdout || "").trim();
  };

  withTempDir((dir) => {
    const repo = path.join(dir, "repo");
    const zoto = path.join(dir, "zoto-agents");
    const pluginDir = path.join(zoto, "plugins", "open-game-studio");
    cpSync(ROOT, repo, {
      recursive: true,
      filter: (from) => ![".git", "node_modules", "artifacts"].includes(path.basename(from)),
    });

    gitIn(repo, "init");
    gitIn(repo, "config", "user.name", "Test Bot");
    gitIn(repo, "config", "user.email", "test@example.com");
    gitIn(repo, "add", "-A");
    gitIn(repo, "commit", "-m", "init");
    const initialHead = gitIn(repo, "rev-parse", "HEAD").toLowerCase();

    mkdirSync(path.join(zoto, ".cursor-plugin"), { recursive: true });
    mkdirSync(path.join(zoto, "scripts"), { recursive: true });
    mkdirSync(path.join(pluginDir, "scripts"), { recursive: true });
    writeFileSync(path.join(zoto, ".cursor-plugin", "marketplace.json"), "{}\n");
    writeFileSync(
      path.join(pluginDir, "package.json"),
      `${JSON.stringify({ name: "ogs-marketplace-stub", version: "1.0.0", scripts: { test: 'node -e ""' } }, null, 2)}\n`,
    );
    writeFileSync(path.join(pluginDir, "plugin.json"), `${JSON.stringify({ version: "1.0.0" }, null, 2)}\n`);
    const syncRefLog = path.join(zoto, "sync-ref.txt");
    writeFileSync(
      path.join(pluginDir, "scripts", "sync-upstream.mjs"),
      `import { writeFileSync } from "node:fs";\nconst idx = process.argv.indexOf("--ref");\nwriteFileSync(${JSON.stringify(syncRefLog)}, idx === -1 ? "" : process.argv[idx + 1]);\n`,
    );
    for (const stub of ["apply-d20-release-pin.mjs", "generate-site-docs.mjs", "ensure-skill-wrappers.mjs"]) {
      writeFileSync(path.join(pluginDir, "scripts", stub), "");
    }
    writeFileSync(path.join(zoto, "scripts", "validate-template.mjs"), "");

    const current = json(path.join(repo, "plugin.json")).version;
    const [maj, min, pat] = current.split(".").map(Number);
    const nextVersion = `${maj}.${min}.${pat + 1}`;
    const tag = `v${nextVersion}`;

    const applyRes = spawnSync(
      process.execPath,
      [
        path.join(repo, "scripts/release.mjs"),
        "--version",
        nextVersion,
        "--apply",
        "--skip-tests",
        "--notes",
        "- Patch release test",
        "--zoto-agents-dir",
        zoto,
      ],
      { cwd: repo, encoding: "utf8" },
    );
    assert.equal(applyRes.status, 0, applyRes.stdout + applyRes.stderr);

    assert.equal(gitIn(repo, "status", "--porcelain"), "");
    const releaseHead = gitIn(repo, "rev-parse", "HEAD").toLowerCase();
    assert.notEqual(releaseHead, initialHead);
    assert.equal(gitIn(repo, "rev-parse", `${tag}^{commit}`).toLowerCase(), releaseHead);
    assert.equal(JSON.parse(gitIn(repo, "show", `${tag}:plugin.json`)).version, nextVersion);
    assert.match(gitIn(repo, "show", `${tag}:CHANGELOG.md`), new RegExp(`^## ${nextVersion.replaceAll(".", "\\.")}$`, "m"));

    const pin = json(path.join(pluginDir, "d20-release-pin.json"));
    assert.equal(pin.version, nextVersion);
    assert.equal(pin.tag, tag);
    assert.equal(pin.commit, releaseHead);
    assert.equal(pin.claude.sha, releaseHead);
    assert.equal(pin.codex.sha, releaseHead);
    assert.equal(readFileSync(syncRefLog, "utf8"), releaseHead);

    // Re-running --apply on the already-tagged release commit is idempotent (supports follow-up --apply --push).
    const rerunRes = spawnSync(
      process.execPath,
      [path.join(repo, "scripts/release.mjs"), "--version", nextVersion, "--apply", "--skip-tests", "--zoto-agents-dir", zoto],
      { cwd: repo, encoding: "utf8" },
    );
    assert.equal(rerunRes.status, 0, rerunRes.stdout + rerunRes.stderr);
    assert.equal(gitIn(repo, "rev-parse", "HEAD").toLowerCase(), releaseHead);

    // Moving HEAD past the existing tag causes --apply for the same version to fail instead of reusing a stale tag.
    writeFileSync(path.join(repo, "README.md"), `${readFileSync(path.join(repo, "README.md"), "utf8")}\n`);
    gitIn(repo, "add", "README.md");
    gitIn(repo, "commit", "-m", "post-tag commit");
    const staleRes = spawnSync(
      process.execPath,
      [path.join(repo, "scripts/release.mjs"), "--version", nextVersion, "--apply", "--skip-tests"],
      { cwd: repo, encoding: "utf8" },
    );
    assert.notEqual(staleRes.status, 0);
    assert.match(staleRes.stderr, /already exists/);
  });
});
