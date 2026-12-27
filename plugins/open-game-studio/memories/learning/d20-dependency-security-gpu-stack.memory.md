---
id: "8e010c7"
title: "D20 dependency security and GPU stack"
description: "Security scans must cover every installed GPU stack package; PR #9 upgraded transformers; PR #10 tracks PyTorch splits and remaining ComfyUI/ACE-Step CVEs; validate GPU pins on hardware before release."
type: "learning"
strength: 1
created: 2026-12-27
modified: 2026-12-27
source: "d20-public-notes"
tags: [dependency-security, pytorch, comfyui, ace-step, trellis, gpu, snyk]
---

## Scan scope

- D20 PR [#9](https://github.com/zotoio/D20/pull/9) updated **`transformers` to 5.27.1**. That scan found **no vulnerabilities in the Three.js starter** but **skipped PyTorch, FlashAttention, and upstream GPU dependencies**.
- **Future scans** should cover the Three.js starter, **PyTorch**, **FlashAttention**, and packages installed by **each local GPU tool**. Merge duplicate advisories and scan **packages actually installed**, not only lockfile names.

## Open work (PR #10)

- D20 PR [#10](https://github.com/zotoio/D20/pull/10) is open: **PyTorch 2.16.0** for ComfyUI and **2.14.1** for other tools. Updated scan: **64 distinct remaining vulnerabilities** in ComfyUI and ACE-Step 1.5.

## GPU build risks

- **TRELLIS.2** install failed on zoto: CuMesh extension builds as **C++17** while PyTorch 2.14.1 requires **C++20**; default compiler also conflicted with CUDA 12.4 toolkit. Investigation ongoing.
- **Test GPU dependency changes on a GPU host before releasing.**