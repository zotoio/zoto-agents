"""Deterministic, cheap TypeSafe Jev vision visual-QA gate for D20 pipelines.

Supports two modes:
- ``asset``: compare rendered GLB turntable / contact sheets against a locked style
  reference (e.g. ``org1.jpg``) to catch mesh decimation holes/pinches, texture
  speckles, floating/unparented props, silhouette drift, or off-palette materials.
- ``gameplay``: compare live Playwright WebGL frames (hero close-up, wide
  establishing shot, action/impact frame, HUD/title frame) against the locked style
  reference and D20 Ultra 60 fps visual rubric (contact shadows, lighting contrast,
  foliage/environment density, tilt-shift on wide shots/sweeps, zero UI/title edge
  clipping).

Zero third-party Python dependencies (stdlib only). Reads ``JEV_API_KEY`` (or
``TYPESAFE_API_KEY``) strictly from the environment — never from CLI flags, never
logged or echoed in errors/reports.
"""

from __future__ import annotations

import base64
import hashlib
import json
import os
import re
import urllib.error
import urllib.parse
import urllib.request
import uuid
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Callable

from .validators import glb_triangle_count, validate_glb_budget

TYPESAFE_API_BASE = "https://api.typesafe.ai"
SYSTEMONE_PATH = "/v1/systemone"
JEV_LATEST = "jev-latest"
# TypeSafe System One images & Box require Jev >= 1.14 (docs.typesafe.ai/images).
JEV_VISION_PIN = "jev-1.14.0"
BOX_MIN_CONF = 0.30

DEFAULT_SCORE_THRESHOLD = 0.75
DEFAULT_ASSET_MAX_TRIS = 24999
MAX_IMAGE_BYTES = 15 * 1024 * 1024

ALLOWED_MODES = frozenset({"asset", "gameplay"})
ALLOWED_IMAGE_FORMATS: dict[str, str] = {
    ".png": "png",
    ".jpg": "jpg",
    ".jpeg": "jpeg",
}
GAMEPLAY_FRAME_SLOTS = ("hero_closeup", "wide_shot", "action_frame", "hud_frame")
_LOOPBACK_HOSTS = frozenset({"127.0.0.1", "localhost", "::1"})
_KEY_ENV_ORDER = ("JEV_API_KEY", "TYPESAFE_API_KEY")
_BEARER_RE = re.compile(r"(Bearer\s+)[^\s\"']+", re.IGNORECASE)


@dataclass(frozen=True)
class CheckSpec:
    id: str
    category: str
    threshold: float
    prompt: str
    true_criteria: str
    false_criteria: str
    fail_summary: str
    fix_instruction: str


