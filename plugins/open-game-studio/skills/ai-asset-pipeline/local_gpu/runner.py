"""End-to-end batch runner."""

from __future__ import annotations

import json
import shutil
import struct
import zlib
from pathlib import Path
from typing import Any

from .adapters.base import AdapterContext, StageOutput, get_adapter
from .cache import StageCache, file_content_id, pin_fingerprint
from .gpu_lock import gpu_lock
from .lora import summarize_lora_provenance
from .manifest import load_manifest
from .telemetry import TelemetryLog
from .validators import merge_issues, validation_report, validate_wav_loudness

NON_MESH_KINDS = frozenset({"voice", "sfx", "music", "concept", "texture"})


def load_pins(skill_dir: Path) -> dict[str, Any]:
    pins_path = skill_dir / "references/upstream-pins.json"
    return json.loads(pins_path.read_text(encoding="utf-8"))


def stage_inputs(stage: str, state: dict[str, Any]) -> dict[str, Any]:
    return {
        "image": state.get("image"),
        "glb": state.get("glb"),
        "audio": state.get("audio"),
        "artifact": state.get("artifact"),
    }


def apply_output(state: dict[str, Any], stage: str, out: StageOutput) -> None:
    if not out.artifact:
        return
    art = out.artifact
    suffix = Path(art).suffix.lower()
    if stage in {"concept_art", "texture_refine"}:
        state["image"] = str(art)
        state["artifact"] = str(art)
    elif stage in {"image_to_3d", "rig", "motion"}:
        state["glb"] = str(art)
        state["artifact"] = str(art)
    elif stage == "postprocess":
        if suffix in {".glb", ".gltf"}:
            state["glb"] = str(art)
        elif suffix in {".png", ".jpg", ".jpeg", ".webp"}:
            state["image"] = str(art)
        elif suffix in {".wav", ".mp3", ".ogg", ".flac"}:
            state["audio"] = str(art)
        state["artifact"] = str(art)
    elif stage in {"voice", "sfx", "music"}:
        state["audio"] = str(art)
        state["artifact"] = str(art)
    else:
        state["artifact"] = str(art)


def _png_chunk(tag: bytes, payload: bytes) -> bytes:
    crc = zlib.crc32(tag + payload) & 0xFFFFFFFF
    return struct.pack(">I", len(payload)) + tag + payload + struct.pack(">I", crc)


