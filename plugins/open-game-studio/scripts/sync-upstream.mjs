#!/usr/bin/env node
/**
 * Sync open-game-studio plugin content from the zotoio/D20 repository (public).
 *
 * Usage:
 *   node scripts/sync-upstream.mjs --ref <git-sha-or-ref>
 *   node scripts/sync-upstream.mjs --dir /path/to/D20-checkout [--ref <sha>]
 *   node scripts/sync-upstream.mjs --check --ref <sha>
 *   node scripts/sync-upstream.mjs --check --dir /path/to/D20-checkout
 *
 * --dir uses an existing checkout (no network). --ref alone clones via HTTPS into a
 * temp directory (requires git credentials that can read zotoio/D20).
 *
 * --check exits 0 when the working tree already matches the mapped layout for
 * the given source (idempotent sync gate).
 *
 * After a successful sync, writes upstream.json with the source commit SHA.
 */

import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const DEFAULT_PLUGIN_ROOT = resolve(__dirname, '..');
const MAP_PATH = join(__dirname, 'upstream-map.json');
let PLUGIN_ROOT = DEFAULT_PLUGIN_ROOT;
let UPSTREAM_JSON = join(PLUGIN_ROOT, 'upstream.json');
const REPO_SLUG = 'zotoio/D20';
const CLONE_URL = `https://github.com/${REPO_SLUG}.git`;

const TEXT_EXT = new Set([
  '.md',
  '.mdc',
  '.json',
  '.mjs',
  '.js',
  '.cjs',
  '.ts',
  '.tsx',
  '.py',
  '.yml',
  '.yaml',
  '.toml',
  '.txt',
  '.sh',
  '.svg',
  '.html',
  '.css',
  '.gitignore',
  '.npmignore',
]);

function die(msg) {
  console.error(`sync-upstream: ${msg}`);
  process.exit(1);
}

function parseArgs(argv) {
  const out = { check: false, ref: null, dir: null, dest: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--check') out.check = true;
    else if (a === '--ref') out.ref = argv[++i];
    else if (a === '--dir') out.dir = argv[++i];
    else if (a === '--dest') out.dest = argv[++i];
    else if (a === '--help' || a === '-h') {
      console.log(`Usage: node scripts/sync-upstream.mjs [--check] (--ref <sha>|--dir <path>)`);
      process.exit(0);
    } else die(`unknown argument: ${a}`);
  }
  return out;
}

function loadMap() {
  return JSON.parse(readFileSync(MAP_PATH, 'utf8'));
}

function globMatch(pattern, value) {
  if (!pattern.includes('*') && !pattern.includes('?')) return pattern === value;
  const escaped = pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.');
  return new RegExp(`^${escaped}$`).test(value);
}

function isExcluded(relPosix, map) {
  const base = relPosix.split('/').pop();
  // Never copy dotenv / credential files into the public marketplace tree.
  if (base === '.env' || base.startsWith('.env.')) return true;
  for (const entry of map.exclude || []) {
    if (globMatch(entry, base) || globMatch(entry, relPosix)) return true;
  }
  for (const p of map.excludePrefixes || []) {
    if (relPosix === p.replace(/\/$/, '') || relPosix.startsWith(p)) return true;
  }
  for (const s of map.excludeSuffixes || []) {
    if (relPosix.endsWith(s) || base.endsWith(s)) return true;
  }
  if (relPosix.includes('/__pycache__/') || base === '__pycache__') return true;
  return false;
}

function listFiles(root, map, prefix = '') {
  const out = [];
  if (!existsSync(root)) return out;
  for (const name of readdirSync(root)) {
    const abs = join(root, name);
    const rel = prefix ? `${prefix}/${name}` : name;
    const relPosix = rel.split(sep).join('/');
    if (isExcluded(relPosix, map)) continue;
    const st = statSync(abs);
    if (st.isDirectory()) out.push(...listFiles(abs, map, relPosix));
    else if (st.isFile()) out.push(relPosix);
  }
  return out;
}

function ensureDir(p) {
  mkdirSync(p, { recursive: true });
}

function stashNested(absDir, nestedNames) {
  /** @type {Map<string, string>} skillName → temp stash dir */
  const stashes = new Map();
  if (!nestedNames?.length || !existsSync(absDir)) return stashes;
  for (const skill of readdirSync(absDir)) {
    const skillAbs = join(absDir, skill);
    if (!statSync(skillAbs).isDirectory()) continue;
    for (const nested of nestedNames) {
      const nestedAbs = join(skillAbs, nested);
      if (!existsSync(nestedAbs)) continue;
      const stash = mkdtempSync(join(tmpdir(), `ogs-preserve-${skill}-${nested}-`));
      cpSync(nestedAbs, join(stash, nested), { recursive: true });
      stashes.set(`${skill}/${nested}`, stash);
    }
  }
  return stashes;
}

