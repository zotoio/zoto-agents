# Generate questions — coding-capability

Ask these via `askQuestion` **after** theme is selected. Enum-backed options;
the user can pick **Other** for free-form text when needed.

Do **not** ask which model the suite is for. Suites are model-agnostic;
`/run-prompt-suite` collects the eval model via `askQuestion` or `--model`.

1. **task_families** — Task families to cover (`allow_multiple: true`)
   - Debug / fix a bug
   - Implement from spec
   - Refactor
   - Code review
   - Tests / oracles
   - Other

   Default to debug + implement when nothing else is selected.

2. **domain_focus**
   - General
   - Algorithms
   - Web
   - Systems
   - Data

3. **difficulty**
   - Intro
   - Mixed (recommended default)
   - Interview-hard

4. **output_size**
   - Small (~12 prompts)
   - Medium (~30 prompts) (recommended default)
   - Large (~60 prompts)

5. **languages** (`allow_multiple: true`)
   - Python
   - TypeScript
   - Go
   - Rust
   - Java
   - Other

   Default to Python only when the user selects nothing beyond Python.

6. **constraints**
   - Standard coding-eval constraints (default — self-contained scratch tasks; no network; no secrets; no copyrighted full-file dumps)
   - Custom constraints (Other)

7. **output_path** — Where to save the suite JSON (show the derived default in the label):
   - Save to `prompt-suites/suites/<slug>-suite.json` (auto-derived from theme + domain + size)
   - Custom path under `prompt-suites/suites/` (Other)
   - Cancel

   Derive `<slug>` as `<theme>-<domain>-<size>` (lowercase, non-alphanumeric runs → `-`).
   Example: `coding-capability-general-medium-suite.json`.
