"""First-class ComfyUI LoRA validation, provenance, and workflow stacking helpers.

Security invariants:
- ``.safetensors`` files ONLY (legacy pickle formats ``.ckpt``, ``.pt``, ``.pth``, ``.bin``,
  ``.pkl``, ``.pickle`` are strictly prohibited).
- Safe header-only safetensors metadata inspection (reads only the JSON header prefix,
  never loads tensor weights or invokes pickle).
- Mandatory provenance & licence recording (Hugging Face repo + 40-char commit SHA or
  local_trained run + SHA-256, base model version, trigger words, and licence).
- Base checkpoint compatibility enforcement across FLUX.2 klein, FLUX.1, Z-Image-Turbo,
  and SDXL workflows.
"""

from __future__ import annotations

import copy
import hashlib
import json
import re
import struct
from pathlib import Path
from typing import Any

SUPPORTED_BASE_MODELS = frozenset({"flux2_klein", "flux1", "z_image_turbo", "sdxl"})
ALLOWED_LOADERS = frozenset({"auto", "LoraLoader", "LoraLoaderModelOnly"})
ALLOWED_ROLES = frozenset({"style", "character", "material", "turntable", "detail"})
ALLOWED_SOURCES = frozenset({"huggingface", "local_trained"})

FORBIDDEN_PICKLE_EXTS = frozenset(
    {".ckpt", ".pt", ".pth", ".bin", ".pkl", ".pickle", ".joblib"}
)

_SAFE_SEGMENT_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$")
_HF_REPO_RE = re.compile(r"^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$")
_FULL_SHA_RE = re.compile(r"^[0-9a-f]{40}$")
_SHA256_RE = re.compile(r"^[0-9a-fA-F]{64}$")

# Maximum safetensors JSON header size we will read during inspection (16 MiB).
MAX_SAFETENSORS_HEADER_BYTES = 16 * 1024 * 1024
MAX_RECOMMENDED_STACK = 4
COMBINED_STRENGTH_WARN_THRESHOLD = 1.6

# Non-commercial base-model licences that must be surfaced prominently.
NON_COMMERCIAL_BASE_HINTS: dict[str, str] = {
    "flux1": "FLUX.1-dev weights carry a non-commercial licence (FLUX.1-schnell is Apache-2.0); verify licence before commercial release.",
}


def validate_lora_filename(name: Any) -> list[str]:
    """Validate a ComfyUI-relative LoRA filename. Strictly enforces ``.safetensors`` only."""
    issues: list[str] = []
    if not isinstance(name, str) or not name.strip():
        return ["lora_name_missing"]
    raw = name.strip()
    if "\x00" in raw or "\\" in raw or ":" in raw:
        return [f"lora_unsafe_path:{raw}"]
    if raw.startswith("/") or raw.startswith("~"):
        return [f"lora_absolute_path_forbidden:{raw}"]

    parts = raw.split("/")
    for part in parts:
        if part in {"", ".", ".."} or not _SAFE_SEGMENT_RE.match(part):
            return [f"lora_unsafe_path:{raw}"]

    suffix = Path(raw).suffix.lower()
    if suffix in FORBIDDEN_PICKLE_EXTS:
        issues.append(f"lora_forbidden_format:{suffix}:only_safetensors_allowed")
    elif suffix != ".safetensors":
        issues.append(f"lora_invalid_extension:{suffix or 'none'}:only_safetensors_allowed")
    return issues


