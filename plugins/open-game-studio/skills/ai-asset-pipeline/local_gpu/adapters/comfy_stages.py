"""ComfyUI-backed 2D stages (Z-Image-Turbo, FLUX.2 klein, SDXL, single & stacked LoRAs)."""

from __future__ import annotations

import json
import os
import shutil
import time
import uuid
from pathlib import Path
from typing import Any

from ..comfy_server import comfyui_server
from ..http_loopback import request_json
from ..lora import (
    get_lora_preset,
    infer_workflow_base_model,
    inject_lora_stack,
    summarize_lora_provenance,
    validate_lora_stack,
)
from ..upstream.paths import comfy_models_dir, comfyui_input_dir, comfyui_output_dir
from .base import AdapterContext, StageOutput
from .reuse import mock_fixture, try_existing_image

ALLOWED_WORKFLOW_TEMPLATES = frozenset(
    {
        "z_image_turbo",
        "flux2_klein_edit",
        "flux_lora_concept",
        "sdxl_lora_concept",
        "turntable_lora_sheet",
    }
)

_BASE_MODEL_DEFAULT_TEMPLATE: dict[str, str] = {
    "z_image_turbo": "z_image_turbo",
    "flux2_klein": "flux_lora_concept",
    "flux1": "flux_lora_concept",
    "sdxl": "sdxl_lora_concept",
}

_TEMPLATE_MODEL_LABEL: dict[str, str] = {
    "z_image_turbo": "Z-Image-Turbo",
    "flux2_klein_edit": "FLUX.2-klein-4B",
    "flux_lora_concept": "FLUX.2-klein-4B",
    "sdxl_lora_concept": "SDXL-1.0",
    "turntable_lora_sheet": "FLUX.2-klein-4B",
}


def comfy_base(ctx: AdapterContext) -> str:
    host = os.environ.get("COMFYUI_HOST", ctx.pins.get("defaults", {}).get("comfyui_host", "127.0.0.1"))
    port = int(os.environ.get("COMFYUI_PORT", ctx.pins.get("defaults", {}).get("comfyui_port", 8188)))
    return f"http://{host}:{port}"


def load_workflow_template(name: str) -> dict[str, Any]:
    key = name[:-len(".api.json")] if name.endswith(".api.json") else name
    if key not in ALLOWED_WORKFLOW_TEMPLATES:
        raise ValueError(f"Unknown ComfyUI workflow template: {name!r}")
    tpl_dir = Path(__file__).resolve().parents[1] / "comfy_workflows"
    path = tpl_dir / f"{key}.api.json"
    return json.loads(path.read_text(encoding="utf-8"))


def patch_text_encode(workflow: dict[str, Any], positive: str, negative: str | None) -> None:
    for node in workflow.values():
        if not isinstance(node, dict):
            continue
        if node.get("class_type") == "CLIPTextEncode":
            title = (node.get("_meta") or {}).get("title", "").lower()
            if "negative" in title and negative:
                node.setdefault("inputs", {})["text"] = negative
            elif positive and "negative" not in title:
                node.setdefault("inputs", {})["text"] = positive


def patch_seed(workflow: dict[str, Any], seed: int) -> None:
    for node in workflow.values():
        if isinstance(node, dict) and node.get("class_type") == "KSampler":
            node.setdefault("inputs", {})["seed"] = seed


def patch_latent_resolution(workflow: dict[str, Any], px: int) -> None:
    side = max(512, min(2048, int(px)))
    for node in workflow.values():
        if isinstance(node, dict) and node.get("class_type") == "EmptyLatentImage":
            node.setdefault("inputs", {})["width"] = side
            node.setdefault("inputs", {})["height"] = side


def stage_comfy_input(image: Path) -> str:
    comfyui_input_dir().mkdir(parents=True, exist_ok=True)
    name = f"ogs_{uuid.uuid4().hex[:12]}_{image.name}"
    shutil.copy2(image, comfyui_input_dir() / name)
    return name


def queue_and_wait(base: str, workflow: dict[str, Any], timeout_s: int = 600) -> dict[str, Any]:
    client_id = str(uuid.uuid4())
    resp = request_json(f"{base}/prompt", method="POST", payload={"prompt": workflow, "client_id": client_id})
    prompt_id = resp["prompt_id"]
    deadline = time.monotonic() + timeout_s
    while time.monotonic() < deadline:
        hist = request_json(f"{base}/history/{prompt_id}")
        if prompt_id in hist:
            return hist[prompt_id]
        time.sleep(1.0)
    raise TimeoutError(f"ComfyUI prompt {prompt_id} timed out")


