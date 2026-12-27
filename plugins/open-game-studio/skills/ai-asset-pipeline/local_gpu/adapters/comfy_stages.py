"""ComfyUI-backed 2D stages (Z-Image-Turbo, FLUX.2 klein)."""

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
from ..upstream.paths import comfyui_input_dir, comfyui_output_dir
from .base import AdapterContext, StageOutput
from .reuse import mock_fixture, try_existing_image


def comfy_base(ctx: AdapterContext) -> str:
    host = os.environ.get("COMFYUI_HOST", ctx.pins.get("defaults", {}).get("comfyui_host", "127.0.0.1"))
    port = int(os.environ.get("COMFYUI_PORT", ctx.pins.get("defaults", {}).get("comfyui_port", 8188)))
    return f"http://{host}:{port}"


def load_workflow_template(name: str) -> dict[str, Any]:
    tpl_dir = Path(__file__).resolve().parents[1] / "comfy_workflows"
    path = tpl_dir / f"{name}.api.json"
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


class ConceptArtAdapter:
    name = "concept_art"

    def run(self, ctx: AdapterContext, inputs: dict[str, Any]) -> StageOutput:
        reuse = try_existing_image(ctx)
        if reuse:
            return reuse
        if ctx.dry_run:
            return StageOutput(ok=True, skipped=True, skip_reason="dry_run")
        if ctx.mock:
            return StageOutput(ok=True, artifact=mock_fixture(ctx, "concept.png", ".png"), meta={"model": "Z-Image-Turbo"})

        prompts = ctx.item.get("prompts") or {}
        positive = prompts.get("concept") or f"game concept art, {ctx.item['id']}"
        negative = prompts.get("negative") or "blurry, watermark, text"
        workflow = load_workflow_template("z_image_turbo")
        patch_text_encode(workflow, positive, negative)
        patch_seed(workflow, ctx.seed)
        patch_latent_resolution(workflow, int(ctx.budgets.get("texture_max_px", 1024)))

        host = ctx.pins.get("defaults", {}).get("comfyui_host", "127.0.0.1")
        port = int(ctx.pins.get("defaults", {}).get("comfyui_port", 8188))
        try:
            with comfyui_server(host=host, port=port):
                base = comfy_base(ctx)
                hist = queue_and_wait(base, workflow)
        except Exception as err:  # noqa: BLE001
            return StageOutput(ok=False, issues=["comfyui_failed"], meta={"error": str(err)})

        src = extract_output_image(hist, comfyui_output_dir())
        dest = ctx.work_dir / f"{ctx.item['id']}_concept.png"
        dest.write_bytes(src.read_bytes())
        ctx.telemetry.record("stage_ok", stage=self.name, model="Z-Image-Turbo", item=ctx.item["id"])
        return StageOutput(ok=True, artifact=dest, meta={"model": "Z-Image-Turbo"})


class TextureRefineAdapter:
    name = "texture_refine"

    def run(self, ctx: AdapterContext, inputs: dict[str, Any]) -> StageOutput:
        if ctx.dry_run:
            return StageOutput(ok=True, skipped=True, skip_reason="dry_run")
        if ctx.mock:
            return StageOutput(ok=True, artifact=mock_fixture(ctx, "texture.png", ".png"), meta={"model": "FLUX.2-klein-4B"})

        ref = inputs.get("image")
        if not ref or not Path(ref).is_file():
            return StageOutput(ok=False, issues=["missing_ref_image"])

        workflow = load_workflow_template("flux2_klein_edit")
        patch_seed(workflow, ctx.seed)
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
            return StageOutput(ok=False, issues=["comfyui_failed"], meta={"error": str(err)})

        src = extract_output_image(hist, comfyui_output_dir())
        dest = ctx.work_dir / f"{ctx.item['id']}_texture.png"
        dest.write_bytes(src.read_bytes())
        ctx.telemetry.record("stage_ok", stage=self.name, model="FLUX.2-klein-4B", item=ctx.item["id"])
        return StageOutput(ok=True, artifact=dest, meta={"model": "FLUX.2-klein-4B"})