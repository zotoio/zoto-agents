"""GLB cleanup: apply scale, decimate toward budget, export Y-up GLB.

Works in headless (`blender -b`) and visible GUI mode (Blender 5.2.1 LTS).
Mesh I/O only — never enumerate Cycles devices.
"""

from __future__ import annotations

import sys
import traceback
from pathlib import Path

import bpy


def _ogs_disable_splash() -> None:
    """Mesh I/O only — never enumerate Cycles devices (segfaults via Level Zero)."""
    try:
        bpy.context.preferences.view.show_splash = False
    except Exception:
        pass


def _mesh_objects() -> list:
    return [o for o in bpy.data.objects if o.type == "MESH" and o.data]


def _ops_override():
    """Context for object/glTF ops after factory reset in GUI mode.

    Blender 5.2.x visible `-P` scripts can lack `context.active_object` until the
    user interacts with the scene. Bundled glTF export then raises:
    AttributeError: 'Context' object has no attribute 'active_object'
    (see io_scene_gltf2 blender/exp/export.py save()). Headless `-b` still has
    the attribute. temp_override supplies it for both modes.
    """
    meshes = _mesh_objects()
    active = meshes[0] if meshes else None
    selected = list(bpy.data.objects)
    # Also pin view_layer active so transform_apply / modifiers stay consistent.
    if active is not None:
        try:
            bpy.context.view_layer.objects.active = active
        except Exception:
            pass
        for obj in selected:
            try:
                obj.select_set(True)
            except Exception:
                pass
    return bpy.context.temp_override(
        active_object=active,
        selected_objects=selected,
        selected_editable_objects=selected,
        object=active,
    )


def _quit_gui() -> None:
    """Visible adapter waits on the Blender process — must quit the window."""
    if bpy.app.background:
        return
    try:
        bpy.ops.wm.quit_blender()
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
    # Factory reset restores splash; re-disable without touching Cycles prefs.
    _ogs_disable_splash()
    bpy.ops.import_scene.gltf(filepath=src)
    for obj in _mesh_objects():
        obj.scale = (scale_s, scale_s, scale_s)

    with _ops_override():
        bpy.ops.object.select_all(action="SELECT")
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

    total_faces = sum(len(o.data.polygons) for o in _mesh_objects())
    # GLB imports are overwhelmingly triangle soups; budget is triangle count, not quad×2.
    if total_faces > max_tris_s and total_faces > 0:
        ratio = max(0.05, min(1.0, max_tris_s / total_faces))
        for obj in _mesh_objects():
            mod = obj.modifiers.new(name="OGS_Decimate", type="DECIMATE")
            mod.ratio = ratio

    Path(dst).parent.mkdir(parents=True, exist_ok=True)

    def export_to(path: str) -> None:
        with _ops_override():
            bpy.ops.export_scene.gltf(
                filepath=path,
                export_format="GLB",
                export_apply=True,
                export_yup=True,
            )

    ratios = lod_ratios if lod_ratios else [1.0]
    for idx, ratio in enumerate(ratios):
        if idx > 0:
            for obj in _mesh_objects():
                for mod in list(obj.modifiers):
                    if mod.name.startswith("OGS_LOD"):
                        obj.modifiers.remove(mod)
                if ratio < 0.999:
                    mod = obj.modifiers.new(name=f"OGS_LOD{idx}", type="DECIMATE")
                    mod.ratio = max(0.02, ratio)
        out = dst if idx == 0 else str(Path(dst).with_suffix(f".lod{idx}.glb"))
        export_to(out)


if __name__ == "__main__":
    try:
        main()
    except Exception:
        traceback.print_exc()
        _quit_gui()
        sys.exit(1)
    _quit_gui()
