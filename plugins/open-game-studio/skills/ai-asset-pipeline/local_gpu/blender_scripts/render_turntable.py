"""Render multi-angle turntable views of a GLB for Jev visual-QA contact sheets.

Works in headless (`blender -b`) and visible GUI mode (Blender 5.2.1 LTS).
Uses EEVEE / Workbench only — never enumerates Cycles devices (segfaults via
Level Zero on mixed GPU hosts). Writes `{out_dir}/turntable.ogs_done.json` so
Wayland `wl_egl_window_destroy` exit SIGSEGV can be salvaged safely.
"""

from __future__ import annotations

import json
import math
import sys
import traceback
from pathlib import Path

import bpy
from mathutils import Vector


def _ogs_disable_splash() -> None:
    """Disable splash without touching Cycles preferences."""
    try:
        bpy.context.preferences.view.show_splash = False
    except Exception:
        pass


def _mesh_objects() -> list:
    return [o for o in bpy.data.objects if o.type == "MESH" and o.data]


def _ops_override():
    """Supply active_object, window, and screen after factory reset in GUI `-P` mode."""
    meshes = _mesh_objects()
    active = meshes[0] if meshes else None
    selected = list(bpy.data.objects)
    if active is not None:
        try:
            bpy.context.view_layer.objects.active = active
        except Exception:
            pass
    override: dict = {
        "active_object": active,
        "selected_objects": selected,
        "selected_editable_objects": selected,
        "object": active,
    }
    window = bpy.context.window
    if window is None:
        try:
            windows = bpy.context.window_manager.windows
            if windows:
                window = windows[0]
        except Exception:
            window = None
    if window is not None:
        override["window"] = window
        screen = getattr(window, "screen", None)
        if screen is not None:
            override["screen"] = screen
    return bpy.context.temp_override(**override)


def _quit_gui() -> None:
    if bpy.app.background:
        return
    try:
        bpy.ops.wm.quit_blender()
    except Exception:
        pass


def _pick_render_engine(scene) -> str:
    """Pick a fast non-Cycles engine available in Blender 4.x / 5.2.x."""
    for candidate in ("BLENDER_EEVEE_NEXT", "BLENDER_EEVEE", "BLENDER_WORKBENCH"):
        try:
            scene.render.engine = candidate
            return candidate
        except Exception:
            continue
    return scene.render.engine


def _scene_bounds(meshes: list) -> tuple[Vector, float]:
    mins = Vector((float("inf"), float("inf"), float("inf")))
    maxs = Vector((float("-inf"), float("-inf"), float("-inf")))
    found = False
    for obj in meshes:
        for corner in obj.bound_box:
            world_pt = obj.matrix_world @ Vector(corner)
            mins.x = min(mins.x, world_pt.x)
            mins.y = min(mins.y, world_pt.y)
            mins.z = min(mins.z, world_pt.z)
            maxs.x = max(maxs.x, world_pt.x)
            maxs.y = max(maxs.y, world_pt.y)
            maxs.z = max(maxs.z, world_pt.z)
            found = True
    if not found:
        return Vector((0.0, 0.0, 0.5)), 1.0
    center = (mins + maxs) * 0.5
    radius = max(0.25, (maxs - mins).length * 0.5)
    return center, radius


def _look_at(obj, target: Vector) -> None:
    direction = target - obj.location
    obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()


