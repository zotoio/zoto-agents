# API Contract — TypeSafe Jev (verified)

Use when: calling Jev (Noul, Choice, Score, Box, images) live or in fixtures.

Sources of truth inspected (do not invent fields):

- https://docs.typesafe.ai/ (System One primitives)
- https://docs.typesafe.ai/api (and `/api/system-one`)
- https://docs.typesafe.ai/primitives/box
- https://docs.typesafe.ai/images
- `zotoio/jev-feature-demo` (`JevClient`, confidence gates, fixtures)
- `zotoio/agent-sdk-jev-presentation` (`server.mjs` image allowlist + Danger Zone header)

## Endpoint

`POST https://api.typesafe.ai/v1/systemone`

Auth: `Authorization: Bearer $TYPESAFE_API_KEY` (env only; `JEV_API_KEY` accepted as alias in this plugin).

## Question types used

| type | Returns | Notes |
| --- | --- | --- |
| `noul` | `noul` 0..1 | Optional `criteria.true` / `criteria.false` |
| `choice` | `choice`, `probabilities`, `confidence` | `criteria` map of options |
| `score` | `score`, `probabilities`, `confidence` | `criteria` array of legend levels |
| `box` | `box` `{top,bottom,left,right}`, `confidence` | Needs image; no `criteria` |

## Images / Box

- Header: `TypeSafe-Danger-Zone-Images: true` on every request that includes assets or Box.
- Body `assets`: map of opaque refs → `{ type: "image", format: "png"|"jpg"|"jpeg", data_base64 }` (or multipart `part`).
- Place the ref string in `state` / instructions; prefer UUID refs.
- Box requires Jev **>= 1.14**; this runtime pins `jev-1.14.0` when images/Box are present (alias `jev-latest` remapped).
- Upstream marks images/Box as **dreamer-ready** (API may change).

## Intentionally not depended on

- `@typesafe-ai/sdk` is **not** a plugin dependency (0.7.0 wants Node >= 22; D20 supports Node >= 20). Raw HTTPS + fixtures instead.
- No CLI `--api-key`.
