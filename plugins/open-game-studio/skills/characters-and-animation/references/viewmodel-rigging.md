# Hero-Quality First-Person Viewmodel Rigging & Animation (Mandatory Gate)

Use when: rigging or animating first-person hands, weapons, tools or any held object.

> **All hands or objects held by users must be super high quality.**

- **Sculpted, articulated rigs:** full wrist, palm, thumb, and individual finger bone chains (no rigid mittens or fused slabs); clean skin weighting at knuckle/wrist bends under close-up FOV.
- **Hero PBR alignment:** keep vertex normals, tangents, and UV seams clean through skinning and glTF export so normal/roughness/metallic maps read sharply inches from the camera.
- **Polished animation set:** author and crossfade **idle** (subtle breathing/sway), **move** (walk/sprint bob, inertia/lag, turn sway), and **action** (equip/unequip, primary use/fire recoil, secondary action, reload/interact, follow-through) clips with zero pops or floating grips.
- **Exact contact sockets:** anchor held weapons/tools to dedicated grip/hand bones and validate grip alignment across desktop and narrow mobile aspect ratios (`engine-3d-threejs`).
