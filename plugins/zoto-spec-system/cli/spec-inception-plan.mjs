#!/usr/bin/env tsx
import { createRequire as __specCreateRequire } from "module"; const require = __specCreateRequire(import.meta.url);
import {
  buildInterviewPlan,
  mergeCapturedBrief,
  renderBriefMarkdown,
  renderPlanMarkdown
} from "./chunk-MJPUPLCS.mjs";
import {
  loadInceptionTemplateFile,
  require_dist
} from "./chunk-EK6FC2NX.mjs";
import {
  __toESM
} from "./chunk-DK63AAAM.mjs";

// scripts/spec-inception-plan.ts
import { readFileSync as readFileSync2 } from "fs";

// src/inception-session.ts
var import_yaml = __toESM(require_dist(), 1);
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "fs";
import { dirname } from "path";
var INCEPTION_SESSION_API = "spec-inception-session/v1";
function defaultSessionPath(template) {
  return template.persistence?.sessionArtifact ?? `.zoto/spec-system/inception/${template.id}.session.yml`;
}
function loadSessionFile(path) {
  if (!existsSync(path)) return null;
  const doc = import_yaml.default.parse(readFileSync(path, "utf-8"));
  if (doc?.apiVersion !== INCEPTION_SESSION_API) return null;
  return doc;
}
function saveSessionFile(path, session) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, import_yaml.default.stringify(session), "utf-8");
}
function sessionFromPlan(template, templatePath, seedBrief, plan, captured) {
  return {
    apiVersion: INCEPTION_SESSION_API,
    templateId: template.id,
    templatePath,
    seedBrief,
    tier: plan.tier,
    captured,
    answeredQuestionIds: [],
    pendingQuestionIds: plan.questions.map((q) => q.questionId),
    updatedAt: (/* @__PURE__ */ new Date()).toISOString()
  };
}

// scripts/spec-inception-plan.ts
function readBrief(argv) {
  const fileIdx = argv.indexOf("--brief-file");
  if (fileIdx >= 0) {
    return readFileSync2(argv[fileIdx + 1], "utf-8");
  }
  const briefIdx = argv.indexOf("--brief");
  if (briefIdx >= 0) {
    return argv[briefIdx + 1] ?? "";
  }
  return "";
}
function main() {
  const tIdx = process.argv.indexOf("--template");
  if (tIdx < 0) {
    console.error(
      'Usage: spec-inception-plan --template <template.yml> [--brief-file f | --brief "..."]'
    );
    process.exit(2);
  }
  const loaded = loadInceptionTemplateFile(process.argv[tIdx + 1]);
  if (!loaded.ok || !loaded.template) {
    console.error(JSON.stringify({ ok: false, issues: loaded.issues }, null, 2));
    process.exit(1);
  }
  const template = loaded.template;
  const templatePath = process.argv[tIdx + 1];
  let seedBrief = readBrief(process.argv);
  const sessionIdx = process.argv.indexOf("--session-file");
  const sessionPath = sessionIdx >= 0 ? process.argv[sessionIdx + 1] : defaultSessionPath(template);
  const resume = process.argv.includes("--resume");
  const saveSession = process.argv.includes("--save-session");
  const existingSession = resume ? loadSessionFile(sessionPath) : null;
  const answersIdx = process.argv.indexOf("--answers-json");
  let captured = Object.fromEntries(
    template.briefFields.map((f) => [f.id, ""])
  );
  let answeredQuestionIds = [];
  if (existingSession) {
    captured = { ...captured, ...existingSession.captured };
    answeredQuestionIds = [...existingSession.answeredQuestionIds];
    if (!seedBrief.trim()) seedBrief = existingSession.seedBrief;
  }
  if (answersIdx >= 0) {
    const parsed = JSON.parse(process.argv[answersIdx + 1]);
    if (parsed.captured) captured = { ...captured, ...parsed.captured };
    if (parsed.answeredQuestionIds) {
      answeredQuestionIds = [
        .../* @__PURE__ */ new Set([...answeredQuestionIds, ...parsed.answeredQuestionIds])
      ];
    }
  }
  const plan = buildInterviewPlan(seedBrief, template, {
    captured,
    answeredQuestionIds,
    seedBrief
  });
  captured = mergeCapturedBrief(template, seedBrief, captured);
  if (saveSession) {
    const session = sessionFromPlan(template, templatePath, seedBrief, plan, captured);
    session.answeredQuestionIds = answeredQuestionIds;
    session.pendingQuestionIds = plan.questions.map((q) => q.questionId);
    saveSessionFile(sessionPath, session);
  }
  const out = {
    ok: true,
    templateId: template.id,
    sessionFile: sessionPath,
    tier: plan.tier,
    tierReasons: plan.tierReasons,
    coverage: plan.coverage,
    questionCount: plan.questions.length,
    questions: plan.questions,
    followUpCount: plan.questions.filter((q) => q.isFollowUp).length,
    briefMarkdown: renderBriefMarkdown(template, captured, plan.tier),
    planMarkdown: renderPlanMarkdown(template, captured, plan.tier)
  };
  console.log(JSON.stringify(out, null, 2));
}
main();
