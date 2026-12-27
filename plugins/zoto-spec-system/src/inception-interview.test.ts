import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import YAML from "yaml";
import type { InceptionTemplate } from "./inception-template.js";
import {
  buildInterviewPlan,
  extractBriefFieldsFromText,
  inferComplexityTier,
} from "./inception-interview.js";

const exampleTemplate = YAML.parse(
  readFileSync(
    join(import.meta.dirname, "..", "templates", "inception", "example-minimal.template.yml"),
    "utf-8",
  ),
) as InceptionTemplate;

describe("adaptive inception interviewing", () => {
  it("classifies a one-liner as simple", () => {
    const { tier } = inferComplexityTier("Ship a tiny CLI helper", exampleTemplate);
    expect(tier).toBe("simple");
  });

  it("bumps tier on monorepo signals", () => {
    const { tier, reasons } = inferComplexityTier(
      "Refactor our monorepo services and kubernetes deploy",
      exampleTemplate,
    );
    expect(tier).toBe("complex");
    expect(reasons).toContain("signal:multi_service");
  });

  it("asks fewer questions when the brief already covers goal", () => {
    const detailed =
      "We will build a payment retry worker that ships idempotent webhooks and refactors the billing monorepo.";
    const sparse = "something vague";
    const detailedPlan = buildInterviewPlan(detailed, exampleTemplate);
    const sparsePlan = buildInterviewPlan(sparse, exampleTemplate);
    expect(detailedPlan.questions.length).toBeLessThanOrEqual(sparsePlan.questions.length);
    expect(detailedPlan.coverage.find((c) => c.fieldId === "goal")?.covered).toBe(true);
  });

  it("does not mark pitch covered on a single loose keyword", () => {
    const d20Path = join(
      import.meta.dirname,
      "..",
      "..",
      "..",
      "D20",
      "skills",
      "d20-inception",
      "templates",
      "d20-game-inception.template.yml",
    );
    if (!existsSync(d20Path)) return;
    const d20Template = YAML.parse(readFileSync(d20Path, "utf-8")) as InceptionTemplate;
    const weak = "You could go through a thing";
    const plan = buildInterviewPlan(weak, d20Template);
    const pitch = plan.coverage.find((c) => c.fieldId === "pitch_sentence");
    expect(pitch?.covered).toBe(false);
  });

  it("extracts field content from sentences in a detailed brief", () => {
    const d20Path = join(
      import.meta.dirname,
      "..",
      "..",
      "..",
      "D20",
      "skills",
      "d20-inception",
      "templates",
      "d20-game-inception.template.yml",
    );
    if (!existsSync(d20Path)) return;
    const d20Template = YAML.parse(readFileSync(d20Path, "utf-8")) as InceptionTemplate;
    const detailed =
      "You pilot a salvage drone through a collapsing orbital station while power dies. " +
      "The player should feel clever routing power in the first 30 seconds. Browser 3D with Three.js.";
    const extracted = extractBriefFieldsFromText(detailed, d20Template);
    expect(extracted.pitch_sentence).toMatch(/You pilot/i);
  });

  it("enqueues answer-triggered follow-ups after pitch_core is answered", () => {
    const d20Path = join(
      import.meta.dirname,
      "..",
      "..",
      "..",
      "D20",
      "skills",
      "d20-inception",
      "templates",
      "d20-game-inception.template.yml",
    );
    if (!existsSync(d20Path)) return;
    const d20Template = YAML.parse(readFileSync(d20Path, "utf-8")) as InceptionTemplate;
    const seed =
      "We are planning a browser 3D prototype with full production rigor and multiple biomes later.";
    const plan = buildInterviewPlan(seed, d20Template, {
      answeredQuestionIds: ["pitch_core"],
      answersByQuestionId: {
        pitch_core: "You dodge debris through a dying station while oxygen ticks down",
      },
      captured: { pitch_sentence: "You dodge debris through a dying station while oxygen ticks down" },
    });
    expect(["medium", "complex"]).toContain(plan.tier);
    expect(plan.questions.some((q) => q.questionId === "pitch_stakes")).toBe(true);
  });

  it("adds multiplayer follow-up for complex briefs", () => {
    const d20Path = join(
      import.meta.dirname,
      "..",
      "..",
      "..",
      "D20",
      "skills",
      "d20-inception",
      "templates",
      "d20-game-inception.template.yml",
    );
    if (!existsSync(d20Path)) return;
    const d20Template = YAML.parse(readFileSync(d20Path, "utf-8")) as InceptionTemplate;
    const brief =
      "You pilot a salvage drone through a collapsing orbital station while power dies. " +
      "Browser 3D Three.js. Grey box escape route start to finish playable. Fun check third round replay. " +
      "Game feel sub-50ms jump and hit stop. Minimal tier rigor. Online co-op with Colyseus multiplayer.";
    const plan = buildInterviewPlan(brief, d20Template);
    expect(plan.tier).toBe("complex");
    expect(plan.questions.some((q) => q.questionId === "fun_multiplayer")).toBe(true);
  });
});