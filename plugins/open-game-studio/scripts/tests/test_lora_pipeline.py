import json
import os
import struct
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parents[2]
SKILL = ROOT / "skills/ai-asset-pipeline"
sys.path.insert(0, str(SKILL))

from local_gpu.adapters.comfy_stages import prepare_comfy_workflow  # noqa: E402
from local_gpu.handoff import compile_batch_manifest, validate_handoff  # noqa: E402
from local_gpu.install.core import diagnose  # noqa: E402
from local_gpu.lora import (  # noqa: E402
    get_lora_preset,
    infer_workflow_base_model,
    inject_lora_stack,
    inspect_safetensors_header,
    load_lora_presets,
    merge_lora_stacks,
    scan_loras_dir_for_unsafe_files,
    summarize_lora_provenance,
    validate_lora_filename,
    validate_lora_provenance,
    validate_lora_spec,
)
from local_gpu.manifest import load_manifest  # noqa: E402
from local_gpu.runner import stage_cache_fingerprint  # noqa: E402


def _write_fake_safetensors(path: Path, header: dict) -> Path:
    raw = json.dumps(header).encode("utf-8")
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(struct.pack("<Q", len(raw)) + raw + b"\x00" * 16)
    return path


def _hf_lora(
    name: str = "styles/wool_felt_flux2.safetensors",
    base_model: str = "flux2_klein",
    loader: str = "LoraLoaderModelOnly",
    strength_model: float = 0.75,
    strength_clip: float = 0.75,
    trigger_words: list[str] | None = None,
) -> dict:
    return {
        "name": name,
        "base_model": base_model,
        "loader": loader,
        "strength_model": strength_model,
        "strength_clip": strength_clip,
        "trigger_words": trigger_words if trigger_words is not None else ["felt_diorama_v1"],
        "provenance": {
            "source": "huggingface",
            "hf_repo": "example-org/felt-diorama-flux2",
            "revision": "a" * 40,
            "base_model_version": "FLUX.2-klein-4B (Apache-2.0)",
            "license": "Apache-2.0",
        },
    }


def _local_lora(
    name: str = "styles/art_bible_sdxl.safetensors",
    base_model: str = "sdxl",
    loader: str = "LoraLoader",
    strength_model: float = 0.8,
    strength_clip: float = 0.7,
) -> dict:
    return {
        "name": name,
        "base_model": base_model,
        "loader": loader,
        "strength_model": strength_model,
        "strength_clip": strength_clip,
        "trigger_words": ["cel_ink_v1"],
        "provenance": {
            "source": "local_trained",
            "base_model_version": "SDXL-1.0 (OpenRAIL++-M)",
            "license": "Project-Internal",
            "training_run": "sd-scripts-run-01",
            "sha256": "b" * 64,
            "dataset_frames": 15,
        },
    }


