import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, relative, resolve } from "node:path";
import {
  extractAdjudicationText,
  splitCaptureAttempts,
} from "./capture-complete-lib.mjs";
import {
  appendEventRecord,
  loadQuestionCaptureRecords,
  loadResponseRecords,
  normalizeNestedTranscripts,
  rebuildCaptureJson,
  rebuildRenderedHookFiles,
} from "./response-jsonl-format-lib.mjs";

const PATH_KEYS = new Set([
  "agent_transcript_path",
  "cwd",
  "file_path",
  "path",
  "transcript_path",
  "workspace_root",
]);

const SENSITIVE_KEYS = new Set([
  "user_email",
]);

function normalizeSlashes(path) {
  return path.replace(/\\/g, "/");
}

function redactHomePrefix(path) {
  const home = normalizeSlashes(homedir());
  if (path === home) return "~";
  if (path.startsWith(`${home}/`)) return `~${path.slice(home.length)}`;
  return path.replace(/^\/(?:home|Users)\/[^/]+/, "~");
}

export function sanitizePath(path, workspaceRoots = []) {
  if (!path || typeof path !== "string") return path;

  const normalized = normalizeSlashes(resolve(path));
  const roots = workspaceRoots.length > 0
    ? workspaceRoots
    : [process.env.CURSOR_PROJECT_DIR ?? process.cwd()];

  for (const root of roots) {
    const rootNorm = normalizeSlashes(resolve(root));
    if (normalized === rootNorm || normalized.startsWith(`${rootNorm}/`)) {
      const rel = normalizeSlashes(relative(rootNorm, normalized));
      return rel || ".";
    }
  }

  return redactHomePrefix(normalized);
}

function looksLikePath(value) {
  return (
    typeof value === "string" &&
    (value.startsWith("/") || value.startsWith("~") || /^[A-Za-z]:[\\/]/.test(value))
  );
}

function redactPayloadValue(value, workspaceRoots, key = null) {
  if (Array.isArray(value)) {
    return value.map((entry) => redactPayloadValue(entry, workspaceRoots));
  }

  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([entryKey, entryValue]) => [
        entryKey,
        redactPayloadValue(entryValue, workspaceRoots, entryKey),
      ]),
    );
  }

  if (SENSITIVE_KEYS.has(key)) {
    return "[REDACTED]";
  }

  if (typeof value === "string" && (PATH_KEYS.has(key) || looksLikePath(value))) {
    return sanitizePath(value, workspaceRoots);
  }

  return value;
}

export function redactPayload(payload, workspaceRoots = []) {
  return redactPayloadValue(payload, workspaceRoots);
}

export const PROMPT_ID = /\b([A-Z][0-9]{2}-P[0-9]{2})\b/;
const SUBAGENT_TRANSCRIPT = /[/\\]subagents[/\\]([0-9a-f-]{36})\.jsonl$/i;

const STATE_DIR = "hooks/state";
const STATE_FILE = "prompt-ids.json";

function statePath(workspaceRoots) {
  const root = workspaceRoots?.[0] ?? process.env.CURSOR_PROJECT_DIR ?? process.cwd();
  return join(root, STATE_DIR, STATE_FILE);
}

function emptyState() {
  return {
    by_subagent_id: {},
    by_conversation_id: {},
    subagent_conversations: {},
    parent_conversation_ids: {},
    pending_prompt_ids: [],
    dispatch_by_prompt_hash: {},
    scratch_by_prompt_id: {},
    scratch_by_conversation_id: {},
    run_dir_by_prompt_id: {},
  };
}

export function loadState(workspaceRoots) {
  const path = statePath(workspaceRoots);
  if (!existsSync(path)) return emptyState();
  try {
    const parsed = JSON.parse(readFileSync(path, "utf8"));
    return {
      by_subagent_id: normalizeSubagentIdMap(parsed.by_subagent_id),
      by_conversation_id: parsed.by_conversation_id ?? {},
      subagent_conversations: parsed.subagent_conversations ?? {},
      parent_conversation_ids: parsed.parent_conversation_ids ?? {},
      pending_prompt_ids: normalizePendingPromptIds(parsed.pending_prompt_ids),
      dispatch_by_prompt_hash: parsed.dispatch_by_prompt_hash ?? {},
      scratch_by_prompt_id: parsed.scratch_by_prompt_id ?? {},
      scratch_by_conversation_id: parsed.scratch_by_conversation_id ?? {},
      run_dir_by_prompt_id: parsed.run_dir_by_prompt_id ?? {},
    };
  } catch {
    return emptyState();
  }
}