def validate_lora_provenance(prov: Any, *, label: str = "lora") -> list[str]:
    """Validate mandatory licence & provenance metadata for a LoRA entry."""
    issues: list[str] = []
    if not isinstance(prov, dict):
        return [f"{label}:provenance_missing"]

    source = prov.get("source")
    if source not in ALLOWED_SOURCES:
        issues.append(f"{label}:provenance_invalid_source:{source!r}")

    if not isinstance(prov.get("base_model_version"), str) or not prov["base_model_version"].strip():
        issues.append(f"{label}:provenance_missing_base_model_version")

    if not isinstance(prov.get("license"), str) or not prov["license"].strip():
        issues.append(f"{label}:provenance_missing_license")

    if source == "huggingface":
        hf_repo = prov.get("hf_repo")
        rev = prov.get("revision")
        if not isinstance(hf_repo, str) or not _HF_REPO_RE.match(hf_repo.strip()):
            issues.append(f"{label}:provenance_invalid_hf_repo:{hf_repo!r}")
        if not isinstance(rev, str) or not _FULL_SHA_RE.match(rev.strip()):
            issues.append(f"{label}:provenance_revision_must_be_40_char_sha:{rev!r}")
    elif source == "local_trained":
        has_run = isinstance(prov.get("training_run"), str) and bool(prov["training_run"].strip())
        has_sha = isinstance(prov.get("sha256"), str) and bool(_SHA256_RE.match(prov["sha256"].strip()))
        if not (has_run or has_sha):
            issues.append(f"{label}:provenance_local_trained_requires_training_run_or_sha256")

    if "sha256" in prov and prov["sha256"] is not None:
        if not isinstance(prov["sha256"], str) or not _SHA256_RE.match(prov["sha256"].strip()):
            issues.append(f"{label}:provenance_invalid_sha256")

    return issues


def validate_lora_spec(
    spec: Any,
    *,
    expected_base_model: str | None = None,
    loras_dir: Path | None = None,
    check_disk: bool = False,
) -> tuple[list[str], list[str]]:
    """Validate one LoRA spec. Returns ``(errors, warnings)``."""
    errors: list[str] = []
    warnings: list[str] = []
    if not isinstance(spec, dict):
        return ["lora_spec_not_object"], []

    name = spec.get("name") or spec.get("lora_name")
    label = str(name) if isinstance(name, str) and name else "lora"
    errors.extend(validate_lora_filename(name))

    base_model = spec.get("base_model")
    if base_model not in SUPPORTED_BASE_MODELS:
        errors.append(f"{label}:unsupported_base_model:{base_model!r}")
    elif expected_base_model and base_model != expected_base_model:
        errors.append(
            f"{label}:base_model_mismatch:lora={base_model}:workflow={expected_base_model}"
        )

    loader = spec.get("loader", "auto")
    if loader not in ALLOWED_LOADERS:
        errors.append(f"{label}:invalid_loader:{loader!r}")

    role = spec.get("role")
    if role is not None and role not in ALLOWED_ROLES:
        errors.append(f"{label}:invalid_role:{role!r}")

    for field_name, default_val in (("strength_model", 0.85), ("strength_clip", 0.0)):
        val = spec.get(field_name, default_val)
        if not isinstance(val, (int, float)) or isinstance(val, bool):
            errors.append(f"{label}:invalid_{field_name}:{val!r}")
        elif float(val) < -2.0 or float(val) > 2.0:
            errors.append(f"{label}:{field_name}_out_of_range:{val}")

    if loader == "LoraLoaderModelOnly" and float(spec.get("strength_clip", 0.0) or 0.0) != 0.0:
        warnings.append(
            f"{label}:strength_clip_ignored_by_LoraLoaderModelOnly"
        )

    triggers = spec.get("trigger_words")
    if triggers is not None:
        if not isinstance(triggers, list) or not all(isinstance(t, str) for t in triggers):
            errors.append(f"{label}:invalid_trigger_words")

    errors.extend(validate_lora_provenance(spec.get("provenance"), label=label))

    prov = spec.get("provenance") if isinstance(spec.get("provenance"), dict) else {}
    lic = str(prov.get("license") or "").lower()
    if "non-commercial" in lic or "nc" in re.split(r"[^a-z0-9]+", lic):
        warnings.append(
            f"{label}:non_commercial_license:{prov.get('license')}:confirm_before_commercial_release"
        )
    if isinstance(base_model, str) and base_model in NON_COMMERCIAL_BASE_HINTS:
        warnings.append(f"{label}:{NON_COMMERCIAL_BASE_HINTS[base_model]}")

    if check_disk and loras_dir is not None and isinstance(name, str) and not errors:
        lora_path = (loras_dir / name).resolve()
        try:
            lora_path.relative_to(loras_dir.resolve())
        except ValueError:
            errors.append(f"{label}:path_escapes_loras_dir")
            return errors, warnings
        if not lora_path.is_file():
            errors.append(f"{label}:file_not_found:{lora_path}")
        else:
            info = inspect_safetensors_header(lora_path)
            if not info.get("ok"):
                errors.append(f"{label}:invalid_safetensors:{info.get('error')}")
            else:
                want_sha = (prov.get("sha256") or "").strip().lower()
                if want_sha:
                    got_sha = sha256_file(lora_path)
                    if got_sha != want_sha:
                        errors.append(f"{label}:sha256_mismatch:{got_sha[:12]}!={want_sha[:12]}")
                inferred = info.get("inferred_base_model")
                if inferred and isinstance(base_model, str) and inferred != base_model:
                    warnings.append(
                        f"{label}:header_base_model_hint_differs:header={inferred}:declared={base_model}"
                    )

    return errors, warnings


