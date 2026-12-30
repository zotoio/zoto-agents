---
name: d20-inception
description: "Spec-backed game planning entry point (/D20-inception). Elicits the user's own idea, confirms a build mode, captures the quick-win core loop, gets plan approval, then hands off to /z-spec-create and /z-spec-execute with Zoto Spec System 0.10.0+. Use when the user runs /D20-inception, asks to plan or spec a game before coding, wants a structured brief or engineering spec, or brings a detailed brief, a rough idea or no idea yet."
license: MIT
metadata:
  plugin: open-game-studio
  version: "1.6.1"
---

# D20 inception

Bridge Open Game Studio user-first discovery and quick-win framing (legacy stages 1–4, refinement rungs 0–3) with the Zoto Spec System: template-guided interview → brief → approved plan → `/z-spec-create` → `/z-spec-execute`.

Done means the user approved the plan and the new spec is bound to this inception. For immediate quick-win building without specs, use `game-director`.

## Always-on rules

- **Never propose or default to a canned example game concept.** Ask for the user's own idea first.
- With no idea yet, discover one from the user's own interests, feelings, references, or constraints: multiple-choice questions with **multi-select** allowed, plus free-text **other**.
- Build **every option from what the user already said**, never from a fixed genre or starter-idea list.
- Example games and starter templates appear only as clearly labelled **reference case studies**, never as the starting idea.
- Quick win first: the smallest playable core loop is **one verb, one goal, one feedback moment**, so the first build gives an immediate **"try it now"** browser vertical slice.
- Show the build mode (**Fast Track**, **Staged**, or **Full Studio**) at inception start and every mode-relevant transition.
- Every mode passes the same release gates. Fast Track skips stages, not quality.
- Do not run `/z-spec-create` before the user explicitly approves the plan.

## Intent decision table

| Intent or trigger | What to do | Load reference / run script |
| --- | --- | --- |
| Start an inception (`/D20-inception`, plan a game with specs) | Take a detailed brief (fill gaps only), a rough idea, or no idea yet. Run `zoto-spec-inception` with the D20 template. | `references/interview.md`; `templates/d20-game-inception.template.yml` |
| Ensure the Zoto Spec System is installed or upgraded | Run the ensure script before any interview question. Say which version installs and from which URL. Pause if `reloadRequired`. | `references/spec-system-setup.md`; run `node scripts/ensure-spec-system.mjs --help` |
| Elicit the idea | Ask in the user's own words first; skip what they already answered. Discover from their words if blank. | `../game-director/references/elicitation.md` |
| Classify and confirm build mode | Run `node <plugin-root>/scripts/classify-build-mode.mjs --text "<brief>"`. Offer the recommended mode first, the other two, and free-text **other**. Record `build_mode`, `mode_reason`, `mode_switch_history`. | `../game-director/references/build-modes.md` |
| Set the quick-win contract | Capture one verb, one goal, one feedback moment for the first browser slice. | `../game-director/references/elicitation.md`, `../game-director/references/refinement-ladder.md` |
| Get plan approval | Show `artifacts/d20-inception-plan.md` and wait for an explicit yes. | `references/plan-and-handoff.md` |
| Hand off to `/z-spec-create` and `/z-spec-execute` | Write the handoff JSON, create the spec, bind it, then execute after it is Ready for Review. | `references/plan-and-handoff.md` |

## Order of work

1. Ensure the Spec System.
2. If `.zoto/spec-system/config.yml` is missing in the game workspace, run `/z-spec-init` there.
3. Interview: idea, build mode, quick-win loop.
4. Plan approval.
5. Handoff, spec create, bind, execute.

Track these with the host's todo tool: ensure/install Spec System, validate template, interview, artifacts, plan approval, handoff, spec create, spec execute.

## Artifacts (game workspace)

| Artifact | Path |
| --- | --- |
| Interview session | `.zoto/spec-system/inception/d20-game-inception.session.yml` |
| Brief | `artifacts/d20-inception-brief.md` |
| Plan to approve | `artifacts/d20-inception-plan.md` |
| Handoff record | `.zoto/spec-system/inception/d20-game-inception.handoff.json` |
| Spec binding | `{specDir}/.zoto/spec-system/inception.spec-binding.json` |

## Done when

- The ensure script reports `ok` for Spec System 0.10.0 or newer.
- The brief records the user's own pitch, the core loop, `build_mode`, `mode_reason`, and `mode_switch_history`.
- The user explicitly approved `artifacts/d20-inception-plan.md`.
- The handoff JSON is written, the spec exists, and inception is bound to that spec only.
