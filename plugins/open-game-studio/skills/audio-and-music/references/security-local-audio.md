# Local Audio Security and Privacy Guardrails

Use when: installing or running a local audio server or model, handling keys, or loading checkpoints.

Audio-specific rules from the audit. Shared credential, spend, licence, loopback, and package-manager rules: `../game-director/references/security-and-cost.md`.

- **Loopback only:** Bind ACE-Step 1.5 to `--host 127.0.0.1` unless `ACESTEP_API_KEY` is explicitly set. Never run ACE-Step v1 `infer-api.py` / `trainer-api.py` (hardcoded unauthenticated `0.0.0.0:8000` + arbitrary `output_path` write) or `kokoro/demo/app.py` (hardcoded unauthenticated `0.0.0.0:40001`). Never pass `--share` to Gradio UIs.
- **Secrets in env vars only:** Set `ACESTEP_API_KEY` and `HF_TOKEN` via environment variables; never write plaintext keys to `.claude/skills/acestep/scripts/config.json` or CLI `--api-key`.
- **Safe model & checkpoint loading:** Kokoro explicitly uses `torch.load(..., weights_only=True)` with zero `trust_remote_code`. ACE-Step 1.5/v1 use `trust_remote_code=True` and pickle loaders in training/v1 paths — pin official Hugging Face revisions, cache models locally, and never load untrusted third-party `.pt`/`.ckpt` files.
- **Authoring-time `espeak-ng` GPL separation:** Kokoro's optional OOD/non-English fallback invokes system `espeak-ng` (**GPL-3.0**) as an external authoring tool. Generating `.wav` files at build/authoring time is safe for commercial games; never statically link `espeak-ng` into a proprietary game binary.
- **Audit `kokoro-js` in Node:** `jsfxr@1.4.1` has **0** dependencies and **0** advisories; `kokoro-js@1.2.1` pulls `@huggingface/transformers` -> `onnxruntime-node` (`tar`/`sharp` advisories in Node). Prefer Python `kokoro` to bake static `.ogg`/`.mp3` lines at authoring time, or run `kokoro-js` browser-only (WebGPU/WASM) with audited lockfile overrides.
- **Avoid ACE-Step upstream `acestep-simplemv/scripts/render.mjs`:** Interpolates `--audio` paths into `execSync` (command injection).