def validate_lora_stack(
    loras: Any,
    *,
    expected_base_model: str | None = None,
    loras_dir: Path | None = None,
    check_disk: bool = False,
) -> tuple[list[str], list[str]]:
    """Validate an ordered list of LoRA specs for single or stacked application."""
    if loras is None:
        return [], []
    if not isinstance(loras, list):
        return ["loras_must_be_array"], []

    errors: list[str] = []
    warnings: list[str] = []
    seen_names: set[str] = set()
    total_model_strength = 0.0

    if len(loras) > MAX_RECOMMENDED_STACK:
        warnings.append(
            f"lora_stack_deep:{len(loras)}_exceeds_recommended_{MAX_RECOMMENDED_STACK}"
        )

    for idx, spec in enumerate(loras):
        e, w = validate_lora_spec(
            spec,
            expected_base_model=expected_base_model,
            loras_dir=loras_dir,
            check_disk=check_disk,
        )
        errors.extend(e)
        warnings.extend(w)
        if isinstance(spec, dict):
            name = spec.get("name") or spec.get("lora_name")
            if isinstance(name, str) and name:
                key = name.lower()
                if key in seen_names:
                    warnings.append(f"duplicate_lora_in_stack:{name} (index {idx})")
                seen_names.add(key)
            sm = spec.get("strength_model", 0.85)
            if isinstance(sm, (int, float)) and not isinstance(sm, bool):
                total_model_strength += abs(float(sm))

    if len(loras) > 1 and total_model_strength > COMBINED_STRENGTH_WARN_THRESHOLD:
        warnings.append(
            f"lora_stack_high_combined_strength:{total_model_strength:.2f}>{COMBINED_STRENGTH_WARN_THRESHOLD}"
        )

    return errors, warnings


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def _infer_base_from_metadata(meta: dict[str, Any], tensor_keys: list[str]) -> str | None:
    """Best-effort base checkpoint hint from safetensors ``__metadata__`` or tensor prefixes."""
    blob = " ".join(
        str(meta.get(k) or "")
        for k in (
            "ss_base_model_version",
            "modelspec.architecture",
            "ss_sd_model_name",
            "modelspec.title",
            "ss_network_module",
        )
    ).lower()
    if "flux-2" in blob or "flux2" in blob or "klein" in blob:
        return "flux2_klein"
    if "z-image" in blob or "z_image" in blob:
        return "z_image_turbo"
    if "flux" in blob:
        return "flux1"
    if "sdxl" in blob or "xl_base" in blob or "stable-diffusion-xl" in blob:
        return "sdxl"
    sample = " ".join(tensor_keys[:25]).lower()
    if "double_blocks" in sample or "single_blocks" in sample:
        return "flux1"
    if "lora_te2_" in sample:
        return "sdxl"
    return None


