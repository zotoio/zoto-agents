# Paid Asset APIs: Cost and Secrets

Use when: an asset needs a paid API (OpenAI GPT-Image, Gemini Image/TTS/Lyria, Tripo 3D, ElevenLabs).

Provider model tables, batch pricing, Tripo 3D checkpointing and env var names: `providers-and-blender.md`. Studio-wide spend and credential rules: `../../game-director/references/security-and-cost.md`.

## Before the first paid call

- State the per-asset and total estimated cost, then get the user's yes before the first paid API request.
- If the user asked for free/local, or keys are missing, use local tools, Blender `bpy`, or procedural Canvas/Three.js kits.
- Check keys without exposing values: run `../game-director/scripts/probe_credentials.mjs`.

## Mandatory security rules (from audit of upstream asset scripts)

- **Env vars only, NEVER `--api-key` on CLI argv:** secrets passed as command-line arguments leak in process lists (`ps`) and shell history.
- **Never ask the user to paste a secret** into chat.
- **HTTPS-only downloads and sanitized filenames:** validate that every provider-returned download URL uses `https://`, and sanitize every server-returned `task_id` or key before building an output path (`path.resolve().relative_to(out_dir)`).
- **Never auto-source `~/.bashrc` / `~/.zshrc` inside agent scripts** in untrusted workspaces; rely on explicit environment variables injected by the user's shell or secrets manager.
- **Use checkpoints for multi-stage 3D jobs:** record task IDs (never API keys or signed URLs) and inspect the base GLB before spending credits on rigging or retargeting.
