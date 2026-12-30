# Credentials, Cost, Licences, and Security Contract

Use when: a task needs an API key, a paid asset or model call, a model download, a local server, an editor MCP, or a publish step.

## Probe credentials safely

Read presence only. Never read secret values, and never source untrusted shell rc files:

```bash
node <this-skill-dir>/scripts/probe_credentials.mjs
```

It inspects `process.env` only and prints `KEY=SET` or `KEY=MISSING`.

## Confirm before spending

State an estimated cost and get explicit user approval before the first paid image, 3D, audio, or other API call. Secrets stay in environment variables, never in CLI flags, plaintext config files, or committed files.

## Confirm before a model licence

Model weights and LoRAs can have different terms from their code. Show the user the terms before downloading. LoRAs are strictly `.safetensors`-only, with a pinned repo and commit SHA (or a local hash), base model version, and licence recorded in manifests and reports. Legacy `.ckpt`, `.pt`, or `.bin` pickle formats are prohibited.

## Confirm before publishing

Never run a live `butler push`, store upload, or public release without a passing dry-run or preview and explicit user approval. **Never publish or push images to Docker Hub.**

## Keep local servers on loopback

Bind Vite (`127.0.0.1`), ACE-Step (`127.0.0.1:8001`), Kimodo (`SERVER_NAME=127.0.0.1`), Unity MCP (`127.0.0.1:8080` or `stdio`), Unreal EngineWire (`127.0.0.1:3000`, remote tunnel off), and local Gradio model UIs to localhost. Never use `--share`. Require `vite >= 8.3.7` and `ACESTEP_API_KEY` before any non-loopback bind.

## Ask before connecting to editor MCPs or running outside code

Blender MCP, Unity MCP, Unreal EngineWire MCP, and Genex Desktop native plugins execute code inside live user tools. Save the user's work and get explicit approval first.

## Package manager and patched runtimes

Use `pnpm` for JavaScript dependencies and install current patched stable versions: `vite >= 8.3.7`, `@capacitor/android|ios >= 8.5.1` or `9.x`, Tauri `>= 2.11.1`. Prefer current stable versions of new packages.

## Security scans before shipping

```bash
pnpm run scan-secrets
pnpm run scan:agent-surface
```

Also run dependency audits and the shipping checks in `../../package-and-ship/SKILL.md` (strict CSP, capabilities, `server.url` stripped, no `VITE_`-prefixed secrets).
