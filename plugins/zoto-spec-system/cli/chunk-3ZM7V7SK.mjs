import { createRequire as __specCreateRequire } from "module"; const require = __specCreateRequire(import.meta.url);

// src/inception-interview.ts
var TIER_ORDER = ["simple", "medium", "complex"];
function tierIndex(tier) {
  return TIER_ORDER.indexOf(tier);
}
function inferComplexityTier(briefText, template, captured = {}) {
  const seed = briefText.trim();
  const mergedBrief = [seed, ...Object.values(captured)].filter(Boolean).join("\n");
  const text = mergedBrief.trim();
  const reasons = [];
  let tier = template.complexity.defaultTier ?? "medium";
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
function evidenceForPattern(text, pattern) {
  const match = text.match(pattern);
  if (!match) return 0;
  const idx = match.index ?? 0;
  const start = Math.max(0, idx - 40);
  const end = Math.min(text.length, idx + match[0].length + 80);
  return text.slice(start, end).trim().length;
}
function fieldCovered(fieldId, briefText, captured, template) {
  const field = template.briefFields.find((f) => f.id === fieldId);
  const capturedVal = captured[fieldId]?.trim() ?? "";
  const text = [briefText, capturedVal].filter(Boolean).join("\n");
  const minEvidence = field?.minEvidenceChars ?? (field?.required ? 28 : 18);
  if (capturedVal.length >= minEvidence) {
    return { fieldId, covered: true, confidence: "high", evidenceChars: capturedVal.length };
  }
  if (!field?.detectPatterns?.length) {
    const hasText = text.trim().length >= minEvidence;
    return {
      fieldId,
      covered: hasText,
      confidence: hasText ? "low" : "low",
      evidenceChars: text.trim().length
    };
  }
  const patterns = field.detectPatterns.map((p) => new RegExp(p, "i"));
  const mode = field.detectMode ?? "majority";
  const hits = patterns.map((re) => evidenceForPattern(text, re));
  const matchedCount = hits.filter((n) => n > 0).length;
  const evidenceChars = Math.max(...hits, 0);
  let covered = false;
  if (mode === "all") covered = matchedCount === patterns.length && evidenceChars >= minEvidence;
  else if (mode === "any") covered = matchedCount > 0 && evidenceChars >= minEvidence;
  else {
    const need = Math.max(1, Math.ceil(patterns.length / 2));
    covered = matchedCount >= need && evidenceChars >= minEvidence;
  }
  return {
    fieldId,
    covered,
    confidence: covered && evidenceChars >= minEvidence + 10 ? "high" : "low",
    evidenceChars
  };
}
function questionAllowedForTier(tiers, tier) {
  if (!tiers?.length) return true;
  return tiers.includes(tier);
}
function shouldAskQuestion(askWhen, mapsTo, coverageByField) {
  if (askWhen === "always") return true;
  const cov = coverageByField.get(mapsTo);
  if (askWhen === "missing") return !cov?.covered;
  if (askWhen === "gap") return cov?.confidence === "low" || !cov?.covered;
  return true;
}
function followUpMatches(followUp, tier, briefText, captured, answersByQuestionId) {
  const when = followUp.when;
  if (when.tiers?.length && !when.tiers.includes(tier)) return false;
  const corpus = [briefText, ...Object.entries(captured).map(([k, v]) => `${k}: ${v}`)].join("\n");
  if (when.answerToQuestionId) {
    const ans = answersByQuestionId[when.answerToQuestionId]?.trim() ?? "";
    if (!ans) return false;
    const patterns = (when.capturedAnswerPatterns ?? when.answerPatterns ?? []).map(
      (p) => new RegExp(p, "i")
    );
    if (patterns.length && !patterns.some((re) => re.test(ans))) return false;
  }
  if (when.briefPatterns?.length) {
    const res = when.briefPatterns.map((p) => new RegExp(p, "i"));
    if (!res.some((re) => re.test(corpus))) return false;
  }
  if (when.answerPatterns?.length && !when.answerToQuestionId) {
    const res = when.answerPatterns.map((p) => new RegExp(p, "i"));
    if (!res.some((re) => re.test(corpus))) return false;
  }
  if (when.fieldPatterns) {
    for (const [fieldId, patterns] of Object.entries(when.fieldPatterns)) {
      const val = captured[fieldId] ?? "";
      const res = patterns.map((p) => new RegExp(p, "i"));
      if (!res.some((re) => re.test(val))) return false;
    }
  }
  const hasTrigger = Boolean(when.answerToQuestionId) || Boolean(when.briefPatterns?.length) || Boolean(when.answerPatterns?.length) || Boolean(when.fieldPatterns);
  if (!hasTrigger) return false;
  return true;
}
function extractBriefFieldsFromText(briefText, template) {
  const out = {};
  const sentences = briefText.split(/(?<=[.!?])\s+|\n+/).map((s) => s.trim()).filter((s) => s.length > 8);
  if (sentences.length === 0) return out;
  for (const field of template.briefFields) {
    if (!field.detectPatterns?.length) continue;
    const patterns = field.detectPatterns.map((p) => new RegExp(p, "i"));
    const mode = field.detectMode ?? "majority";
    const minLen = field.minEvidenceChars ?? 20;
    for (const sent of sentences) {
      if (sent.length < minLen) continue;
      const hits = patterns.filter((re) => re.test(sent)).length;
      let ok = false;
      if (mode === "all") ok = hits === patterns.length;
      else if (mode === "any") ok = hits > 0;
      else ok = hits >= Math.max(1, Math.ceil(patterns.length / 2));
      if (!ok && field.id === "pitch_sentence" && /\byou\s+(play|pilot|drive|fight|build|survive|explore|manage)\b/i.test(sent)) {
        ok = sent.length >= minLen;
      }
      if (ok) {
        out[field.id] = sent;
        break;
      }
    }
  }
  return out;
}
function getAnswersByQuestionId(captured) {
  if (!captured._answersByQuestionId) return {};
  try {
    return JSON.parse(captured._answersByQuestionId);
  } catch {
    return {};
  }
}
function expandFollowUps(template, tier, briefText, captured, coverageByField, answered, answersByQuestionId) {
  const out = [];
  for (const stage of template.stages) {
    for (const parent of stage.questions) {
      for (const fu of parent.followUps ?? []) {
        if (answered.has(fu.id)) continue;
        if (!followUpMatches(fu, tier, briefText, captured, answersByQuestionId)) continue;
        const captureKey = fu.captureAs ?? fu.mapsTo;
        const askWhen = fu.askWhen ?? "missing";
        if (!shouldAskQuestion(askWhen, captureKey, coverageByField)) continue;
        if (fu.captureAs && captured[fu.captureAs]?.trim()) continue;
        out.push({
          stageId: stage.id,
          stageNumber: stage.number,
          stageTitle: stage.title,
          questionId: fu.id,
          prompt: fu.prompt,
          mapsTo: fu.mapsTo,
          captureAs: fu.captureAs,
          askWhen,
          reason: `follow_up:${parent.id}`,
          isFollowUp: true,
          parentQuestionId: parent.id
        });
      }
    }
  }
  return out;
}
function buildInterviewPlan(briefText, template, context = {}) {
  const seed = context.seedBrief ?? briefText;
  const extracted = extractBriefFieldsFromText(seed, template);
  const captured = { ...extracted, ...context.captured ?? {} };
  const answersByQuestionId = {
    ...getAnswersByQuestionId(captured),
    ...context.answersByQuestionId ?? {}
  };
  const answered = new Set(context.answeredQuestionIds ?? []);
  const { tier, reasons } = inferComplexityTier(briefText, template, captured);
  const limits = template.complexity.tiers[tier];
  const coverage = template.briefFields.map(
    (f) => fieldCovered(f.id, briefText, captured, template)
  );
  const coverageByField = new Map(coverage.map((c) => [c.fieldId, c]));
  const candidates = [];
  for (const stage of template.stages) {
    for (const q of stage.questions) {
      if (answered.has(q.id)) continue;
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
        reason: q.askWhen === "always" ? "required_for_tier" : coverageByField.get(q.mapsTo)?.covered ? "gap_or_low_confidence" : "field_missing"
      });
    }
  }
  candidates.push(
    ...expandFollowUps(
      template,
      tier,
      briefText,
      captured,
      coverageByField,
      answered,
      answersByQuestionId
    )
  );
  const priorityFor = (questionId) => {
    for (const stage of template.stages) {
      const direct = stage.questions.find((q) => q.id === questionId);
      if (direct?.priority != null) return direct.priority;
      for (const q of stage.questions) {
        const fu = q.followUps?.find((f) => f.id === questionId);
        if (fu?.priority != null) return fu.priority;
      }
    }
    return 50;
  };
  candidates.sort((a, b) => {
    const pa = priorityFor(a.questionId);
    const pb = priorityFor(b.questionId);
    if (pa !== pb) return pa - pb;
    if (a.isFollowUp !== b.isFollowUp) return a.isFollowUp ? 1 : -1;
    return a.stageNumber - b.stageNumber;
  });
  const minFollowUps = limits.minFollowUpsPerStage ?? 0;
  const followUpCount = candidates.filter((c) => c.isFollowUp).length;
  if (minFollowUps > 0 && followUpCount < minFollowUps) {
    for (const stage of template.stages) {
      for (const q of stage.questions) {
        for (const fu of q.followUps ?? []) {
          if (answered.has(fu.id)) continue;
          if (candidates.some((c) => c.questionId === fu.id)) continue;
          if (!questionAllowedForTier(fu.when.tiers ?? q.tiers, tier)) continue;
          candidates.push({
            stageId: stage.id,
            stageNumber: stage.number,
            stageTitle: stage.title,
            questionId: fu.id,
            prompt: fu.prompt,
            mapsTo: fu.mapsTo,
            askWhen: fu.askWhen ?? "gap",
            reason: `tier_min_follow_up:${tier}`,
            isFollowUp: true,
            parentQuestionId: q.id
          });
          if (candidates.filter((c) => c.isFollowUp).length >= minFollowUps) break;
        }
      }
    }
    candidates.sort((a, b) => priorityFor(a.questionId) - priorityFor(b.questionId));
  }
  const max = limits.maxQuestions;
  const questions = candidates.slice(0, max);
  return {
    tier,
    tierReasons: reasons,
    coverage,
    questions,
    skippedBecauseCovered: candidates.length - Math.min(candidates.length, max)
  };
}
function mergeCapturedBrief(template, seedBrief, answers) {
  const merged = { ...answers };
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
function renderBriefMarkdown(template, captured, tier) {
  const lines = [
    `# ${template.displayName} \u2014 captured brief`,
    "",
    `Template: \`${template.id}\``,
    `Complexity tier: **${tier}**`,
    "",
    "## Fields",
    ""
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
function renderPlanMarkdown(template, captured, tier) {
  const stageLines = template.stages.map((s) => `${s.number}. **${s.title}**${s.skillRef ? ` \u2192 \`${s.skillRef}\`` : ""}`).join("\n");
  const executionLines = [];
  if (template.execution?.enabled) {
    const execStages = template.execution.executeGuidance?.stages ?? [];
    if (execStages.length) {
      executionLines.push(
        "## Template-guided execution (after spec approval)",
        "",
        ...execStages.map(
          (s) => `- **${s.title}**${s.skillRef ? ` (\`${s.skillRef}\`)` : ""}${s.checkpoints?.length ? ` \u2014 checkpoints: ${s.checkpoints.map((c) => c.label).join(", ")}` : ""}`
        ),
        ""
      );
    }
    if (template.execution.requiresPlanApproval !== false) {
      executionLines.push(
        "> Plan approval is required before **/z-spec-create** runs.",
        ""
      );
    }
  }
  return [
    `# ${template.displayName} \u2014 inception plan`,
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
    ...executionLines,
    "## Next steps",
    "",
    `1. Review \`${template.plan.briefArtifact}\` and edit anything that reads wrong.`,
    template.execution?.requiresPlanApproval !== false ? "2. **Approve this plan** (explicit user confirmation) before spec creation." : null,
    `3. Run **${template.plan.handoffCommand}** with the captured brief (or \`@${template.plan.briefArtifact}\`) to generate an engineering spec under your configured specs directory.`,
    template.plan.executionHandoffCommand || template.execution?.enabled ? `4. After the spec is **Ready for Review**, run **${template.plan.executionHandoffCommand ?? "/z-spec-execute"}** and follow the template execution guidance.` : null,
    template.plan.specHint ? `5. ${template.plan.specHint}` : "",
    "",
    "## Handoff payload",
    "",
    "```",
    serializeHandoffSummary(captured),
    "```",
    ""
  ].filter(Boolean).join("\n");
}
function serializeHandoffSummary(captured) {
  return Object.entries(captured).filter(([k]) => !k.startsWith("_")).map(([k, v]) => `${k}: ${v.replace(/\s+/g, " ").trim()}`).join("\n");
}

export {
  buildInterviewPlan,
  mergeCapturedBrief,
  renderBriefMarkdown,
  renderPlanMarkdown
};
