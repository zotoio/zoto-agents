# 1024-node design graph and human steering

Use when: exploring the design graph, or a human wants to steer design space.

> **Internal routing space only:** never present `dimensions.json` labels to the user as a fixed genre or starter-idea option list. Always elicit the user's own idea first (`../game-director/references/elicitation.md`) before orienting on the graph.

## Matrix

First design graph: `<plugin-root>/scripts/skill-chains/dimensions.json`.

| Axis | Size | Meaning |
| --- | --- | --- |
| Gameplay types | 16 | Genre / verb families |
| Aesthetics | 8 | Visual / mood languages |
| Features | 8 | Mode / persistence packs |

**16 × 8 × 8 = 1024** nodes. Nodes are cells in gameplay × aesthetics × features. Fractal structure is power-of-two clustering on each axis.

## Edges and walks

Edges combine local axis neighbors, **entropy-weighted fractal sibling jumps**, and optional **human steering** (pins, forbids, reshape bias, edge boost/suppress). Same seed → same graph fingerprint and walks.

Walks apply novelty edge bias by default: saturated default cells are demoted (`<plugin-root>/scripts/skill-chains/novelty-steer.mjs`).

## Human steering

Steering is persisted in a local memory JSON (never secrets). It is an overlay: it never mutates the seeded base weights in place; `withSteer` returns a new graph view with a new fingerprint.

## Script

```bash
node <plugin-root>/scripts/skill-chains/cli.mjs graph --seed d20-graph-v1
node <plugin-root>/scripts/skill-chains/cli.mjs walk --seed d20-graph-v1 --steps 5
node <plugin-root>/scripts/skill-chains/cli.mjs steer --memory ./artifacts/chain-memory.json --pin 42 --reshape-gameplay 3
```

Run `node <plugin-root>/scripts/skill-chains/cli.mjs --help` for flags.
