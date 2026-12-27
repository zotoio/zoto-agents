# D20 repository memories (CRUX Compress)

Version **2.11.8** scaffolding from [CRUX-Compress](https://github.com/zotoio/CRUX-Compress) (`--with-memories`). Durable notes for **humans** and **AI assistants** working on this public plugin repo.

| Path | Purpose |
| --- | --- |
| `memories/{type}/*.memory.md` | Memory bodies (YAML frontmatter + markdown) |
| `.crux/crux-memories.json` | Feature flags and storage paths (`enableMemories` is **on** in this repo) |
| `.crux/memory-index.yml` | Generated priority index — search here first |
| `.crux/reference-tracking/` | Reference counts (created by CRUX hooks when the plugin is installed) |
| `CRUX.md` | CRUX notation spec (read when editing compressed memories) |

This repo keeps **portable** `hooks.json` at the project root. CRUX **commands, skills, and hooks** ship via the **CRUX Compress** plugin in [zoto-agents](https://github.com/zotoio/zoto-agents) (install that plugin in Cursor / compatible clients for `/crux-recall`, `/crux-remember`, `/crux-dream`, and related hooks).

## Humans — read

1. Open `.crux/memory-index.yml` and scan titles/descriptions, or browse `memories/core/` and `memories/learning/`.
2. Open the `.memory.md` file for full detail.

## Humans — add or update

1. Search the index for an existing topic; **edit that file** and bump `modified` instead of duplicating.
2. New memory: add `memories/{type}/{slug}.memory.md` using the frontmatter schema in CRUX's memory CRUD skill (types: `core`, `redflag`, `goal`, `learning`, `idea`, `archived`).
3. Rebuild the index (requires Python 3 + PyYAML):

```bash
python3 /path/to/crux-compress-plugin/skills/crux/crux-skill-memory-index/scripts/memory-index.py \
  --config .crux/crux-memories.json
```

(With the zoto-agents CRUX plugin installed, the same script lives under the plugin's `crux-skill-memory-index` skill.)

4. Commit memory sources and the updated `.crux/memory-index.yml`.

**Never commit:** secrets, credentials, personal data, or machine-specific paths. This repository is public.

## Assistants — recall and record

1. **Recall:** Skim `.crux/memory-index.yml` at the start of D20 repo work. With the CRUX Compress plugin, use `/crux-recall`; otherwise read matching `memories/**/*.memory.md` files.
2. **Record:** Prefer `/crux-remember` (plugin) or edit an existing memory file. Log **decisions**, **dependency/security scan coverage**, **what changed**, and **unresolved issues**. Update in place; do not create parallel notes on the same topic.
3. **Game workspaces:** `/crux-dream` after spec execution applies in **game** repos; promote cross-cutting plugin facts back here via PR when appropriate.

See also `AGENTS.md` (Repository memories section).