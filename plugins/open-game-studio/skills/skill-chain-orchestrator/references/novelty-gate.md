# Novelty gate

Use when: checking novelty or clone risk before a design branch or art spend.

**Standing rule:** always bias walks and Jev feeds toward **novel variants or complete breaks** from existing games and pop culture (`../game-director/references/novelty-and-tropes.md`; runtime `<plugin-root>/scripts/skill-chains/novelty-steer.mjs`). Saturated default cells are demoted.

## Gate

Chain step `S02b_novelty_gate` forces clone-risk (Noul), novelty-path (Choice), and break-strength (Score) decisions before the branch Choice.

| Signal | Threshold in the runtime | Result |
| --- | --- | --- |
| Clone-risk Noul | `>= 0.7` | `deny`: no auto-act toward production art |
| Clone-risk Noul | `>= 0.45` | `ask_human`, escalate qualitative review |
| Break / innovation Score | `< 1.5` | escalate qualitative review |

High clone-risk Noul or low break Score → escalate qualitative (high-end) review or re-walk the graph. Do not proceed to art spend until novelty is cleared.
