#!/usr/bin/env tsx
/**
 * Build inception handoff JSON for z-spec-create / z-spec-execute.
 *
 * Usage:
 *   spec-inception-handoff --template path.yml --tier medium --answers-json '{"pitch_sentence":"..."}' [--plan-approved]
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { buildHandoffRecord } from "../src/inception-handoff.js";
import type { CapturedBrief } from "../src/inception-interview.js";
import { mergeCapturedBrief } from "../src/inception-interview.js";
import { loadInceptionTemplateFile } from "../src/inception-template.js";
import type { ComplexityTier } from "../src/inception-template.js";

function main(): void {
  const tIdx = process.argv.indexOf("--template");
  const tierIdx = process.argv.indexOf("--tier");
  const answersIdx = process.argv.indexOf("--answers-json");
  if (tIdx < 0 || tierIdx < 0) {
    console.error(
      "Usage: spec-inception-handoff --template <yml> --tier simple|medium|complex [--answers-json '{}'] [--plan-approved]",
    );
    process.exit(2);
  }

  const loaded = loadInceptionTemplateFile(process.argv[tIdx + 1]!);
  if (!loaded.ok || !loaded.template) {
    console.error(JSON.stringify({ ok: false, issues: loaded.issues }, null, 2));
    process.exit(1);
  }

  const template = loaded.template;
  const tier = process.argv[tierIdx + 1] as ComplexityTier;
  let captured: CapturedBrief = {};
  if (answersIdx >= 0) {
    captured = JSON.parse(process.argv[answersIdx + 1]!) as CapturedBrief;
  }
  captured = mergeCapturedBrief(template, "", captured);
  const planApproved = process.argv.includes("--plan-approved");

  const record = buildHandoffRecord(
    template,
    process.argv[tIdx + 1]!,
    tier,
    captured,
    planApproved,
  );

  const outPathIdx = process.argv.indexOf("--out");
  const json = JSON.stringify({ ok: true, handoff: record }, null, 2);
  if (outPathIdx >= 0) {
    const out = process.argv[outPathIdx + 1]!;
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, json, "utf-8");
  }
  console.log(json);
}

main();