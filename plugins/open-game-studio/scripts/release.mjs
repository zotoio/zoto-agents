#!/usr/bin/env node
/**
 * Prepare an Open Game Studio (D20) plugin release and sync the zoto-agents marketplace.
 *
 * Usage:
 *   node scripts/release.mjs --version 1.2.0 --dry-run
 *   node scripts/release.mjs --version 1.2.0 --apply
 *   node scripts/release.mjs --version 1.2.0 --apply --zoto-agents-dir ../zoto-agents
 *
 * Default is --dry-run: validates, scans, and prints/plans marketplace work without
 * committing, tagging, or pushing. --apply writes version bumps, updates CHANGELOG
 * placeholders when needed, validates/tests, commits those release edits, refreshes
 * zoto-agents pinned to that release commit (when found), and creates a local
 * annotated git tag at that commit (does not push unless --push is also set).
 */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { assertSemver, bumpPluginTree, readPluginVersion } from "./lib/version.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, "..");

function die(msg, code = 1) {
  console.error(`release: ${msg}`);
  process.exit(code);
}

function parseArgs(argv) {
  const out = {
    version: null,
    dryRun: true,
    push: false,
    skipTests: false,
    zotoAgentsDir: process.env.ZOTO_AGENTS_DIR || null,
    notes: "",
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--") continue;
    if (a === "--dry-run") out.dryRun = true;
    else if (a === "--apply") out.dryRun = false;
    else if (a === "--push") out.push = true;
    else if (a === "--skip-tests") out.skipTests = true;
    else if (a === "--version") out.version = argv[++i];
    else if (a === "--zoto-agents-dir") out.zotoAgentsDir = argv[++i];
    else if (a === "--notes") out.notes = argv[++i];
    else if (a === "--help" || a === "-h") {
      console.log(readFileSync(join(__dirname, "..", "RELEASE.md"), "utf8"));
      process.exit(0);
    } else die(`unknown argument: ${a}`);
  }
  if (!out.version) die("pass --version <semver> (e.g. 1.2.0)");
  assertSemver(out.version);
  if (out.push && out.dryRun) die("--push requires --apply");
  return out;
}

function run(cmd, args, { cwd = ROOT, label = cmd } = {}) {
  console.log(`\n→ ${label} ${args.join(" ")}`.trim());
  const r = spawnSync(cmd, args, { cwd, encoding: "utf8", stdio: "pipe" });
  if (r.stdout?.trim()) console.log(r.stdout.trim());
  if (r.status !== 0) {
    if (r.stderr?.trim()) console.error(r.stderr.trim());
    die(`${label} failed (exit ${r.status})`);
  }
  return r;
}

function git(args) {
  const r = spawnSync("git", args, { cwd: ROOT, encoding: "utf8" });
  if (r.status !== 0) die(`git ${args.join(" ")}: ${(r.stderr || r.stdout || "").trim()}`);
  return (r.stdout || "").trim();
}

function tagCommit(tag) {
  const r = spawnSync("git", ["rev-parse", "-q", "--verify", `refs/tags/${tag}^{commit}`], {
    cwd: ROOT,
    encoding: "utf8",
  });
  return r.status === 0 ? (r.stdout || "").trim().toLowerCase() : null;
}

function resolveZotoAgents(dir) {
  const candidates = [];
  if (dir) candidates.push(resolve(dir));
  candidates.push(resolve(ROOT, "../zoto-agents"));
  candidates.push("/agent/repos/zoto-agents");
  for (const c of candidates) {
    if (existsSync(join(c, ".cursor-plugin", "marketplace.json"))) return c;
  }
  return null;
}

function hasChangelogSection(version) {
  const path = join(ROOT, "CHANGELOG.md");
  if (!existsSync(path)) return false;
  const escaped = version.replaceAll(".", "\\.");
  return new RegExp(`^## ${escaped}(?:\\s|$)`, "m").test(readFileSync(path, "utf8"));
}

