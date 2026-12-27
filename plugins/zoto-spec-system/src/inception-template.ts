import { Ajv, type ErrorObject } from "ajv";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import YAML from "yaml";

const __dirname = dirname(fileURLToPath(import.meta.url));
const SCHEMA_PATH = join(__dirname, "..", "templates", "schema", "inception-template.schema.json");

export type ComplexityTier = "simple" | "medium" | "complex";
export type AskWhen = "missing" | "always" | "gap";
export type DetectMode = "any" | "all" | "majority";

export interface FollowUpWhen {
  briefPatterns?: string[];
  answerPatterns?: string[];
  fieldPatterns?: Record<string, string[]>;
  tiers?: ComplexityTier[];
  answerToQuestionId?: string;
  capturedAnswerPatterns?: string[];
}

export interface FollowUpQuestion {
  id: string;
  prompt: string;
  mapsTo: string;
  captureAs?: string;
  askWhen?: AskWhen;
  priority?: number;
  when: FollowUpWhen;
}

export interface InceptionQuestion {
  id: string;
  prompt: string;
  mapsTo: string;
  askWhen: AskWhen;
  tiers?: ComplexityTier[];
  priority?: number;
  followUps?: FollowUpQuestion[];
}

export interface ExecutionCheckpoint {
  id: string;
  label: string;
  verification?: string;
  skillRef?: string;
}

export interface ExecutionStage {
  id: string;
  title: string;
  skillRef?: string;
  stageNumber?: number;
  checkpoints?: ExecutionCheckpoint[];
}

export interface InceptionTemplate {
  apiVersion: "spec-inception-template/v1";
  id: string;
  displayName: string;
  description: string;
  minSpecSystemVersion: string;
  stageSource?: { label?: string; docRef?: string; stageIds?: number[] };
  complexity: {
    defaultTier?: ComplexityTier;
    tiers: Record<ComplexityTier, { maxQuestions: number; minFollowUpsPerStage?: number }>;
    signals?: Array<{ id: string; tierBump: ComplexityTier; patterns: string[] }>;
  };
  briefFields: Array<{
    id: string;
    label: string;
    stageIds?: number[];
    required: boolean;
    detectPatterns?: string[];
    detectMode?: DetectMode;
    minEvidenceChars?: number;
  }>;
  stages: Array<{
    id: string;
    number: number;
    title: string;
    skillRef?: string;
    questions: InceptionQuestion[];
  }>;
  plan: {
    handoffCommand: string;
    briefArtifact: string;
    planArtifact: string;
    specHint?: string;
    executionHandoffCommand?: string;
  };
  persistence?: {
    sessionArtifact?: string;
    handoffRecord?: string;
  };
  execution?: {
    enabled: boolean;
    requiresPlanApproval?: boolean;
    createGuidance?: {
      skillRef?: string;
      generatorPreamble?: string;
      subtaskAlignmentHint?: string;
    };
    executeGuidance?: {
      skillRef?: string;
      stages?: ExecutionStage[];
      verificationCheckpoints?: ExecutionCheckpoint[];
      assetPipelineAfterStageNumber?: number;
      userStopAfterStages?: number[];
    };
  };
}

export interface TemplateValidationIssue {
  path: string;
  message: string;
}

export interface TemplateValidationResult {
  ok: boolean;
  template?: InceptionTemplate;
  issues: TemplateValidationIssue[];
}

let compiledValidator: ReturnType<Ajv["compile"]> | undefined;

function getValidator() {
  if (!compiledValidator) {
    const ajv = new Ajv({ allErrors: true, strict: true });
    const schema = JSON.parse(readFileSync(SCHEMA_PATH, "utf-8"));
    compiledValidator = ajv.compile(schema);
  }
  return compiledValidator;
}

function formatAjvErrors(errors: ErrorObject[] | null | undefined): TemplateValidationIssue[] {
  if (!errors?.length) return [];
  return errors.map((e) => ({
    path: e.instancePath || "/",
    message: e.message ?? "invalid",
  }));
}

export function parseInceptionTemplateYaml(source: string): unknown {
  return YAML.parse(source);
}

export function validateInceptionTemplate(doc: unknown): TemplateValidationResult {
  const validate = getValidator();
  const ok = validate(doc);
  if (!ok) {
    return { ok: false, issues: formatAjvErrors(validate.errors) };
  }
  return { ok: true, template: doc as InceptionTemplate, issues: [] };
}

export function loadInceptionTemplateFile(path: string): TemplateValidationResult {
  const raw = readFileSync(path, "utf-8");
  const doc = parseInceptionTemplateYaml(raw);
  return validateInceptionTemplate(doc);
}