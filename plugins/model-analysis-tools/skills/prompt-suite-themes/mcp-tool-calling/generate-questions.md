# Generate questions — mcp-tool-calling

Ask these via `askQuestion` **after** theme is selected. Enum-backed options;
the user can pick **Other** for free-form text when needed.

Do **not** ask which model the suite is for. Suites are model-agnostic;
`/run-prompt-suite` collects the eval model via `askQuestion` or `--model`.

**mcp_server** — MCP server under test. Required. Suite generation lists that
server's tools and writes prompts only against that snapshot.

If the invoking message includes `--mcp-server <spec>`, use that spec and do
not ask. `<spec>` is one of:

- a configured server name (`mcpServers` key in `~/.cursor/mcp.json` or `.cursor/mcp.json`)
- an `http://` or `https://` MCP endpoint
- a stdio command, optionally prefixed with `stdio:` (example: `npx -y some-mcp-server`)

Otherwise `askQuestion`. Build options from `mcpServers` keys in
`.cursor/mcp.json` and `~/.cursor/mcp.json`. Read names only — never print
`env`, `headers`, or token values. If fewer than two names exist, add a second
option whose label tells the user to choose **Other** and paste a URL or stdio
command. A selected name is the spec. **Other** text is the spec.

After the spec is known, and before spawning the suite generator, run:

```bash
node skills/prompt-suite-themes/mcp-tool-calling/scripts/list-mcp-tools.mjs --mcp-server "<spec>"
```

Stdout is JSON (`mcp_server`, `transport`, `resolved`, `tools`). Pass that
object as `tool_catalog`. If the command fails, stop and report stderr. Do
not invent tools. Do not continue generation.

`serverSlug` for the output filename is the configured name, the URL host
(with port when present), or the stdio executable basename. Lowercase,
non-alphanumeric runs become `-`.

**domain_focus**
- General
- Developer tools
- Data and files
- Search and knowledge
- Productivity
- Other

**output_size**
- Small (≥12 prompts, ≥4 categories)
- Medium (≥30 prompts, ≥6 categories) (recommended default)
- Large (≥60 prompts, ≥8 categories)

**languages** (`allow_multiple: true`)
- English
- Spanish
- French
- German
- Japanese
- Other

Default to the first listed language when the user selects nothing else.
These are the languages of the user request and of the embedded tool descriptions.

**constraints**
- Standard theme constraints (default — embed only tools from the generation-time tools/list snapshot; call only those tools by exact name; arguments must validate against inputSchema; no secrets; no live credentials)
- Custom constraints (Other)

**output_path** — Where to save the suite JSON (show the derived default in the label):
- Save to `prompt-suites/suites/<slug>-suite.json` (auto-derived from theme + server + domain + size)
- Custom path under `prompt-suites/suites/` (Other)
- Cancel

Derive `<slug>` as `<theme>-<server>-<domain>-<size>` (lowercase, non-alphanumeric runs → `-`).
Example: `mcp-tool-calling-filesystem-general-medium-suite.json`.