ASSET_CHECKS: tuple[CheckSpec, ...] = (
    CheckSpec(
        id="mesh_decimation_clean",
        category="mesh_decimation",
        threshold=0.70,
        prompt="Is the 3D mesh topology free of decimation holes, non-manifold tears, pinched bevels, or collapsed thin geometry across all turntable views?",
        true_criteria="Clean watertight surfaces, smooth silhouettes, and intact thin details across all views",
        false_criteria="Visible holes, jagged decimation tears, pinched corners, or collapsed/missing thin parts",
        fail_summary="Mesh decimation artifacts detected (holes, tears, or pinched geometry).",
        fix_instruction=(
            "Raise TRELLIS.2/Blender decimate floor or add WeightedNormal + Weld cleanup in "
            "postprocess_glb.py, then re-export under 25k tris without collapsing thin limbs/edges."
        ),
    ),
    CheckSpec(
        id="texture_clean",
        category="texture_speckles",
        threshold=0.70,
        prompt="Are the surface albedo and PBR textures clean without speckles, UV seam bleeding, noise blotches, or smeared artifacts?",
        true_criteria="Even, crisp material textures with clean UV transitions and no high-frequency speckles",
        false_criteria="Pixel speckles, UV seam lines, noisy blotches, or smeared/corrupted texture patches",
        fail_summary="Texture speckles, UV seam bleeding, or noisy material patches detected.",
        fix_instruction=(
            "Re-bake or refine albedo/roughness at 1024px with UV dilation/margin padding (ComfyUI "
            "texture_refine or Blender bake margin >= 8px) and remove high-frequency speckle noise."
        ),
    ),
    CheckSpec(
        id="props_grounded_parented",
        category="floating_props",
        threshold=0.75,
        prompt="Are all limbs, accessories, weapons, and attached props cleanly connected/parented with the asset grounded on the floor plane (no floating parts)?",
        true_criteria="All parts firmly connected to the main body and base rests cleanly on the ground plane",
        false_criteria="Floating/detached props, disconnected limbs/accessories, or asset hovering off the ground",
        fail_summary="Floating, detached, or unparented props/parts detected.",
        fix_instruction=(
            "Join or parent detached sub-meshes to the root armature/body in Blender, remove stray "
            "floating islands (Separate by Loose Parts + drop tiny debris), and snap base pivot to Y=0."
        ),
    ),
    CheckSpec(
        id="silhouette_matches_ref",
        category="silhouette_drift",
        threshold=0.70,
        prompt="Do the asset's silhouette, proportions, and signature landmark shapes faithfully match the locked style reference without drift?",
        true_criteria="Proportions, head/body/prop ratios, and readable silhouette match the locked style reference",
        false_criteria="Noticeable silhouette drift, warped proportions, missing signature detail, or generic shape",
        fail_summary="Silhouette or proportion drift relative to the locked style reference.",
        fix_instruction=(
            "Tighten ComfyUI concept/turntable LoRA strength (0.65-0.80) with explicit silhouette cues "
            "or regenerate the studio turnaround on a flat neutral backdrop before re-running TRELLIS.2."
        ),
    ),
    CheckSpec(
        id="palette_material_match",
        category="off_palette_materials",
        threshold=0.70,
        prompt="Do the color palette, roughness/metallic finish, and material language match the locked style reference?",
        true_criteria="Colors and PBR finish (matte/felt/metallic/painted) align closely with the style reference",
        false_criteria="Off-palette hues, washed-out/oversaturated colors, or glossy plastic sheen contradicting the reference",
        fail_summary="Off-palette colors or mismatched material roughness/finish detected.",
        fix_instruction=(
            "Grade baseColor palette to match the locked style sheet swatches and clamp Principled BSDF "
            "roughness/metalness values to the art bible material range before re-exporting GLB."
        ),
    ),
)

ASSET_SCORE_QUESTION: dict[str, Any] = {
    "type": "score",
    "question": "Rate overall 3D hero asset ship-readiness against the locked style reference and topology/material bar (0-3).",
    "criteria": [
        "0: Broken — severe mesh holes, floating detached parts, or unrecognizable silhouette",
        "1: Subpar — visible decimation pinches, texture speckles, or off-palette materials",
        "2: Acceptable — coherent asset needing minor texture, seam, or palette cleanup",
        "3: Ship-ready — clean <25k-tri silhouette, crisp textures, grounded props, faithful style match",
    ],
}