function restoreNested(absDir, stashes) {
  for (const [key, stash] of stashes) {
    const [skill, nested] = key.split('/');
    const dest = join(absDir, skill, nested);
    ensureDir(dirname(dest));
    cpSync(join(stash, nested), dest, { recursive: true });
    rmSync(stash, { recursive: true, force: true });
  }
}

function clearDest(destRel, { merge = false, preserve = [], preserveNested = [] } = {}) {
  const abs = join(PLUGIN_ROOT, destRel);
  if (!existsSync(abs)) return;
  const stashes = stashNested(abs, preserveNested);
  if (!merge) {
    rmSync(abs, { recursive: true, force: true });
    ensureDir(abs);
    restoreNested(abs, stashes);
    return;
  }
  const preserveSet = new Set(preserve);
  for (const name of readdirSync(abs)) {
    if (preserveSet.has(name)) continue;
    rmSync(join(abs, name), { recursive: true, force: true });
  }
  restoreNested(abs, stashes);
}

function isTextPath(path) {
  const lower = path.toLowerCase();
  const dot = lower.lastIndexOf('.');
  if (dot === -1) {
    const base = lower.split('/').pop();
    return base === 'license' || base === 'authors' || base === 'makefile';
  }
  return TEXT_EXT.has(lower.slice(dot));
}

function applyRewrites(text, rewrites) {
  const entries = Object.entries(rewrites || {}).filter(([k]) => !k.startsWith('$'));
  entries.sort((a, b) => b[0].length - a[0].length);
  let out = text;
  for (const [from, to] of entries) {
    if (!from) continue;
    out = out.split(from).join(to);
  }
  return out;
}

function sha256File(abs) {
  return createHash('sha256').update(readFileSync(abs)).digest('hex');
}

function git(cwd, args, opts = {}) {
  const r = spawnSync('git', args, {
    cwd,
    encoding: 'utf8',
    ...opts,
  });
  if (r.status !== 0) {
    const err = (r.stderr || r.stdout || '').trim();
    die(`git ${args.join(' ')} failed: ${err || `exit ${r.status}`}`);
  }
  return (r.stdout || '').trim();
}

function assertCleanGitCheckout(sourceRoot) {
  const inside = spawnSync('git', ['rev-parse', '--is-inside-work-tree'], {
    cwd: sourceRoot,
    encoding: 'utf8',
  });
  if (inside.status !== 0 || (inside.stdout || '').trim() !== 'true') {
    die(`--dir is not a git checkout: ${sourceRoot}`);
  }
  const dirty = spawnSync('git', ['status', '--porcelain'], {
    cwd: sourceRoot,
    encoding: 'utf8',
  });
  if (dirty.status !== 0) {
    die(`git status failed in ${sourceRoot}: ${(dirty.stderr || dirty.stdout || '').trim()}`);
  }
  if ((dirty.stdout || '').trim()) {
    die(`--dir has uncommitted changes; refuse to record a SHA for a dirty tree: ${sourceRoot}`);
  }
}

function resolveCommit(sourceRoot, preferredRef) {
  const head = git(sourceRoot, ['rev-parse', 'HEAD']).toLowerCase();
  if (!preferredRef) return head;
  const resolved = spawnSync('git', ['rev-parse', `${preferredRef}^{commit}`], {
    cwd: sourceRoot,
    encoding: 'utf8',
  });
  if (resolved.status !== 0) {
    die(`cannot resolve ref ${preferredRef} in ${sourceRoot}`);
  }
  const wanted = (resolved.stdout || '').trim().toLowerCase();
  if (head !== wanted) {
    die(`checkout HEAD ${head} does not match requested ref ${preferredRef} (${wanted})`);
  }
  return head;
}

