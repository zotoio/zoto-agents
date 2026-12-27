#!/usr/bin/env python3
"""Hunyuan3D 2.1 shape export (opt-in licence). Based on upstream demo.py."""

from __future__ import annotations

import argparse
import os
import sys
from pathlib import Path

install = Path(os.environ.get("OGS_LOCAL_GPU_ROOT", "~/.local/share/ogs-local-gpu")).expanduser()
src = install / "src" / "hunyuan3d_21"
sys.path.insert(0, str(src / "hy3dshape"))
sys.path.insert(0, str(src))

from PIL import Image  # noqa: E402
from hy3dshape.rembg import BackgroundRemover  # noqa: E402
from hy3dshape.pipelines import Hunyuan3DDiTFlowMatchingPipeline  # noqa: E402


def main() -> int:
    p = argparse.ArgumentParser()
    p.add_argument("--image", required=True)
    p.add_argument("--output", required=True)
    p.add_argument("--seed", type=int, default=0)
    p.add_argument("--model", default=os.environ.get("OGS_HUNYUAN3D_MODEL", "tencent/Hunyuan3D-2.1"))
    args = p.parse_args()

    import torch

    torch.manual_seed(args.seed)
    pipeline = Hunyuan3DDiTFlowMatchingPipeline.from_pretrained(args.model)
    image = Image.open(args.image).convert("RGBA")
    if image.mode == "RGB":
        image = BackgroundRemover()(image)
    mesh = pipeline(image=image)[0]
    Path(args.output).parent.mkdir(parents=True, exist_ok=True)
    mesh.export(args.output)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())