GAMEPLAY_CHECKS: tuple[CheckSpec, ...] = (
    CheckSpec(
        id="style_palette_cohesion",
        category="style_drift",
        threshold=0.70,
        prompt="Do the live WebGL gameplay frames faithfully match the locked style reference's color palette, material feel, and art direction?",
        true_criteria="World, hero, lighting temperature, and materials look cohesive with the locked style reference",
        false_criteria="Off-palette colors, default untextured look, or inconsistent material language vs style reference",
        fail_summary="Live WebGL frames drift from the locked style reference palette/art direction.",
        fix_instruction=(
            "Align ACESFilmic exposure, sky/fog tint, and PBR albedo/roughness palettes with the locked "
            "style reference swatches and verify SRGBColorSpace on all color textures."
        ),
    ),
    CheckSpec(
        id="contact_shadows_grounded",
        category="contact_shadows",
        threshold=0.70,
        prompt="Do the hero, props, and structures exhibit crisp grounded contact shadows without floating silhouettes or detached shadows?",
        true_criteria="Visible grounded contact shadows anchored beneath feet/wheels/props with no peter-panning",
        false_criteria="Objects look pasted/floating with missing shadows, detached shadow offsets, or harsh acne",
        fail_summary="Weak, missing, or detached contact shadows (floating appearance).",
        fix_instruction=(
            "Tighten DirectionalLight shadow frustum around the active camera focus, tune shadow.bias / "
            "shadow.normalBias to eliminate peter-panning, and add soft contact shadow blobs/AO under actors."
        ),
    ),
    CheckSpec(
        id="lighting_contrast_readability",
        category="lighting_contrast",
        threshold=0.70,
        prompt="Is lighting contrast clear with strong key/rim/fill separation so the hero, hazards, and action read immediately at 60 fps?",
        true_criteria="Distinct key light, readable shadow depth, rim separation, and clear figure-ground contrast",
        false_criteria="Flat muddy lighting, blown-out highlights, crushed blacks, or hero blending into background",
        fail_summary="Flat or unbalanced lighting contrast reduces figure-ground readability.",
        fix_instruction=(
            "Increase key-to-fill lighting ratio, add subtle directional rim/backlight on the hero, and "
            "calibrate PMREM environment intensity + ACES tone-mapping exposure."
        ),
    ),
    CheckSpec(
        id="foliage_environment_density",
        category="foliage_density",
        threshold=0.70,
        prompt="Do foliage, ground cover, and environment props provide rich, purposeful density without barren patches or cluttered visual noise?",
        true_criteria="Layered foreground/midground/background foliage and landmarks with clean gameplay sightlines",
        false_criteria="Empty barren ground planes, sparse placeholder props, or noisy foliage obscuring action",
        fail_summary="Sparse/barren environment dressing or unbalanced foliage density.",
        fix_instruction=(
            "Populate instanced ground foliage/rocks/trees along vista edges and silhouette borders using "
            "InstancedMesh LODs while preserving an uncluttered central gameplay lane."
        ),
    ),
    CheckSpec(
        id="tilt_shift_wide_shots",
        category="tilt_shift",
        threshold=0.65,
        prompt="Do wide establishing shots and camera sweeps show subtle tilt-shift miniature depth-of-field framing while keeping the focal subject crisp?",
        true_criteria="Wide/sweep shots display balanced foreground/background tilt-shift softness with sharp focal plane",
        false_criteria="Completely flat infinite-focus wide shots where tilt-shift is expected, or excessive blur on hero",
        fail_summary="Tilt-shift framing missing on wide shots/sweeps or blurring the focal hero.",
        fix_instruction=(
            "Enable subtle tilt-shift depth-of-field on wide establishing and sweep camera rigs (or pass "
            "--tilt-shift in capture_webgl_60fps.mjs) with the focal band centered cleanly on the hero."
        ),
    ),
    CheckSpec(
        id="ui_title_no_clipping",
        category="ui_clipping",
        threshold=0.80,
        prompt="Are all HUD elements, titles, counters, and subtitles completely inside the frame safe area with zero edge clipping or overlap?",
        true_criteria="Every HUD widget, title, and subtitle has generous edge margin and zero overlap/truncation",
        false_criteria="Text or HUD bars clipped at screen edges, overlapping panels, or unreadable typography",
        fail_summary="HUD, title, or subtitle edge clipping or overlap detected.",
        fix_instruction=(
            "Constrain HUD/title containers inside a >= 4% viewport safe-area padding with responsive clamp() "
            "font sizing and re-verify desktop 1920x1080 and 1280x720 captures."
        ),
    ),
)

GAMEPLAY_SCORE_QUESTION: dict[str, Any] = {
    "type": "score",
    "question": "Rate overall live WebGL gameplay visual quality against the Ultra 60 fps showcase bar and style reference (0-3).",
    "criteria": [
        "0: Broken — blank/glitched WebGL canvas, severe UI clipping, or unreadable scene",
        "1: Rough — missing contact shadows, flat lighting, barren environment, or clipped HUD",
        "2: Solid — matches core art direction with minor shadow, foliage, tilt-shift, or HUD polish needed",
        "3: Ultra showcase — grounded shadows, rich contrast & density, crisp tilt-shift, zero UI clipping",
    ],
}

PRIMARY_DEFECT_BOX_QUESTION: dict[str, Any] = {
    "type": "box",
    "question": "Draw a bounding box around the single most prominent visual defect (hole, speckle, floating part, lighting flaw, or clipped UI) if any is visible.",
}


