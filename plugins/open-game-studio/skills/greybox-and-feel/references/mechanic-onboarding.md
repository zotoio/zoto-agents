# Mechanic Onboarding & Always-Available Help

Use when: a mechanic is added or unlocked, or before any build mode calls a game done.

Required in every mode. The shared pass criteria and evidence check are in `../game-director/references/production-gates.md`.

> In **Fast Track** mode, skip separate grey-box staging — go straight to a polished playable build — **but do not skip this rule or any release gate**.

Every mechanic — **environment management, guns/weapons, tools, movement, and any mechanic unlocked later** — must teach itself cleanly in play and stay documented on demand.

## Interactive Show-How on Introduction or Unlock

- Trigger one focused show-how signpost when the mechanic first enters play or unlocks later.
- **Advance on real player input/events** (never dump a wall of text or auto-advance before the player actually performs the action).
- **Skippable** at any time (`Skip` control or dismiss action) without blocking gameplay.
- **Re-offers on struggle** — gently re-surface the prompt if the player repeatedly fails or sits idle past the struggle threshold.

## Persistent Help Codex Reachable Everywhere

- **Desktop:** integrated button + `H` / `?` / `F1` shortcut.
- **Touch / mobile:** `>= 44×44px` safe-area-aware launcher button (`touch-action: manipulation`).
- **Gamepad:** `Select` button toggle.
- Shows unlocked mechanics with live device-matched glyphs, animated pictograms (paused under `prefers-reduced-motion`), and **Replay tutorial**; locked mechanics render as silhouettes. Pauses gameplay while open, dismisses cleanly (tap outside, `X`, `Esc`, or the same key), and never intercepts input once closed.

## Reference Implementation: `@demos/guidance`

Reuse or mirror the shared **`@demos/guidance`** package in `zotoio/D20-games` (`packages/guidance`):

- `defineMechanic(def)` — validates and freezes mechanic descriptors (`id`, `title`, `verb`, `steps`, `unlockedWhen`, `triggerWhen`, `struggleWhen`, `pictogram`, `controls`).
- `GuidanceDirector<Ctx>` — pure state machine (`locked → unlocked → active → mastered`, plus `skipped`), persisted under `d20.guidance.<gameId>.v1` with strict Zod validation.
- `GuidanceCoachView<Ctx>` — non-blocking interactive signpost with step pips, live glyph, Skip button, and struggle re-offer chip.
- `HelpCodex<Ctx>` — accessible dialog (`role="dialog"`, `aria-modal="true"`, focus trap) and safe-area launcher.
- `InputDeviceDetector` & `createPictogram` — detects `keyboard` / `touch` / `gamepad` and renders CSP-safe SVG pictograms (zero `innerHTML`).
