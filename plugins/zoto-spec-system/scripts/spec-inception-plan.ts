#!/usr/bin/env tsx
/**
 * Deterministic inception interview planning (complexity tier + question queue).
 *
 * Usage:
 *   pnpm exec tsx scripts/spec-inception-plan.ts --template path.yml [--brief-file path.md] [--brief "text"]
 */

import { readFileSync } from "node:fs";
import { buildInterviewPlan, renderBriefMarkdown, renderPlanMarkdown } from "../src/inception-interview.js";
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
  const briefText = readBrief(process.argv);
  const plan = buildInterviewPlan(briefText, template);
  const captured = Object.fromEntries(
    template.briefFields.map((f) => [f.id, ""]),
  ) as Record<string, string>;

  const out = {
    ok: true,
    templateId: template.id,
    tier: plan.tier,
    tierReasons: plan.tierReasons,
    coverage: plan.coverage,
    questionCount: plan.questions.length,
    questions: plan.questions,
    briefMarkdown: renderBriefMarkdown(template, captured, plan.tier),
    planMarkdown: renderPlanMarkdown(template, captured, plan.tier),
  };

  console.log(JSON.stringify(out, null, 2));
}

main();