class LoraValidationSecurityTests(unittest.TestCase):
    def test_rejects_legacy_pickle_formats_and_path_traversal(self):
        for bad in [
            "bad.ckpt",
            "bad.pt",
            "bad.pth",
            "bad.bin",
            "bad.pkl",
            "bad.pickle",
            "bad.joblib",
            "no_extension",
            "/etc/passwd.safetensors",
            "../escape.safetensors",
            "styles/../../escape.safetensors",
            "",
        ]:
            issues = validate_lora_filename(bad)
            self.assertTrue(issues, f"Expected rejection for {bad!r}")

        self.assertEqual(validate_lora_filename("styles/felt_v1.safetensors"), [])
        self.assertEqual(validate_lora_filename("turntable.safetensors"), [])

    def test_provenance_enforces_hf_sha_and_license(self):
        valid = _hf_lora()["provenance"]
        self.assertEqual(validate_lora_provenance(valid), [])

        bad_rev = dict(valid, revision="main")
        rev_issues = validate_lora_provenance(bad_rev)
        self.assertTrue(rev_issues)
        self.assertTrue(any("revision" in m for m in rev_issues))

        missing_license = dict(valid)
        missing_license.pop("license")
        self.assertTrue(any("license" in m for m in validate_lora_provenance(missing_license)))

        bad_local = {"source": "local_trained", "base_model_version": "SDXL 1.0", "license": "MIT"}
        self.assertTrue(any("training_run" in m for m in validate_lora_provenance(bad_local)))

        ok_local = _local_lora()["provenance"]
        self.assertEqual(validate_lora_provenance(ok_local), [])

    def test_base_model_compatibility_check(self):
        sdxl_lora = _local_lora(base_model="sdxl")
        errors, _warnings = validate_lora_spec(sdxl_lora, expected_base_model="flux2_klein")
        self.assertTrue(errors)
        self.assertTrue(any("flux2_klein" in m and "sdxl" in m for m in errors))

        flux_lora = _hf_lora(base_model="flux2_klein")
        ok_errors, _ok_warnings = validate_lora_spec(flux_lora, expected_base_model="flux2_klein")
        self.assertEqual(ok_errors, [])

    def test_safetensors_header_inspection_safe_and_rejects_corrupt(self):
        with tempfile.TemporaryDirectory() as tmp:
            st = _write_fake_safetensors(
                Path(tmp) / "felt.safetensors",
                {
                    "__metadata__": {
                        "ss_base_model_version": "sdxl_base_v1-0",
                        "modelspec.title": "Felt Style",
                    },
                    "lora_unet_down_blocks_0.lora_up.weight": {
                        "dtype": "BF16",
                        "shape": [16, 320],
                        "data_offsets": [0, 16],
                    },
                },
            )
            info = inspect_safetensors_header(st, compute_sha256=True)
            self.assertTrue(info["ok"])
            self.assertEqual(info["tensor_count"], 1)
            self.assertEqual(info["inferred_base_model"], "sdxl")
            self.assertEqual(len(info["sha256"]), 64)

            bad_ext = Path(tmp) / "evil.pt"
            bad_ext.write_bytes(b"\x80\x04not_safetensors")
            bad_info = inspect_safetensors_header(bad_ext)
            self.assertFalse(bad_info["ok"])

            corrupt = Path(tmp) / "corrupt.safetensors"
            corrupt.write_bytes(struct.pack("<Q", 100_000_000) + b"{}")
            corrupt_info = inspect_safetensors_header(corrupt)
            self.assertFalse(corrupt_info["ok"])

    def test_scan_loras_dir_flags_unsafe_pickle_files(self):
        with tempfile.TemporaryDirectory() as tmp:
            loras_dir = Path(tmp) / "models" / "loras"
            loras_dir.mkdir(parents=True)
            (loras_dir / "good.safetensors").write_bytes(b"ok")
            (loras_dir / "legacy.ckpt").write_bytes(b"bad")
            (loras_dir / "nested").mkdir()
            (loras_dir / "nested" / "weights.pt").write_bytes(b"bad")
            unsafe = scan_loras_dir_for_unsafe_files(loras_dir)
            self.assertEqual(len(unsafe), 2)
            self.assertIn("legacy.ckpt", unsafe)
            self.assertIn("nested/weights.pt", unsafe)


