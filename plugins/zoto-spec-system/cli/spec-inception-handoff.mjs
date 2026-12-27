#!/usr/bin/env tsx
import { createRequire as __specCreateRequire } from "module"; const require = __specCreateRequire(import.meta.url);
import {
  mergeCapturedBrief
} from "./chunk-3ZM7V7SK.mjs";
import {
  loadInceptionTemplateFile
} from "./chunk-EK6FC2NX.mjs";
import "./chunk-DK63AAAM.mjs";

// scripts/spec-inception-handoff.ts
import { mkdirSync, writeFileSync } from "fs";
import { dirname } from "path";

// src/inception-handoff.ts
var INCEPTION_HANDOFF_API = "spec-inception-handoff/v1";
function buildHandoffRecord(template, templatePath, tier, captured, planApproved) {
  const executionEnabled = Boolean(template.execution?.enabled);
  return {
    apiVersion: INCEPTION_HANDOFF_API,
    templateId: template.id,
    templatePath,
    tier,
    briefArtifact: template.plan.briefArtifact,
    planArtifact: template.plan.planArtifact,
    planApproved,
    handoffScope: "explicit_reference_only",
    issuedAt: (/* @__PURE__ */ new Date()).toISOString(),
    executionEnabled,
    handoffCommand: template.plan.handoffCommand,
    executionHandoffCommand: template.plan.executionHandoffCommand ?? (executionEnabled ? "/z-spec-execute" : null),
    createGuidance: template.execution?.createGuidance ?? null,
    executeGuidance: template.execution?.executeGuidance ?? null,
    capturedSummary: Object.fromEntries(
      Object.entries(captured).filter(([k]) => !k.startsWith("_"))
    )
  };
}

// scripts/spec-inception-handoff.ts
function main() {
  const tIdx = process.argv.indexOf("--template");
  const tierIdx = process.argv.indexOf("--tier");
  const answersIdx = process.argv.indexOf("--answers-json");
  if (tIdx < 0 || tierIdx < 0) {
    console.error(
      "Usage: spec-inception-handoff --template <yml> --tier simple|medium|complex [--answers-json '{}'] [--plan-approved]"
    );
    process.exit(2);
  }
  const loaded = loadInceptionTemplateFile(process.argv[tIdx + 1]);
  if (!loaded.ok || !loaded.template) {
    console.error(JSON.stringify({ ok: false, issues: loaded.issues }, null, 2));
    process.exit(1);
  }
  const template = loaded.template;
  const tier = process.argv[tierIdx + 1];
  let captured = {};
  if (answersIdx >= 0) {
    captured = JSON.parse(process.argv[answersIdx + 1]);
  }
  captured = mergeCapturedBrief(template, "", captured);
  const planApproved = process.argv.includes("--plan-approved");
  const record = buildHandoffRecord(
    template,
    process.argv[tIdx + 1],
    tier,
    captured,
    planApproved
  );
  const outPathIdx = process.argv.indexOf("--out");
  const json = JSON.stringify({ ok: true, handoff: record }, null, 2);
  if (outPathIdx >= 0) {
    const out = process.argv[outPathIdx + 1];
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, json, "utf-8");
  }
  console.log(json);
}
main();
