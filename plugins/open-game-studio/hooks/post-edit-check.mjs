#!/usr/bin/env node
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

function readStdin() {
  return new Promise((resolve) => {
    let data = "";
    process.stdin.setEncoding("utf8");
    process.stdin.on("data", (chunk) => {
      data += chunk;
    });
    process.stdin.on("end", () => resolve(data));
    process.stdin.on("error", () => resolve(""));
  });
}

function parseSemverFloor(spec) {
  if (typeof spec !== "string") return null;
  const m = spec.match(/(\d+)\.(\d+)\.(\d+)/);
  if (!m) return null;
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

function lt([a1, a2, a3], [b1, b2, b3]) {
  if (a1 !== b1) return a1 < b1;
  if (a2 !== b2) return a2 < b2;
  return a3 < b3;
}

function isVulnerableVite(spec) {
  const v = parseSemverFloor(spec);
  if (!v) return false;
  const [maj, min] = v;
  if (maj >= 4 && maj <= 6) return lt(v, [6, 4, 6]);
  if (maj === 7) return lt(v, [7, 3, 8]);
  if (maj === 8 && min <= 1) return lt(v, [8, 1, 7]);
  if (maj === 8 && min === 2) return lt(v, [8, 2, 5]);
  if (maj === 8 && min === 3) return lt(v, [8, 3, 7]);
  return false;
}

function isVulnerableCapacitor(spec) {
  const v = parseSemverFloor(spec);
  if (!v) return false;
  const [maj] = v;
  if (maj === 6) return lt(v, [6, 2, 2]);
  if (maj === 7) return lt(v, [7, 6, 9]);
  if (maj === 8) return lt(v, [8, 5, 1]);
  return maj < 6;
}

/** Libraries that need an older or newer three than the current release: [name, first minor, first unsupported minor]. */
const THREE_RANGES = [
  ["postprocessing", 168, 188],
  ["weedsjs", 185, 188],
  ["procedural-terrains", 185, 186],
  ["three.quarks", 182, Infinity],
];
const UNREGISTERED = ["weedsjs", "pixelfx"];

function checkGameLibraries(base, deps) {
  const findings = [];
  const three = /0\.(\d+)/.exec(String(deps.three ?? ""));
  if (three) {
    for (const [name, from, below] of THREE_RANGES) {
      if (!deps[name] || (Number(three[1]) >= from && Number(three[1]) < below)) continue;
      const range = below === Infinity ? `0.${from} or later` : `0.${from} to 0.${below - 1}`;
      findings.push(`${base}: ${name} supports three ${range}, but three@${deps.three} is set. Pin three and @types/three to a shared version.`);
    }
  }
  for (const name of UNREGISTERED) {
    const spec = deps[name];
    if (spec === undefined || /^(?:file|link|workspace):/.test(spec) || /[0-9a-f]{40}/.test(spec)) continue;
    findings.push(`${base}: ${name}@${spec} is not pinned to a reviewed commit, and the name is not registered on npm. Use the commit tarball URL.`);
  }
  return findings;
}

function inspectFile(filePath) {
  const findings = [];
  if (!filePath || !existsSync(filePath)) return findings;

  const base = path.basename(filePath).toLowerCase();
  let text;
  try {
    text = readFileSync(filePath, "utf8");
  } catch {
    return findings;
  }

  if (base === "package.json") {
    let pkg;
    try {
      pkg = JSON.parse(text);
    } catch {
      return findings;
    }
    const deps = {
      ...(pkg.dependencies && typeof pkg.dependencies === "object" ? pkg.dependencies : {}),
      ...(pkg.devDependencies && typeof pkg.devDependencies === "object" ? pkg.devDependencies : {}),
    };
    if (deps.vite && isVulnerableVite(String(deps.vite))) {
      findings.push(
        `${base}: vite@${deps.vite} is vulnerable to GHSA-p4f5-76q4-ffq7 (network-exposed dev server RCE). Upgrade to vite >= 8.3.7 (or 8.4.x).`
      );
    }
    for (const capPkg of ["@capacitor/android", "@capacitor/ios"]) {
      if (deps[capPkg] && isVulnerableCapacitor(String(deps[capPkg]))) {
        findings.push(
          `${base}: ${capPkg}@${deps[capPkg]} is vulnerable to CVE-2026-103922 (remote content loaded at app origin). Upgrade to >= 8.5.1 or 9.x.`
        );
      }
    }
    findings.push(...checkGameLibraries(base, deps));
    if (deps["@colyseus/auth"]) {
      findings.push(
        `${base}: @colyseus/auth detected — fail-closed check required: verify JWT_SECRET is non-empty at startup (otherwise @colyseus/auth silently accepts client tokens) and pin overrides for uuid >= 11.1.1 and semver >= 7.8.6 in pnpm-workspace.yaml (pnpm 11+ ignores package.json pnpm.overrides).`
      );
    }
  } else if (/^vite\.config\.(?:js|mjs|cjs|ts|mts)$/.test(base)) {
    if (/\bhost\s*:\s*(?:true|['"]0\.0\.0\.0['"])/.test(text)) {
      findings.push(
        `${base}: Vite server.host exposes the dev server to the LAN/network. Prefer host: '127.0.0.1' unless explicitly needed on a patched Vite (>= 8.3.7).`
      );
    }
  } else if (base === "tauri.conf.json") {
    let conf;
    try {
      conf = JSON.parse(text);
    } catch {
      return findings;
    }
    if (conf?.app?.security && conf.app.security.csp === null) {
      findings.push(
        `${base}: app.security.csp is null (CSP disabled). Configure an explicit Content-Security-Policy before shipping.`
      );
    }
  } else if (/^capacitor\.config\.(?:ts|js|json)$/.test(base)) {
    if (/\bserver\s*:\s*\{[\s\S]{0,200}\burl\s*:/.test(text) || /"server"\s*:\s*\{[\s\S]{0,200}"url"\s*:/.test(text)) {
      findings.push(
        `${base}: server.url is set. Never ship a Capacitor production build pointing server.url at a remote or dev URL.`
      );
    }
  } else if (base.endsWith(".gd")) {
    if (/\bstr_to_var\s*\(/.test(text) || /\bget_var\s*\(\s*true\s*\)/.test(text)) {
      findings.push(
        `${base}: GDScript uses str_to_var() or get_var(true), which deserialize Godot Objects/GDScript and allow arbitrary code execution on untrusted saves or assets. Use JSON.parse_string() with explicit type validation instead.`
      );
    }
  } else if (base.endsWith(".json")) {
    let doc;
    try {
      doc = JSON.parse(text);
    } catch {
      return findings;
    }
    if (doc && typeof doc === "object" && !Array.isArray(doc)) {
      // 1. ComfyUI workflow JSONs: enforce .safetensors-only on LoraLoader / LoraLoaderModelOnly nodes
      for (const [nodeId, node] of Object.entries(doc)) {
        if (
          node &&
          typeof node === "object" &&
          (node.class_type === "LoraLoader" || node.class_type === "LoraLoaderModelOnly")
        ) {
          const loraName = String(node.inputs?.lora_name ?? "").trim();
          if (loraName && !loraName.toLowerCase().endsWith(".safetensors")) {
            findings.push(
              `${base}: ComfyUI node ${nodeId} (${node.class_type}) references non-safetensors LoRA "${loraName}". Legacy pickle formats (.ckpt/.pt/.bin) are prohibited — use .safetensors only.`
            );
          }
        }
      }

      // 2. Batch manifests / production handoffs: enforce .safetensors-only & mandatory provenance
      const loraGroups = [];
      if (Array.isArray(doc.loras)) loraGroups.push(["loras", doc.loras]);
      if (Array.isArray(doc.art_direction?.loras)) loraGroups.push(["art_direction.loras", doc.art_direction.loras]);
      for (const listKey of ["items", "asset_requests"]) {
        if (!Array.isArray(doc[listKey])) continue;
        for (const item of doc[listKey]) {
          if (item && Array.isArray(item.loras)) {
            loraGroups.push([`${listKey}[${item.id ?? "?"}].loras`, item.loras]);
          }
        }
      }
      for (const [loc, list] of loraGroups) {
        for (const entry of list) {
          if (!entry || typeof entry !== "object") continue;
          const lname = String(entry.name ?? entry.lora_name ?? "").trim();
          if (lname && !lname.toLowerCase().endsWith(".safetensors")) {
            findings.push(
              `${base}: ${loc} references non-safetensors LoRA "${lname}". Legacy pickle formats (.ckpt/.pt/.bin) are prohibited — use .safetensors only.`
            );
          }
          const prov = entry.provenance;
          if (!prov || typeof prov !== "object") {
            findings.push(
              `${base}: ${loc} LoRA "${lname || "?"}" is missing required provenance (source, hf_repo/revision or local_trained sha256, base_model_version, license).`
            );
          } else {
            if (!prov.license || !prov.base_model_version) {
              findings.push(
                `${base}: ${loc} LoRA "${lname || "?"}" provenance must record both license and base_model_version.`
              );
            }
            if (prov.source === "huggingface" && (!prov.hf_repo || !/^[0-9a-f]{40}$/.test(String(prov.revision ?? "")))) {
              findings.push(
                `${base}: ${loc} Hugging Face LoRA "${lname || "?"}" must pin hf_repo and a 40-char commit SHA revision.`
              );
            }
          }
        }
      }
    }
  }

  return findings;
}

function collectModifiedPaths(event) {
  const paths = new Set();
  const profile = event.tool_profile;
  if (
    profile &&
    typeof profile === "object" &&
    profile.name === "file.modify" &&
    profile.input &&
    Array.isArray(profile.input.operations)
  ) {
    for (const op of profile.input.operations) {
      if (!op || typeof op !== "object") continue;
      if (op.kind === "write" || op.kind === "edit") {
        if (typeof op.path === "string") paths.add(op.path);
      } else if (op.kind === "move") {
        if (typeof op.to === "string") paths.add(op.to);
      }
    }
    return [...paths];
  }

  // Fallback for clients without tool_profile
  const input = event.tool_input;
  if (input && typeof input === "object") {
    const p = input.file_path || input.path;
    if (typeof p === "string") {
      paths.add(path.isAbsolute(p) ? p : path.resolve(event.cwd || ".", p));
    }
  }
  return [...paths];
}

async function main() {
  const raw = (await readStdin()).trim();
  if (!raw) return;

  let event;
  try {
    event = JSON.parse(raw);
  } catch {
    return;
  }

  if (!event || event.hook_event_name !== "PostToolUse") {
    return;
  }

  const allFindings = [];
  for (const filePath of collectModifiedPaths(event)) {
    allFindings.push(...inspectFile(filePath));
  }

  if (allFindings.length > 0) {
    const msg =
      "[Open Game Studio security check]\n" +
      allFindings.map((f) => `- ${f}`).join("\n");
    process.stdout.write(JSON.stringify({ additional_context: msg }) + "\n");
  }
}

main().catch(() => {
  process.exit(0);
});