function ensureChangelog(version, notes, dryRun) {
  const path = join(ROOT, "CHANGELOG.md");
  const heading = `## ${version}`;
  let text = existsSync(path) ? readFileSync(path, "utf8") : "# Changelog\n\n";
  if (!hasChangelogSection(version)) {
    const body = (notes || "- (add release notes before tagging)").trimEnd();
    const entry = `${heading}\n\n${body}\n\n`;
    if (!text.startsWith("#")) text = `# Changelog\n\n${text}`;
    const first = text.indexOf("\n## ");
    text =
      first === -1
        ? `${text.trimEnd()}\n\n${heading}\n\n${body}\n`
        : `${text.slice(0, first).trimEnd()}\n\n${entry}${text.slice(first + 1)}`;
    console.log(`\nrelease: ${dryRun ? "would add" : "adding"} CHANGELOG section ${heading}`);
    if (!dryRun) writeFileSync(path, text.endsWith("\n") ? text : `${text}\n`);
    return "CHANGELOG.md";
  } else if (notes && !dryRun) {
    console.log("release: CHANGELOG already has section; leaving text unchanged");
  }
  return null;
}

function commitReleaseChanges(version, touched) {
  if (touched.length > 0) {
    git(["add", "--", ...touched]);
    const diff = spawnSync("git", ["diff", "--cached", "--quiet"], { cwd: ROOT });
    if (diff.status === 1) {
      git(["commit", "-m", `chore(release): prepare ${version}`]);
      console.log(`\nrelease: committed release changes (${git(["rev-parse", "--short", "HEAD"])})`);
    } else if (diff.status !== 0) {
      die("git diff --cached --quiet failed");
    }
  }
  const remaining = git(["status", "--porcelain"]);
  if (remaining) {
    die(`working tree is not clean after committing release edits:\n${remaining}`);
  }
}

function writeReleasePin(zotoRoot, version, commit, dryRun) {
  const pinPath = join(zotoRoot, "plugins/open-game-studio/d20-release-pin.json");
  const tag = `v${version}`;
  const pin = {
    repo: "zotoio/D20",
    version,
    tag,
    commit,
    claude: { source: "github", repo: "zotoio/D20", ref: tag, sha: commit },
    codex: {
      source: "url",
      url: "https://github.com/zotoio/D20.git",
      ref: tag,
      sha: commit,
    },
    cursor: { source: "local", path: "plugins/open-game-studio" },
  };
  console.log(`\nrelease: ${dryRun ? "would write" : "writing"} ${pinPath}`);
  if (!dryRun) writeFileSync(pinPath, `${JSON.stringify(pin, null, 2)}\n`);
  return pin;
}

function bumpMarketplaceVersions(zotoRoot, version, dryRun) {
  const pluginDir = join(zotoRoot, "plugins/open-game-studio");
  const files = [
    join(pluginDir, "plugin.json"),
    join(pluginDir, ".cursor-plugin/plugin.json"),
    join(pluginDir, ".claude-plugin/plugin.json"),
    join(pluginDir, "package.json"),
  ];
  for (const file of files) {
    if (!existsSync(file)) continue;
    const doc = JSON.parse(readFileSync(file, "utf8"));
    if (doc.version === version) continue;
    console.log(`release: ${dryRun ? "would bump" : "bump"} ${file} → ${version}`);
    if (!dryRun) {
      doc.version = version;
      writeFileSync(file, `${JSON.stringify(doc, null, 2)}\n`);
    }
  }
}

