# Novelty Steering — Landscape, Tropes, and Breaks

**Standing rule:** always steer toward a **novel variant** or a **complete break** from existing games and pop culture. Genre labels are scaffolding, not a license to clone.

Use this during the one-round brief and whenever skill chains / the 1024-node design graph pick a branch. User **Avoid** list and explicit homage requests override — otherwise novelty wins.

## Landscape snapshot (design-motivated, not checklist taxonomy)

Contemporary play clusters keep shifting. Treat “roguelike / cozy / souls-like / survivors-like” as **marketing shorthand**, not design destiny:

| Cluster (shorthand) | Saturated expectation | Novelty pressure |
| --- | --- | --- |
| Prepare-to-die / run-based failure | Procgen + permadeath checklist | Ask *why death is meaningful*; invent a different consequence grammar |
| Cozy / farming / life-sim | Soft palette, endless productivity loops | Subvert comfort (perverse rest, hostile calm) or make care the scarce resource |
| Survivors / horde auto-shooter | XP gems, timed clock, weapon draft | Change the verb (attract, negotiate, conduct, bury) not just skins |
| Soulslike / parry-telegraph action | Bonfires, stamina, elite POIs | Invert information: player telegraphs; world misreads |
| Deckbuilder / roguelite builds | Draft → synergy → boss | Make the deck a place, a body, or a lie the UI tells |
| Open-world / isekai power fantasy | Map icons, power fantasy arrival | Deny the map; make basic locomotion the fantasy (or the joke) |
| Live-service / FOMO loop | Daily login, battle pass | Single-session completeness; no empty calendars |
| “AAA silhouette” look | Purple glow, loot rarity rainbow | Commit to one weird optical rule and refuse the rest |

Academic and critical framing (2025–26): genre is better described by **developer questions** (e.g. “how can death be meaningful?”) than by Berlin-style feature lists. Mashups and anti-tropes (UI-editing fights, perverse cozy, control schemas that interrogate challenge) are the healthy frontier — clone sandwiches are not.

## High-frequency tropes to challenge (not ban blindly)

When a pitch leans on these, **name the trope and break or invert it** unless the user insisted:

1. Chosen-one / basement-to-hero isekai wish fulfillment  
2. Loot rarity rainbow + identical silhouettes recolored  
3. XP gem magnet + timed horde clock as the only pressure  
4. “Craft 12 wood → upgrade bench” as the only cozy loop  
5. Mini-map icon tourism as exploration  
6. Parry frames as the sole skill expression  
7. Roguelite meta-XP that makes run one obsolete  
8. Battle-pass / daily login as retention  
9. Pop-culture costume swap (same loop, IP paint)  
10. Silent protagonist + lore tablets instead of playable theme  
11. Tutorial that explains systems the first 30s should teach by doing  
12. Evil corporation / dark fantasy kingdom with no specific culture  

## Allowed paths (pick one per game)

| Path | Meaning | Brief must state |
| --- | --- | --- |
| **Novel variant** | Keep one genre verb; change the fantasy, economy, or failure grammar | Which staple stays, which two are inverted |
| **Complete break** | Refuse the cluster’s expected win condition | What players think this is vs what it actually is |
| **Hostile homage** | Looks familiar for 10s, then reveals a different contract | The fake genre and the true one |

## Pop-culture / IP hygiene

- Do **not** recreate named franchises, mascots, or “X but with Y skin.”  
- If the user names a reference, extract the **mechanical feeling** (“tight air control”, “build identity each run”) and invent a new fiction + verb set.  
- Aesthetic defaults (neon synth, pixel crisp, lowpoly stylized) are tools — pair them with an unexpected gameplay×feature cell on the design graph.

## User-first elicitation additions

Never present pre-baked or canned pitches as starter options. If the user's idea is still open-ended:

- First elicit what the user cares about (mood, feeling, memory, reference, or constraint) in their own words.
- When using multiple-choice questions (**multi-select allowed** + optional free-text `other`), generate **every option from what the user already said**, never from a fixed genre/idea list.
- Once the user states their own idea, ask at most one novelty probe: “What should feel **unfamiliar** in the first 30 seconds — controls, goal, or tone?”

Record in `design/game-brief.md`:

- **Novelty path:** variant | break | hostile homage  
- **Trope debts:** list any staples kept on purpose  
- **Breaks:** list staples inverted or removed  

## Skill-chain / graph integration

Runtime helpers in plugin-root `scripts/skill-chains/novelty-steer.mjs`:

- Flag clone-risk language in intent  
- Bias graph walks toward fractal (surprising) neighbors over saturated default cells  
- Feed Jev with anti-trope state + novelty Score / clone-risk Noul  

If novelty Score is low or clone-risk Noul is high → escalate qualitative review (high-end) or re-walk the graph; do not proceed to art spend.