def resolve_jev_api_key(env: dict[str, str] | None = None) -> tuple[str, str] | None:
    """Resolve JEV_API_KEY (preferred) or TYPESAFE_API_KEY from env. Never CLI flags."""
    source = os.environ if env is None else env
    for name in _KEY_ENV_ORDER:
        val = source.get(name)
        if isinstance(val, str) and val.strip():
            return name, val.strip()
    return None


def redact_secrets(text: str, extra_secrets: tuple[str, ...] = ()) -> str:
    """Remove Bearer tokens and known secret strings from diagnostic text."""
    cleaned = _BEARER_RE.sub(r"\1<redacted>", text)
    for secret in extra_secrets:
        if secret:
            cleaned = cleaned.replace(secret, "<redacted>")
    return cleaned


def resolve_base_url(base_url: str | None = None, env: dict[str, str] | None = None) -> str:
    """Validate TypeSafe API base URL (HTTPS required; loopback HTTP allowed for local test mocks)."""
    source = os.environ if env is None else env
    raw = (base_url or source.get("TYPESAFE_BASE_URL") or TYPESAFE_API_BASE).strip().rstrip("/")
    parsed = urllib.parse.urlparse(raw)
    if parsed.scheme == "https" and parsed.netloc:
        return raw
    if parsed.scheme == "http" and (parsed.hostname or "").lower() in _LOOPBACK_HOSTS:
        return raw
    raise ValueError(f"Unsupported TYPESAFE_BASE_URL {raw!r}: must use https:// (or loopback http:// for tests)")


def resolve_vision_model(model: str | None = None, env: dict[str, str] | None = None) -> str:
    source = os.environ if env is None else env
    chosen = (model or source.get("JEV_VISUAL_QA_MODEL") or JEV_VISION_PIN).strip()
    if not chosen or chosen == JEV_LATEST:
        return JEV_VISION_PIN
    return chosen


def encode_image_asset(path: Path, role: str) -> tuple[str, dict[str, Any], int]:
    """Validate and base64-encode a PNG/JPG/JPEG image into a deterministic Jev image asset."""
    p = path.resolve()
    if not p.is_file():
        raise FileNotFoundError(f"Image not found for {role}: {path}")
    ext = p.suffix.lower()
    fmt = ALLOWED_IMAGE_FORMATS.get(ext)
    if not fmt:
        raise ValueError(f"Unsupported image format for {role}: {p.name} (expected .png, .jpg, or .jpeg)")
    data = p.read_bytes()
    if not data:
        raise ValueError(f"Image file is empty for {role}: {path}")
    if len(data) > MAX_IMAGE_BYTES:
        raise ValueError(f"Image exceeds {MAX_IMAGE_BYTES // (1024 * 1024)} MB limit for {role}: {p.name}")
    digest = hashlib.sha256(data).hexdigest()[:16]
    ref = str(uuid.uuid5(uuid.NAMESPACE_URL, f"d20-vqa:{role}:{digest}"))
    asset = {
        "type": "image",
        "format": fmt,
        "data_base64": base64.b64encode(data).decode("ascii"),
    }
    return ref, asset, len(data)


def checks_for_mode(mode: str) -> tuple[CheckSpec, ...]:
    if mode == "asset":
        return ASSET_CHECKS
    if mode == "gameplay":
        return GAMEPLAY_CHECKS
    raise ValueError(f"Unsupported mode {mode!r}; expected one of {sorted(ALLOWED_MODES)}")


def score_question_for_mode(mode: str) -> tuple[str, dict[str, Any]]:
    if mode == "asset":
        return "overall_quality", ASSET_SCORE_QUESTION
    if mode == "gameplay":
        return "ultra_60fps_visual_bar", GAMEPLAY_SCORE_QUESTION
    raise ValueError(f"Unsupported mode {mode!r}")