def _setup_studio_world(scene, center: Vector, radius: float) -> None:
    world = bpy.data.worlds.new("OGS_Turntable_World")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg is not None:
        bg.inputs[0].default_value = (0.16, 0.17, 0.19, 1.0)
        bg.inputs[1].default_value = 0.75

    # Subtle neutral ground disc at Z=0 so floating/ungrounded parts read clearly.
    with _ops_override():
        bpy.ops.mesh.primitive_circle_add(
            vertices=48,
            radius=max(1.5, radius * 2.2),
            fill_type="NGON",
            location=(center.x, center.y, 0.0),
        )
    ground = bpy.context.active_object
    if ground is not None:
        ground.name = "OGS_Ground"
        mat = bpy.data.materials.new("OGS_GroundMat")
        mat.use_nodes = True
        bsdf = mat.node_tree.nodes.get("Principled BSDF")
        if bsdf is not None:
            bsdf.inputs["Base Color"].default_value = (0.24, 0.25, 0.27, 1.0)
            bsdf.inputs["Roughness"].default_value = 0.88
        ground.data.materials.append(mat)

    # 3-point studio light rig (key, fill, rim)
    lights = [
        ("OGS_KeyLight", "AREA", (radius * 2.2, -radius * 2.2, radius * 2.4), 140.0 * (radius**2)),
        ("OGS_FillLight", "AREA", (-radius * 2.4, -radius * 1.4, radius * 1.4), 65.0 * (radius**2)),
        ("OGS_RimLight", "AREA", (0.0, radius * 2.6, radius * 2.0), 95.0 * (radius**2)),
    ]
    for name, kind, offset, energy in lights:
        ldata = bpy.data.lights.new(name=name, type=kind)
        ldata.energy = max(30.0, energy)
        if hasattr(ldata, "size"):
            ldata.size = max(0.8, radius * 1.4)
        lobj = bpy.data.objects.new(name=name, object_data=ldata)
        scene.collection.objects.link(lobj)
        lobj.location = center + Vector(offset)
        _look_at(lobj, center)


def _write_completion_marker(out_dir: Path, outputs: list[str], run_id: str) -> None:
    marker = out_dir / "turntable.ogs_done.json"
    marker.write_text(
        json.dumps({"ok": True, "run_id": run_id, "outputs": outputs}, indent=2) + "\n",
        encoding="utf-8",
    )


def main() -> None:
    argv = sys.argv
    args = argv[argv.index("--") + 1 :]
    glb_src = Path(args[0]).resolve()
    out_dir = Path(args[1]).resolve()
    views = max(1, min(8, int(args[2]) if len(args) > 2 else 4))
    size_px = max(128, min(1024, int(args[3]) if len(args) > 3 else 512))
    run_id = args[4] if len(args) > 4 else ""

    out_dir.mkdir(parents=True, exist_ok=True)
    stale_marker = out_dir / "turntable.ogs_done.json"
    if stale_marker.is_file():
        stale_marker.unlink()

    bpy.ops.wm.read_factory_settings(use_empty=True)
    _ogs_disable_splash()

    bpy.ops.import_scene.gltf(filepath=str(glb_src))
    meshes = _mesh_objects()
    center, radius = _scene_bounds(meshes)

    scene = bpy.context.scene
    _pick_render_engine(scene)
    scene.render.resolution_x = size_px
    scene.render.resolution_y = size_px
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"
    try:
        scene.view_settings.view_transform = "AgX"
    except Exception:
        pass

    _setup_studio_world(scene, center, radius)

    cam_data = bpy.data.cameras.new("OGS_TurntableCam")
    cam_data.lens = 50.0
    cam_obj = bpy.data.objects.new("OGS_TurntableCam", cam_data)
    scene.collection.objects.link(cam_obj)
    scene.camera = cam_obj

    dist = max(1.8, radius * 3.1)
    elev = radius * 0.45
    written: list[str] = []

    for idx in range(views):
        angle = (2.0 * math.pi * idx) / views
        # Start from front (-Y) and orbit counter-clockwise (0, 90, 180, 270 deg).
        cam_obj.location = Vector(
            (
                center.x + math.sin(angle) * dist,
                center.y - math.cos(angle) * dist,
                center.z + elev,
            )
        )
        _look_at(cam_obj, center)
        out_png = out_dir / f"view_{idx:02d}.png"
        scene.render.filepath = str(out_png)
        with _ops_override():
            bpy.ops.render.render(write_still=True)
        written.append(str(out_png.resolve()))

    _write_completion_marker(out_dir, written, run_id)


if __name__ == "__main__":
    try:
        main()
    except Exception:
        traceback.print_exc()
        _quit_gui()
        sys.exit(1)
    _quit_gui()
