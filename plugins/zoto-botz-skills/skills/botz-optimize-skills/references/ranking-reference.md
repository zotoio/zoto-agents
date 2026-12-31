# Ranking reference — botz-optimize-skills

Deterministic ranking for the read-only analyser. Same inputs always produce
the same ordered list. Quality is a floor for later optimisation, not a
weight that can be traded away in silence.

Weights and objective default from optimize steering (R18). Resolve with
`python3 -m botz_mcp.optimize_steering` (user `~/.botz/optimize-steering.json`,
then project `.botz/optimize-steering.json`, then `BOTZ_OPT_STEERING_PATH` /
`BOTZ_OPT_OBJECTIVE`). Missing or invalid files use the defaults below.
Prompt overrides win for one run. Enterprise overlay may bias weights by at
most 0.5 and never disables the quality floor.

## Raw dimensions

Per skill, over the analysis window:

| Symbol | Definition |
| --- | --- |
| `T` | sum of event `tokens_total` |
| `W` | p95 of event `wall_ms` (nearest-rank: sort ascending, index `ceil(0.95*n)-1`) |
| `Q` | `failed / max(worked + failed, 1)` where worked = `ok`/`worked`, failed = `error`/`failed` |
| `F` | load frequency = event count attributed to the skill |

Higher is worse on every dimension after this mapping (`Q` is already a
failure ratio).

## Normalisation

Across the candidate set, for each dimension `X`:

```
X_n = 0                       if max(X) == min(X)
    = (X - min(X)) / (max(X) - min(X))
```

A single candidate yields all zeros; rank is then trivial.

## Score

```
score = w_t * T_n + w_w * W_n + w_q * Q_n + w_f * F_n
```

Default (`objective=cost`): `w_t=0.40`, `w_w=0.25`, `w_q=0.20`, `w_f=0.15`.

| objective | w_t | w_w | w_q | w_f |
| --- | --- | --- | --- | --- |
| cost | 0.40 | 0.25 | 0.20 | 0.15 |
| speed | 0.20 | 0.50 | 0.20 | 0.10 |
| quality | 0.20 | 0.15 | 0.50 | 0.15 |
| balanced | 0.25 | 0.25 | 0.25 | 0.25 |

Sort: `score` desc, then `T` desc, then `skill_name` asc. Keep top 5.
Round displayed scores to 4 decimal places; rank on full precision.

## Worked example 1 — cost defaults

Synthetic trace A (three skills):

| skill | T | W (ms) | worked | failed | F | Q |
| --- | --- | --- | --- | --- | --- | --- |
| alpha | 12000 | 180 | 8 | 2 | 10 | 0.20 |
| beta | 3000 | 900 | 6 | 0 | 6 | 0.00 |
| gamma | 800 | 120 | 1 | 3 | 4 | 0.75 |

Ranges: T 800..12000, W 120..900, Q 0..0.75, F 4..10.

Normalised:

| skill | T_n | W_n | Q_n | F_n |
| --- | --- | --- | --- | --- |
| alpha | 1.0000 | 0.0769 | 0.2667 | 1.0000 |
| beta | 0.1964 | 1.0000 | 0.0000 | 0.3333 |
| gamma | 0.0000 | 0.0000 | 1.0000 | 0.0000 |

Scores (`cost`):

- alpha: `0.40*1 + 0.25*0.0769 + 0.20*0.2667 + 0.15*1 = 0.6225`
- beta: `0.40*0.1964 + 0.25*1 + 0.20*0 + 0.15*0.3333 = 0.3786`
- gamma: `0.20*1 = 0.2000`

Ranked list 1: **alpha**, **beta**, **gamma**.

alpha leads on tokens and frequency. beta is slow but cheaper. gamma fails
often yet is cheap and rare, so it ranks last under cost defaults.

## Worked example 2 — speed objective

Synthetic trace B:

| skill | T | W (ms) | worked | failed | F | Q |
| --- | --- | --- | --- | --- | --- | --- |
| delta | 4000 | 1500 | 10 | 0 | 12 | 0.00 |
| epsilon | 9000 | 200 | 9 | 1 | 8 | 0.10 |
| zeta | 1500 | 400 | 3 | 2 | 5 | 0.40 |

Ranges: T 1500..9000, W 200..1500, Q 0..0.40, F 5..12.

Normalised:

| skill | T_n | W_n | Q_n | F_n |
| --- | --- | --- | --- | --- |
| delta | 0.3333 | 1.0000 | 0.0000 | 1.0000 |
| epsilon | 1.0000 | 0.0000 | 0.2500 | 0.4286 |
| zeta | 0.0000 | 0.1538 | 1.0000 | 0.0000 |

Scores (`speed`: 0.20 / 0.50 / 0.20 / 0.10):

- delta: `0.20*0.3333 + 0.50*1 + 0.20*0 + 0.10*1 = 0.6667`
- epsilon: `0.20*1 + 0.50*0 + 0.20*0.25 + 0.10*0.4286 = 0.2929`
- zeta: `0.50*0.1538 + 0.20*1 = 0.2769`

Ranked list 2: **delta**, **epsilon**, **zeta**.

delta is the slow, frequently loaded skill, so speed ranking puts it first
even though epsilon burns more tokens. Under `cost` defaults the same trace
still ranks delta first (`0.5333`) then epsilon (`0.5143`) then zeta
(`0.2385`); the gap shrinks because token weight rises.

## Quality floor

`Q` raises rank when a skill fails often. Later paired-eval still requires
candidate quality ≥ live quality. A 30% token or speed win with a quality
drop is a fail. Do not hide a high-quality expensive skill from the table.

## Proposed action (after ranking)

- `evolve` — default when a writable source skill exists.
- `fork` — user asked to fork, or the source is in another catalogue.
- `request` — `skill_search` reports `covered=false`.

This analyser never calls those mutating tools.