class ComfyWorkflowInjectionTests(unittest.TestCase):
    def test_all_shipped_templates_infer_base_model(self):
        wf_dir = SKILL / "local_gpu/comfy_workflows"
        expected = {
            "z_image_turbo.api.json": "z_image_turbo",
            "flux2_klein_edit.api.json": "flux2_klein",
            "flux_lora_concept.api.json": "flux2_klein",
            "sdxl_lora_concept.api.json": "sdxl",
            "turntable_lora_sheet.api.json": "flux2_klein",
        }
        for fname, base in expected.items():
            wf = json.loads((wf_dir / fname).read_text(encoding="utf-8"))
            self.assertEqual(infer_workflow_base_model(wf), base, fname)

    def test_single_and_stacked_flux_lora_model_only_injection(self):
        wf_dir = SKILL / "local_gpu/comfy_workflows"
        wf = json.loads((wf_dir / "turntable_lora_sheet.api.json").read_text(encoding="utf-8"))
        stack = [
            _hf_lora("styles/felt_v1.safetensors", trigger_words=["felt_v1", "wool diorama"]),
            _hf_lora(
                "utility/turntable_v1.safetensors",
                strength_model=0.6,
                trigger_words=["wool diorama", "3d studio turnaround"],
            ),
        ]
        out = inject_lora_stack(wf, stack)
        lora_nodes = [
            (nid, node)
            for nid, node in sorted(out.items(), key=lambda kv: int(kv[0]) if kv[0].isdigit() else 0)
            if isinstance(node, dict) and node.get("class_type") == "LoraLoaderModelOnly"
        ]
        self.assertEqual(len(lora_nodes), 2)
        first_id, first_node = lora_nodes[0]
        second_id, second_node = lora_nodes[1]
        self.assertEqual(first_node["inputs"]["model"], ["1", 0])
        self.assertEqual(first_node["inputs"]["lora_name"], "styles/felt_v1.safetensors")
        self.assertEqual(second_node["inputs"]["model"], [first_id, 0])
        self.assertEqual(second_node["inputs"]["strength_model"], 0.6)
        # KSampler rewired to tail of LoRA stack
        ksamplers = [n for n in out.values() if isinstance(n, dict) and n.get("class_type") == "KSampler"]
        self.assertEqual(ksamplers[0]["inputs"]["model"], [second_id, 0])
        # Deduplicated trigger words merged into positive prompt
        pos_nodes = [
            n
            for n in out.values()
            if isinstance(n, dict)
            and n.get("class_type") == "CLIPTextEncode"
            and "negative" not in str((n.get("_meta") or {}).get("title", "")).lower()
        ]
        pos = pos_nodes[0]["inputs"]["text"]
        self.assertIn("felt_v1", pos)
        self.assertIn("3d studio turnaround", pos)
        self.assertEqual(pos.count("wool diorama"), 1)

    def test_sdxl_stacked_lora_loader_rewires_both_model_and_clip(self):
        wf_dir = SKILL / "local_gpu/comfy_workflows"
        wf = json.loads((wf_dir / "sdxl_lora_concept.api.json").read_text(encoding="utf-8"))
        stack = [
            _local_lora("styles/cel_a.safetensors", base_model="sdxl", loader="LoraLoader", strength_model=0.8, strength_clip=0.7),
            _local_lora("styles/cel_b.safetensors", base_model="sdxl", loader="LoraLoader", strength_model=0.45, strength_clip=0.4),
        ]
        out = inject_lora_stack(wf, stack)
        lora_nodes = [
            (nid, node)
            for nid, node in sorted(out.items(), key=lambda kv: int(kv[0]) if kv[0].isdigit() else 0)
            if isinstance(node, dict) and node.get("class_type") == "LoraLoader"
        ]
        self.assertEqual(len(lora_nodes), 2)
        first_id, first_node = lora_nodes[0]
        second_id, second_node = lora_nodes[1]
        self.assertEqual(first_node["inputs"]["model"], ["1", 0])
        self.assertEqual(first_node["inputs"]["clip"], ["1", 1])
        self.assertEqual(second_node["inputs"]["model"], [first_id, 0])
        self.assertEqual(second_node["inputs"]["clip"], [first_id, 1])
        # Positive & negative CLIPTextEncode and KSampler rewired to tail
        for node in out.values():
            if isinstance(node, dict) and node.get("class_type") == "CLIPTextEncode":
                self.assertEqual(node["inputs"]["clip"], [second_id, 1])
            if isinstance(node, dict) and node.get("class_type") == "KSampler":
                self.assertEqual(node["inputs"]["model"], [second_id, 0])

    def test_prepare_comfy_workflow_applies_preset_and_merges_loras(self):
        preset = get_lora_preset(SKILL, "wool_felt_diorama")
        self.assertIsNotNone(preset)
        workflow, errors, _warnings = prepare_comfy_workflow(
            "turntable_lora_sheet",
            positive="brass beetle",
            negative="blurry",
            seed=7,
            resolution_px=1024,
            loras=[_hf_lora("styles/felt.safetensors")],
            preset=preset,
        )
        self.assertEqual(errors, [])
        pos_nodes = [
            n
            for n in workflow.values()
            if isinstance(n, dict)
            and n.get("class_type") == "CLIPTextEncode"
            and "negative" not in str((n.get("_meta") or {}).get("title", "")).lower()
        ]
        self.assertIn("wool-felt", pos_nodes[0]["inputs"]["text"].lower())