def build_systemone_request(
    *,
    mode: str,
    candidates: dict[str, Path],
    style_ref: Path | None = None,
    model: str | None = None,
    include_box: bool = True,
    extra_context: dict[str, Any] | None = None,
) -> tuple[dict[str, Any], dict[str, Any]]:
    """Build a verified TypeSafe Jev System One vision request + redacted metadata."""
    if mode not in ALLOWED_MODES:
        raise ValueError(f"Unsupported mode {mode!r}; expected one of {sorted(ALLOWED_MODES)}")
    if not candidates:
        raise ValueError("At least one candidate image is required for visual QA")

    resolved_model = resolve_vision_model(model)
    assets: dict[str, dict[str, Any]] = {}
    asset_bytes: dict[str, int] = {}
    candidate_refs: dict[str, str] = {}

    style_ref_uuid: str | None = None
    if style_ref is not None:
        style_ref_uuid, asset_obj, nbytes = encode_image_asset(style_ref, "style_reference")
        assets[style_ref_uuid] = asset_obj
        asset_bytes["style_reference"] = nbytes

    for label, img_path in candidates.items():
        ref, asset_obj, nbytes = encode_image_asset(img_path, f"candidate:{label}")
        assets[ref] = asset_obj
        asset_bytes[f"candidate:{label}"] = nbytes
        candidate_refs[label] = ref

    state: dict[str, Any] = {
        "gate": "d20_visual_qa",
        "mode": mode,
        "has_style_reference": style_ref_uuid is not None,
        "candidates": candidate_refs,
    }
    if style_ref_uuid is not None:
        state["style_reference"] = style_ref_uuid
    if extra_context:
        state["context"] = extra_context

    questions: dict[str, dict[str, Any]] = {}
    for spec in checks_for_mode(mode):
        questions[spec.id] = {
            "type": "noul",
            "question": spec.prompt,
            "criteria": {
                "true": spec.true_criteria,
                "false": spec.false_criteria,
            },
        }
    score_key, score_q = score_question_for_mode(mode)
    questions[score_key] = dict(score_q)
    if include_box:
        questions["primary_defect_box"] = dict(PRIMARY_DEFECT_BOX_QUESTION)

    body = {
        "model": resolved_model,
        "state": state,
        "questions": questions,
        "assets": assets,
    }
    meta = {
        "model": resolved_model,
        "uses_images": True,
        "uses_box": bool(include_box),
        "headers": {
            "Authorization": "Bearer <redacted>",
            "Content-Type": "application/json",
            "Accept": "application/json",
            "TypeSafe-Danger-Zone-Images": "true",
        },
        "asset_count": len(assets),
        "asset_bytes": asset_bytes,
        "question_ids": list(questions.keys()),
    }
    return body, meta


def default_mock_systemone_response(mode: str, verdict: str = "pass") -> dict[str, Any]:
    """Deterministic offline Jev System One response for CI and dry verification."""
    specs = checks_for_mode(mode)
    score_key, _ = score_question_for_mode(mode)
    answers: dict[str, Any] = {}
    if verdict == "pass":
        for idx, spec in enumerate(specs):
            answers[spec.id] = {"type": "noul", "noul": round(0.92 - (idx * 0.01), 3)}
        answers[score_key] = {
            "type": "score",
            "score": 3,
            "probabilities": [0.01, 0.03, 0.14, 0.82],
            "confidence": 0.82,
        }
        answers["primary_defect_box"] = {
            "type": "box",
            "box": {"top": 0.0, "bottom": 0.0, "left": 0.0, "right": 0.0},
            "confidence": 0.05,
        }
    elif verdict == "fail":
        for idx, spec in enumerate(specs):
            val = 0.38 if idx in (0, 1) else 0.84
            answers[spec.id] = {"type": "noul", "noul": val}
        answers[score_key] = {
            "type": "score",
            "score": 1,
            "probabilities": [0.12, 0.68, 0.17, 0.03],
            "confidence": 0.68,
        }
        answers["primary_defect_box"] = {
            "type": "box",
            "box": {"top": 0.18, "bottom": 0.56, "left": 0.24, "right": 0.62},
            "confidence": 0.78,
        }
    else:
        raise ValueError(f"Unsupported mock verdict {verdict!r}; expected 'pass' or 'fail'")

    return {
        "model": JEV_VISION_PIN,
        "answers": answers,
        "usage": {"input_tokens": 1120, "output_tokens": 48},
    }


