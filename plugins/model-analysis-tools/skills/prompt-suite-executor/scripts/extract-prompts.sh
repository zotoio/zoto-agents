#!/usr/bin/env bash
set -euo pipefail

SUITE=""
FROM_RUN=""
FORCE=0

usage() {
  echo "Usage: $(basename "$0") <suite.json> [--force]" >&2
  echo "       $(basename "$0") --from-run <run-dir> [--force]" >&2
  exit 1
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --force)
      FORCE=1
      shift
      ;;
    --from-run)
      if [[ $# -lt 2 || "$2" == --* ]]; then
        echo "Missing value for --from-run" >&2
        usage
      fi
      FROM_RUN="$2"
      shift 2
      ;;
    --help|-h)
      usage
      ;;
    --*)
      echo "Unknown option: $1" >&2
      usage
      ;;
    *)
      if [[ -n "${SUITE}" ]]; then
        echo "Unexpected argument: $1" >&2
        usage
      fi
      SUITE="$1"
      shift
      ;;
  esac
done

if [[ -z "${SUITE}" && -z "${FROM_RUN}" ]]; then
  usage
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

# Toolkit root is the plugin install or the source checkout that owns these scripts.
# Prefer explicit plugin/root env vars, then the packaged plugin layout
# (<plugin>/skills/<skill>/scripts -> ../../..), then the checkout layout
# (<repo>/skills/<skill>/scripts -> ../../../..).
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
# Hook routing, .active-run, and run output live on CURSOR_PROJECT_DIR when set
# so tests can use a temp workspace without touching a live evaluation.
WORKSPACE_ROOT="${CURSOR_PROJECT_DIR:-$REPO_ROOT}"

resolve_repo_path() {
  local path="$1"
  if [[ -e "${path}" ]]; then
    printf '%s\n' "${path}"
    return 0
  fi
  if [[ -e "${WORKSPACE_ROOT}/${path}" ]]; then
    printf '%s\n' "${WORKSPACE_ROOT}/${path}"
    return 0
  fi
  if [[ -e "${REPO_ROOT}/${path}" ]]; then
    printf '%s\n' "${REPO_ROOT}/${path}"
    return 0
  fi
  return 1
}

if [[ -n "${FROM_RUN}" ]]; then
  if ! FROM_RUN="$(resolve_repo_path "${FROM_RUN}")"; then
    echo "Source run dir not found: ${FROM_RUN}" >&2
    exit 1
  fi
  if [[ -f "${FROM_RUN}/suite.json" ]]; then
    SUITE="${FROM_RUN}/suite.json"
  else
    FALLBACK=""
    if [[ -f "${FROM_RUN}/run-manifest.json" ]]; then
      FALLBACK="$(jq -r '.suite_json // empty' "${FROM_RUN}/run-manifest.json")"
    fi
    if [[ -n "${FALLBACK}" ]] && FALLBACK="$(resolve_repo_path "${FALLBACK}")"; then
      echo "warning: source run has no suite.json snapshot; using ${FALLBACK}" >&2
      SUITE="${FALLBACK}"
    else
      echo "Source run has no suite.json snapshot: ${FROM_RUN}" >&2
      exit 1
    fi
  fi
elif ! SUITE="$(resolve_repo_path "${SUITE}")"; then
  echo "Suite file not found: ${SUITE}" >&2
  exit 1
fi

if [[ -n "${FROM_RUN}" && -f "${FROM_RUN}/run-manifest.json" ]]; then
  SRC_SUITE_JSON="$(jq -r '.suite_json // empty' "${FROM_RUN}/run-manifest.json")"
  if [[ -n "${SRC_SUITE_JSON}" ]]; then
    SUITE_BASENAME="$(basename "${SRC_SUITE_JSON}" .json)"
  else
    SUITE_BASENAME="$(jq -r '.suite_id // "from-run"' "${SUITE}" | tr '[:upper:]' '[:lower:]' | sed 's/[^a-z0-9.-]/-/g')"
  fi
else
  SUITE_BASENAME="$(basename "${SUITE}" .json)"
fi

TIMESTAMP="$(date +%Y%m%d-%H%M%S)"
RUN_NAME="out-${SUITE_BASENAME}-${TIMESTAMP}"
OUT_DIR="${WORKSPACE_ROOT}/prompt-suites/output/${RUN_NAME}"
REL_OUT_DIR="prompt-suites/output/${RUN_NAME}"
suffix=1
while [[ -e "${OUT_DIR}" ]]; do
  suffix=$((suffix + 1))
  RUN_NAME="out-${SUITE_BASENAME}-${TIMESTAMP}-${suffix}"
  OUT_DIR="${WORKSPACE_ROOT}/prompt-suites/output/${RUN_NAME}"
  REL_OUT_DIR="prompt-suites/output/${RUN_NAME}"
done
ACTIVE_RUN_FILE="${WORKSPACE_ROOT}/prompt-suites/output/.active-run"

mkdir -p "${OUT_DIR}"

# Refuse to clobber an in-flight run unless --force (see assert-run-available.mjs).
ASSERT_ARGS=()
if [[ "${FORCE}" -eq 1 ]]; then
  ASSERT_ARGS+=(--force)
fi
node "$(resolve_toolkit_file "skills/prompt-suite-executor/scripts/assert-run-available.mjs" "skills/prompt-suite-executor/scripts/assert-run-available.mjs")" --repo-root "${WORKSPACE_ROOT}" "${ASSERT_ARGS[@]}" || exit 1

# Reset hook routing state so parallel dispatches do not inherit stale mappings.
CURSOR_PROJECT_DIR="${WORKSPACE_ROOT}" node "$(resolve_toolkit_file "hooks/reset-run-state.mjs" "hooks/reset-run-state.mjs")" >/dev/null
printf '%s\n' "${REL_OUT_DIR}" > "${ACTIVE_RUN_FILE}"

jq -r '.prompts[] | @json' "${SUITE}" | while IFS= read -r row; do
  id="$(jq -r '.id' <<<"${row}")"
  prompt="$(jq -r '.prompt' <<<"${row}")"
  question_dir="${OUT_DIR}/${id}"
  mkdir -p "${question_dir}/scratch"
  printf '%s' "${prompt}" > "${question_dir}/prompt.txt"
  mapfile -t variants < <(jq -r '.variants // empty | .[]' <<<"${row}")
  idx=1
  for variant in "${variants[@]}"; do
    printf '%s' "${variant}" > "${question_dir}/variant-${idx}.txt"
    idx=$((idx + 1))
  done
done

node "${SCRIPT_DIR}/prepare-bare-workspace.mjs" \
  --repo-root "${WORKSPACE_ROOT}" \
  --run-dir "${REL_OUT_DIR}" >/dev/null

MANIFEST_ARGS=(
  --repo-root "${WORKSPACE_ROOT}"
  --run-dir "${REL_OUT_DIR}"
  --suite "${SUITE}"
)
if [[ -n "${FROM_RUN}" ]]; then
  MANIFEST_ARGS+=(--from-run "${FROM_RUN}")
fi
node "${SCRIPT_DIR}/write-run-manifest.mjs" "${MANIFEST_ARGS[@]}" >/dev/null

printf '%s\n' "${REL_OUT_DIR}"
