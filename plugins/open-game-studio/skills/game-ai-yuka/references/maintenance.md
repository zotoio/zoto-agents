# Maintenance Status

Use when: deciding whether to add Yuka, or answering questions about its health.

From the plugin's security review:

- `yuka@0.7.8` is MIT, has zero runtime dependencies, zero install hooks and zero known CVEs. Its pure-ESM maths and AI algorithms remain solid.
- Upstream has had no release since September 2022 (last commit January 2023) and ships **no bundled `.d.ts` declarations**.
- In TypeScript projects add a local `src/types/yuka.d.ts` declaration file (or `@types/yuka` if compatible) rather than disabling `strict` mode.
- Safe to consume as a zero-dependency runtime with that shim. Do not expose `fromJSON()` to untrusted network input.