class PresetsHandoffBatchAndCliTests(unittest.TestCase):
    def test_curated_presets_load_and_reference_existing_templates(self):
        presets = load_lora_presets(SKILL)["presets"]
        self.assertGreaterEqual(len(presets), 6)
        wf_dir = SKILL / "local_gpu/comfy_workflows"
        for p in presets:
            tpl = p["workflow_template"]
            self.assertTrue((wf_dir / f"{tpl}.api.json").is_file(), f"Preset {p['id']} missing template {tpl}")
            self.assertIn(p["recommended_loader"], ("LoraLoader", "LoraLoaderModelOnly"))

    def test_handoff_art_direction_loras_compile_and_run_mock_batch(self):
        with tempfile.TemporaryDirectory() as tmp:
            proj = Path(tmp)
            (proj / "design").mkdir()
            (proj / "design/game-brief.md").write_text("# brief\n", encoding="utf-8")
            handoff = json.loads((SKILL / "examples/production-handoff.mock.json").read_text(encoding="utf-8"))
            handoff["approved_design"]["brief_path"] = "design/game-brief.md"
            handoff["art_direction"] = {
                "lora_preset": "wool_felt_diorama",
                "loras": [_hf_lora("styles/felt_bible.safetensors")],
            }
            handoff["asset_requests"][0]["workflow_template"] = "turntable_lora_sheet"
            handoff["asset_requests"][0]["loras"] = [
                _hf_lora("utility/turntable.safetensors", strength_model=0.6, trigger_words=["3d studio turnaround"])
            ]

            self.assertEqual(validate_handoff(handoff, proj), [])
            compiled = compile_batch_manifest(handoff, proj, SKILL)
            self.assertEqual(compiled["lora_preset"], "wool_felt_diorama")
            self.assertEqual(len(compiled["loras"]), 1)
            self.assertEqual(compiled["items"][0]["workflow_template"], "turntable_lora_sheet")

            manifest_path = proj / "batch.json"
            manifest_path.write_text(json.dumps(compiled, indent=2), encoding="utf-8")
            loaded = load_manifest(manifest_path, proj)
            self.assertEqual(len(loaded["items"][0]["_effective_loras"]), 2)

            script = SKILL / "scripts/ogs_asset_batch.py"
            res = subprocess.run(
                [sys.executable, str(script), "--project", str(proj), "--manifest", str(manifest_path), "--mock"],
                capture_output=True,
                text=True,
                check=False,
            )
            self.assertEqual(res.returncode, 0, res.stderr + res.stdout)
            out_dir = proj / loaded["output_dir"]
            result_doc = json.loads((out_dir / "batch-result.json").read_text(encoding="utf-8"))
            self.assertEqual(len(result_doc["lora_provenance"]), 2)

    def test_example_batch_lora_demo_runs_cleanly_and_cache_fingerprints_loras(self):
        example = SKILL / "examples/batch-lora-demo.mock.json"
        with tempfile.TemporaryDirectory() as tmp:
            proj = Path(tmp)
            script = SKILL / "scripts/ogs_asset_batch.py"
            res = subprocess.run(
                [sys.executable, str(script), "--project", str(proj), "--manifest", str(example), "--mock"],
                capture_output=True,
                text=True,
                check=False,
            )
            self.assertEqual(res.returncode, 0, res.stderr + res.stdout)
            result_doc = json.loads((proj / ".ogs-cache/lora-demo-batch/out/batch-result.json").read_text(encoding="utf-8"))
            self.assertTrue(result_doc["ok"])
            self.assertEqual(len(result_doc["lora_provenance"]), 2)

            item_a = {"id": "p", "kind": "concept", "prompts": {"concept": "cat"}, "loras": [_hf_lora(strength_model=0.7)]}
            item_b = {"id": "p", "kind": "concept", "prompts": {"concept": "cat"}, "loras": [_hf_lora(strength_model=0.9)]}
            self.assertNotEqual(
                stage_cache_fingerprint(
                    project_root=proj,
                    batch_id="b1",
                    item=item_a,
                    stage="concept_art",
                    inputs={},
                    manifest={"seed": 42},
                    pins={},
                    mock=True,
                    dry_run=False,
                ),
                stage_cache_fingerprint(
                    project_root=proj,
                    batch_id="b1",
                    item=item_b,
                    stage="concept_art",
                    inputs={},
                    manifest={"seed": 42},
                    pins={},
                    mock=True,
                    dry_run=False,
                ),
            )

    def test_lora_workflow_cli_subcommands(self):
        cli = SKILL / "scripts/lora_workflow.py"
        example = SKILL / "examples/batch-lora-demo.mock.json"

        r_presets = subprocess.run([sys.executable, str(cli), "list-presets"], capture_output=True, text=True, check=False)
        self.assertEqual(r_presets.returncode, 0, r_presets.stderr)
        preset_ids = [p["id"] for p in json.loads(r_presets.stdout)["presets"]]
        self.assertIn("wool_felt_diorama", preset_ids)

        r_val = subprocess.run([sys.executable, str(cli), "validate", "--manifest", str(example)], capture_output=True, text=True, check=False)
        self.assertEqual(r_val.returncode, 0, r_val.stderr + r_val.stdout)
        self.assertTrue(json.loads(r_val.stdout)["ok"])

        r_prov = subprocess.run([sys.executable, str(cli), "provenance-table", "--manifest", str(example)], capture_output=True, text=True, check=False)
        self.assertEqual(r_prov.returncode, 0, r_prov.stderr)
        self.assertIn("styles/felt_bible_v1.safetensors", r_prov.stdout)
        self.assertIn("utility/studio_turntable_flux2.safetensors", r_prov.stdout)

        with tempfile.TemporaryDirectory() as tmp:
            spec_path = Path(tmp) / "loras.json"
            spec_path.write_text(json.dumps([_hf_lora()]), encoding="utf-8")
            out_wf = Path(tmp) / "compiled.api.json"
            r_build = subprocess.run(
                [
                    sys.executable,
                    str(cli),
                    "build-workflow",
                    "--template",
                    "flux_lora_concept",
                    "--preset",
                    "wool_felt_diorama",
                    "--positive",
                    "clockwork owl",
                    "--loras",
                    str(spec_path),
                    "--out",
                    str(out_wf),
                ],
                capture_output=True,
                text=True,
                check=False,
            )
            self.assertEqual(r_build.returncode, 0, r_build.stderr + r_build.stdout)
            compiled_wf = json.loads(out_wf.read_text(encoding="utf-8"))
            lora_nodes = [n for n in compiled_wf.values() if isinstance(n, dict) and n.get("class_type") == "LoraLoaderModelOnly"]
            self.assertEqual(len(lora_nodes), 1)

            r_train_ai = subprocess.run(
                [
                    sys.executable,
                    str(cli),
                    "train-config",
                    "--trainer",
                    "ai-toolkit",
                    "--name",
                    "felt_v1",
                    "--base-model",
                    "flux2_klein",
                    "--dataset",
                    "./frames",
                    "--trigger",
                    "felt_v1",
                ],
                capture_output=True,
                text=True,
                check=False,
            )
            self.assertEqual(r_train_ai.returncode, 0, r_train_ai.stderr)
            self.assertIn("push_to_hub: false", r_train_ai.stdout)
            self.assertIn("type: lora", r_train_ai.stdout)

            r_train_sd = subprocess.run(
                [
                    sys.executable,
                    str(cli),
                    "train-config",
                    "--trainer",
                    "sd-scripts",
                    "--name",
                    "cel_v1",
                    "--base-model",
                    "sdxl",
                    "--dataset",
                    "./frames",
                    "--trigger",
                    "cel_v1",
                ],
                capture_output=True,
                text=True,
                check=False,
            )
            self.assertEqual(r_train_sd.returncode, 0, r_train_sd.stderr)
            self.assertIn("--save_model_as=safetensors", r_train_sd.stdout)

    def test_installer_diagnose_flags_unsafe_lora_pickle_files(self):
        pins = json.loads((SKILL / "references/upstream-pins.json").read_text(encoding="utf-8"))
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            loras_dir = root / "src" / "comfyui" / "models" / "loras"
            loras_dir.mkdir(parents=True)
            (loras_dir / "bad_pickle.ckpt").write_bytes(b"not safe")
            with mock.patch.dict(os.environ, {"OGS_LOCAL_GPU_ROOT": str(root)}):
                rep = diagnose(root, pins)
            self.assertEqual(rep["comfy_loras"]["unsafe_pickle_files"], ["bad_pickle.ckpt"])
            self.assertTrue(any("unsafe non-safetensors" in i for i in rep["issues"]))

    def test_merge_and_summarize_provenance(self):
        a = _hf_lora("styles/a.safetensors", strength_model=0.7)
        a_override = _hf_lora("styles/a.safetensors", strength_model=0.85)
        b = _hf_lora("styles/b.safetensors", strength_model=0.5)
        merged = merge_lora_stacks([a], [a_override, b])
        self.assertEqual(len(merged), 2)
        self.assertEqual(merged[0]["strength_model"], 0.85)
        summary = summarize_lora_provenance(merged)
        self.assertEqual(len(summary), 2)
        self.assertEqual(summary[0]["license"], "Apache-2.0")


if __name__ == "__main__":
    unittest.main()
