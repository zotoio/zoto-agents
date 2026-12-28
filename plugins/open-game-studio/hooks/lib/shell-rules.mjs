/**
 * Rules for shell commands. Every rule judges one command at a time, so nothing in one command of a chain can
 * excuse or hide another. When a rule needs an approval (`--dry-run`, a loopback address, ALLOW_LIVE_PUBLISH=1),
 * it must be written on that command, or be an environment variable that is really set for it.
 */
import path from "node:path";
import { parseShell } from "./shell-parse.mjs";

const SHELLS = new Set(["sh", "bash", "zsh", "dash", "ash", "ksh", "fish"]);
const WRAPPERS = new Set(["sudo", "doas", "env", "nohup", "command", "exec", "builtin", "nice", "timeout", "stdbuf", "setsid", "xargs", "busybox", "ssh", "cross-env"]);
const KEYWORDS = new Set(["{", "!", "if", "then", "elif", "else", "while", "until", "do", "time"]);
const BLOCK_STARTS = new Set(["if", "while", "until", "for", "case"]);
const BLOCK_ENDS = new Set(["}", "done", "fi", "esac"]);
/** Programs that checkProgram has a rule for. Other words are skipped early to keep long commands fast. */
const CHECKED = [
  "git", "chmod", "vite", "vite.js", "uvicorn", "kimodo_demo", "kimodo_textencoder",
  "mcp-for-unity", "mcpforunityserver", "unity-mcp", "acestep",
  "npm", "pnpm", "yarn", "bun", "npx", "bunx", "pnpx", "butler", "gh",
];
const MAX_CHECK_MS = 2000;
const MAX_EXPANSION = 100_000;
const DOWNLOADERS = ["curl", "wget"];
const PS_DOWNLOADERS = ["irm", "iwr", "invoke-restmethod", "invoke-webrequest"];
const EVERY_ADDRESS = new Set(["0.0.0.0", "::", "[::]", "0", "true"]);
const LOOPBACK = /^(?:127\.0\.0\.1|localhost|::1|\[::1\])$/;
const ASSIGNMENT = /^([A-Za-z_]\w*)=([\s\S]*)$/;

const PIPE_TO_SHELL = "Refusing pipe-to-shell remote installer (`curl/wget | sh`). Download, inspect, or install via a pinned package manager instead.";