def extract_output_image(history_entry: dict[str, Any], comfy_output: Path) -> Path:
    outputs = history_entry.get("outputs") or {}
    for node_out in outputs.values():
        for img in node_out.get("images") or []:
            filename = img["filename"]
            subfolder = img.get("subfolder") or ""
            src = comfy_output / subfolder / filename
            if src.is_file():
                return src
    raise FileNotFoundError("No image output in ComfyUI history")


def _skill_dir() -> Path:
    return Path(__file__).resolve().parents[2]


def _resolve_item_loras(item: dict[str, Any]) -> list[dict[str, Any]]:
    if "_effective_loras" in item:
        return list(item.get("_effective_loras") or [])
    return list(item.get("loras") or [])


def _resolve_preset(item: dict[str, Any]) -> dict[str, Any] | None:
    preset_id = item.get("_lora_preset") or item.get("lora_preset")
    if not preset_id:
        return None
    return get_lora_preset(_skill_dir(), str(preset_id))


def _choose_concept_template(
    item: dict[str, Any],
    loras: list[dict[str, Any]],
    preset: dict[str, Any] | None,
) -> str:
    explicit = item.get("workflow_template")
    if explicit:
        return str(explicit)
    if preset and preset.get("workflow_template"):
        tpl = str(preset["workflow_template"])
        if not loras:
            return tpl
        # Prefer preset template when its base model matches the first LoRA.
        tpl_base = infer_workflow_base_model(load_workflow_template(tpl))
        if tpl_base == loras[0].get("base_model"):
            return tpl
    if loras:
        first_base = str(loras[0].get("base_model") or "")
        return _BASE_MODEL_DEFAULT_TEMPLATE.get(first_base, "flux_lora_concept")
    return "z_image_turbo"


def _apply_preset_prompts(
    positive: str,
    negative: str,
    preset: dict[str, Any] | None,
) -> tuple[str, str]:
    if not preset:
        return positive, negative
    pos_parts: list[str] = []
    prefix = str(preset.get("prompt_prefix") or "").strip()
    suffix = str(preset.get("prompt_suffix") or "").strip()
    if prefix and prefix.lower() not in positive.lower():
        pos_parts.append(prefix)
    if positive.strip():
        pos_parts.append(positive.strip())
    if suffix and suffix.lower() not in positive.lower():
        pos_parts.append(suffix)
    merged_pos = ", ".join(pos_parts)

    neg_extra = str(preset.get("negative_prompt") or "").strip()
    if neg_extra and neg_extra.lower() not in negative.lower():
        merged_neg = f"{negative}, {neg_extra}" if negative.strip() else neg_extra
    else:
        merged_neg = negative
    return merged_pos, merged_neg


def prepare_comfy_workflow(
    template_name: str,
    *,
    positive: str,
    negative: str | None,
    seed: int,
    resolution_px: int | None,
    loras: list[dict[str, Any]],
    preset: dict[str, Any] | None = None,
    check_disk: bool = False,
) -> tuple[dict[str, Any], list[str], list[str]]:
    """Load, validate LoRA compatibility, patch prompts/seed/size, and inject LoRA stack."""
    workflow = load_workflow_template(template_name)
    wf_base = infer_workflow_base_model(workflow)
    errors, warnings = validate_lora_stack(
        loras,
        expected_base_model=wf_base,
        loras_dir=comfy_models_dir("loras") if check_disk else None,
        check_disk=check_disk,
    )
    if errors:
        return workflow, errors, warnings

    pos, neg = _apply_preset_prompts(positive, negative or "", preset)
    patch_text_encode(workflow, pos, neg or None)
    patch_seed(workflow, seed)
    if resolution_px is not None:
        patch_latent_resolution(workflow, resolution_px)
    workflow = inject_lora_stack(workflow, loras, inject_triggers=True, validate=False)
    return workflow, [], warnings


