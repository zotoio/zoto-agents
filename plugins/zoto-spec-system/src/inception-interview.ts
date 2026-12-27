import type { AskWhen, ComplexityTier, InceptionTemplate } from "./inception-template.js";

export interface BriefCoverage {
  fieldId: string;
  covered: boolean;
  confidence: "high" | "low";
}

export interface InterviewQuestion {
  stageId: string;
  stageNumber: number;
  stageTitle: string;
  questionId: string;
  prompt: string;
  mapsTo: string;
  askWhen: AskWhen;
  reason: string;
}

export interface InterviewPlan {
  tier: ComplexityTier;
  tierReasons: string[];
  coverage: BriefCoverage[];
  questions: InterviewQuestion[];
  skippedBecauseCovered: number;
}

export interface CapturedBrief {
  [fieldId: string]: string;
}

const TIER_ORDER: ComplexityTier[] = ["simple", "medium", "complex"];

function tierIndex(tier: ComplexityTier): number {
  return TIER_ORDER.indexOf(tier);
}

export function inferComplexityTier(
  briefText: string,
  template: InceptionTemplate,
): { tier: ComplexityTier; reasons: string[] } {
  const text = briefText.trim();
  const reasons: string[] = [];
  let tier: ComplexityTier = template.complexity.defaultTier ?? "medium";

  const words = text ? text.split(/\s+/).filter(Boolean).length : 0;
  if (words > 0 && words < 35) {
    tier = "simple";
    reasons.push(`short_brief:${words}_words`);
  }

  for (const signal of template.complexity.signals ?? []) {
    const patterns = signal.patterns.map((p) => new RegExp(p, "i"));
    if (patterns.some((re) => re.test(text))) {
      if (tierIndex(signal.tierBump) > tierIndex(tier)) {
        tier = signal.tierBump;
      }
      reasons.push(`signal:${signal.id}`);
    }
  }

  if (words > 180) {
    tier = "complex";
    reasons.push(`long_brief:${words}_words`);
  }

  return { tier, reasons };
}

function fieldCovered(fieldId: string, briefText: string, template: InceptionTemplate): BriefCoverage {
  const field = template.briefFields.find((f) => f.id === fieldId);
  if (!field?.detectPatterns?.length) {
    const hasText = briefText.trim().length > 20;
    return { fieldId, covered: hasText, confidence: "low" };
  }
  const patterns = field.detectPatterns.map((p) => new RegExp(p, "i"));
  const covered = patterns.some((re) => re.test(briefText));
  return { fieldId, covered, confidence: "high" };
}

function questionAllowedForTier(
  tiers: ComplexityTier[] | undefined,
  tier: ComplexityTier,
): boolean {
  if (!tiers?.length) return true;
  return tiers.includes(tier);
}

function shouldAskQuestion(
  askWhen: AskWhen,
  mapsTo: string,
  coverageByField: Map<string, BriefCoverage>,
): boolean {
  if (askWhen === "always") return true;
  const cov = coverageByField.get(mapsTo);
  if (askWhen === "missing") return !cov?.covered;
  if (askWhen === "gap") return cov?.confidence === "low" || !cov?.covered;
  return true;
}

export function buildInterviewPlan(
  briefText: string,
  template: InceptionTemplate,
): InterviewPlan {
  const { tier, reasons } = inferComplexityTier(briefText, template);
  const limits = template.complexity.tiers[tier];
  const coverage = template.briefFields.map((f) => fieldCovered(f.id, briefText, template));
  const coverageByField = new Map(coverage.map((c) => [c.fieldId, c]));

  const candidates: InterviewQuestion[] = [];
  for (const stage of template.stages) {
    for (const q of stage.questions) {
      if (!questionAllowedForTier(q.tiers, tier)) continue;
      if (!shouldAskQuestion(q.askWhen, q.mapsTo, coverageByField)) continue;
      candidates.push({
        stageId: stage.id,
        stageNumber: stage.number,
        stageTitle: stage.title,
        questionId: q.id,
        prompt: q.prompt,
        mapsTo: q.mapsTo,
        askWhen: q.askWhen,
        reason:
          q.askWhen === "always"
            ? "required_for_tier"
            : coverageByField.get(q.mapsTo)?.covered
              ? "gap_or_low_confidence"
              : "field_missing",
      });
    }
  }

  candidates.sort((a, b) => {
    const pa = template.stages
      .flatMap((s) => s.questions)
      .find((q) => q.id === a.questionId)?.priority ?? 50;
    const pb = template.stages
      .flatMap((s) => s.questions)
      .find((q) => q.id === b.questionId)?.priority ?? 50;
    if (pa !== pb) return pa - pb;
    return a.stageNumber - b.stageNumber;
  });

  const max = limits.maxQuestions;
  const questions = candidates.slice(0, max);

  return {
    tier,
    tierReasons: reasons,
    coverage,
    questions,
    skippedBecauseCovered: candidates.length - Math.min(candidates.length, max),
  };
}

export function mergeCapturedBrief(
  template: InceptionTemplate,
  seedBrief: string,
  answers: CapturedBrief,
): CapturedBrief {
  const merged: CapturedBrief = { ...answers };
  if (seedBrief.trim()) {
    merged._seed_brief = seedBrief.trim();
  }
  for (const field of template.briefFields) {
    if (!merged[field.id]?.trim() && field.required) {
      merged[field.id] = merged[field.id] ?? "";
    }
  }
  return merged;
}

export function renderBriefMarkdown(
  template: InceptionTemplate,
  captured: CapturedBrief,
  tier: ComplexityTier,
): string {
  const lines: string[] = [
    `# ${template.displayName} — captured brief`,
    "",
    `Template: \`${template.id}\``,
    `Complexity tier: **${tier}**`,
    "",
    "## Fields",
    "",
  ];
  for (const field of template.briefFields) {
    const val = captured[field.id]?.trim();
    lines.push(`### ${field.label} (\`${field.id}\`)`);
    lines.push(val ? val : "_unanswered_");
    lines.push("");
  }
  if (captured._seed_brief?.trim()) {
    lines.push("## Original user brief");
    lines.push("");
    lines.push(captured._seed_brief.trim());
    lines.push("");
  }
  return lines.join("\n");
}

export function renderPlanMarkdown(
  template: InceptionTemplate,
  captured: CapturedBrief,
  tier: ComplexityTier,
): string {
  const stageLines = template.stages
    .map((s) => `${s.number}. **${s.title}**${s.skillRef ? ` → \`${s.skillRef}\`` : ""}`)
    .join("\n");

  return [
    `# ${template.displayName} — inception plan`,
    "",
    template.description,
    "",
    "## Covered discovery stages",
    "",
    stageLines,
    "",
    "## Complexity",
    "",
    `Tier: **${tier}** (adaptive question budget from template)`,
    "",
    "## Next steps",
    "",
    `1. Review \`${template.plan.briefArtifact}\` and edit anything that reads wrong.`,
    `2. Run **${template.plan.handoffCommand}** with the captured brief (or \`@${template.plan.briefArtifact}\`) to generate an engineering spec under your configured specs directory.`,
    template.plan.specHint ? `3. ${template.plan.specHint}` : "",
    "",
    "## Handoff payload",
    "",
    "```",
    serializeHandoffSummary(captured),
    "```",
    "",
  ]
    .filter(Boolean)
    .join("\n");
}

function serializeHandoffSummary(captured: CapturedBrief): string {
  return Object.entries(captured)
    .filter(([k]) => !k.startsWith("_"))
    .map(([k, v]) => `${k}: ${v.replace(/\s+/g, " ").trim()}`)
    .join("\n");
}