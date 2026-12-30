# Generate questions — {{THEME_ID}}

Ask these via `askQuestion` **after** theme is selected. Enum-backed options;
the user can pick **Other** for free-form text when needed.

Do **not** ask which model the suite is for. Suites are model-agnostic;
`/run-prompt-suite` collects the eval model via `askQuestion` or `--model`.

{{EXTRA_QUESTIONS}}

**domain_focus**
- General
{{DOMAIN_OPTIONS}}
- Other

**output_size**
- Small ({{SMALL_HINT}})
- Medium ({{MEDIUM_HINT}}) (recommended default)
- Large ({{LARGE_HINT}})

**languages** (`allow_multiple: true`)
{{LANG_OPTIONS}}
- Other

Default to the first listed language when the user selects nothing else.

**constraints**
- Standard theme constraints (default — {{CONSTRAINTS_DEFAULT}})
- Custom constraints (Other)

**output_path** — Where to save the suite JSON (show the derived default in the label):
- Save to `prompt-suites/suites/<slug>-suite.json` (auto-derived from theme + domain + size)
- Custom path under `prompt-suites/suites/` (Other)
- Cancel

Derive `<slug>` as `<theme>-<domain>-<size>` (lowercase, non-alphanumeric runs → `-`).
Example: `{{THEME_ID}}-general-medium-suite.json`.