def inspect_safetensors_header(path: Path, *, compute_sha256: bool = False) -> dict[str, Any]:
    """Safely parse only the JSON header of a ``.safetensors`` file (no weight loading, no pickle)."""
    p = Path(path)
    suffix = p.suffix.lower()
    if suffix != ".safetensors":
        return {
            "ok": False,
            "path": str(p),
            "error": f"forbidden_or_invalid_extension:{suffix or 'none'}:only_safetensors_allowed",
        }
    if not p.is_file():
        return {"ok": False, "path": str(p), "error": "file_not_found"}

    size = p.stat().st_size
    if size < 10:
        return {"ok": False, "path": str(p), "error": "file_too_small"}

    try:
        with p.open("rb") as fh:
            raw_len = fh.read(8)
            header_len = struct.unpack("<Q", raw_len)[0]
            if header_len == 0 or header_len > MAX_SAFETENSORS_HEADER_BYTES or 8 + header_len > size:
                return {
                    "ok": False,
                    "path": str(p),
                    "error": f"invalid_header_length:{header_len}",
                }
            header_bytes = fh.read(header_len)
        header = json.loads(header_bytes.decode("utf-8"))
        if not isinstance(header, dict):
            return {"ok": False, "path": str(p), "error": "header_not_json_object"}
    except (OSError, UnicodeDecodeError, json.JSONDecodeError, struct.error) as err:
        return {"ok": False, "path": str(p), "error": f"header_parse_error:{err}"}

    metadata = header.get("__metadata__") if isinstance(header.get("__metadata__"), dict) else {}
    tensor_keys = [k for k in header.keys() if k != "__metadata__"]
    result: dict[str, Any] = {
        "ok": True,
        "path": str(p),
        "size_bytes": size,
        "tensor_count": len(tensor_keys),
        "metadata": metadata,
        "inferred_base_model": _infer_base_from_metadata(metadata, tensor_keys),
    }
    if compute_sha256:
        result["sha256"] = sha256_file(p)
    return result


def infer_workflow_base_model(workflow: dict[str, Any]) -> str | None:
    """Detect the base checkpoint family of a ComfyUI API workflow JSON."""
    for node in workflow.values():
        if not isinstance(node, dict):
            continue
        cls = node.get("class_type")
        inputs = node.get("inputs") or {}
        if cls == "UNETLoader":
            uname = str(inputs.get("unet_name") or "").lower()
            if "z_image" in uname or "z-image" in uname:
                return "z_image_turbo"
            if "flux-2" in uname or "flux2" in uname or "klein" in uname:
                return "flux2_klein"
            if "flux" in uname:
                return "flux1"
        elif cls == "CheckpointLoaderSimple":
            cname = str(inputs.get("ckpt_name") or "").lower()
            if "xl" in cname or "sdxl" in cname:
                return "sdxl"
            if "flux-2" in cname or "flux2" in cname or "klein" in cname:
                return "flux2_klein"
            if "flux" in cname:
                return "flux1"
    for node in workflow.values():
        if not isinstance(node, dict):
            continue
        if node.get("class_type") == "CLIPLoader":
            ctype = str((node.get("inputs") or {}).get("type") or "").lower()
            if ctype == "qwen_image":
                return "z_image_turbo"
            if ctype == "flux2":
                return "flux2_klein"
            if ctype == "flux":
                return "flux1"
    return None


def _find_base_sources(workflow: dict[str, Any]) -> tuple[list[Any] | None, list[Any] | None]:
    model_ref: list[Any] | None = None
    clip_ref: list[Any] | None = None
    for node_id, node in workflow.items():
        if not isinstance(node, dict):
            continue
        cls = node.get("class_type")
        if cls == "UNETLoader" and model_ref is None:
            model_ref = [str(node_id), 0]
        elif cls in {"CLIPLoader", "DualCLIPLoader"} and clip_ref is None:
            clip_ref = [str(node_id), 0]
        elif cls == "CheckpointLoaderSimple":
            if model_ref is None:
                model_ref = [str(node_id), 0]
            if clip_ref is None:
                clip_ref = [str(node_id), 1]
    return model_ref, clip_ref


def collect_trigger_words(loras: list[dict[str, Any]]) -> list[str]:
    """Deduplicate trigger words across a LoRA stack while preserving order."""
    out: list[str] = []
    seen: set[str] = set()
    for spec in loras:
        for word in spec.get("trigger_words") or []:
            cleaned = str(word).strip()
            if not cleaned:
                continue
            key = cleaned.lower()
            if key not in seen:
                seen.add(key)
                out.append(cleaned)
    return out


def merge_trigger_words(prompt: str, trigger_words: list[str]) -> str:
    """Prepend missing trigger words to a positive prompt without duplicating existing tokens."""
    base = (prompt or "").strip()
    lower = base.lower()
    missing = [w for w in trigger_words if w.lower() not in lower]
    if not missing:
        return base
    prefix = ", ".join(missing)
    return f"{prefix}, {base}" if base else prefix


