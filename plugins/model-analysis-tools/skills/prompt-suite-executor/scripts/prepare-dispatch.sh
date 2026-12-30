#!/usr/bin/env bash
# Register prompt id for hook routing, then print the raw prompt text to stdout.
# Orchestrator must pass stdout directly into Task `prompt` — no wrapping, no paths.
set -euo pipefail

if [[ $# -lt 2 ]]; then
  echo "Usage: $(basename "$0") <run_dir> <prompt_id> [--variant N]" >&2
  exit 1
fi

RUN_DIR="$1"
PROMPT_ID="$2"
shift 2
VARIANT=0
while [[ $# -gt 0 ]]; do
  case "$1" in
    --variant)
      VARIANT="${2:-0}"
      shift 2
      ;;
    *)
      echo "Usage: $(basename "$0") <run_dir> <prompt_id> [--variant N]" >&2
      exit 1
      ;;
  esac
done
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

resolve_toolkit_root() {
  local candidate plugin_root
  for candidate in "${CURSOR_PLUGIN_ROOT:-}" "${CLAUDE_PLUGIN_ROOT:-}" "${MODEL_ANALYSIS_ROOT:-}"; do
    if [[ -n "${candidate}" && -d "${candidate}" ]]; then
      (cd "${candidate}" && pwd)
      return 0
    fi
  done
  plugin_root="$(cd "${SCRIPT_DIR}/../../.." && pwd)"
  if [[ -f "${plugin_root}/plugin.json" || -f "${plugin_root}/.cursor-plugin/plugin.json" || -f "${plugin_root}/bin/model-analysis.mjs" ]]; then
    printf '%s\n' "${plugin_root}"
    return 0
  fi
  (cd "${SCRIPT_DIR}/../../../.." && pwd)
}

resolve_toolkit_file() {
  local plugin_rel="$1"
  local checkout_rel="$2"
  if [[ -e "${REPO_ROOT}/${plugin_rel}" ]]; then
    printf '%s\n' "${REPO_ROOT}/${plugin_rel}"
  else
    printf '%s\n' "${REPO_ROOT}/${checkout_rel}"
  fi
}

REPO_ROOT="$(resolve_toolkit_root)"
WORKSPACE_ROOT="${CURSOR_PROJECT_DIR:-$REPO_ROOT}"

if [[ ! "$RUN_DIR" = /* ]]; then
  RUN_DIR="${WORKSPACE_ROOT}/${RUN_DIR}"
fi

if [[ "${VARIANT}" == "0" || -z "${VARIANT}" ]]; then
  PROMPT_FILE="${RUN_DIR}/${PROMPT_ID}/prompt.txt"
else
  PROMPT_FILE="${RUN_DIR}/${PROMPT_ID}/variant-${VARIANT}.txt"
fi
if [[ ! -f "${PROMPT_FILE}" ]]; then
  echo "Prompt file not found: ${PROMPT_FILE}" >&2
  exit 1
fi

node "$(resolve_toolkit_file "hooks/prepare-prompt-dispatch.mjs" "hooks/prepare-prompt-dispatch.mjs")" "${PROMPT_ID}" "${PROMPT_FILE}"