class ConceptArtAdapter:
    name = "concept_art"

    def run(self, ctx: AdapterContext, inputs: dict[str, Any]) -> StageOutput:
        reuse = try_existing_image(ctx)
        if reuse:
            return reuse
        if ctx.dry_run:
            return StageOutput(ok=True, skipped=True, skip_reason="dry_run")

        loras = _resolve_item_loras(ctx.item)
        preset = _resolve_preset(ctx.item)
        try:
            tpl_name = _choose_concept_template(ctx.item, loras, preset)
        except ValueError as err:
            return StageOutput(ok=False, issues=[f"invalid_workflow_template:{err}"])

        prompts = ctx.item.get("prompts") or {}
        positive = prompts.get("concept") or f"game concept art, {ctx.item['id']}"
        negative = prompts.get("negative") or "blurry, watermark, text"
        workflow, lora_errors, lora_warnings = prepare_comfy_workflow(
            tpl_name,
            positive=positive,
            negative=negative,
            seed=ctx.seed,
            resolution_px=int(ctx.budgets.get("texture_max_px", 1024)),
            loras=loras,
            preset=preset,
            check_disk=False,
        )
        if lora_errors:
            return StageOutput(
                ok=False,
                issues=["lora_validation_failed", *lora_errors],
                meta={"workflow_template": tpl_name, "warnings": lora_warnings},
            )

        model_label = _TEMPLATE_MODEL_LABEL.get(tpl_name, "Z-Image-Turbo")
        meta: dict[str, Any] = {
            "model": model_label,
            "workflow_template": tpl_name,
        }
        if loras:
            meta["loras"] = summarize_lora_provenance(loras)
        if lora_warnings:
            meta["lora_warnings"] = lora_warnings
        if preset:
            meta["lora_preset"] = preset["id"]

        if ctx.mock:
            return StageOutput(ok=True, artifact=mock_fixture(ctx, "concept.png", ".png"), meta=meta)

        host = ctx.pins.get("defaults", {}).get("comfyui_host", "127.0.0.1")
        port = int(ctx.pins.get("defaults", {}).get("comfyui_port", 8188))
        try:
            with comfyui_server(host=host, port=port):
                base = comfy_base(ctx)
                hist = queue_and_wait(base, workflow)
        except Exception as err:  # noqa: BLE001
            return StageOutput(ok=False, issues=["comfyui_failed"], meta={**meta, "error": str(err)})

        src = extract_output_image(hist, comfyui_output_dir())
        dest = ctx.work_dir / f"{ctx.item['id']}_concept.png"
        dest.write_bytes(src.read_bytes())
        ctx.telemetry.record(
            "stage_ok",
            stage=self.name,
            model=model_label,
            workflow_template=tpl_name,
            loras=[entry["name"] for entry in meta.get("loras", [])],
            item=ctx.item["id"],
        )
        return StageOutput(ok=True, artifact=dest, meta=meta)


class TextureRefineAdapter:
    name = "texture_refine"

    def run(self, ctx: AdapterContext, inputs: dict[str, Any]) -> StageOutput:
        if ctx.dry_run:
            return StageOutput(ok=True, skipped=True, skip_reason="dry_run")

        loras = _resolve_item_loras(ctx.item)
        preset = _resolve_preset(ctx.item)
        tpl_name = "flux2_klein_edit"
        prompts = ctx.item.get("prompts") or {}
        positive = prompts.get("concept") or "consistent game art style texture"
        negative = prompts.get("negative") or "text, watermark"

        workflow, lora_errors, lora_warnings = prepare_comfy_workflow(
            tpl_name,
            positive=positive,
            negative=negative,
            seed=ctx.seed,
            resolution_px=None,
            loras=loras,
            preset=preset,
            check_disk=False,
        )
        if lora_errors:
            return StageOutput(
                ok=False,
                issues=["lora_validation_failed", *lora_errors],
                meta={"workflow_template": tpl_name, "warnings": lora_warnings},
            )

        meta: dict[str, Any] = {
            "model": "FLUX.2-klein-4B",
            "workflow_template": tpl_name,
        }
        if loras:
            meta["loras"] = summarize_lora_provenance(loras)
        if lora_warnings:
            meta["lora_warnings"] = lora_warnings
        if preset:
            meta["lora_preset"] = preset["id"]

        if ctx.mock:
            return StageOutput(ok=True, artifact=mock_fixture(ctx, "texture.png", ".png"), meta=meta)

        ref = inputs.get("image")
        if not ref or not Path(ref).is_file():
            return StageOutput(ok=False, issues=["missing_ref_image"])

        input_name = stage_comfy_input(Path(ref))
        for node in workflow.values():
            if isinstance(node, dict) and node.get("class_type") == "LoadImage":
                node.setdefault("inputs", {})["image"] = input_name

        host = ctx.pins.get("defaults", {}).get("comfyui_host", "127.0.0.1")
        port = int(ctx.pins.get("defaults", {}).get("comfyui_port", 8188))
        try:
            with comfyui_server(host=host, port=port):
                base = comfy_base(ctx)
                hist = queue_and_wait(base, workflow)
        except Exception as err:  # noqa: BLE001
            return StageOutput(ok=False, issues=["comfyui_failed"], meta={**meta, "error": str(err)})

        src = extract_output_image(hist, comfyui_output_dir())
        dest = ctx.work_dir / f"{ctx.item['id']}_texture.png"
        dest.write_bytes(src.read_bytes())
        ctx.telemetry.record(
            "stage_ok",
            stage=self.name,
            model="FLUX.2-klein-4B",
            workflow_template=tpl_name,
            loras=[entry["name"] for entry in meta.get("loras", [])],
            item=ctx.item["id"],
        )
        return StageOutput(ok=True, artifact=dest, meta=meta)
