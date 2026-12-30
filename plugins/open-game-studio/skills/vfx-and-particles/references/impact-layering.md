# Layered Impact VFX

Use when: a combat hit, ability, explosion or destruction needs to feel strong and stay readable.

A convincing impact or explosion is not a single-sprite puff. It combines **three beats** driven by typed gameplay events (`cast`, `impact`, `destroy`):

1. **Anticipation (80–250 ms):** Telegraph ring, charging core shrink, pitch rise, bright rim outline so the player can react.
2. **Impact (1–4 frames):**
   - Bright additive core flash + shockwave ring mesh
   - Fast directional sparks (`RenderMode.StretchedBillBoard`)
   - Brief **hitstop** (30–60 ms freeze or time-dilation) + damped camera trauma shake
   - Transient `PointLight` flash (pooled, never `new PointLight()` per hit!)
3. **Aftermath (0.4–2.5 s):** Rising alpha-blended dark smoke (`NormalBlending`, `depthWrite: false`), glowing embers, scorch decal that fades cleanly.

## Readability and Safety

- **Keep player VFX calmer than enemy threats:** Player attacks should never blind the player to incoming enemy telegraphs.
- **Guard HDR bloom against `NaN`:** Never pass zero-length vectors into `normalize()` or negative bases into `pow()` in custom particle shaders.
- Verify with an unpaused motion capture sequence (anticipation → impact → aftermath) rather than a single still screenshot.
