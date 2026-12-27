"""Retarget Kimodo SOMA BVH motion onto a rigged GLB (rest pose + NLA)."""

import json
import sys
from pathlib import Path

import bpy


def main() -> None:
    argv = sys.argv[sys.argv.index("--") + 1 :]
    rig_glb, bvh_path, out_glb, map_path = argv[0], argv[1], argv[2], argv[3]
    bone_map = json.loads(Path(map_path).read_text(encoding="utf-8")).get("bone_map", {})

    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=rig_glb)
    bpy.ops.import_anim.bvh(filepath=bvh_path, axis_forward="-Z", axis_up="Y", global_scale=0.01)

    target_arm = next((o for o in bpy.data.objects if o.type == "ARMATURE" and o.animation_data is None), None)
    src_arm = next((o for o in bpy.data.objects if o.type == "ARMATURE" and o is not target_arm), None)
    if not target_arm or not src_arm:
        raise RuntimeError("expected target rig armature and source BVH armature")

    if not target_arm.animation_data:
        target_arm.animation_data_create()
    action = bpy.data.actions.new("OGS_Retarget")
    target_arm.animation_data.action = action

    frame_end = int(bpy.context.scene.frame_end)
    for src_name, tgt_name in bone_map.items():
        sb = src_arm.pose.bones.get(src_name)
        tb = target_arm.pose.bones.get(tgt_name)
        if not sb or not tb:
            continue
        for fc in sb.id_data.animation_data.action.fcurves if sb.id_data.animation_data and sb.id_data.animation_data.action else []:
            if not fc.data_path.startswith(f'pose.bones["{src_name}"]'):
                continue
            suffix = fc.data_path.split(".", 1)[1]
            tgt_path = f'pose.bones["{tgt_name}"].{suffix}'
            nfc = action.fcurves.find(tgt_path, index=fc.array_index)
            if nfc is None:
                nfc = action.fcurves.new(tgt_path, index=fc.array_index)
            nfc.keyframe_points.add(len(fc.keyframe_points))
            for i, kp in enumerate(fc.keyframe_points):
                nfc.keyframe_points[i].co = (kp.co[0], kp.co[1])
                nfc.keyframe_points[i].interpolation = "LINEAR"

    Path(out_glb).parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=out_glb,
        export_format="GLB",
        export_apply=True,
        export_yup=True,
        export_animations=True,
    )


if __name__ == "__main__":
    main()