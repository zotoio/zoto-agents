import { createRequire as __specCreateRequire } from "module"; const require = __specCreateRequire(import.meta.url);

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
    handoffScope: "spec_directory_bound",
    boundSpecDirectory: null,
    boundAt: null,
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

export {
  INCEPTION_HANDOFF_API,
  buildHandoffRecord
};