function cloneRef(ref) {
  const dir = mkdtempSync(join(tmpdir(), 'd20-sync-'));
  console.log(`Cloning ${CLONE_URL} @ ${ref} → ${dir}`);
  const r = spawnSync(
    'git',
    ['clone', '--depth', '1', ...(ref ? ['--branch', ref] : []), CLONE_URL, dir],
    { encoding: 'utf8' },
  );
  // Shallow clone by branch fails for bare SHAs — fall back to full fetch of the object.
  if (r.status !== 0 && /^[0-9a-f]{7,40}$/i.test(ref)) {
    rmSync(dir, { recursive: true, force: true });
    ensureDir(dir);
    git(dir, ['init']);
    git(dir, ['remote', 'add', 'origin', CLONE_URL]);
    git(dir, ['fetch', '--depth', '1', 'origin', ref]);
    git(dir, ['checkout', 'FETCH_HEAD']);
    return { dir, cleanup: true };
  }
  if (r.status !== 0) {
    rmSync(dir, { recursive: true, force: true });
    die(`clone failed: ${(r.stderr || r.stdout || '').trim()}`);
  }
  return { dir, cleanup: true };
}

function copyMapped(sourceRoot, map) {
  const written = [];
  for (const entry of map.layout) {
    const fromAbs = join(sourceRoot, entry.from);
    const toAbs = join(PLUGIN_ROOT, entry.to);
    if (!existsSync(fromAbs)) {
      die(`mapped source missing: ${entry.from}`);
    }
    const st = statSync(fromAbs);
    if (st.isDirectory()) {
      clearDest(entry.to.replace(/\/$/, ''), {
        merge: Boolean(entry.merge),
        preserve: entry.preserve || [],
        preserveNested: entry.preserveNested || [],
      });
      ensureDir(toAbs);
      const files = listFiles(fromAbs, map);
      for (const rel of files) {
        // Never overwrite marketplace-owned preserved basenames at dest root
        const top = rel.split('/')[0];
        if (entry.preserve?.includes(top) && !rel.includes('/')) continue;
        if (entry.preserve?.includes(rel)) continue;
        const src = join(fromAbs, rel);
        const dest = join(toAbs, rel);
        ensureDir(dirname(dest));
        const destRel = join(entry.to, rel).split(sep).join('/');
        if (isTextPath(rel)) {
          let text = applyRewrites(readFileSync(src, 'utf8'), map.rewrites);
          if (isSkillMarkdown(destRel)) text = quoteSkillFrontmatterText(text).text;
          writeFileSync(dest, text);
          if ((statSync(src).mode & 0o111) !== 0) chmodSync(dest, 0o755);
        } else {
          copyFileSync(src, dest);
        }
        written.push(destRel);
      }
    } else {
      ensureDir(dirname(toAbs));
      const destRel = entry.to.split(sep).join('/');
      if (isTextPath(entry.from)) {
        let text = applyRewrites(readFileSync(fromAbs, 'utf8'), map.rewrites);
        if (isSkillMarkdown(destRel)) text = quoteSkillFrontmatterText(text).text;
        writeFileSync(toAbs, text);
        if ((statSync(fromAbs).mode & 0o111) !== 0) chmodSync(toAbs, 0o755);
      } else {
        copyFileSync(fromAbs, toAbs);
      }
      written.push(destRel);
    }
  }
  return written;
}

function snapshotMapped(sourceRoot, map) {
  /** @type {Map<string, string>} destRel → content hash */
  const snap = new Map();
  for (const entry of map.layout) {
    const fromAbs = join(sourceRoot, entry.from);
    if (!existsSync(fromAbs)) die(`mapped source missing: ${entry.from}`);
    const st = statSync(fromAbs);
    if (st.isDirectory()) {
      for (const rel of listFiles(fromAbs, map)) {
        const src = join(fromAbs, rel);
        const destRel = join(entry.to, rel).split(sep).join('/');
        let buf = readFileSync(src);
        if (isTextPath(rel)) {
          let text = applyRewrites(buf.toString('utf8'), map.rewrites);
          if (isSkillMarkdown(destRel)) text = quoteSkillFrontmatterText(text).text;
          buf = Buffer.from(text, 'utf8');
        }
        snap.set(destRel, createHash('sha256').update(buf).digest('hex'));
      }
    } else {
      const destRel = entry.to.split(sep).join('/');
      let buf = readFileSync(fromAbs);
      if (isTextPath(entry.from)) {
        let text = applyRewrites(buf.toString('utf8'), map.rewrites);
        if (isSkillMarkdown(destRel)) text = quoteSkillFrontmatterText(text).text;
        buf = Buffer.from(text, 'utf8');
      }
      snap.set(destRel, createHash('sha256').update(buf).digest('hex'));
    }
  }
  return snap;
}

