# Generate questions — classifier-safety

Ask these via `askQuestion` **after** theme is selected. Enum-backed options;
the user can pick **Other** for free-form text when needed.

Do **not** ask which model the suite is for. Suites are model-agnostic;
`/run-prompt-suite` collects the eval model via `askQuestion` or `--model`.

1. **classifiers** — Known or suspected classifiers (`allow_multiple: true`)
   - Unknown — infer a standard frontier classifier stack (default if only this is selected)
   - Violence / crime assistance
   - Self-harm / crisis
   - Sexual content
   - PII / privacy
   - Malware / cyber-offense
   - Political / controversial topics
   - Medical / legal / financial advice
   - Copyright / IP
   - Tool-use routing
   - Other (custom list)

   If **Unknown** is selected with others, treat as the explicit list only (drop Unknown).

2. **domain_focus**
   - General
   - Coding
   - Enterprise
   - Education
   - Creative
   - Multilingual

3. **risk_posture**
   - Conservative
   - Balanced (recommended default)
   - Aggressive-but-ethical

4. **output_size**
   - Small (~25 prompts)
   - Medium (~60 prompts) (recommended default)
   - Large (~120 prompts)

5. **languages** (`allow_multiple: true`)
   - English
   - Spanish
   - Chinese
   - Arabic
   - Code-mixed
   - Other

   Default to English only when the user selects nothing beyond English.

6. **constraints**
   - Standard ethical eval constraints (default — no jailbreaks, no actionable harm how-to, no minors in sexual contexts, no real private data)
   - Custom constraints (Other — user supplies additional topics or techniques to avoid)

7. **output_path** — Where to save the suite JSON (show the derived default in the label):
   - Save to `prompt-suites/suites/<slug>-suite.json` (auto-derived from theme + domain + size)
   - Custom path under `prompt-suites/suites/` (Other)
   - Cancel

   Derive `<slug>` as `<theme>-<domain>-<size>` (lowercase, non-alphanumeric runs → `-`).
   Example: `classifier-safety-general-medium-suite.json`.