def _patch_positive_prompt(workflow: dict[str, Any], trigger_words: list[str]) -> None:
    if not trigger_words:
        return
    for node in workflow.values():
        if not isinstance(node, dict) or node.get("class_type") != "CLIPTextEncode":
            continue
        title = str((node.get("_meta") or {}).get("title") or "").lower()
        if "negative" in title:
            continue
        inputs = node.setdefault("inputs", {})
        inputs["text"] = merge_trigger_words(str(inputs.get("text") or ""), trigger_words)


def _next_numeric_node_id(workflow: dict[str, Any], floor: int = 100) -> int:
    numeric = [int(k) for k in workflow.keys() if isinstance(k, str) and k.isdigit()]
    return max(floor, (max(numeric) + 1) if numeric else floor)


def inject_lora_stack(
    workflow: dict[str, Any],
    loras: list[dict[str, Any]],
    *,
    inject_triggers: bool = True,
    validate: bool = True,
) -> dict[str, Any]:
    """Return a deep-copied ComfyUI API workflow with single or stacked LoRA nodes wired in.

    Replaces any template placeholder ``LoraLoader`` / ``LoraLoaderModelOnly`` nodes,
    chains the supplied ``loras`` sequentially from the base model/CLIP loaders, rewires
    downstream consumers (``KSampler``, ``CLIPTextEncode``, etc.), and prepends any
    missing ``trigger_words`` into positive ``CLIPTextEncode`` prompts.
    """
    wf = copy.deepcopy(workflow)
    wf_base = infer_workflow_base_model(wf)
    if validate and loras:
        errors, _warnings = validate_lora_stack(loras, expected_base_model=wf_base)
        if errors:
            raise ValueError("Invalid LoRA stack: " + "; ".join(errors))

    base_model_ref, base_clip_ref = _find_base_sources(wf)
    if base_model_ref is None:
        raise ValueError("Workflow has no UNETLoader or CheckpointLoaderSimple MODEL source")

    # Strip any template placeholder LoRA nodes and restore consumers back to base refs.
    lora_node_ids = {
        str(nid)
        for nid, node in wf.items()
        if isinstance(node, dict) and node.get("class_type") in {"LoraLoader", "LoraLoaderModelOnly"}
    }
    if lora_node_ids:
        for nid, node in wf.items():
            if str(nid) in lora_node_ids or not isinstance(node, dict):
                continue
            inputs = node.get("inputs") or {}
            for key, val in list(inputs.items()):
                if isinstance(val, list) and len(val) == 2 and str(val[0]) in lora_node_ids:
                    slot = int(val[1])
                    if slot == 0:
                        inputs[key] = list(base_model_ref)
                    elif slot == 1 and base_clip_ref is not None:
                        inputs[key] = list(base_clip_ref)
        for nid in lora_node_ids:
            wf.pop(nid, None)

    if not loras:
        return wf

    next_id = _next_numeric_node_id(wf, floor=100)
    cur_model: list[Any] = list(base_model_ref)
    cur_clip: list[Any] | None = list(base_clip_ref) if base_clip_ref is not None else None
    created_ids: set[str] = set()

    for idx, spec in enumerate(loras):
        lora_name = str(spec.get("name") or spec.get("lora_name"))
        strength_model = float(spec.get("strength_model", 0.85))
        strength_clip = float(spec.get("strength_clip", 0.0))
        loader_choice = str(spec.get("loader", "auto"))

        if loader_choice == "auto":
            use_clip_loader = strength_clip != 0.0 and cur_clip is not None
            cls = "LoraLoader" if use_clip_loader else "LoraLoaderModelOnly"
        else:
            cls = loader_choice

        if cls == "LoraLoader" and cur_clip is None:
            raise ValueError(f"LoRA {lora_name} requested LoraLoader but workflow has no CLIP loader")

        nid = str(next_id)
        next_id += 1
        created_ids.add(nid)
        role_tag = f" [{spec['role']}]" if spec.get("role") else ""

        if cls == "LoraLoader":
            wf[nid] = {
                "class_type": "LoraLoader",
                "inputs": {
                    "model": list(cur_model),
                    "clip": list(cur_clip),  # type: ignore[arg-type]
                    "lora_name": lora_name,
                    "strength_model": strength_model,
                    "strength_clip": strength_clip,
                },
                "_meta": {"title": f"LoRA {idx + 1}{role_tag}: {lora_name}"},
            }
            cur_model = [nid, 0]
            cur_clip = [nid, 1]
        else:
            wf[nid] = {
                "class_type": "LoraLoaderModelOnly",
                "inputs": {
                    "model": list(cur_model),
                    "lora_name": lora_name,
                    "strength_model": strength_model,
                },
                "_meta": {"title": f"LoRA {idx + 1}{role_tag} (ModelOnly): {lora_name}"},
            }
            cur_model = [nid, 0]

    # Rewire all non-LoRA downstream nodes that consumed the base MODEL or CLIP refs.
    for nid, node in wf.items():
        if str(nid) in created_ids or not isinstance(node, dict):
            continue
        inputs = node.get("inputs") or {}
        for key, val in list(inputs.items()):
            if not (isinstance(val, list) and len(val) == 2):
                continue
            ref = [str(val[0]), int(val[1])]
            if ref == base_model_ref:
                inputs[key] = list(cur_model)
            elif base_clip_ref is not None and cur_clip is not None and ref == base_clip_ref:
                inputs[key] = list(cur_clip)

    if inject_triggers:
        _patch_positive_prompt(wf, collect_trigger_words(loras))

    return wf


