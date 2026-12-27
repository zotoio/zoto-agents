import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import YAML from "yaml";
import type { CapturedBrief, InterviewPlan } from "./inception-interview.js";
import type { ComplexityTier, InceptionTemplate } from "./inception-template.js";

export const INCEPTION_SESSION_API = "spec-inception-session/v1";

export interface InceptionSession {
  apiVersion: typeof INCEPTION_SESSION_API;
  templateId: string;
  templatePath: string;
  seedBrief: string;
  tier: ComplexityTier;
  captured: CapturedBrief;
  answeredQuestionIds: string[];
  pendingQuestionIds: string[];
  updatedAt: string;
}

export function defaultSessionPath(template: InceptionTemplate): string {
  return (
    template.persistence?.sessionArtifact ??
    `.zoto/spec-system/inception/${template.id}.session.yml`
  );
}

export function loadSessionFile(path: string): InceptionSession | null {
  if (!existsSync(path)) return null;
  const doc = YAML.parse(readFileSync(path, "utf-8")) as InceptionSession;
  if (doc?.apiVersion !== INCEPTION_SESSION_API) return null;
  return doc;
}

export function saveSessionFile(path: string, session: InceptionSession): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, YAML.stringify(session), "utf-8");
}

export function sessionFromPlan(
  template: InceptionTemplate,
  templatePath: string,
  seedBrief: string,
  plan: InterviewPlan,
  captured: CapturedBrief,
): InceptionSession {
  return {
    apiVersion: INCEPTION_SESSION_API,
    templateId: template.id,
    templatePath,
    seedBrief,
    tier: plan.tier,
    captured,
    answeredQuestionIds: [],
    pendingQuestionIds: plan.questions.map((q) => q.questionId),
    updatedAt: new Date().toISOString(),
  };
}