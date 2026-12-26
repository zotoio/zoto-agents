/**
 * The subset of JSON Schema 2020-12 this repository uses, with no dependencies. An unsupported keyword
 * throws, so a schema can never look enforced when it is not.
 */
const ANNOTATIONS = new Set(["$schema", "$defs", "$id", "title", "description"]);

const typeOf = (v) => (v === null ? "null" : Array.isArray(v) ? "array" : typeof v);

const CHECKS = {
  type: (v, want) => typeOf(v) === want || `must be ${want}, got ${typeOf(v)}`,
  const: (v, want) => v === want || `must be ${JSON.stringify(want)}`,
  enum: (v, list) => list.includes(v) || `must be one of ${list.join(", ")}`,
  pattern: (v, re) => typeof v !== "string" || new RegExp(re, "u").test(v) || `must match ${re}`,
  minLength: (v, n) => typeof v !== "string" || [...v].length >= n || `must have at least ${n} character(s)`,
  minimum: (v, n) => typeof v !== "number" || v >= n || `must be at least ${n}`,
  minItems: (v, n) => !Array.isArray(v) || v.length >= n || `must have at least ${n} item(s)`,
  uniqueItems: (v, on) => !on || !Array.isArray(v) || new Set(v.map((x) => JSON.stringify(x))).size === v.length || "must not repeat items",
};

export function validateSchema(value, schema, root = schema, at = "$") {
  const problems = [];
  for (const [keyword, rule] of Object.entries(schema)) {
    if (ANNOTATIONS.has(keyword)) continue;
    if (keyword === "$ref") {
      const name = /^#\/\$defs\/([^/]+)$/.exec(rule)?.[1];
      if (!root.$defs?.[name]) throw new Error(`unsupported $ref ${rule}`);
      problems.push(...validateSchema(value, root.$defs[name], root, at));
    } else if (keyword in CHECKS) {
      const result = CHECKS[keyword](value, rule);
      if (result !== true) problems.push(`${at} ${result}`);
    } else if (keyword === "required") {
      if (typeOf(value) === "object") for (const k of rule) if (!Object.hasOwn(value, k)) problems.push(`${at} is missing "${k}"`);
    } else if (keyword === "properties") {
      if (typeOf(value) === "object")
        for (const [k, sub] of Object.entries(rule)) if (Object.hasOwn(value, k)) problems.push(...validateSchema(value[k], sub, root, `${at}.${k}`));
    } else if (keyword === "additionalProperties") {
      if (rule !== false) throw new Error("only additionalProperties: false is supported");
      if (typeOf(value) === "object")
        for (const k of Object.keys(value)) if (!Object.hasOwn(schema.properties ?? {}, k)) problems.push(`${at} has unknown field "${k}"`);
    } else if (keyword === "items") {
      if (Array.isArray(value)) value.forEach((v, i) => problems.push(...validateSchema(v, rule, root, `${at}[${i}]`)));
    } else {
      throw new Error(`unsupported schema keyword "${keyword}" at ${at}`);
    }
  }
  return problems;
}