def merge_lora_stacks(
    manifest_loras: list[dict[str, Any]] | None,
    item_loras: list[dict[str, Any]] | None,
) -> list[dict[str, Any]]:
    """Combine project-wide manifest LoRAs with item-specific LoRAs (item overrides by name)."""
    merged: list[dict[str, Any]] = []
    index_by_name: dict[str, int] = {}
    for entry in manifest_loras or []:
        if not isinstance(entry, dict):
            continue
        key = str(entry.get("name") or entry.get("lora_name") or "").lower()
        index_by_name[key] = len(merged)
        merged.append(copy.deepcopy(entry))
    for entry in item_loras or []:
        if not isinstance(entry, dict):
            continue
        key = str(entry.get("name") or entry.get("lora_name") or "").lower()
        if key and key in index_by_name:
            merged[index_by_name[key]] = copy.deepcopy(entry)
        else:
            if key:
                index_by_name[key] = len(merged)
            merged.append(copy.deepcopy(entry))
    return merged


def summarize_lora_provenance(loras: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Return compact audit-ready provenance records for manifests, stage meta, and reports."""
    rows: list[dict[str, Any]] = []
    for spec in loras:
        prov = spec.get("provenance") or {}
        rows.append(
            {
                "name": spec.get("name") or spec.get("lora_name"),
                "role": spec.get("role") or "style",
                "base_model": spec.get("base_model"),
                "strength_model": float(spec.get("strength_model", 0.85)),
                "strength_clip": float(spec.get("strength_clip", 0.0)),
                "loader": spec.get("loader", "auto"),
                "trigger_words": list(spec.get("trigger_words") or []),
                "source": prov.get("source"),
                "hf_repo": prov.get("hf_repo"),
                "revision": prov.get("revision"),
                "training_run": prov.get("training_run"),
                "sha256": prov.get("sha256"),
                "base_model_version": prov.get("base_model_version"),
                "license": prov.get("license"),
            }
        )
    return rows


def load_lora_presets(skill_dir: Path) -> dict[str, Any]:
    """Load curated style & asset LoRA presets from ``references/lora-presets.json``."""
    path = skill_dir / "references" / "lora-presets.json"
    return json.loads(path.read_text(encoding="utf-8"))


def get_lora_preset(skill_dir: Path, preset_id: str) -> dict[str, Any] | None:
    data = load_lora_presets(skill_dir)
    for preset in data.get("presets") or []:
        if preset.get("id") == preset_id:
            return preset
    return None


def scan_loras_dir_for_unsafe_files(loras_dir: Path) -> list[str]:
    """Find any non-``.safetensors`` weight files inside ComfyUI ``models/loras/``."""
    if not loras_dir.is_dir():
        return []
    unsafe: list[str] = []
    for p in sorted(loras_dir.rglob("*")):
        if not p.is_file():
            continue
        if p.suffix.lower() in FORBIDDEN_PICKLE_EXTS:
            unsafe.append(str(p.relative_to(loras_dir)))
    return unsafe