function prepareMarketplace(zotoRoot, version, commit, dryRun) {
  const pluginDir = join(zotoRoot, "plugins/open-game-studio");
  writeReleasePin(zotoRoot, version, commit, dryRun);
  const syncArgs = dryRun
    ? ["scripts/sync-upstream.mjs", "--check", "--dir", ROOT, "--ref", commit]
    : ["scripts/sync-upstream.mjs", "--dir", ROOT, "--ref", commit];
  if (dryRun) console.log(`\nrelease: sync-upstream --check in ${pluginDir}`);
  run(process.execPath, syncArgs, { cwd: pluginDir, label: "sync-upstream" });
  if (!dryRun) {
    run(process.execPath, ["scripts/apply-d20-release-pin.mjs"], { cwd: pluginDir, label: "apply-d20-release-pin" });
    run(process.execPath, ["scripts/generate-site-docs.mjs"], { cwd: pluginDir, label: "generate-site-docs" });
    run(process.execPath, ["scripts/ensure-skill-wrappers.mjs", "--apply"], {
      cwd: pluginDir,
      label: "ensure-skill-wrappers",
    });
    bumpMarketplaceVersions(zotoRoot, version, false);
    run("node", [join(zotoRoot, "scripts/validate-template.mjs")], {
      cwd: zotoRoot,
      label: "validate-template",
    });
    run("pnpm", ["-C", pluginDir, "test"], { cwd: zotoRoot, label: "ogs-plugin-test" });
  } else {
    console.log("release: dry-run — skip generate-site-docs, wrappers, validate-template, and marketplace tests");
  }
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const current = readPluginVersion(ROOT);
  const tag = `v${args.version}`;
  if (git(["status", "--porcelain"])) {
    if (!args.dryRun) die("working tree is not clean; commit or stash before --apply");
    console.warn("release: working tree has uncommitted changes (OK for --dry-run)");
  }

  const headBefore = git(["rev-parse", "HEAD"]).toLowerCase();
  const existingTagCommit = tagCommit(tag);
  const needsChangelog = !hasChangelogSection(args.version);
  if (!args.dryRun && existingTagCommit) {
    if (existingTagCommit !== headBefore) {
      die(
        `tag ${tag} already exists at ${existingTagCommit.slice(0, 8)}, not HEAD (${headBefore.slice(0, 8)}); delete the tag or bump version before --apply`,
      );
    }
    if (current !== args.version || needsChangelog) {
      die(
        `tag ${tag} already exists at ${existingTagCommit.slice(0, 8)}, but release edits are pending; delete the tag or bump version before --apply`,
      );
    }
  }

  console.log(`Open Game Studio release ${args.version} (${args.dryRun ? "dry-run" : "apply"})`);
  const touched = [];
  if (current !== args.version) {
    console.log(`release: plugin version ${current ?? "(none)"} → ${args.version}`);
  }
  if (!args.dryRun) {
    touched.push(...bumpPluginTree(ROOT, args.version));
  }

  const changelogTouched = ensureChangelog(args.version, args.notes, args.dryRun);
  if (!args.dryRun && changelogTouched) touched.push(changelogTouched);

  run(process.execPath, ["scripts/scan-secrets.mjs"], { label: "scan-secrets" });
  run("pnpm", ["run", "validate"], { label: "validate" });
  if (!args.skipTests) run("pnpm", ["test"], { label: "test" });

  if (!args.dryRun) {
    if (touched.length > 0 && tagCommit(tag)) {
      die(
        `tag ${tag} already exists, but release edits (${touched.join(", ")}) require a new commit; delete the tag or bump version before --apply`,
      );
    }
    commitReleaseChanges(args.version, touched);
  } else if (current !== args.version || needsChangelog) {
    console.log(
      `\nrelease: dry-run — --apply will commit version/changelog edits before pinning zoto-agents and tagging ${tag}`,
    );
  }

  const releaseCommit = git(["rev-parse", "HEAD"]).toLowerCase();
  const zotoRoot = resolveZotoAgents(args.zotoAgentsDir);
  if (zotoRoot) {
    console.log(`\nrelease: zoto-agents checkout: ${zotoRoot}`);
    prepareMarketplace(zotoRoot, args.version, releaseCommit, args.dryRun);
  } else {
    console.warn("\nrelease: zoto-agents not found — marketplace prep skipped (set --zoto-agents-dir)");
  }

  if (args.dryRun) {
    console.log(`\nrelease: dry-run complete. To finish after merge:\n  pnpm run release -- --version ${args.version} --apply [--push]`);
    return;
  }

  const currentTagCommit = tagCommit(tag);
  if (!currentTagCommit) {
    git(["tag", "-a", tag, "-m", `Open Game Studio ${args.version}`, releaseCommit]);
    console.log(`\nrelease: created tag ${tag} at ${releaseCommit.slice(0, 8)} (local only)`);
  } else if (currentTagCommit === releaseCommit) {
    console.log(`\nrelease: tag ${tag} already exists at ${releaseCommit.slice(0, 8)}`);
  } else {
    die(`tag ${tag} points to ${currentTagCommit.slice(0, 8)}, expected ${releaseCommit.slice(0, 8)}`);
  }
  if (args.push) {
    git(["push", "origin", "HEAD"]);
    git(["push", "origin", tag]);
    console.log("release: pushed branch and tag");
  } else {
    console.log("release: not pushing (pass --push with --apply to publish tag after review)");
  }
}

main();