def _decode_png_rgba(data: bytes) -> tuple[int, int, bytearray] | None:
    """Decode 8-bit non-interlaced RGB/RGBA PNG into RGBA bytes (stdlib only)."""
    if len(data) < 24 or data[:8] != b"\x89PNG\r\n\x1a\n":
        return None
    pos = 8
    width = height = None
    bit_depth = color_type = None
    idat = bytearray()
    while pos + 8 <= len(data):
        length = struct.unpack(">I", data[pos : pos + 4])[0]
        tag = data[pos + 4 : pos + 8]
        payload = data[pos + 8 : pos + 8 + length]
        pos += 12 + length
        if tag == b"IHDR" and len(payload) >= 13:
            width, height, bit_depth, color_type, _comp, _filt, interlace = struct.unpack(">IIBBBBB", payload[:13])
            if interlace != 0 or bit_depth != 8 or color_type not in {2, 6}:
                return None
        elif tag == b"IDAT":
            idat.extend(payload)
        elif tag == b"IEND":
            break
    if width is None or height is None or color_type is None:
        return None
    try:
        raw = zlib.decompress(bytes(idat))
    except zlib.error:
        return None

    bpp = 3 if color_type == 2 else 4
    stride = width * bpp
    expected = (stride + 1) * height
    if len(raw) < expected:
        return None

    rows: list[bytearray] = []
    offset = 0
    prev = bytearray(stride)
    for _ in range(height):
        filt = raw[offset]
        offset += 1
        row = bytearray(raw[offset : offset + stride])
        offset += stride
        if filt == 1:  # Sub
            for i in range(stride):
                left = row[i - bpp] if i >= bpp else 0
                row[i] = (row[i] + left) & 0xFF
        elif filt == 2:  # Up
            for i in range(stride):
                row[i] = (row[i] + prev[i]) & 0xFF
        elif filt == 3:  # Average
            for i in range(stride):
                left = row[i - bpp] if i >= bpp else 0
                row[i] = (row[i] + ((left + prev[i]) // 2)) & 0xFF
        elif filt == 4:  # Paeth
            for i in range(stride):
                a = row[i - bpp] if i >= bpp else 0
                b = prev[i]
                c = prev[i - bpp] if i >= bpp else 0
                p = a + b - c
                pa, pb, pc = abs(p - a), abs(p - b), abs(p - c)
                pr = a if pa <= pb and pa <= pc else (b if pb <= pc else c)
                row[i] = (row[i] + pr) & 0xFF
        elif filt != 0:
            return None
        rows.append(row)
        prev = row

    rgba = bytearray(width * height * 4)
    for y, row in enumerate(rows):
        for x in range(width):
            src = x * bpp
            dst = (y * width + x) * 4
            rgba[dst] = row[src]
            rgba[dst + 1] = row[src + 1]
            rgba[dst + 2] = row[src + 2]
            rgba[dst + 3] = row[src + 3] if bpp == 4 else 255
    return width, height, rgba


def build_contact_sheet(paths: list[Path], out_png: Path) -> None:
    """stdlib-only grid contact sheet that composites source PNG pixels."""
    decoded: list[tuple[int, int, bytearray]] = []
    for p in paths:
        if p.suffix.lower() != ".png" or not p.is_file():
            continue
        img = _decode_png_rgba(p.read_bytes())
        if img:
            decoded.append(img)
    if not decoded:
        # Preserve a usable artifact when sources are non-PNG / undecodable.
        if paths and paths[0].is_file():
            out_png.write_bytes(paths[0].read_bytes())
        else:
            out_png.write_bytes(b"")
        return

    cell = 256
    cols = min(4, len(decoded))
    rows = (len(decoded) + cols - 1) // cols
    out_w, out_h = cols * cell, rows * cell
    canvas = bytearray()
    for y in range(out_h):
        canvas.append(0)  # filter None
        for x in range(out_w):
            canvas.extend((40, 40, 40, 255))

    def put_pixel(x: int, y: int, r: int, g: int, b: int, a: int) -> None:
        if x < 0 or y < 0 or x >= out_w or y >= out_h:
            return
        # row filter byte + RGBA
        idx = y * (1 + out_w * 4) + 1 + x * 4
        if a >= 128:
            canvas[idx : idx + 4] = bytes((r, g, b, 255))

    for i, (w, h, rgba) in enumerate(decoded):
        col = i % cols
        row = i // cols
        ox, oy = col * cell, row * cell
        for cy in range(cell):
            sy = min(h - 1, (cy * h) // cell) if h else 0
            for cx in range(cell):
                sx = min(w - 1, (cx * w) // cell) if w else 0
                src = (sy * w + sx) * 4
                put_pixel(ox + cx, oy + cy, rgba[src], rgba[src + 1], rgba[src + 2], rgba[src + 3])

    ihdr = struct.pack(">IIBBBBB", out_w, out_h, 8, 6, 0, 0, 0)
    png = (
        b"\x89PNG\r\n\x1a\n"
        + _png_chunk(b"IHDR", ihdr)
        + _png_chunk(b"IDAT", zlib.compress(bytes(canvas), 9))
        + _png_chunk(b"IEND", b"")
    )
    out_png.write_bytes(png)


def _reuse_fingerprint(project_root: Path, item: dict[str, Any]) -> dict[str, Any]:
    existing = item.get("existing") or {}
    existing_ids = {
        key: file_content_id(str((project_root / rel).resolve()))
        for key, rel in sorted(existing.items())
    }
    style_ref = item.get("style_ref")
    style_id = (
        file_content_id(str((project_root / style_ref).resolve())) if style_ref else None
    )
    return {"existing": existing_ids, "style_ref": style_id}


def stage_cache_fingerprint(
    *,
    project_root: Path,
    batch_id: str,
    item: dict[str, Any],
    stage: str,
    inputs: dict[str, Any],
    manifest: dict[str, Any],
    pins: dict[str, Any],
    mock: bool,
    dry_run: bool,
) -> dict[str, Any]:
    """Full cache identity: settings, mode, pins, and input content hashes."""
    return {
        "batch": batch_id,
        "item": item["id"],
        "kind": item.get("kind"),
        "stage": stage,
        "mock": bool(mock),
        "dry_run": bool(dry_run),
        "seed": manifest.get("seed"),
        "quality_preset": manifest.get("quality_preset"),
        "platforms": manifest.get("platforms"),
        "prompts": item.get("prompts") or {},
        "workflow_template": item.get("workflow_template"),
        "lora_preset": item.get("_lora_preset") or item.get("lora_preset") or manifest.get("lora_preset"),
        "loras": item.get("_effective_loras") or item.get("loras") or manifest.get("loras") or [],
        "scale_meters": item.get("scale_meters"),
        "stages": item.get("_stages") or item.get("stages"),
        "preferences": manifest.get("preferences") or {},
        "budgets": manifest.get("budgets") or {},
        "studio": {
            k: (manifest.get("studio") or {}).get(k)
            for k in ("blender_binary", "visible_blender", "image_to_3d_backend")
        },
        "pins": pin_fingerprint(pins),
        "reuse": _reuse_fingerprint(project_root, item),
        "inputs": {k: file_content_id(v if isinstance(v, str) else None) for k, v in inputs.items()},
    }


def run_batch(
    *,
    project_root: Path,
    manifest_path: Path,
    skill_dir: Path,
    mock: bool = False,
    dry_run: bool = False,
) -> dict[str, Any]:
    manifest = load_manifest(manifest_path, project_root)
    pins = load_pins(skill_dir)
    batch_id = manifest_path.stem
    out_root = manifest["_output_dir"]
    out_root.mkdir(parents=True, exist_ok=True)
    cache = StageCache(manifest["_cache_dir"])
    telemetry = TelemetryLog(out_root / "pipeline-events.jsonl")
    prefs = manifest.get("preferences") or {}
    budgets = manifest.get("budgets") or {}
    studio = manifest.get("studio") or {}
    dry_run = dry_run or bool(manifest.get("dry_run"))

    lock_path = manifest["_cache_dir"] / "gpu.lock"
    results: list[dict[str, Any]] = []
    contact_images: list[Path] = []

    def run_item(item: dict[str, Any]) -> dict[str, Any]:
        item_dir = out_root / item["id"]
        item_dir.mkdir(parents=True, exist_ok=True)
        state: dict[str, Any] = {}
        stages_run: list[dict[str, Any]] = []
        issues: list[str] = []

        for stage in item["_stages"]:
            adapter = get_adapter(stage)
            inputs = stage_inputs(stage, state)
            cache_key = cache.fingerprint_key(
                stage_cache_fingerprint(
                    project_root=project_root,
                    batch_id=batch_id,
                    item=item,
                    stage=stage,
                    inputs=inputs,
                    manifest=manifest,
                    pins=pins,
                    mock=mock,
                    dry_run=dry_run,
                )
            )

            cached = cache.get(cache_key)
            if cached and not dry_run:
                out = StageOutput(ok=True, artifact=cached, skipped=True, skip_reason="cache_hit")
                apply_output(state, stage, out)
                stages_run.append({"stage": stage, "skipped": True, "reason": "cache_hit", "artifact": str(cached)})
                continue

            needs_gpu = stage != "postprocess" or item["kind"] not in NON_MESH_KINDS
            ctx = AdapterContext(
                project_root=project_root,
                work_dir=item_dir,
                seed=int(manifest["seed"]),
                item=item,
                stage=stage,
                budgets=budgets,
                prefs=prefs,
                studio=studio,
                pins=pins,
                telemetry=telemetry,
                mock=mock,
                dry_run=dry_run,
            )

            def _execute() -> StageOutput:
                return adapter.run(ctx, inputs)

            if needs_gpu and not dry_run and not mock:
                with gpu_lock(lock_path):
                    out = _execute()
            else:
                out = _execute()

            stages_run.append(
                {
                    "stage": stage,
                    "ok": out.ok,
                    "skipped": out.skipped,
                    "reason": out.skip_reason,
                    "meta": out.meta,
                    "issues": out.issues,
                    "artifact": str(out.artifact) if out.artifact else None,
                }
            )
            issues.extend(out.issues)
            if not out.ok and not out.skipped:
                telemetry.record("item_aborted", item=item["id"], stage=stage, issues=out.issues)
                break
            if out.artifact and not out.skipped and not dry_run:
                cache.put(cache_key, out.artifact, {**(out.meta or {}), "mock": mock})
            apply_output(state, stage, out)
            if out.artifact and str(out.artifact).endswith(".png"):
                contact_images.append(Path(out.artifact))

        final = state.get("artifact")
        if final and not mock and Path(final).suffix.lower() == ".wav":
            issues.extend(validate_wav_loudness(Path(final), float(budgets.get("target_lufs", -14))))

        published = None
        if final and not dry_run:
            published = out_root / f"{item['id']}{Path(final).suffix}"
            shutil.copy2(final, published)

        return {
            "id": item["id"],
            "kind": item["kind"],
            "ok": not issues,
            "issues": issues,
            "stages": stages_run,
            "output": str(published) if published else None,
        }

    for item in manifest["items"]:
        results.append(run_item(item))

    sheet = out_root / "contact-sheet.png"
    if contact_images and not dry_run:
        build_contact_sheet(contact_images, sheet)

    seen_lora_keys: set[tuple[str, str, str]] = set()
    lora_provenance: list[dict[str, Any]] = []
    for item in manifest["items"]:
        for row in summarize_lora_provenance(item.get("_effective_loras") or []):
            key = (str(row.get("name")), str(row.get("hf_repo") or row.get("training_run") or ""), str(row.get("revision") or row.get("sha256") or ""))
            if key not in seen_lora_keys:
                seen_lora_keys.add(key)
                lora_provenance.append(row)

    summary = {
        "ok": all(r["ok"] for r in results),
        "batch": batch_id,
        "output_dir": str(out_root),
        "pins_review_date": pins.get("review_date"),
        "items": results,
        "lora_provenance": lora_provenance,
        "contact_sheet": str(sheet) if sheet.is_file() else None,
        "escalate_to_agent_if": [
            r["id"]
            for r in results
            if not r["ok"] and any(i.startswith("cli_failed") for i in r.get("issues", []))
        ],
        "report": validation_report(items=results),
    }
    (out_root / "batch-result.json").write_text(json.dumps(summary, indent=2), encoding="utf-8")
    return summary
