"""Headless GLB cleanup: apply scale, decimate toward budget, export Y-up GLB."""

import sys
from pathlib import Path

import bpy


def _ogs_studio_prefs() -> None:
    try:
        bpy.context.preferences.view.show_splash = False
    except Exception:
        pass
    try:
        prefs = bpy.context.preferences.addons["cycles"].preferences
        prefs.compute_device_type = "CUDA"
        prefs.refresh_devices()
    except Exception:
        try:
            bpy.context.preferences.addons["cycles"].preferences.compute_device_type = "NONE"
        except Exception:
            pass


def main() -> None:
    argv = sys.argv
    args = argv[argv.index("--") + 1 :]
    src, dst, scale_s, max_tris_s = args[0], args[1], float(args[2]), int(args[3])
    lod_ratios = []
    if len(args) > 4 and args[4]:
        import json as _json

        lod_ratios = _json.loads(args[4])
    bpy.ops.wm.read_factory_settings(use_empty=True)
    _ogs_studio_prefs()
    bpy.ops.import_scene.gltf(filepath=src)
    for obj in bpy.data.objects:
        if obj.type == "MESH":
            obj.scale = (scale_s, scale_s, scale_s)
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

    total_faces = sum(len(o.data.polygons) for o in bpy.data.objects if o.type == "MESH" and o.data)
    # GLB imports are overwhelmingly triangle soups; budget is triangle count, not quad×2.
    if total_faces > max_tris_s and total_faces > 0:
        ratio = max(0.05, min(1.0, max_tris_s / total_faces))
        for obj in bpy.data.objects:
            if obj.type != "MESH" or not obj.data:
                continue
            mod = obj.modifiers.new(name="OGS_Decimate", type="DECIMATE")
            mod.ratio = ratio

    Path(dst).parent.mkdir(parents=True, exist_ok=True)

    def export_to(path: str) -> None:
        bpy.ops.export_scene.gltf(
            filepath=path,
            export_format="GLB",
            export_apply=True,
            export_yup=True,
        )

    ratios = lod_ratios if lod_ratios else [1.0]
    for idx, ratio in enumerate(ratios):
        if idx > 0:
            for obj in bpy.data.objects:
                if obj.type != "MESH" or not obj.data:
                    continue
                for mod in list(obj.modifiers):
                    if mod.name.startswith("OGS_LOD"):
                        obj.modifiers.remove(mod)
                if ratio < 0.999:
                    mod = obj.modifiers.new(name=f"OGS_LOD{idx}", type="DECIMATE")
                    mod.ratio = max(0.02, ratio)
        out = dst if idx == 0 else str(Path(dst).with_suffix(f".lod{idx}.glb"))
        export_to(out)


if __name__ == "__main__":
    main()