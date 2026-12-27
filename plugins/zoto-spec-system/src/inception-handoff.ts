import type { CapturedBrief } from "./inception-interview.js";
import type {
  ComplexityTier,
  InceptionTemplate,
} from "./inception-template.js";

export const INCEPTION_HANDOFF_API = "spec-inception-handoff/v1";

export interface InceptionHandoffRecord {
  apiVersion: typeof INCEPTION_HANDOFF_API;
  templateId: string;
  templatePath: string;
  tier: ComplexityTier;
  briefArtifact: string;
  planArtifact: string;
  planApproved: boolean;
  /**
   * `spec_directory_bound`: after bind, only the spec at `boundSpecDirectory` loads execution guidance.
   * Legacy `explicit_reference_only`: honour only when @-referenced on create; execute uses spec binding file.
   */
  handoffScope: "explicit_reference_only" | "spec_directory_bound";
  /** Repo-relative spec folder once `spec-inception-bind` runs (POSIX-style). */
  boundSpecDirectory?: string | null;
  boundAt?: string | null;
  issuedAt: string;
  executionEnabled: boolean;
  handoffCommand: string;
  executionHandoffCommand: string | null;
  createGuidance: InceptionTemplate["execution"] extends { createGuidance?: infer C }
    ? C | null
    : null;
  executeGuidance: InceptionTemplate["execution"] extends { executeGuidance?: infer X }
    ? X | null
    : null;
  capturedSummary: CapturedBrief;
}

export function buildHandoffRecord(
  template: InceptionTemplate,
  templatePath: string,
  tier: ComplexityTier,
  captured: CapturedBrief,
  planApproved: boolean,
): InceptionHandoffRecord {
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
    issuedAt: new Date().toISOString(),
    executionEnabled,
    handoffCommand: template.plan.handoffCommand,
    executionHandoffCommand:
      template.plan.executionHandoffCommand ??
      (executionEnabled ? "/z-spec-execute" : null),
    createGuidance: template.execution?.createGuidance ?? null,
    executeGuidance: template.execution?.executeGuidance ?? null,
    capturedSummary: Object.fromEntries(
      Object.entries(captured).filter(([k]) => !k.startsWith("_")),
    ),
  };
}

export function renderHandoffMarkdown(
  template: InceptionTemplate,
  record: InceptionHandoffRecord,
): string {
  const lines = [
    `# ${template.displayName} — execution handoff`,
    "",
    `Template: \`${record.templateId}\``,
    `Plan approved: **${record.planApproved ? "yes" : "pending"}**`,
    "",
  ];

  if (record.createGuidance?.generatorPreamble) {
    lines.push("## Spec creation guidance", "", record.createGuidance.generatorPreamble, "");
  }

  if (record.executeGuidance?.stages?.length) {
    lines.push("## Execution stages", "");
    for (const stage of record.executeGuidance.stages) {
      lines.push(
        `- **${stage.title}** (${stage.id})${
          stage.skillRef ? ` → \`${stage.skillRef}\`` : ""
        }`,
      );
    }
    lines.push("");
  }

  if (record.executeGuidance?.verificationCheckpoints?.length) {
    lines.push("## Verification checkpoints", "");
    for (const cp of record.executeGuidance.verificationCheckpoints) {
      lines.push(`- ${cp.label}: ${cp.verification ?? "_see template_"}`);
    }
    lines.push("");
  }

  lines.push(
    "## Commands",
    "",
    `1. ${record.handoffCommand} (after plan approval)`,
    record.executionHandoffCommand
      ? `2. ${record.executionHandoffCommand} (after spec is Ready for Review)`
      : "",
    "",
  );

  return lines.filter(Boolean).join("\n");
}