/** File name of a word without folder, version or Windows extension, in lower case. */
function programNames(word) {
  if (word.names) return word.names;
  const clean = (t) => path.posix.basename(t).toLowerCase().replace(/(?!^)@.*$/, "").replace(/\.(?:exe|cmd|bat|ps1)$/, "");
  word.names = [clean(word.text), clean(word.raw.replace(/["']/g, "").replaceAll("\\", "/"))];
  return word.names;
}
const is = (word, names) => word !== undefined && programNames(word).some((n) => names.includes(n));

/** Replaces variables whose value is known from the same command line. Such words are marked as not literal. */
function expandWords(words, vars) {
  return words.flatMap((word) => {
    if (/^\{[^{}]*,[^{}]*\}$/.test(word.raw)) return word.text.slice(1, -1).split(",").map((text) => ({ ...word, names: undefined, text, raw: text, literal: false }));
    const text = word.text.replace(/\$(?:\{(\w+)\}|(\w+))/g, (all, a, b) => vars.get(a ?? b) ?? all);
    if (text === word.text) return [{ ...word, literal: true }];
    if (text.length > MAX_EXPANSION) throw new Error("variable grows too large to check");
    return text.split(/\s+/).filter(Boolean).map((part) => ({ ...word, names: undefined, text: part, raw: part, literal: false }));
  });
}

/** Index of the first of `names` used as a subcommand. A word after an option may be that option's value. */
function subcommandAt(args, names) {
  for (let i = 0; i < args.length; i++) {
    const { text } = args[i];
    if (names.includes(text)) return i;
    const previous = i > 0 ? args[i - 1].text : "";
    if (!text.startsWith("-") && !(previous.startsWith("-") && !previous.includes("="))) return -1;
  }
  return -1;
}

function optionValue(args, name) {
  for (let i = 0; i < args.length; i++) {
    if (args[i].text.startsWith(`${name}=`)) return args[i].text.slice(name.length + 1);
    if (args[i].text === name) return args[i + 1]?.text ?? "";
  }
  return undefined;
}

function isDryRun(args) {
  const end = args.findIndex((a) => a.text === "--");
  const own = end === -1 ? args : args.slice(0, end);
  if (own.some((a) => a.text === "--no-dry-run" || /^--dry-run=(?!true$)/.test(a.text))) return false;
  return own.some((a, i) => a.literal && (a.text === "--dry-run" || a.text === "--dry-run=true") && own[i + 1]?.text !== "false");
}

const hasFlag = (args, letter, long) => args.some((a) => a.text === long || new RegExp(`^-[a-zA-Z]*${letter}[a-zA-Z]*$`).test(a.text));

function isDangerousTarget(text) {
  if (/^(?:~|\$HOME|\$\{HOME\})(?:\/|$)/.test(text)) return true;
  const normal = path.posix.normalize(text || ".");
  return /^\/+[*.]?$/.test(normal) || /^\.\.(?:\/|$)/.test(normal);
}

/** Environment and folder at one point of the command line. `maybe` holds exports from a chain that may not have run. */
class Scope {
  constructor(from) {
    this.env = new Map(from?.env);
    this.maybe = new Map(from?.maybe);
    this.vars = new Map(from?.vars ?? [["IFS", " "]]);
    this.cwd = from?.cwd ?? "";
    this.depth = 0;
  }
  startCommand(op) {
    if (op === "&&") return;
    for (const [name, { value, firm }] of this.maybe) if (op !== "&" && firm) this.env.set(name, value);
    this.maybe.clear();
  }
  set(name, value, op) {
    this.unset(name);
    // After `||` or inside if/while/for the export may be skipped while later commands still run.
    if (op !== "||" && this.depth === 0) this.maybe.set(name, { value, firm: op !== "&&" });
  }
  unset(name) {
    this.env.delete(name);
    this.maybe.delete(name);
  }
  get(name) {
    return this.maybe.get(name)?.value ?? this.env.get(name);
  }
}

/** Assignments that apply to word `end`, as in `NAME=value program` or `env NAME=value program`. */
function prefixAssignments(words, end) {
  const found = new Map();
  for (const [i, w] of words.slice(0, end).entries()) {
    const m = w.literal && ASSIGNMENT.exec(w.text);
    if (m) found.set(m[1], m[2]);
    else if (!KEYWORDS.has(w.text) && !w.text.startsWith("-") && !words[i - 1]?.text.startsWith("-") && !programNames(w).some((n) => WRAPPERS.has(n))) break;
  }
  return found;
}

function checkProgram(words, i, scope) {
  const word = words[i];
  if (!is(word, CHECKED) && !/\.(?:sh|py)$|acestep-api|openrouter_api_server/i.test(word.text)) return null;
  const args = words.slice(i + 1);
  const prefix = prefixAssignments(words, i);
  const variable = (name) => prefix.get(name) ?? scope.get(name);
  const publishAllowed = () => variable("ALLOW_LIVE_PUBLISH") === "1";
  const resolved = path.posix.join(scope.cwd, word.text);

  if (is(word, ["git"])) {
    const at = (name) => subcommandAt(args, [name]);
    const push = at("push");
    if (push !== -1 && args.slice(push + 1).some((a) => a.text === "--force" || /^-[a-zA-Z]*f/.test(a.text) || a.text.startsWith("+"))) {
      return "Refusing force-push command. Ask the user explicitly before rewriting shared git history.";
    }
    if (at("reset") !== -1 && args.some((a) => a.text === "--hard")) {
      return "Refusing `git reset --hard` to protect uncommitted work. Confirm explicitly with the user first.";
    }
    const clean = at("clean");
    if (clean !== -1 && hasFlag(args.slice(clean + 1), "f", "--force")) {
      return "Refusing `git clean -f` to protect untracked assets and work in progress.";
    }
  }

  if (is(word, ["chmod"]) && args.some((a) => /^0?777$/.test(a.text))) {
    return "Refusing `chmod 777` (world-writable permissions). Use least-privilege file modes.";
  }

  if (is(word, ["vite", "vite.js"])) {
    const host = optionValue(args, "--host");
    if (host !== undefined && (host === "" || host.startsWith("-") || EVERY_ADDRESS.has(host))) {
      return "Refusing network-exposed Vite dev server (`--host` / `0.0.0.0`), which widens RCE exposure (GHSA-p4f5-76q4-ffq7). Bind to `--host 127.0.0.1` instead.";
    }
  }

  const aceStep = /\b(?:acestep-api|openrouter_api_server)\b/.test(word.text) || (is(word, ["uvicorn"]) && args.some((a) => /^acestep\b/.test(a.text)));
  if (aceStep && EVERY_ADDRESS.has(optionValue(args, "--host")) && !variable("ACESTEP_API_KEY")) {
    return "Refusing ACE-Step API server bound to 0.0.0.0 without authentication. Bind to `--host 127.0.0.1` or require `ACESTEP_API_KEY`.";
  }

  if (/(?:^|\/)(?:infer-api|trainer-api)\.py$/i.test(word.text)) {
    return "Refusing ACE-Step v1 `infer-api.py`/`trainer-api.py`, which hardcode an unauthenticated `0.0.0.0:8000` bind. Use ACE-Step 1.5 bound to `127.0.0.1` with `ACESTEP_API_KEY` instead.";
  }

  if (is(word, ["acestep"]) || /(?:^|\/)acestep[/.]gui(?:\.py)?$/i.test(resolved)) {
    const serverName = optionValue(args, "--server_name") ?? optionValue(args, "--server-name") ?? variable("GRADIO_SERVER_NAME");
    const shareVal = optionValue(args, "--share");
    const shared = shareVal !== undefined && !/^(?:false|0|no|off)$/i.test(shareVal);
    if (shared || (EVERY_ADDRESS.has(serverName) && !variable("ACESTEP_API_KEY"))) {
      return "Refusing network-exposed or Gradio-shared ACE-Step UI. Keep `--server_name 127.0.0.1` and omit `--share`.";
    }
  }

  if (/(?:^|\/)kokoro\/demo\/app\.py$/i.test(resolved)) {
    return "Refusing `kokoro/demo/app.py`, which hardcodes an unauthenticated `0.0.0.0:40001` Gradio server. Use `python3 -m kokoro` or `KPipeline` locally instead.";
  }

  if (
    /(?:^|\/)(?:gradio_app|app_text|app_texturing|kohya_gui)\.py$/i.test(word.text) ||
    /(?:^|\/)trellis(?:\.2)?\/app\.py$/i.test(resolved)
  ) {
    const gradioHost = optionValue(args, "--server_name") ?? optionValue(args, "--server-name") ?? optionValue(args, "--listen") ?? variable("GRADIO_SERVER_NAME");
    const shareVal = optionValue(args, "--share");
    const shared = shareVal !== undefined && !/^(?:false|0|no|off)$/i.test(shareVal);
    if (EVERY_ADDRESS.has(gradioHost) || shared) {
      return "Refusing network-exposed or Gradio-shared local AI model UI (`0.0.0.0` / `--share`). Bind to `127.0.0.1` instead.";
    }
  }

  if (/(?:^|\/)(?:sdxl_train_network|flux_train_network|train_network)\.py$/i.test(word.text)) {
    const fmt = (optionValue(args, "--save_model_as") ?? "").toLowerCase();
    if (/^(?:ckpt|pt|pth|bin|pkl|pickle)$/.test(fmt)) {
      return `Refusing LoRA training with legacy pickle format (\`--save_model_as=${fmt}\`). Save LoRAs strictly as \`--save_model_as=safetensors\`.`;
    }
  }

  if (is(word, ["mcp-for-unity", "mcpforunityserver", "unity-mcp"])) {
    if (args.some((a) => a.text === "--no-safety-checks")) {
      return "Refusing Unity MCP with `--no-safety-checks`. Keep Unity MCP safety checks enabled and confirm with the user before executing code in Unity Editor.";
    }
    const httpHost = optionValue(args, "--http-host") ?? variable("UNITY_MCP_HTTP_HOST");
    const httpUrl = optionValue(args, "--http-url") ?? variable("UNITY_MCP_HTTP_URL") ?? "";
    const exposedUrl = /^https?:\/\/(?:0\.0\.0\.0|\[::\]|::)(?::|\/|$)/i.test(httpUrl);
    const remoteAuthed = /^(?:true|1|yes|on)$/i.test(variable("UNITY_MCP_HTTP_REMOTE_HOSTED") ?? "") && Boolean(variable("UNITY_MCP_API_KEY_VALIDATION_URL"));
    if ((EVERY_ADDRESS.has(httpHost) || exposedUrl) && !remoteAuthed) {
      return "Refusing Unity MCP HTTP server bound to 0.0.0.0/:: without remote auth. Use `--transport stdio` or `--http-host 127.0.0.1` instead.";
    }
  }

  const kimodo = is(word, ["kimodo_demo"]) ? "SERVER_NAME" : is(word, ["kimodo_textencoder"]) ? "GRADIO_SERVER_NAME" : null;
  if (kimodo && !LOOPBACK.test(variable(kimodo) ?? "")) {
    return `Refusing Kimodo server on its default 0.0.0.0 bind (no authentication). Prefix the command with \`${kimodo}=127.0.0.1\`.`;
  }

  // These names are not registered on npm, so a registry install could fetch a stranger's code.
  const manager = is(word, ["npm", "pnpm", "yarn", "bun"]);
  const install = manager ? subcommandAt(args, ["add", "install", "i", "dlx", "exec", "x"]) : is(word, ["npx", "bunx", "pnpx"]) ? 0 : -1;
  if (install !== -1) {
    const runsLocal = is(word, ["pnpm", "yarn"]) && args[install]?.text === "exec";
    const stranger = !runsLocal && args.map((a) => /^(?:.*npm:)?(weedsjs|pixelfx)(?:@(?!https?:).*)?$/.exec(a.text)).find(Boolean);
    if (stranger) {
      return `Refusing registry install of \`${stranger[1]}\`: that name is not registered by its authors. Install the reviewed commit tarball instead (see the package entry in game-director/references/library-catalog.json and its skill).`;
    }
  }

  // UniRig's launch scripts eval their arguments, so shell characters in a file name would run as commands.
  if (/(?:^|\/)launch\/inference\/(?:extract|generate_skeleton|generate_skin|merge)\.sh$/.test(resolved)) {
    if (args.some((a) => !/^[\w ./=,:-]*$/.test(a.text))) {
      return "Refusing UniRig launch script with special characters in its arguments: the script passes them through `eval`. Rename the files to letters, digits, dot, dash and underscore.";
    }
  }

  if (is(word, ["butler"]) && subcommandAt(args, ["push"]) !== -1 && !isDryRun(args) && !publishAllowed()) {
    return "Refusing live `butler push` without its own `--dry-run`. Run `butler validate` and `butler push --dry-run` (or `butler push-preview`), confirm with the user, then prefix that push with `ALLOW_LIVE_PUBLISH=1`.";
  }
  if (manager && subcommandAt(args, ["publish"]) !== -1 && !isDryRun(args) && !publishAllowed()) {
    return "Refusing live package publish without its own `--dry-run`. Confirm with the user and prefix that command with `ALLOW_LIVE_PUBLISH=1` if publishing is explicitly requested.";
  }
  if (is(word, ["gh"])) {
    const release = subcommandAt(args, ["release"]);
    if (release !== -1 && subcommandAt(args.slice(release + 1), ["create"]) !== -1 && !publishAllowed()) {
      return "Refusing `gh release create` without explicit approval. Confirm with the user and prefix that command with `ALLOW_LIVE_PUBLISH=1`.";
    }
  }
  return null;
}

class Inspection {
  /** Names of variables (`$X`) and files that hold something downloaded earlier on the same command line. */
  downloaded = new Set();
  psDownload = false;
  psRun = false;
  deadline = performance.now() + MAX_CHECK_MS;

  // The agent may run the command anyway when a hook times out, so stop well before that and refuse.
  checkTime() {
    if (performance.now() > this.deadline) throw new Error("shell command takes too long to check");
  }

  mentionsDownload = (text) => [...this.downloaded].some((d) => (d.startsWith("$") ? text.includes(d) || text.includes(`\${${d.slice(1)}}`) : path.posix.basename(text) === d));

  downloads = (command) =>
    command.words.some((w) => is(w, DOWNLOADERS) || this.mentionsDownload(w.text) || w.subs.some((s) => s.kind !== "out" && s.commands.some(this.downloads))) ||
    command.redirects.some((r) => r.op.startsWith("<") && (this.mentionsDownload(r.word.text) || r.word.subs.some((s) => s.commands.some(this.downloads)))) ||
    command.groups.some((g) => g.some(this.downloads));

  startsShell = (command) => {
    const program = this.programIndex(command.words);
    const word = command.words[program];
    const wrapped = word && programNames(word).some((n) => WRAPPERS.has(n)) ? command.words.slice(program + 1) : [];
    return (
      [word, ...wrapped].some((w) => is(w, [...SHELLS])) ||
      command.words.some((w) => w.subs.some((s) => s.kind === "out" && s.commands.some(this.startsShell))) ||
      command.redirects.some((r) => r.word.subs.some((s) => s.kind === "out" && s.commands.some(this.startsShell))) ||
      command.groups.some((g) => g.some(this.startsShell))
    );
  };

  programIndex(words) {
    const i = words.findIndex((w) => !ASSIGNMENT.test(w.text) && !KEYWORDS.has(w.text));
    return i === -1 ? words.length : i;
  }

  runsDownload(command, certain) {
    const { words, redirects } = command;
    const program = words[this.programIndex(words)];
    if (!program) return false;
    const args = words.slice(words.indexOf(program) + 1);
    const holdsDownload = (w) => this.mentionsDownload(w.text) || w.subs.some((s) => s.kind !== "out" && s.commands.some(this.downloads));

    if (certain && holdsDownload(program)) return true;
    if (is(program, ["eval", "source", "."])) return args.some(holdsDownload);
    if (!this.startsShell(command)) return false;
    const inline = args.some((a) => /^-[a-zA-Z]*c$/.test(a.text));
    return (
      args.some((a) => this.mentionsDownload(a.text) || a.subs.some((s) => (s.kind === "in" || inline) && s.commands.some(this.downloads))) ||
      redirects.some((r) => r.op.startsWith("<") && holdsDownload(r.word)) ||
      command.scripts.some((text) => parseShell(text).some((c) => c.words.some((w) => w.subs.some((s) => s.commands.some(this.downloads)))))
    );
  }

  rememberDownload(command, fromPipe) {
    const { words, redirects } = command;
    const add = (text) => {
      const name = path.posix.basename(text ?? "");
      if (name && name !== "-" && name !== "null") this.downloaded.add(name);
    };
    for (const w of words) {
      const m = ASSIGNMENT.exec(w.text);
      if (m && w.subs.some((s) => s.commands.some(this.downloads))) this.downloaded.add(`$${m[1]}`);
    }
    const tool = words.findIndex((w) => is(w, DOWNLOADERS));
    if (tool === -1 && !fromPipe) return;
    for (const r of redirects) if (r.op.includes(">")) add(r.word.text);
    if (tool === -1) {
      if (words.some((w) => is(w, ["tee"]))) words.forEach((w) => add(w.text));
      return;
    }
    const args = words.slice(tool + 1).map((w) => w.text);
    const wget = is(words[tool], ["wget"]);
    const valued = wget ? /^(?:-[a-zA-Z]*O|--output-document)$/ : /^(?:-[a-zA-Z]*o|--output)$/;
    let named = false;
    args.forEach((a, i) => {
      const joined = /^--output(?:-document)?=(.+)$/.exec(a)?.[1];
      if (valued.test(a) || joined) {
        named = true;
        add(joined ?? args[i + 1]);
      }
    });
    if (wget ? !named : args.some((a) => a === "--remote-name" || /^-[a-zA-Z]*O/.test(a))) {
      for (const a of args) if (/^https?:\/\//.test(a)) add(a.replace(/[?#].*$/, ""));
    }
  }

  /** First reason to refuse a list of commands, or null. `certain` is false for quoted text that may be plain data. */
  inspect(commands, scope, certain = true) {
    let pipeline = [];
    let fromPipe = false;
    for (const [index, command] of commands.entries()) {
      const inPipe = command.op === "|" || command.op === "|&";
      this.checkTime();
      if (!inPipe) {
        pipeline = [];
        fromPipe = false;
      }
      scope.startCommand(command.op);
      // Parts of a pipeline and background jobs run in their own shell and cannot change this one.
      const own = inPipe || ["|", "|&", "&"].includes(command.after) ? new Scope(scope) : scope;
      const words = expandWords(command.words, own.vars);
      const expanded = { ...command, words };

      if (words.some((w) => is(w, PS_DOWNLOADERS) || /downloadstring/i.test(w.text))) this.psDownload = true;
      if (words.some((w) => is(w, ["iex", "invoke-expression"]))) this.psRun = true;

      if ((fromPipe && this.startsShell(expanded)) || this.runsDownload(expanded, certain)) return PIPE_TO_SHELL;
      if (this.downloads(expanded) && expanded.words.concat(command.redirects.map((r) => r.word)).some((w) => w.subs.some((s) => s.kind === "out" && s.commands.some(this.startsShell)))) {
        return PIPE_TO_SHELL;
      }
      this.rememberDownload(expanded, fromPipe);

      const reason = this.checkWords(expanded, pipeline, own) ?? this.checkNested(command, words, own);
      if (reason) return reason;
      if (BLOCK_STARTS.has(words[0]?.text)) own.depth++;
      this.applyState(words, command.op, own);
      if (BLOCK_ENDS.has(words[0]?.text) && own.depth > 0) own.depth--;

      // `done | sh` pipes everything the block printed, so the whole block counts as the first stage.
      const stages = BLOCK_ENDS.has(words[0]?.text) && command.after.startsWith("|") ? [...commands.slice(0, index), expanded] : [expanded];
      pipeline.push(...stages);
      fromPipe ||= stages.some(this.downloads);
    }
    return null;
  }

  checkWords({ words }, pipeline, scope) {
    for (let i = 0; i < words.length; i++) {
      this.checkTime();
      const { text } = words[i];
      const secret = text === "--api-key" ? words[i + 1]?.raw : text.startsWith("--api-key=") ? text.slice(10) : undefined;
      if (secret && !/^\$(?!')/.test(secret)) {
        return "Refusing `--api-key` passed directly on the command line (leaks into process listings and shell history). Set the provider's environment variable instead.";
      }
      if (is(words[i], ["rm"])) {
        const args = words.slice(i + 1);
        if (hasFlag(args, "[rR]", "--recursive") && hasFlag(args, "f", "--force")) {
          const targets = args.map((a) => a.text).filter((t) => !t.startsWith("-"));
          // `echo / | xargs rm -rf` takes its targets from the earlier stages.
          const piped = words.slice(0, i).some((w) => is(w, ["xargs"])) ? pipeline.flatMap((c) => c.words.map((w) => w.text)) : [];
          const inDangerousFolder = scope.cwd !== "" && isDangerousTarget(scope.cwd) && targets.some((t) => !t.startsWith("/"));
          if (inDangerousFolder || [...targets, ...piped].some(isDangerousTarget)) {
            return "Refusing destructive recursive rm targeting root, home, or parent directory.";
          }
        }
      }
      const reason = checkProgram(words, i, scope);
      if (reason) return reason;
    }
    return null;
  }

  checkNested(command, words, scope) {
    for (const { subs } of [...command.words, ...command.redirects.map((r) => r.word)]) {
      for (const sub of subs) {
        const reason = this.inspect(sub.commands, new Scope(scope));
        if (reason) return reason;
      }
    }
    for (const group of command.groups) {
      const reason = this.inspect(group, new Scope(scope));
      if (reason) return reason;
    }
    // Quoted text may be a script for another shell (`bash -c "..."`, `ssh host "..."`), so it is checked as one.
    const quoted = [...command.words, ...command.redirects.map((r) => r.word)].filter((w) => w.raw !== w.text && /[\s;&|()`<>$]/.test(w.text)).map((w) => w.text);
    const inner = new Scope(scope);
    for (const [name, value] of prefixAssignments(words, this.programIndex(words) + 1)) inner.env.set(name, value);
    for (const script of [...command.scripts, ...quoted]) {
      const reason = this.inspect(parseShell(script), new Scope(inner), false);
      if (reason) return reason;
    }
    return null;
  }

  applyState(words, op, scope) {
    const program = this.programIndex(words);
    const word = words[program];
    const args = words.slice(program + 1);
    const assign = (text, exported) => {
      const m = ASSIGNMENT.exec(text);
      if (!m) return;
      // A value that comes from a substitution is unknown, so the variable stays as written.
      if (m[2].includes("$()")) scope.vars.delete(m[1]);
      else scope.vars.set(m[1], m[2]);
      if (exported) scope.set(m[1], m[2], op);
      else scope.unset(m[1]);
    };

    if (!word) for (const w of words) assign(w.text, false);
    else if (is(word, ["export"]) || (is(word, ["declare", "typeset"]) && hasFlag(args, "x", "--export"))) for (const a of args) assign(a.text, true);
    else if (is(word, ["set"]) && process.platform === "win32") assign(args[0]?.text ?? "", true);
    else if (is(word, ["unset"])) for (const a of args) scope.unset(a.text);
    else if (is(word, ["cd", "pushd", "chdir"])) {
      const target = args.find((a) => !a.text.startsWith("-"))?.text ?? "~";
      scope.cwd = /^[/~$]/.test(target) ? target : path.posix.join(scope.cwd, target);
    } else if (words[0].text === "for" && words[2]?.text === "in") scope.vars.set(words[1].text, words.slice(3).map((w) => w.text).join(" "));

    const powershell = /^\$env:(\w+)(?:=(.*))?$/i.exec(word?.text ?? "");
    if (powershell) assign(`${powershell[1]}=${powershell[2] ?? (args[0]?.text === "=" ? (args[1]?.text ?? "") : "")}`, true);
  }
}

export function checkShellCommand(command) {
  if (typeof command !== "string" || !command.trim()) return null;
  try {
    // A backtick before a line break continues the line in PowerShell but opens a substitution in sh: check both.
    const readings = /`\r?\n/.test(command) ? [command, command.replace(/`\r?\n/g, " ")] : [command];
    for (const reading of readings) {
      const inspection = new Inspection();
      const reason = inspection.inspect(parseShell(reading), new Scope());
      if (reason) return reason;
      if (inspection.psDownload && inspection.psRun) return "Refusing remote PowerShell download-and-execute (`irm | iex`).";
    }
    return null;
  } catch {
    // Too deeply nested or too slow to check: never let it through unchecked.
    return "Refusing a shell command that could not be checked. Split it into simpler commands.";
  }
}
