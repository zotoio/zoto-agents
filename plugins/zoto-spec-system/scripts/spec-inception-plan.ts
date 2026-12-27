#!/usr/bin/env tsx
/**
 * Deterministic inception interview planning (complexity tier + question queue).
 *
 * Usage:
 *   pnpm exec tsx scripts/spec-inception-plan.ts --template path.yml [--brief-file path.md] [--brief "text"]
 */

import { readFileSync } from "node:fs";
import {
  buildInterviewPlan,
  mergeCapturedBrief,
  renderBriefMarkdown,
  renderPlanMarkdown,
  type CapturedBrief,
} from "../src/inception-interview.js";
import {
  defaultSessionPath,
  loadSessionFile,
  saveSessionFile,
  sessionFromPlan,
} from "../src/inception-session.js";
import { loadInceptionTemplateFile } from "../src/inception-template.js";

function readBrief(argv: string[]): string {
  const fileIdx = argv.indexOf("--brief-file");
  if (fileIdx >= 0) {
    return readFileSync(argv[fileIdx + 1]!, "utf-8");
  }
  const briefIdx = argv.indexOf("--brief");
  if (briefIdx >= 0) {
    return argv[briefIdx + 1] ?? "";
  }
  return "";
}

function main(): void {
  const tIdx = process.argv.indexOf("--template");
  if (tIdx < 0) {
    console.error(
      "Usage: spec-inception-plan --template <template.yml> [--brief-file f | --brief \"...\"]",
    );
    process.exit(2);
  }

  const loaded = loadInceptionTemplateFile(process.argv[tIdx + 1]!);
  if (!loaded.ok || !loaded.template) {
    console.error(JSON.stringify({ ok: false, issues: loaded.issues }, null, 2));
    process.exit(1);
  }

  const template = loaded.template;
  const templatePath = process.argv[tIdx + 1]!;
  let seedBrief = readBrief(process.argv);

  const sessionIdx = process.argv.indexOf("--session-file");
  const sessionPath = sessionIdx >= 0 ? process.argv[sessionIdx + 1]! : defaultSessionPath(template);
  const resume = process.argv.includes("--resume");
  const saveSession = process.argv.includes("--save-session");
  const existingSession = resume ? loadSessionFile(sessionPath) : null;

  const answersIdx = process.argv.indexOf("--answers-json");
  let captured: CapturedBrief = Object.fromEntries(
    template.briefFields.map((f) => [f.id, ""]),
  ) as CapturedBrief;
  let answeredQuestionIds: string[] = [];

  if (existingSession) {
    captured = { ...captured, ...existingSession.captured };
    answeredQuestionIds = [...existingSession.answeredQuestionIds];
    if (!seedBrief.trim()) seedBrief = existingSession.seedBrief;
  }

  if (answersIdx >= 0) {
    const parsed = JSON.parse(process.argv[answersIdx + 1]!) as {
      captured?: CapturedBrief;
      answeredQuestionIds?: string[];
    };
    if (parsed.captured) captured = { ...captured, ...parsed.captured };
    if (parsed.answeredQuestionIds) {
      answeredQuestionIds = [
        ...new Set([...answeredQuestionIds, ...parsed.answeredQuestionIds]),
      ];
    }
  }

  const plan = buildInterviewPlan(seedBrief, template, {
    captured,
    answeredQuestionIds,
    seedBrief,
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
    planMarkdown: renderPlanMarkdown(template, captured, plan.tier),
  };

  console.log(JSON.stringify(out, null, 2));
}

main();