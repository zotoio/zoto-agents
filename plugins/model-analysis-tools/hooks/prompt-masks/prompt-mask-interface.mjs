/**
 * PromptMask interface helpers. Mask packs import this file only — never
 * prompt-mask-lib.mjs — so registry loading cannot cycle through pack modules.
 *
 *   { id, match(path), extractPromptId(path), examples: { accept, reject } }
 */
export const MASK_ID = /^[a-z][a-z0-9-]*$/;

export function definePromptMask(spec) {
  if (!spec || typeof spec !== "object") {
    throw new Error("prompt mask spec is required");
  }
  if (!MASK_ID.test(spec.id || "")) {
    throw new Error(`invalid prompt mask id: ${spec.id}`);
  }
  if (typeof spec.match !== "function") {
    throw new Error(`${spec.id}: match(filePath) is required`);
  }
  if (typeof spec.extractPromptId !== "function") {
    throw new Error(`${spec.id}: extractPromptId(filePath) is required`);
  }
  const examples = spec.examples ?? {};
  return {
    id: spec.id,
    description: spec.description ?? "",
    match: spec.match,
    extractPromptId: spec.extractPromptId,
    examples: {
      accept: Array.isArray(examples.accept) ? examples.accept : [],
      reject: Array.isArray(examples.reject) ? examples.reject : [],
    },
  };
}

/** Convenience: compile a non-global regex into the PromptMask interface. */
export function defineRegexPromptMask({
  id,
  description,
  pattern,
  idGroup = 1,
  examples,
} = {}) {
  if (!(pattern instanceof RegExp) && typeof pattern !== "string") {
    throw new Error(`${id ?? "mask"}: pattern is required`);
  }
  const source = pattern instanceof RegExp ? pattern.source : pattern;
  const flags = pattern instanceof RegExp ? pattern.flags.replaceAll("g", "") : "";
  const compile = () => new RegExp(source, flags);
  return definePromptMask({
    id,
    description,
    match(filePath) {
      if (!filePath || typeof filePath !== "string") return false;
      return compile().test(filePath);
    },
    extractPromptId(filePath) {
      if (!filePath || typeof filePath !== "string") return null;
      return filePath.match(compile())?.[idGroup] ?? null;
    },
    examples,
  });
}

/** Return contract errors: every accept must match+extract, every reject must miss. */
export function assertMaskExamples(mask) {
  const errors = [];
  for (const example of mask.examples.accept) {
    const filePath = example?.path;
    if (!mask.match(filePath)) {
      errors.push(`${mask.id}: accept miss ${filePath}`);
      continue;
    }
    const got = mask.extractPromptId(filePath);
    if (got !== example.id) {
      errors.push(`${mask.id}: extract ${filePath} => ${got} !== ${example.id}`);
    }
  }
  for (const filePath of mask.examples.reject) {
    if (mask.match(filePath)) {
      errors.push(`${mask.id}: reject hit ${filePath}`);
    }
  }
  return errors;
}