function saveState(workspaceRoots, state) {
  const path = statePath(workspaceRoots);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(state, null, 2)}\n`, "utf8");
}

export function readHookInput() {
  const raw = readFileSync(0, "utf8");
  if (!raw.trim()) return null;
  return JSON.parse(raw);
}

export function extractPromptId(...parts) {
  for (const part of parts) {
    if (!part) continue;
    const match = String(part).match(PROMPT_ID);
    if (match) return match[1];
  }
  return null;
}

export function normalizeDispatchPromptText(text) {
  if (text == null) return "";
  let normalized = String(text).replace(/\r\n/g, "\n").trim();
  normalized = normalized.replace(/<timestamp>[\s\S]*?<\/timestamp>\s*/gi, "");
  normalized = normalized.replace(/^<user_query>\s*/i, "").replace(/\s*<\/user_query>\s*$/i, "");
  normalized = normalized.replace(/^Respond to the following user message:\s*/i, "");
  return normalized.trim();
}

export function hashDispatchPromptForRun(runDirKey, promptText) {
  const normalized = normalizeDispatchPromptText(promptText);
  const key = runDirKey ?? "";
  return createHash("sha256").update(`${key}\0${normalized}`, "utf8").digest("hex");
}

export function activeRunRelPath(workspaceRoots) {
  const root = workspaceRootFrom(workspaceRoots);
  const activeRunFile = join(root, "prompt-suites", "output", ".active-run");
  if (existsSync(activeRunFile)) {
    const rel = readFileSync(activeRunFile, "utf8").trim();
    if (rel) return rel;
  }
  const abs = activeRunDir(workspaceRoots);
  if (abs) return normalizeSlashes(relative(root, abs));
  return "";
}

export function hashDispatchPrompt(workspaceRoots, promptText) {
  return hashDispatchPromptForRun(activeRunRelPath(workspaceRoots), promptText);
}

export function recordPromptRunDir(workspaceRoots, promptId, runDirRel = null) {
  if (!promptId) return;
  const rel = runDirRel ?? activeRunRelPath(workspaceRoots);
  if (!rel) return;
  const state = loadState(workspaceRoots);
  state.run_dir_by_prompt_id ??= {};
  state.run_dir_by_prompt_id[promptId] = rel;
  saveState(workspaceRoots, state);
}

export function registerPromptDispatch(workspaceRoots, promptId, promptText) {
  if (!promptId || promptText == null) return null;
  const state = loadState(workspaceRoots);
  const runRel = activeRunRelPath(workspaceRoots);
  const hash = hashDispatchPromptForRun(runRel, promptText);
  state.dispatch_by_prompt_hash ??= {};
  state.dispatch_by_prompt_hash[hash] = promptId;
  state.run_dir_by_prompt_id ??= {};
  state.run_dir_by_prompt_id[promptId] = runRel;
  ensurePromptScratchWorkspace(workspaceRoots, promptId, state);
  saveState(workspaceRoots, state);
  return hash;
}



function workspaceRootFrom(workspaceRoots) {
  return workspaceRoots?.[0] ?? process.env.CURSOR_PROJECT_DIR ?? process.cwd();
}

function linkScratchToConversation(workspaceRoots, state, conversationId, promptId = null) {
  if (!conversationId) return;
  const id = promptId ?? state.subagent_conversations?.[conversationId] ?? null;
  const scratchRel = id ? ensurePromptScratchWorkspace(workspaceRoots, id, state) : null;
  if (!scratchRel) return;
  state.scratch_by_conversation_id ??= {};
  state.scratch_by_conversation_id[conversationId] = scratchRel;
}

const PROMPT_SCRATCH_IN_PATH = /(?:^|\/)([A-Z][0-9]{2}-P[0-9]{2})\/scratch(?:\/|$)/;
const LEGACY_SHARED_SCRATCH = /\/output\/out-[^/]+\/scratch\/(.+)$/;

/** Relative path to `<run>/<promptId>/scratch/` (locked to one eval id). */
export function promptScratchRelDir(workspaceRoots, promptId, state = null) {
  if (!promptId) return null;
  const runAbs = runDirAbsForPrompt(workspaceRoots, promptId, state);
  if (!runAbs) return null;
  const root = workspaceRootFrom(workspaceRoots);
  return normalizeSlashes(relative(root, join(runAbs, promptId, "scratch")));
}

/** Create (or return) the locked scratch dir for one prompt id. */
export function ensurePromptScratchWorkspace(workspaceRoots, promptId, state = null) {
  if (!promptId) return null;
  const rel = promptScratchRelDir(workspaceRoots, promptId, state);
  if (!rel) return null;
  const root = workspaceRootFrom(workspaceRoots);
  mkdirSync(join(root, rel), { recursive: true });
  const loaded = state ?? loadState(workspaceRoots);
  loaded.scratch_by_prompt_id ??= {};
  loaded.scratch_by_prompt_id[promptId] = rel;
  if (state == null) saveState(workspaceRoots, loaded);
  return rel;
}

/**
 * Legacy shared `<run>/scratch/` — no longer created.
 * Prefer {@link ensurePromptScratchWorkspace}.
 */
export function runScratchRelDir(workspaceRoots) {
  const runDir = activeRunDir(workspaceRoots);
  if (!runDir) return null;
  const root = workspaceRootFrom(workspaceRoots);
  return normalizeSlashes(relative(root, join(runDir, "scratch")));
}

/** @deprecated Shared run scratch is locked per prompt id. */
export function ensureRunScratchWorkspace(_workspaceRoots) {
  return null;
}

/** Create the locked per-id scratch when promptId is known. */
export function ensureScratchWorkspace(workspaceRoots, promptId = null, state = null) {
  return ensurePromptScratchWorkspace(workspaceRoots, promptId, state);
}

/** Other eval id whose locked scratch `originalPath` points at, or null. */
export function foreignScratchPromptId(originalPath, ownPromptId) {
  if (!originalPath || typeof originalPath !== "string") return null;
  const match = normalizeSlashes(originalPath).match(PROMPT_SCRATCH_IN_PATH);
  if (!match) return null;
  if (ownPromptId && match[1] === ownPromptId) return null;
  return match[1];
}

export function resolveEvalPromptId(workspaceRoots, input, state) {
  const conversationId = input.conversation_id ?? input.session_id ?? null;
  if (conversationId && state.subagent_conversations?.[conversationId]) {
    return state.subagent_conversations[conversationId];
  }
  const capture = resolveSubagentCapture(input);
  if (capture?.promptId) return capture.promptId;
  if (conversationId) {
    return resolvePromptIdFromSubagentTranscript(workspaceRoots, conversationId, input, state);
  }
  return null;
}

function hasActiveRunFile(workspaceRoots) {
  const root = workspaceRootFrom(workspaceRoots);
  const activeRunFile = join(root, "prompt-suites", "output", ".active-run");
  if (!existsSync(activeRunFile)) return false;
  return Boolean(resolveRunDirPath(root, readFileSync(activeRunFile, "utf8")));
}

/** True when this hook invocation belongs to a prompt-suite eval subagent (not the parent executor). */
export function isEvalSubagentSession(state, input, workspaceRoots) {
  const conversationId = input?.conversation_id ?? input?.session_id ?? null;
  if (conversationId && isParentConversation(state, conversationId)) {
    return false;
  }
  if (!hasActiveRunFile(workspaceRoots)) {
    return false;
  }

  if (conversationId && state.subagent_conversations?.[conversationId]) return true;
  if (conversationId && state.by_conversation_id?.[conversationId]) return true;

  const subagentId = input?.subagent_id ? normalizeSubagentId(input.subagent_id) : null;
  if (subagentId && state.by_subagent_id?.[subagentId]) return true;
  if (subagentId && state.pending_prompt_ids?.some((entry) => entry.subagentId === subagentId)) {
    return true;
  }

  if (conversationId) {
    const normalizedConversationId = normalizeSubagentId(conversationId);
    if (
      state.pending_prompt_ids?.some(
        (entry) =>
          entry.conversationId === conversationId || entry.subagentId === normalizedConversationId,
      )
    ) {
      return true;
    }
  }

  if (subagentId) return true;

  const transcriptPath = input?.transcript_path ?? "";
  if (typeof transcriptPath === "string" && transcriptPath.includes("/subagents/")) {
    return true;
  }

  return Boolean(resolveEvalPromptId(workspaceRoots, input, state));
}

export function shouldEnforceScratchWorkspace(state, input, workspaceRoots) {
  return isEvalSubagentSession(state, input, workspaceRoots);
}

export function isPathUnderScratch(workspaceRoot, scratchRel, originalPath) {
  if (!scratchRel || !originalPath || typeof originalPath !== "string") return false;

  const rootAbs = normalizeSlashes(resolve(workspaceRoot));
  const scratchAbs = normalizeSlashes(resolve(join(workspaceRoot, scratchRel)));
  const targetAbs = normalizeSlashes(
    resolve(originalPath.startsWith("/") ? originalPath : join(workspaceRoot, originalPath)),
  );

  return targetAbs === scratchAbs || targetAbs.startsWith(`${scratchAbs}/`);
}

/** Resolve the locked `<run>/<id>/scratch/` for an eval subagent hook invocation. */
export function resolveScratchRelDir(workspaceRoots, input, state = null) {
  const loaded = state ?? loadState(workspaceRoots);
  const conversationId = input.conversation_id ?? input.session_id ?? null;

  if (conversationId && loaded.scratch_by_conversation_id?.[conversationId]) {
    return loaded.scratch_by_conversation_id[conversationId];
  }

  if (!shouldEnforceScratchWorkspace(loaded, input, workspaceRoots)) {
    return null;
  }

  const promptId = resolveEvalPromptId(workspaceRoots, input, loaded);
  if (!promptId) return null;

  const scratchRel = ensurePromptScratchWorkspace(workspaceRoots, promptId, loaded);
  if (scratchRel && conversationId) {
    linkScratchToConversation(workspaceRoots, loaded, conversationId, promptId);
  }
  if (scratchRel) saveState(workspaceRoots, loaded);
  return scratchRel;
}

function legacySharedScratchRest(normalizedAbs) {
  const match = normalizedAbs.match(LEGACY_SHARED_SCRATCH);
  if (!match) return null;
  if (PROMPT_SCRATCH_IN_PATH.test(normalizedAbs)) return null;
  return match[1];
}

export function rewritePathUnderScratch(workspaceRoot, scratchRel, originalPath) {
  if (!scratchRel || !originalPath) return null;

  if (isPathUnderScratch(workspaceRoot, scratchRel, originalPath)) {
    return null;
  }

  const rootAbs = normalizeSlashes(resolve(workspaceRoot));
  const scratchAbs = normalizeSlashes(resolve(join(workspaceRoot, scratchRel)));
  const targetAbs = normalizeSlashes(
    resolve(originalPath.startsWith("/") ? originalPath : join(workspaceRoot, originalPath)),
  );

  const legacyRest = legacySharedScratchRest(targetAbs);
  let relFromRoot;
  if (legacyRest) {
    relFromRoot = legacyRest;
  } else {
    relFromRoot = normalizeSlashes(relative(rootAbs, targetAbs));
    if (!relFromRoot || relFromRoot.startsWith("..")) {
      relFromRoot = basename(targetAbs);
    }
  }

  const redirectedAbs = join(scratchAbs, relFromRoot);
  if (originalPath.startsWith("/")) {
    return redirectedAbs;
  }

  const redirectedRel = normalizeSlashes(relative(rootAbs, redirectedAbs));
  return redirectedRel || normalizeSlashes(join(scratchRel, relFromRoot));
}

const ROOT_ARTIFACT_PATTERN =
  /\b(mkdir|touch|install|cp|mv|tee)\b|\bpytest\b|\bnpm test\b|\bpnpm test\b|\bpython -m pytest\b/;

const WORKSPACE_READ_TOOLS = new Set([
  "Read",
  "Grep",
  "Glob",
  "SemanticSearch",
  "LS",
  "ReadLints",
  "Delete",
  "EditNotebook",
]);

const NESTED_AGENT_TOOLS = new Set(["Task", "task", "Agent"]);

export function isWorkspaceReadTool(toolName) {
  return WORKSPACE_READ_TOOLS.has(String(toolName ?? ""));
}

export function isNestedAgentTool(toolName) {
  return NESTED_AGENT_TOOLS.has(String(toolName ?? ""));
}

export function toolInputWorkspacePath(toolName, toolInput = {}) {
  if (!toolInput || typeof toolInput !== "object") return null;
  const name = String(toolName ?? "");
  if (name === "Glob") {
    const value = toolInput.target_directory ?? toolInput.path ?? toolInput.targetDirectory ?? null;
    return typeof value === "string" && value ? value : null;
  }
  const value =
    toolInput.path ??
    toolInput.file_path ??
    toolInput.target_directory ??
    toolInput.targetDirectory ??
    null;
  return typeof value === "string" && value ? value : null;
}

/** True when a read/search tool would see the parent repo instead of locked scratch. */
export function workspaceReadEscapesScratch(workspaceRoot, scratchRel, toolName, toolInput = {}) {
  if (String(toolName ?? "") === "SemanticSearch") return true;
  const path = toolInputWorkspacePath(toolName, toolInput);
  if (!path) return true;
  return !isPathUnderScratch(workspaceRoot, scratchRel, path);
}

const REPO_EXPLORE_PATTERN =
  /\b(rg|grep|find|cat|less|head|tail|ls|tree|sed|awk)\b/;

export function shellCommandExploresRepoRoot(workspaceRoot, scratchRel, command) {
  if (!scratchRel || !command) return false;
  const normalized = command.replace(/\s+/g, " ").trim();
  if (!REPO_EXPLORE_PATTERN.test(normalized)) return false;
  const scratchToken = scratchRel.replace(/^\.\//, "");
  if (normalized.includes(scratchToken) || /\bscratch\//.test(normalized)) return false;
  if (/^\s*(python3?\s+-c|node\s+-e)\b/.test(normalized)) return false;
  return true;
}

export function shellCommandTargetsForeignScratch(command, ownPromptId) {
  if (!command || !ownPromptId) return false;
  const match = String(command).match(PROMPT_SCRATCH_IN_PATH);
  if (!match) return false;
  return match[1] !== ownPromptId;
}

export function shellCommandTargetsRepoRoot(workspaceRoot, scratchRel, command) {
  if (!scratchRel || !command) return false;

  const normalized = command.replace(/\s+/g, " ").trim();
  if (!ROOT_ARTIFACT_PATTERN.test(normalized)) return false;

  const scratchToken = scratchRel.replace(/^\.\//, "");
  if (normalized.includes(scratchToken)) return false;

  if (/^\s*(cat|echo|ls|find|grep|rg|python3?\s+-c|node\s+-e)\b/.test(normalized)) {
    return false;
  }

  const rootAbs = normalizeSlashes(resolve(workspaceRoot));
  const scratchAbs = normalizeSlashes(resolve(join(workspaceRoot, scratchRel)));

  if (normalized.includes(rootAbs) && !normalized.includes(scratchAbs)) {
    return true;
  }

  if (/\b(mkdir|touch)\s+[^\s|;&]+/.test(normalized) && !/\bscratch\//.test(normalized)) {
    return true;
  }

  if (/\bpytest\b/.test(normalized) && !/\b(cd\s+[^\s;]*scratch|scratch\/)/.test(normalized)) {
    return true;
  }

  if (/>>?\s*[^\s|;&]+/.test(normalized) && !/\bscratch\//.test(normalized)) {
    return true;
  }

  if (/\bpython3?\s+-m\s+pytest\b/.test(normalized) && !/\bscratch\//.test(normalized)) {
    return true;
  }

  return false;
}

function dispatchRunDirCandidates(workspaceRoots, state = null) {
  const loaded = state ?? loadState(workspaceRoots);
  const runRels = new Set(Object.values(loaded.run_dir_by_prompt_id ?? {}));
  const activeRel = activeRunRelPath(workspaceRoots);
  if (activeRel) runRels.add(activeRel);
  return [...runRels];
}

export function lookupPromptIdByPromptText(workspaceRoots, promptText) {
  const normalized = normalizeDispatchPromptText(promptText);
  if (!normalized) return null;
  const state = loadState(workspaceRoots);
  for (const runRel of dispatchRunDirCandidates(workspaceRoots, state)) {
    const hash = hashDispatchPromptForRun(runRel, normalized);
    const promptId = state.dispatch_by_prompt_hash?.[hash];
    if (promptId) return promptId;
  }
  return null;
}



/** Match normalized prompt text against prompt.txt files in a specific run directory. */
export function findPromptIdByPromptTextInRun(runDir, promptText) {
  if (!runDir || promptText == null) return null;
  const target = normalizeDispatchPromptText(promptText);
  if (!target) return null;

  const absoluteRunDir = resolve(runDir);
  if (!existsSync(absoluteRunDir)) return null;

  for (const entry of readdirSync(absoluteRunDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    if (!/^[A-Z][0-9]{2}-P[0-9]{2}$/.test(entry.name)) continue;
    const promptPath = join(absoluteRunDir, entry.name, "prompt.txt");
    if (!existsSync(promptPath)) continue;
    const candidate = normalizeDispatchPromptText(readFileSync(promptPath, "utf8"));
    if (candidate === target) return entry.name;
  }

  return null;
}

/** Resolve prompt id from path/id tokens in metadata, else dispatch hash registry. */
export function resolvePromptId(workspaceRoots, ...parts) {
  const fromPattern = extractPromptId(...parts);
  if (fromPattern) return fromPattern;

  for (const part of parts) {
    if (!part || typeof part !== "string") continue;
    const fromHash = lookupPromptIdByPromptText(workspaceRoots, part);
    if (fromHash) return fromHash;
  }

  return null;
}

export function extractSubagentIdFromTranscript(transcriptPath) {
  if (!transcriptPath || typeof transcriptPath !== "string") return null;
  const match = transcriptPath.match(SUBAGENT_TRANSCRIPT);
  return match?.[1] ?? null;
}

function projectSlugFromWorkspaceRoot(root) {
  return normalizeSlashes(resolve(root)).replace(/^\//, "").replace(/\//g, "-");
}

function extractUserMessageFromTranscriptLine(line) {
  if (!line?.trim()) return null;
  let parsed;
  try {
    parsed = JSON.parse(line);
  } catch {
    return null;
  }

  const message = parsed.message ?? parsed;
  const content = message?.content ?? parsed.content ?? null;
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    for (const part of content) {
      if (typeof part?.text === "string" && part.text.trim()) return part.text;
    }
  }
  if (typeof parsed.text === "string") return parsed.text;
  return null;
}

function readFirstUserMessageFromSubagentTranscript(transcriptPath) {
  if (!transcriptPath || !existsSync(transcriptPath)) return null;
  const lines = readFileSync(transcriptPath, "utf8").split("\n");
  for (const line of lines) {
    const text = extractUserMessageFromTranscriptLine(line);
    if (text?.trim()) return text;
  }
  return null;
}

function subagentTranscriptPathCandidates(workspaceRoots, conversationId, input, state) {
  if (!conversationId) return [];

  const candidates = [];
  const seen = new Set();
  const add = (path) => {
    const resolved = resolve(path);
    if (!seen.has(resolved)) {
      seen.add(resolved);
      candidates.push(resolved);
    }
  };

  const transcriptPath =
    input?.transcript_path ??
    input?.payload?.transcript_path ??
    resolveTranscriptPath(input) ??
    null;
  if (transcriptPath) {
    add(join(dirname(transcriptPath), "subagents", `${conversationId}.jsonl`));
  }

  const roots =
    workspaceRoots.length > 0
      ? workspaceRoots
      : [process.env.CURSOR_PROJECT_DIR ?? process.cwd()];
  const parentIds = new Set(Object.keys(state.parent_conversation_ids ?? {}));
  if (input?.parent_conversation_id) parentIds.add(input.parent_conversation_id);

  for (const root of roots) {
    for (const parentId of parentIds) {
      add(join(root, "agent-transcripts", parentId, "subagents", `${conversationId}.jsonl`));
    }
    const slug = projectSlugFromWorkspaceRoot(root);
    for (const parentId of parentIds) {
      add(
        join(
          homedir(),
          ".cursor",
          "projects",
          slug,
          "agent-transcripts",
          parentId,
          "subagents",
          `${conversationId}.jsonl`,
        ),
      );
    }
  }

  return candidates;
}

/** Parallel-safe fallback: hash the user message from the subagent transcript file. */
export function resolvePromptIdFromSubagentTranscript(workspaceRoots, conversationId, input, state = null) {
  if (!conversationId) return null;
  const loaded = state ?? loadState(workspaceRoots);
  const candidates = subagentTranscriptPathCandidates(workspaceRoots, conversationId, input, loaded);

  for (const transcriptPath of candidates) {
    const userMessage = readFirstUserMessageFromSubagentTranscript(transcriptPath);
    if (!userMessage) continue;
    const promptId = lookupPromptIdByPromptText(workspaceRoots, userMessage);
    if (promptId) return promptId;

    const root = workspaceRootFrom(workspaceRoots);
    for (const runRel of dispatchRunDirCandidates(workspaceRoots, loaded)) {
      const runAbs = resolveRunDirPath(root, runRel);
      if (!runAbs) continue;
      const fromRun = findPromptIdByPromptTextInRun(runAbs, userMessage);
      if (fromRun) return fromRun;
    }
  }

  return null;
}

/** Clear hook routing state when a new suite run starts. */
export function resetRunState(workspaceRoots) {
  saveState(workspaceRoots, emptyState());
}


/** Strip Cursor's tool-call prefix so state keys match agent/subagent uuids. */
export function normalizeSubagentId(subagentId) {
  if (!subagentId || typeof subagentId !== "string") return subagentId;
  return subagentId.startsWith("tool_") ? subagentId.slice("tool_".length) : subagentId;
}

function normalizeSubagentIdMap(map) {
  const normalized = {};
  for (const [key, value] of Object.entries(map ?? {})) {
    normalized[normalizeSubagentId(key)] = value;
  }
  return normalized;
}

function normalizePendingPromptIds(entries) {
  if (!Array.isArray(entries)) return [];
  return entries.map((entry) => ({
    ...entry,
    subagentId: entry?.subagentId ? normalizeSubagentId(entry.subagentId) : entry?.subagentId ?? null,
  }));
}

function markSubagentConversation(state, conversationId, promptId, subagentId = null, workspaceRoots = []) {
  if (!conversationId || !promptId) return;
  state.subagent_conversations[conversationId] = promptId;
  state.by_conversation_id[conversationId] = promptId;
  if (subagentId) state.by_subagent_id[normalizeSubagentId(subagentId)] = promptId;
  if (workspaceRoots.length > 0) {
    linkScratchToConversation(workspaceRoots, state, conversationId, promptId);
  }
}

function markParentConversation(state, parentConversationId) {
  if (!parentConversationId) return;
  state.parent_conversation_ids[parentConversationId] = true;
}

export function isParentConversation(state, conversationId) {
  return Boolean(conversationId && state.parent_conversation_ids?.[conversationId]);
}

export function lookupPromptIdBySubagentId(state, ...subagentIds) {
  for (const id of subagentIds) {
    if (!id) continue;
    const promptId = state.by_subagent_id[normalizeSubagentId(id)];
    if (promptId) return promptId;
  }
  return null;
}

function findPendingForConversation(state, conversationId) {
  return state.pending_prompt_ids.find((entry) => entry.conversationId === conversationId) ?? null;
}

function assignPendingConversation(state, conversationId) {
  const existing = findPendingForConversation(state, conversationId);
  if (existing?.promptId) return existing.promptId;

  const entry = state.pending_prompt_ids.find((candidate) => !candidate.conversationId);
  if (!entry?.promptId) return null;

  entry.conversationId = conversationId;
  return entry.promptId;
}

export function resolveTranscriptPath(input) {
  return input?.transcript_path ?? process.env.CURSOR_TRANSCRIPT_PATH ?? null;
}

function subagentIdCandidates(input, transcriptPath) {
  const transcriptSubagentId = extractSubagentIdFromTranscript(transcriptPath);
  const conversationId = input.conversation_id ?? input.session_id ?? null;
  const payloadSubagentId = input.subagent_id ? normalizeSubagentId(input.subagent_id) : null;
  const conversationAsSubagentId = conversationId ? normalizeSubagentId(conversationId) : null;

  return {
    transcriptSubagentId,
    conversationId,
    payloadSubagentId,
    conversationAsSubagentId,
    ids: [transcriptSubagentId, payloadSubagentId, conversationAsSubagentId].filter(Boolean),
  };
}

/** Resolve prompt id for subagentStop using state registered at subagentStart. */
export function resolveSubagentStopPromptId(workspaceRoots, input) {
  const state = loadState(workspaceRoots);
  const transcriptPath = resolveTranscriptPath(input);
  const { conversationId, ids } = subagentIdCandidates(input, transcriptPath);

  if (conversationId && !isParentConversation(state, conversationId)) {
    const fromConversation =
      state.subagent_conversations[conversationId] ?? state.by_conversation_id[conversationId];
    if (fromConversation) return fromConversation;
  }

  const fromSubagent = lookupPromptIdBySubagentId(state, ...ids);
  if (fromSubagent) return fromSubagent;

  if (conversationId) {
    const fromTranscript = resolvePromptIdFromSubagentTranscript(
      workspaceRoots,
      conversationId,
      input,
      state,
    );
    if (fromTranscript) return fromTranscript;
  }

  return resolvePromptId(workspaceRoots, input?.task, input?.description, input?.summary);
}

export function registerSubagentStart(workspaceRoots, { subagentId, promptId, parentConversationId = null }) {
  if (!promptId) return;
  const state = loadState(workspaceRoots);
  const normalizedSubagentId = subagentId ? normalizeSubagentId(subagentId) : null;
  if (normalizedSubagentId) state.by_subagent_id[normalizedSubagentId] = promptId;
  recordPromptRunDir(workspaceRoots, promptId);
  ensurePromptScratchWorkspace(workspaceRoots, promptId, state);
  markParentConversation(state, parentConversationId);
  state.pending_prompt_ids.push({
    promptId,
    subagentId: normalizedSubagentId,
    parentConversationId: parentConversationId ?? null,
    conversationId: null,
    registered_at: new Date().toISOString(),
  });
  saveState(workspaceRoots, state);
}

/** Definitive mapping once subagentStop provides the runtime agent uuid. */
export function registerSubagentStop(workspaceRoots, { subagentId, conversationId, promptId }) {
  if (!promptId) return;
  const state = loadState(workspaceRoots);
  if (subagentId) state.by_subagent_id[normalizeSubagentId(subagentId)] = promptId;
  if (conversationId) markSubagentConversation(state, conversationId, promptId, subagentId, workspaceRoots);
  saveState(workspaceRoots, state);
}

export function resolveSubagentCapture(input) {
  const workspaceRoots = Array.isArray(input.workspace_roots) ? input.workspace_roots : [];
  const transcriptPath = resolveTranscriptPath(input);
  const { transcriptSubagentId, conversationId, ids } = subagentIdCandidates(input, transcriptPath);
  if (!conversationId) return null;

  const state = loadState(workspaceRoots);
  if (isParentConversation(state, conversationId)) return null;

  let promptId =
    state.subagent_conversations[conversationId] ??
    state.by_conversation_id[conversationId] ??
    lookupPromptIdBySubagentId(state, ...ids);

  // Parallel-safe: read the subagent transcript and hash-match the user message.
  // Never use FIFO pending assignment — it mis-associates under concurrency.
  if (!promptId) {
    promptId = resolvePromptIdFromSubagentTranscript(workspaceRoots, conversationId, input, state);
  }

  if (!promptId) return null;

  const linkedSubagentId = transcriptSubagentId ?? conversationId ?? ids[0] ?? null;
  markSubagentConversation(state, conversationId, promptId, linkedSubagentId, workspaceRoots);

  // Drop satisfied pending entries for this prompt id.
  state.pending_prompt_ids = state.pending_prompt_ids.filter((entry) => entry.promptId !== promptId);
  saveState(workspaceRoots, state);

  return { promptId, conversationId, subagentId: linkedSubagentId };
}

function conversationIdsForPromptId(state, promptId) {
  if (!promptId) return [];
  const ids = new Set();
  for (const [convId, pid] of Object.entries(state.subagent_conversations ?? {})) {
    if (pid === promptId) ids.add(convId);
  }
  for (const [convId, pid] of Object.entries(state.by_conversation_id ?? {})) {
    if (pid === promptId) ids.add(convId);
  }
  return [...ids];
}

function firstExistingPath(candidates) {
  for (const candidate of candidates) {
    if (candidate && existsSync(candidate)) return candidate;
  }
  return null;
}

/**
 * Resolve the subagent transcript file for subagentStop when Cursor omits
 * agent_transcript_path (common for nested background Task subagents).
 */
export function resolveSubagentTranscriptPath(input, workspaceRoots = []) {
  const roots = Array.isArray(workspaceRoots) ? workspaceRoots : [];
  const agentPath = input?.agent_transcript_path;
  if (typeof agentPath === "string" && agentPath.trim()) {
    return agentPath;
  }

  const state = loadState(roots);
  const conversationId = input?.conversation_id ?? input?.session_id ?? null;
  const transcriptPath = resolveTranscriptPath(input);

  if (transcriptPath && conversationId) {
    const sibling = join(dirname(transcriptPath), "subagents", `${conversationId}.jsonl`);
    if (existsSync(sibling)) return sibling;
  }

  if (conversationId && !isParentConversation(state, conversationId)) {
    const direct = firstExistingPath(
      subagentTranscriptPathCandidates(roots, conversationId, input, state),
    );
    if (direct) return direct;
  }

  const promptId =
    resolvePromptId(roots, input?.task, input?.description, input?.summary) ??
    lookupPromptIdBySubagentId(state, input?.subagent_id, conversationId);

  if (promptId) {
    for (const evalConversationId of conversationIdsForPromptId(state, promptId)) {
      const resolved = firstExistingPath(
        subagentTranscriptPathCandidates(roots, evalConversationId, input, state),
      );
      if (resolved) return resolved;
    }
  }

  return null;
}

const RUN_DIR_NAME = /^out-[^/\\]+$/;

function resolveRunDirPath(root, candidate) {
  if (!candidate) return null;
  const trimmed = candidate.trim();
  if (!trimmed) return null;

  const absolute = trimmed.startsWith("/") ? trimmed : join(root, trimmed);
  if (existsSync(absolute)) return absolute;

  const underOutput = join(root, "prompt-suites", "output", trimmed);
  if (existsSync(underOutput)) return underOutput;

  return null;
}

function latestRunDir(outputRoot) {
  if (!existsSync(outputRoot)) return null;

  const runs = readdirSync(outputRoot, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && RUN_DIR_NAME.test(entry.name))
    .map((entry) => {
      const path = join(outputRoot, entry.name);
      return { path, mtime: statSync(path).mtimeMs };
    })
    .sort((a, b) => b.mtime - a.mtime);

  return runs[0]?.path ?? null;
}

export function activeRunDir(workspaceRoots) {
  const roots =
    workspaceRoots.length > 0
      ? workspaceRoots
      : [process.env.CURSOR_PROJECT_DIR ?? process.cwd()];

  for (const root of roots) {
    const activeRunFile = join(root, "prompt-suites", "output", ".active-run");
    if (existsSync(activeRunFile)) {
      const fromFile = resolveRunDirPath(root, readFileSync(activeRunFile, "utf8"));
      if (fromFile) return fromFile;
    }

    const latest = latestRunDir(join(root, "prompt-suites", "output"));
    if (latest) return latest;
  }

  const fallback = process.env.CURSOR_PROJECT_DIR ?? process.cwd();
  return join(fallback, "prompt-suites", "output");
}

export function runDirAbsForPrompt(workspaceRoots, promptId, state = null) {
  const loaded = state ?? loadState(workspaceRoots);
  const root = workspaceRootFrom(workspaceRoots);
  const rel = loaded.run_dir_by_prompt_id?.[promptId];
  if (rel) {
    const resolved = resolveRunDirPath(root, rel);
    if (resolved) return resolved;
  }
  return activeRunDir(workspaceRoots);
}

export function questionDir(workspaceRoots, promptId) {
  return join(runDirAbsForPrompt(workspaceRoots, promptId), promptId);
}

export function eventsJsonlPath(workspaceRoots, promptId) {
  return join(questionDir(workspaceRoots, promptId), "events.jsonl");
}

export function captureJsonPath(workspaceRoots, promptId) {
  return join(questionDir(workspaceRoots, promptId), "capture.json");
}

export function promptTextPath(workspaceRoots, promptId) {
  return join(questionDir(workspaceRoots, promptId), "prompt.txt");
}

/** Legacy flat layout — kept for backward-compatible reads. */
export function responseJsonlPath(workspaceRoots, promptId) {
  return join(activeRunDir(workspaceRoots), `${promptId}.response.jsonl`);
}

export function readPromptText(workspaceRoots, promptId) {
  const path = promptTextPath(workspaceRoots, promptId);
  if (existsSync(path)) return readFileSync(path, "utf8");

  const legacyPath = join(activeRunDir(workspaceRoots), `${promptId}.txt`);
  if (existsSync(legacyPath)) return readFileSync(legacyPath, "utf8");

  return null;
}

function shouldAppendUserPrompt(questionDirPath, promptId) {
  const records = loadQuestionCaptureRecords(questionDirPath, promptId);
  const slices = splitCaptureAttempts(records);
  if (slices.length === 0) return true;
  const lastSlice = slices[slices.length - 1];
  return extractAdjudicationText(lastSlice).capture_complete;
}

function writeCaptureRecord(workspaceRoots, promptId, record) {
  const dir = questionDir(workspaceRoots, promptId);
  const eventsPath = join(dir, "events.jsonl");
  const capturePath = join(dir, "capture.json");

  mkdirSync(dir, { recursive: true });
  appendEventRecord(eventsPath, record);
  rebuildCaptureJson(eventsPath, capturePath);
  rebuildRenderedHookFiles(eventsPath, dir);

  return { eventsPath, capturePath, record };
}

/** Append suite prompt text as the first event when subagentStart fires. */
export function ensureUserPromptRecord(
  workspaceRoots,
  promptId,
  { subagentId = null, parentConversationId = null, task = null } = {},
) {
  if (!promptId) {
    return { ok: false, reason: "missing promptId" };
  }

  const dir = questionDir(workspaceRoots, promptId);

  if (!shouldAppendUserPrompt(dir, promptId)) {
    return {
      ok: true,
      dest: captureJsonPath(workspaceRoots, promptId),
      skipped: true,
      reason: "incomplete attempt retry",
    };
  }

  const taskText = task != null ? String(task).trim() : "";
  const text = taskText || readPromptText(workspaceRoots, promptId);
  if (text == null) {
    return {
      ok: false,
      dest: captureJsonPath(workspaceRoots, promptId),
      reason: `prompt file not found: ${sanitizePath(promptTextPath(workspaceRoots, promptId), workspaceRoots)}`,
    };
  }

  const record = redactPayload(
    {
      hook: "userPrompt",
      captured_at: new Date().toISOString(),
      conversation_id: parentConversationId,
      subagent_id: subagentId ? normalizeSubagentId(subagentId) : null,
      payload: {
        text,
        prompt_path: sanitizePath(promptTextPath(workspaceRoots, promptId), workspaceRoots),
        task: task ?? null,
      },
    },
    workspaceRoots,
  );

  const { capturePath } = writeCaptureRecord(workspaceRoots, promptId, record);

  return { ok: true, dest: capturePath, record };
}

function enrichTranscriptMetadata(payload) {
  if (!payload || typeof payload !== "object" || !Array.isArray(payload.transcript)) {
    return payload;
  }

  return {
    ...payload,
    transcript_lines: payload.transcript.length,
    bytes: Buffer.byteLength(JSON.stringify(payload.transcript), "utf8"),
  };
}

/** Append one hook event (append-only JSONL) and rebuild formatted capture.json. */
export function appendResponseRecord(
  workspaceRoots,
  promptId,
  { hook, conversationId = null, subagentId = null, payload },
) {
  if (!hook || !promptId) {
    throw new Error("appendResponseRecord requires hook and promptId");
  }

  const normalizedPayload = enrichTranscriptMetadata(normalizeNestedTranscripts(payload));
  const record = redactPayload(
    {
      hook,
      captured_at: new Date().toISOString(),
      conversation_id: conversationId,
      subagent_id: subagentId ? normalizeSubagentId(subagentId) : null,
      payload: normalizedPayload,
    },
    workspaceRoots,
  );

  const { capturePath, eventsPath } = writeCaptureRecord(workspaceRoots, promptId, record);

  return { dest: capturePath, eventsPath, record };
}
