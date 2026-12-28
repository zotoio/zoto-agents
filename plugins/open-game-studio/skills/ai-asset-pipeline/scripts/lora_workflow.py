#!/usr/bin/env python3
"""Helper CLI for D20 ComfyUI LoRA workflows, validation, provenance tables, and training configs.

Strictly enforces .safetensors-only LoRA weights, base checkpoint compatibility checks,
and mandatory licence/provenance metadata. Zero third-party Python dependencies.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path
from typing import Any

SCRIPT_DIR = Path(__file__).resolve().parent
SKILL_DIR = SCRIPT_DIR.parent
sys.path.insert(0, str(SKILL_DIR))

from local_gpu.adapters.comfy_stages import (  # noqa: E402
    ALLOWED_WORKFLOW_TEMPLATES,
    prepare_comfy_workflow,
)
from local_gpu.lora import (  # noqa: E402
    SUPPORTED_BASE_MODELS,
    get_lora_preset,
    inspect_safetensors_header,
    load_lora_presets,
    merge_lora_stacks,
    summarize_lora_provenance,
    validate_lora_stack,
)
from local_gpu.upstream.paths import comfy_models_dir  # noqa: E402

SAFE_SLUG_RE = re.compile(r"^[a-z0-9][a-z0-9_-]{0,62}$")

_TRAINER_BASE_MODELS: dict[str, dict[str, str]] = {
    "flux2_klein": {
        "hf_repo": "Comfy-Org/Flux-2-Klein-4B",
        "ai_toolkit_arch": "flux2_klein",
        "sd_scripts_entrypoint": "flux_train_network.py",
        "license": "Apache-2.0",
    },
    "flux1": {
        "hf_repo": "black-forest-labs/FLUX.1-schnell",
        "ai_toolkit_arch": "flux",
        "sd_scripts_entrypoint": "flux_train_network.py",
        "license": "Apache-2.0 (FLUX.1-schnell) / Non-Commercial (FLUX.1-dev)",
    },
    "sdxl": {
        "hf_repo": "stabilityai/stable-diffusion-xl-base-1.0",
        "ai_toolkit_arch": "sdxl",
        "sd_scripts_entrypoint": "sdxl_train_network.py",
        "license": "CreativeML OpenRAIL++-M",
    },
    "z_image_turbo": {
        "hf_repo": "Comfy-Org/Z-Image-Turbo",
        "ai_toolkit_arch": "z_image",
        "sd_scripts_entrypoint": "flux_train_network.py",
        "license": "Apache-2.0",
    },
}


def _read_json(path: Path) -> Any:
    return json.loads(path.read_text(encoding="utf-8"))


def _extract_loras_from_doc(doc: Any) -> list[dict[str, Any]]:
    if isinstance(doc, list):
        return doc
    if isinstance(doc, dict):
        if isinstance(doc.get("loras"), list):
            return doc["loras"]
        if isinstance(doc.get("art_direction"), dict) and isinstance(doc["art_direction"].get("loras"), list):
            return doc["art_direction"]["loras"]
    raise ValueError("Expected a JSON array of LoRA specs or an object with a 'loras' array")


def cmd_list_presets(_ns: argparse.Namespace) -> int:
    data = load_lora_presets(SKILL_DIR)
    print(json.dumps(data, indent=2))
    return 0


def cmd_validate(ns: argparse.Namespace) -> int:
    loras_dir = Path(ns.loras_dir).resolve() if ns.loras_dir else comfy_models_dir("loras")
    all_errors: list[str] = []
    all_warnings: list[str] = []
    checked_count = 0

    if ns.loras:
        loras = _extract_loras_from_doc(_read_json(Path(ns.loras)))
        errs, warns = validate_lora_stack(
            loras,
            expected_base_model=ns.base_model,
            loras_dir=loras_dir,
            check_disk=ns.check_disk,
        )
        all_errors.extend(errs)
        all_warnings.extend(warns)
        checked_count = len(loras)
    elif ns.manifest:
        doc = _read_json(Path(ns.manifest))
        top_loras = doc.get("loras") or (doc.get("art_direction") or {}).get("loras") or []
        if top_loras:
            errs, warns = validate_lora_stack(
                top_loras,
                expected_base_model=ns.base_model,
                loras_dir=loras_dir,
                check_disk=ns.check_disk,
            )
            all_errors.extend(errs)
            all_warnings.extend(warns)
            checked_count += len(top_loras)
        items = doc.get("items") or doc.get("asset_requests") or []
        for item in items:
            effective = merge_lora_stacks(top_loras, item.get("loras"))
            if not effective:
                continue
            errs, warns = validate_lora_stack(
                effective,
                expected_base_model=ns.base_model,
                loras_dir=loras_dir,
                check_disk=ns.check_disk,
            )
            all_errors.extend(f"item:{item.get('id', '?')}:{e}" for e in errs)
            all_warnings.extend(f"item:{item.get('id', '?')}:{w}" for w in warns)
            checked_count += len(item.get("loras") or [])
    else:
        print(json.dumps({"ok": False, "error": "Provide --loras or --manifest"}), file=sys.stderr)
        return 2

    # Deduplicate preserving order
    errors = list(dict.fromkeys(all_errors))
    warnings = list(dict.fromkeys(all_warnings))
    report = {
        "ok": not errors,
        "checked_loras": checked_count,
        "errors": errors,
        "warnings": warnings,
    }
    print(json.dumps(report, indent=2))
    return 0 if report["ok"] else 1


def cmd_build_workflow(ns: argparse.Namespace) -> int:
    loras = _extract_loras_from_doc(_read_json(Path(ns.loras))) if ns.loras else []
    preset = get_lora_preset(SKILL_DIR, ns.preset) if ns.preset else None
    if ns.preset and preset is None:
        print(json.dumps({"ok": False, "error": f"Unknown lora preset: {ns.preset}"}), file=sys.stderr)
        return 2

    workflow, errors, warnings = prepare_comfy_workflow(
        ns.template,
        positive=ns.positive,
        negative=ns.negative,
        seed=ns.seed,
        resolution_px=ns.size,
        loras=loras,
        preset=preset,
        check_disk=ns.check_disk,
    )
    if errors:
        print(json.dumps({"ok": False, "errors": errors, "warnings": warnings}, indent=2), file=sys.stderr)
        return 1

    rendered = json.dumps(workflow, indent=2) + "\n"
    if ns.out:
        out_path = Path(ns.out)
        out_path.parent.mkdir(parents=True, exist_ok=True)
        out_path.write_text(rendered, encoding="utf-8")
        print(
            json.dumps(
                {
                    "ok": True,
                    "out": str(out_path),
                    "template": ns.template,
                    "loras": summarize_lora_provenance(loras),
                    "warnings": warnings,
                },
                indent=2,
            )
        )
    else:
        print(rendered, end="")
    return 0


def cmd_inspect_safetensors(ns: argparse.Namespace) -> int:
    info = inspect_safetensors_header(Path(ns.path), compute_sha256=ns.sha256)
    print(json.dumps(info, indent=2))
    return 0 if info.get("ok") else 1


def cmd_provenance_table(ns: argparse.Namespace) -> int:
    doc = _read_json(Path(ns.manifest))
    rows: list[dict[str, Any]] = []
    if isinstance(doc.get("lora_provenance"), list):
        rows = doc["lora_provenance"]
    else:
        top = doc.get("loras") or (doc.get("art_direction") or {}).get("loras") or []
        seen: set[tuple[str, str, str]] = set()
        candidates: list[dict[str, Any]] = list(top)
        for item in doc.get("items") or doc.get("asset_requests") or []:
            candidates.extend(item.get("loras") or [])
        for r in summarize_lora_provenance(candidates):
            key = (str(r.get("name")), str(r.get("hf_repo") or r.get("training_run") or ""), str(r.get("revision") or r.get("sha256") or ""))
            if key not in seen:
                seen.add(key)
                rows.append(r)

    if ns.format == "json":
        print(json.dumps({"ok": True, "count": len(rows), "loras": rows}, indent=2))
        return 0

    lines = [
        "| LoRA (`.safetensors`) | Role | Base Model | Strength (M/C) | Trigger Words | Source / Revision | License |",
        "| --- | --- | --- | --- | --- | --- | --- |",
    ]
    for r in rows:
        triggers = ", ".join(f"`{t}`" for t in (r.get("trigger_words") or [])) or "—"
        if r.get("source") == "huggingface":
            rev = str(r.get("revision") or "")
            src = f"`{r.get('hf_repo')}` @ `{rev[:12]}`"
        else:
            ref = r.get("training_run") or str(r.get("sha256") or "")[:12]
            src = f"local_trained (`{ref}`)"
        strengths = f"`{r.get('strength_model')}` / `{r.get('strength_clip')}`"
        base = f"`{r.get('base_model')}` ({r.get('base_model_version')})"
        lines.append(
            f"| `{r.get('name')}` | `{r.get('role')}` | {base} | {strengths} | {triggers} | {src} | {r.get('license')} |"
        )
    print("\n".join(lines))
    return 0


def cmd_train_config(ns: argparse.Namespace) -> int:
    if not SAFE_SLUG_RE.match(ns.name):
        print(json.dumps({"ok": False, "error": f"Unsafe LoRA slug: {ns.name!r}"}), file=sys.stderr)
        return 2
    base_info = _TRAINER_BASE_MODELS[ns.base_model]
    dataset_dir = str(Path(ns.dataset))
    output_dir = str(Path(ns.output_dir))

    if ns.trainer == "ai-toolkit":
        yaml_text = (
            "# Generated by D20 lora_workflow.py — .safetensors only, headless CLI recommended\n"
            f"# Trainer: ostris/ai-toolkit (MIT) | Base license: {base_info['license']}\n"
            "job: extension\n"
            "config:\n"
            f"  name: {ns.name}\n"
            "  process:\n"
            "    - type: sd_trainer\n"
            f"      training_folder: {json.dumps(output_dir)}\n"
            "      device: cuda:0\n"
            f"      trigger_word: {json.dumps(ns.trigger)}\n"
            "      network:\n"
            "        type: lora\n"
            f"        linear: {ns.rank}\n"
            f"        linear_alpha: {ns.alpha}\n"
            "      save:\n"
            "        dtype: bf16\n"
            "        save_every: 250\n"
            "        max_step_saves_to_keep: 4\n"
            "        push_to_hub: false\n"
            "      datasets:\n"
            f"        - folder_path: {json.dumps(dataset_dir)}\n"
            "          caption_ext: txt\n"
            "          caption_dropout_rate: 0.05\n"
            "          resolution: [512, 768, 1024]\n"
            "      train:\n"
            "        batch_size: 1\n"
            f"        steps: {ns.steps}\n"
            "        gradient_accumulation_steps: 1\n"
            "        train_unet: true\n"
            "        train_text_encoder: false\n"
            "        gradient_checkpointing: true\n"
            "        optimizer: adamw8bit\n"
            "        lr: 1e-4\n"
            "        dtype: bf16\n"
            "      model:\n"
            f"        name_or_path: {json.dumps(base_info['hf_repo'])}\n"
            f"        arch: {json.dumps(base_info['ai_toolkit_arch'])}\n"
            "        quantize: true\n"
        )
        content = yaml_text
    else:
        entrypoint = base_info["sd_scripts_entrypoint"]
        cli_cmd = [
            "accelerate",
            "launch",
            "--num_cpu_threads_per_process",
            "2",
            entrypoint,
            f"--pretrained_model_name_or_path={base_info['hf_repo']}",
            f"--train_data_dir={dataset_dir}",
            f"--output_dir={output_dir}",
            f"--output_name={ns.name}",
            "--save_model_as=safetensors",
            "--save_precision=bf16",
            "--mixed_precision=bf16",
            f"--network_dim={ns.rank}",
            f"--network_alpha={ns.alpha}",
            "--network_module=networks.lora",
            f"--max_train_steps={ns.steps}",
            "--learning_rate=1e-4",
            "--optimizer_type=AdamW8bit",
            "--resolution=1024,1024",
            "--enable_bucket",
            "--cache_latents",
            "--gradient_checkpointing",
            "--run_control",
        ]
        payload = {
            "trainer": "kohya-ss/sd-scripts",
            "license": "Apache-2.0",
            "base_model": ns.base_model,
            "base_model_license": base_info["license"],
            "output_format": "safetensors",
            "trigger_word": ns.trigger,
            "command": cli_cmd,
            "post_hoc_ema_note": "Optional: merge final checkpoints via networks/lora_post_hoc_ema.py (safetensors only).",
        }
        content = json.dumps(payload, indent=2) + "\n"

    if ns.out:
        out_path = Path(ns.out)
        out_path.parent.mkdir(parents=True, exist_ok=True)
        out_path.write_text(content, encoding="utf-8")
        print(json.dumps({"ok": True, "trainer": ns.trainer, "out": str(out_path)}, indent=2))
    else:
        print(content, end="")
    return 0


def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(description=__doc__)
    sub = p.add_subparsers(dest="cmd", required=True)

    sub.add_parser("list-presets", help="List curated style & asset LoRA presets as JSON")

    v = sub.add_parser("validate", help="Validate LoRA specs/manifest (.safetensors only + provenance)")
    v.add_argument("--loras", help="Path to JSON array (or object with loras[]) of LoRA specs")
    v.add_argument("--manifest", help="Path to batch manifest or production handoff JSON")
    v.add_argument("--base-model", choices=sorted(SUPPORTED_BASE_MODELS))
    v.add_argument("--loras-dir", help="Override ComfyUI models/loras directory for --check-disk")
    v.add_argument("--check-disk", action="store_true", help="Verify files exist, parse headers, and check sha256")

    b = sub.add_parser("build-workflow", help="Patch a ComfyUI API workflow template with single/stacked LoRAs")
    b.add_argument("--template", required=True, choices=sorted(ALLOWED_WORKFLOW_TEMPLATES))
    b.add_argument("--loras", help="Path to JSON LoRA stack spec")
    b.add_argument("--preset", help="Optional preset id from references/lora-presets.json")
    b.add_argument("--positive", default="stylized game asset concept, readable silhouette")
    b.add_argument("--negative", default="blurry, watermark, text")
    b.add_argument("--seed", type=int, default=42)
    b.add_argument("--size", type=int, default=1024)
    b.add_argument("--check-disk", action="store_true")
    b.add_argument("--out", help="Output path for patched ComfyUI API workflow JSON")

    i = sub.add_parser("inspect-safetensors", help="Inspect safetensors JSON header without loading weights")
    i.add_argument("path", help="Path to .safetensors file")
    i.add_argument("--sha256", action="store_true", help="Also compute SHA-256 digest")

    pt = sub.add_parser("provenance-table", help="Emit Markdown or JSON LoRA provenance table")
    pt.add_argument("--manifest", required=True, help="Path to batch manifest, handoff, or batch-result.json")
    pt.add_argument("--format", choices=["markdown", "json"], default="markdown")

    tc = sub.add_parser("train-config", help="Generate hardened .safetensors-only LoRA training config")
    tc.add_argument("--trainer", required=True, choices=["ai-toolkit", "sd-scripts"])
    tc.add_argument("--base-model", required=True, choices=sorted(SUPPORTED_BASE_MODELS))
    tc.add_argument("--dataset", required=True, help="Directory with 10-20 captioned concept frames")
    tc.add_argument("--trigger", required=True, help="Unique rare trigger token (e.g. ogs_woolfelt)")
    tc.add_argument("--name", required=True, help="Output LoRA slug (lowercase alphanumeric/_/-)")
    tc.add_argument("--output-dir", default="work/lora-training", help="Training output directory")
    tc.add_argument("--rank", type=int, default=16)
    tc.add_argument("--alpha", type=int, default=16)
    tc.add_argument("--steps", type=int, default=1200)
    tc.add_argument("--out", help="Write config to file instead of stdout")

    return p


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    ns = parser.parse_args(argv if argv is not None else sys.argv[1:])
    dispatch = {
        "list-presets": cmd_list_presets,
        "validate": cmd_validate,
        "build-workflow": cmd_build_workflow,
        "inspect-safetensors": cmd_inspect_safetensors,
        "provenance-table": cmd_provenance_table,
        "train-config": cmd_train_config,
    }
    return dispatch[ns.cmd](ns)


if __name__ == "__main__":
    raise SystemExit(main())
