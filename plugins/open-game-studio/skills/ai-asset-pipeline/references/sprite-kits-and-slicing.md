# Sprite Kits and Animation Loops

Use when: slicing a generated sprite or icon sheet, finding a seamless loop frame, or making small sprites read well.

## Small sprites and facing

- Generate bold readable silhouettes at `>= 128px` (or slice a kit).
- Generate one horizontal facing and flip in-engine so left/right stay consistent.
- Trim transparent alpha haze (`alpha <= 16` → `0`) on transparent PNGs.
- Pixel-art LoRA output (`pixel_art_crisp`): slice with `grid_slice.py`, then nearest-neighbor downscale to native sprite size.

## Script

Slice a generated 2x2 or 3x3 sprite kit into clean RGBA PNGs (sanitized filenames, confined inside the output dir; needs Pillow):

```bash
python3 <this-skill-dir>/scripts/grid_slice.py kit.png -o public/assets/ui/ --grid 2x2 --names "sword,shield,potion,helm"
```

Find the cleanest seamless loop frame in an exported frame sequence (needs `numpy` and Pillow):

```bash
python3 <this-skill-dir>/scripts/find_loop_frame.py frames/ --skip 10 --min-gap 5
```

Run either script with `--help` for all options.
