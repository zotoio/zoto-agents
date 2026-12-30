# Unconventional Metric & Rubric Reuse

Use when: reusing scores, boxes, or entropy to steer routing and budgets.

Signals keep their original System One meaning **and** drive secondary controls. Quality safeguards always win.

| Signal | Original purpose | Reuse | Safeguard |
| --- | --- | --- | --- |
| Score `innovation_fit` | Rubric fit to innovation | Token budget multiplier (0.75–1.35); skill priority boost | Low confidence → flag; do not auto-publish |
| Box `focus_box` | Where to look in a capture | Attention tax (fewer next questions); crop hint for lookdev | Ignore box when confidence `< 0.3` |
| Choice entropy | Distribution over options | Escalate to high-end qualitative review when entropy high / confidence low | Escalation is review-only, not generation |
| Noul `phase_ready` | Stage exit yes/no | Soft-prune downstream chain edges when not ready | Still `ask_human` / deny via gates; never silent skip of safety |

Implementation: `<plugin-root>/scripts/skill-chains/rubric-reuse.mjs` + `token-optimizer.mjs`.
