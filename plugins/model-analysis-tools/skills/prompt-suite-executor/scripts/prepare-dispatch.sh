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
REPO_ROOT="$(cd "${SCRIPT_DIR}/../../../.." && pwd)"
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

node "${REPO_ROOT}/hooks/prepare-prompt-dispatch.mjs" "${PROMPT_ID}" "${PROMPT_FILE}"