def post_systemone(
    body: dict[str, Any],
    *,
    api_key: str,
    base_url: str | None = None,
    timeout_s: float = 45.0,
) -> dict[str, Any]:
    """Send a System One vision request over HTTPS using Python stdlib urllib."""
    endpoint = f"{resolve_base_url(base_url)}{SYSTEMONE_PATH}"
    payload = json.dumps(body, separators=(",", ":")).encode("utf-8")
    req = urllib.request.Request(
        endpoint,
        data=payload,
        method="POST",
        headers={
            "Authorization": f"Bearer {api_key}",
            "Content-Type": "application/json",
            "Accept": "application/json",
            "TypeSafe-Danger-Zone-Images": "true",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout_s) as resp:
            raw = resp.read().decode("utf-8", errors="replace")
            return json.loads(raw) if raw.strip() else {}
    except urllib.error.HTTPError as err:
        detail = ""
        try:
            detail = err.read().decode("utf-8", errors="replace")[:400]
        except Exception:
            detail = ""
        safe_detail = redact_secrets(detail, (api_key,))
        raise RuntimeError(f"Jev System One HTTP {err.code}: {safe_detail}") from None
    except urllib.error.URLError as err:
        safe_reason = redact_secrets(str(err.reason), (api_key,))
        raise RuntimeError(f"Jev System One connection failed: {safe_reason}") from None


def _evaluate_local_budgets(
    *,
    mode: str,
    glb_path: Path | None,
    max_tris: int,
    fps_report_path: Path | None,
    min_fps: float,
) -> tuple[dict[str, Any], list[dict[str, Any]]]:
    budget_info: dict[str, Any] = {}
    findings: list[dict[str, Any]] = []

    if mode == "asset" and glb_path is not None:
        tris = glb_triangle_count(glb_path)
        issues = validate_glb_budget(glb_path, max_tris)
        budget_info["glb"] = {
            "path": str(glb_path),
            "triangle_count": tris,
            "max_tris": max_tris,
            "ok": not issues,
            "issues": issues,
        }
        if issues:
            findings.append(
                {
                    "id": "glb_triangle_budget",
                    "severity": "error",
                    "category": "mesh_budget",
                    "score": 0.0,
                    "threshold": 1.0,
                    "summary": f"GLB budget check failed ({', '.join(issues)}).",
                    "fix": (
                        f"Re-run Blender postprocess_glb.py with --max-tris {max_tris} "
                        "so exported hero GLB stays strictly below 25k triangles."
                    ),
                }
            )

    if mode == "gameplay" and fps_report_path is not None:
        if not fps_report_path.is_file():
            raise FileNotFoundError(f"FPS/capture report not found: {fps_report_path}")
        rep = json.loads(fps_report_path.read_text(encoding="utf-8"))
        fps = rep.get("fps")
        console_errs = int(rep.get("consoleErrors", 0) or 0)
        page_errs = int(rep.get("pageErrors", 0) or 0)
        failed_reqs = int(rep.get("failedRequests", 0) or 0)
        software_gpu = bool(rep.get("softwareGpu", False))
        ok_fps = fps is None or float(fps) >= min_fps
        ok_errors = console_errs == 0 and page_errs == 0 and failed_reqs == 0
        budget_info["capture_report"] = {
            "path": str(fps_report_path),
            "fps": fps,
            "min_fps": min_fps,
            "console_errors": console_errs,
            "page_errors": page_errs,
            "failed_requests": failed_reqs,
            "software_gpu": software_gpu,
            "ok": ok_fps and ok_errors,
        }
        if not ok_fps:
            findings.append(
                {
                    "id": "webgl_fps_bar",
                    "severity": "error",
                    "category": "performance_60fps",
                    "score": 0.0,
                    "threshold": 1.0,
                    "summary": f"Capture FPS ({fps}) is below the {min_fps:g} fps Ultra bar.",
                    "fix": "Profile draw calls/instancing and re-capture at 60 fps on real GPU hardware.",
                }
            )
        if not ok_errors:
            findings.append(
                {
                    "id": "webgl_runtime_errors",
                    "severity": "error",
                    "category": "runtime_errors",
                    "score": 0.0,
                    "threshold": 1.0,
                    "summary": (
                        f"WebGL capture recorded errors (console={console_errs}, "
                        f"page={page_errs}, failedRequests={failed_reqs})."
                    ),
                    "fix": "Resolve all browser console, page, and missing-asset errors before shipping.",
                }
            )
        if software_gpu:
            findings.append(
                {
                    "id": "webgl_software_gpu",
                    "severity": "warn",
                    "category": "gpu_hardware",
                    "score": 0.5,
                    "threshold": 1.0,
                    "summary": "Capture ran on a software WebGL renderer instead of hardware GPU.",
                    "fix": "Re-capture on real GPU hardware (e.g. zoto RTX 4090) with --enable-gpu.",
                }
            )

    return budget_info, findings


def evaluate_systemone_response(
    *,
    mode: str,
    response: dict[str, Any],
    threshold: float = DEFAULT_SCORE_THRESHOLD,
    budget_info: dict[str, Any] | None = None,
    budget_findings: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    """Convert raw Jev System One answers into deterministic pass/score/findings/fix_instructions."""
    specs = checks_for_mode(mode)
    score_key, _ = score_question_for_mode(mode)
    answers = response.get("answers") or {}

    checks_out: dict[str, dict[str, Any]] = {}
    findings: list[dict[str, Any]] = list(budget_findings or [])
    noul_values: list[float] = []

    box_ans = answers.get("primary_defect_box") or {}
    box_conf = float(box_ans.get("confidence", 0.0) or 0.0)
    defect_box = box_ans.get("box") if box_conf >= BOX_MIN_CONF and isinstance(box_ans.get("box"), dict) else None

    for spec in specs:
        ans = answers.get(spec.id) or {}
        raw_val = ans.get("noul")
        if raw_val is None:
            noul = 0.0
            missing = True
        else:
            noul = max(0.0, min(1.0, float(raw_val)))
            missing = False
        passed = (not missing) and (noul >= spec.threshold)
        noul_values.append(noul)
        checks_out[spec.id] = {
            "pass": passed,
            "noul": round(noul, 4),
            "threshold": spec.threshold,
            "category": spec.category,
        }
        if not passed:
            finding: dict[str, Any] = {
                "id": spec.id,
                "severity": "error",
                "category": spec.category,
                "score": round(noul, 4),
                "threshold": spec.threshold,
                "summary": "Missing Jev check answer." if missing else spec.fail_summary,
                "fix": spec.fix_instruction,
            }
            if defect_box is not None:
                finding["box"] = defect_box
                finding["box_confidence"] = round(box_conf, 4)
            findings.append(finding)

    score_ans = answers.get(score_key) or {}
    rubric_raw = score_ans.get("score")
    rubric_score = max(0.0, min(3.0, float(rubric_raw))) if rubric_raw is not None else 0.0
    rubric_norm = rubric_score / 3.0
    avg_noul = sum(noul_values) / len(noul_values) if noul_values else 0.0
    combined_score = round((0.7 * avg_noul) + (0.3 * rubric_norm), 4)

    if rubric_score < 2.0:
        findings.append(
            {
                "id": score_key,
                "severity": "error",
                "category": "rubric_bar",
                "score": round(rubric_score, 2),
                "threshold": 2.0,
                "summary": f"Overall Jev visual rubric score {rubric_score:g}/3 is below the 2/3 ship floor.",
                "fix": "Address all flagged visual defects and re-run d20-visual-qa until rubric score >= 2/3.",
            }
        )

    has_error = any(f["severity"] == "error" for f in findings)
    gate_pass = (not has_error) and (combined_score >= threshold) and (rubric_score >= 2.0)

    fix_instructions = list(dict.fromkeys(f["fix"] for f in findings if f.get("fix")))
    return {
        "pass": gate_pass,
        "score": combined_score,
        "threshold": threshold,
        "rubric_score": round(rubric_score, 2),
        "rubric_confidence": round(float(score_ans.get("confidence", 0.0) or 0.0), 4),
        "checks": checks_out,
        "defect_box": {"box": defect_box, "confidence": round(box_conf, 4)} if defect_box else None,
        "findings": findings,
        "fix_instructions": fix_instructions,
        "budget_checks": budget_info or {},
        "usage": response.get("usage") or {},
    }


def discover_gameplay_frames(frames_dir: Path) -> dict[str, Path]:
    """Auto-discover canonical gameplay keyframes from a capture directory."""
    if not frames_dir.is_dir():
        raise FileNotFoundError(f"Frames directory not found: {frames_dir}")
    found: dict[str, Path] = {}
    for slot in GAMEPLAY_FRAME_SLOTS:
        for ext in (".png", ".jpg", ".jpeg"):
            cand = frames_dir / f"{slot}{ext}"
            if cand.is_file():
                found[slot] = cand
                break
    if found:
        return found
    # Fallback to sorted images in directory
    imgs = sorted(
        p for p in frames_dir.iterdir() if p.is_file() and p.suffix.lower() in ALLOWED_IMAGE_FORMATS
    )
    for idx, img in enumerate(imgs[:8]):
        found[img.stem or f"frame_{idx}"] = img
    return found


def run_visual_qa(
    *,
    mode: str,
    candidates: dict[str, Path],
    style_ref: Path | None = None,
    glb_path: Path | None = None,
    max_tris: int = DEFAULT_ASSET_MAX_TRIS,
    fps_report_path: Path | None = None,
    min_fps: float = 60.0,
    threshold: float = DEFAULT_SCORE_THRESHOLD,
    model: str | None = None,
    include_box: bool = True,
    dry_run: bool = False,
    mock: bool = False,
    mock_verdict: str = "pass",
    mock_response_path: Path | None = None,
    base_url: str | None = None,
    timeout_s: float = 45.0,
    transport: Callable[[dict[str, Any], str], dict[str, Any]] | None = None,
    env: dict[str, str] | None = None,
) -> dict[str, Any]:
    """Run the D20 Jev automated visual-QA gate in asset or gameplay mode."""
    extra_context: dict[str, Any] = {}
    budget_info, budget_findings = _evaluate_local_budgets(
        mode=mode,
        glb_path=glb_path,
        max_tris=max_tris,
        fps_report_path=fps_report_path,
        min_fps=min_fps,
    )
    if budget_info:
        extra_context["budgets"] = budget_info

    body, req_meta = build_systemone_request(
        mode=mode,
        candidates=candidates,
        style_ref=style_ref,
        model=model,
        include_box=include_box,
        extra_context=extra_context or None,
    )

    images_summary = {
        "style_ref": str(style_ref) if style_ref else None,
        "candidates": {k: str(v) for k, v in candidates.items()},
    }

    if dry_run:
        return {
            "ok": True,
            "pass": True,
            "dry_run": True,
            "mode": mode,
            "source": "dry_run",
            "model": req_meta["model"],
            "score": None,
            "threshold": threshold,
            "findings": budget_findings,
            "fix_instructions": [f["fix"] for f in budget_findings if f.get("fix")],
            "budget_checks": budget_info,
            "images": images_summary,
            "request_preview": {
                "endpoint": f"{resolve_base_url(base_url, env=env)}{SYSTEMONE_PATH}",
                "headers": req_meta["headers"],
                "model": req_meta["model"],
                "asset_count": req_meta["asset_count"],
                "asset_bytes": req_meta["asset_bytes"],
                "question_ids": req_meta["question_ids"],
            },
        }

    if mock_response_path is not None:
        raw_resp = json.loads(mock_response_path.read_text(encoding="utf-8"))
        source = "mock_file"
    elif mock:
        raw_resp = default_mock_systemone_response(mode, verdict=mock_verdict)
        source = "mock"
    else:
        resolved = resolve_jev_api_key(env=env)
        if not resolved:
            raise PermissionError(
                "JEV_API_KEY (or TYPESAFE_API_KEY) is not set in the environment. "
                "Export JEV_API_KEY for live visual QA or pass --dry-run / --mock."
            )
        _key_name, api_key = resolved
        if transport is not None:
            raw_resp = transport(body, api_key)
        else:
            raw_resp = post_systemone(body, api_key=api_key, base_url=base_url, timeout_s=timeout_s)
        source = "live"

    evaluated = evaluate_systemone_response(
        mode=mode,
        response=raw_resp,
        threshold=threshold,
        budget_info=budget_info,
        budget_findings=budget_findings,
    )
    return {
        "ok": True,
        "mode": mode,
        "source": source,
        "model": raw_resp.get("model") or req_meta["model"],
        "images": images_summary,
        **evaluated,
    }