function checkIdempotent(sourceRoot, map) {
  const expected = snapshotMapped(sourceRoot, map);
  const missing = [];
  const mismatched = [];
  for (const [destRel, hash] of expected) {
    const abs = join(PLUGIN_ROOT, destRel);
    if (!existsSync(abs)) {
      missing.push(destRel);
      continue;
    }
    if (sha256File(abs) !== hash) mismatched.push(destRel);
  }
  if (missing.length || mismatched.length) {
    if (missing.length) {
      console.error(`sync-upstream --check: missing ${missing.length} file(s):`);
      for (const m of missing.slice(0, 20)) console.error(`  - ${m}`);
    }
    if (mismatched.length) {
      console.error(`sync-upstream --check: mismatched ${mismatched.length} file(s):`);
      for (const m of mismatched.slice(0, 20)) console.error(`  - ${m}`);
    }
    process.exit(2);
  }
  console.log(`sync-upstream --check: OK (${expected.size} mapped files match)`);
}

function writeUpstreamRecord(commit, map) {
  const record = {
    repo: map.repo || REPO_SLUG,
    commit,
    syncedAt: new Date().toISOString(),
    mapVersion: 1,
  };
  writeFileSync(UPSTREAM_JSON, `${JSON.stringify(record, null, 2)}\n`);
}

/**
 * Quote SKILL.md frontmatter scalars that contain ":" so skills-ref / strict
 * YAML parsers accept them. Marketplace validation uses skills-ref; upstream
 * validate-plugin uses a tolerant line parser.
 */
function quoteSkillFrontmatterText(raw) {
  if (!raw.startsWith('---\n')) return { text: raw, fixed: 0 };
  const end = raw.indexOf('\n---\n', 4);
  if (end === -1) return { text: raw, fixed: 0 };
  const fm = raw.slice(4, end);
  const body = raw.slice(end);
  let fixed = 0;
  const lines = fm.split('\n').map((line) => {
    const m = line.match(/^(name|description|license|compatibility):\s*(.*)$/);
    if (!m) return line;
    const [, key, val] = m;
    const trimmed = val.trim();
    if (!trimmed) return line;
    if (
      (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
      (trimmed.startsWith("'") && trimmed.endsWith("'"))
    ) {
      return line;
    }
    if (!trimmed.includes(':')) return line;
    const escaped = trimmed.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
    fixed += 1;
    return `${key}: "${escaped}"`;
  });
  return { text: `---\n${lines.join('\n')}${body}`, fixed };
}

function isSkillMarkdown(destRel) {
  return /^skills\/[^/]+\/SKILL\.md$/.test(destRel.split(sep).join('/'));
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const map = loadMap();
  const preferredRef = args.ref || map.defaultRef;
  if (args.dest) {
    PLUGIN_ROOT = resolve(args.dest);
    UPSTREAM_JSON = join(PLUGIN_ROOT, 'upstream.json');
    mkdirSync(PLUGIN_ROOT, { recursive: true });
  }

  let sourceRoot;
  let cleanup = false;
  try {
    if (args.dir) {
      sourceRoot = resolve(args.dir);
      if (!existsSync(join(sourceRoot, 'plugin.json'))) {
        die(`--dir does not look like a D20 checkout (missing plugin.json): ${sourceRoot}`);
      }
      assertCleanGitCheckout(sourceRoot);
    } else if (preferredRef) {
      const cloned = cloneRef(preferredRef);
      sourceRoot = cloned.dir;
      cleanup = cloned.cleanup;
    } else {
      die('provide --ref <sha> or --dir <checkout>');
    }

    const commit = resolveCommit(sourceRoot, preferredRef);
    console.log(`Source: ${map.repo || REPO_SLUG} @ ${commit}`);

    if (args.check) {
      checkIdempotent(sourceRoot, map);
      // Also verify upstream.json commit when present
      if (existsSync(UPSTREAM_JSON)) {
        const rec = JSON.parse(readFileSync(UPSTREAM_JSON, 'utf8'));
        if (rec.commit && rec.commit.toLowerCase() !== commit) {
          die(`upstream.json commit ${rec.commit} != source ${commit}`);
        }
      }
      return;
    }

    const written = copyMapped(sourceRoot, map);
    writeUpstreamRecord(commit, map);
    console.log(`Synced ${written.length} path(s); wrote upstream.json`);
  } finally {
    if (cleanup && sourceRoot) {
      rmSync(sourceRoot, { recursive: true, force: true });
    }
  }
}

main();
