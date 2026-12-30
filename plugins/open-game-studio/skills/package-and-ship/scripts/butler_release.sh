#!/usr/bin/env bash
# Tracing would print BUTLER_API_KEY, so it is switched off even when the caller enabled it.
set +x
set -euo pipefail

usage() {
  cat <<'EOF'
Usage: bash butler_release.sh <command> [args]

Commands:
  validate <dir>                                      butler validate
  dry-run <dir> <user/game:channel> <version>         butler push --dry-run --if-changed (uploads nothing)
  push <dir> <user/game:channel> <version> --confirm-live
                                                      Live upload; only after the user approved the dry run

Options:
  -h, --help   Show this help

Env vars:
  BUTLER_API_KEY        Required for push. Never printed.
  ALLOW_LIVE_PUBLISH=1  Required for push, set only after explicit user approval.

BUTLER_DEBUG_PORT is always unset.
Exit codes: 0 success, 1 butler failed, 2 bad usage, refused push or butler missing.
EOF
}

die() {
  printf 'butler_release.sh: %s\n' "$1" >&2
  exit 2
}

for arg in "$@"; do
  case "$arg" in
    -h | --help)
      usage
      exit 0
      ;;
  esac
done

[[ $# -ge 1 ]] || { usage >&2; exit 2; }
command_name="$1"
shift

build_dir=""
target=""
version=""
confirmed=0

case "$command_name" in
  validate)
    [[ $# -eq 1 ]] || die "validate needs <dir>"
    build_dir="$1"
    ;;
  dry-run)
    [[ $# -eq 3 ]] || die "dry-run needs <dir> <user/game:channel> <version>"
    build_dir="$1" target="$2" version="$3"
    ;;
  push)
    [[ $# -eq 3 || $# -eq 4 ]] || die "push needs <dir> <user/game:channel> <version> --confirm-live"
    build_dir="$1" target="$2" version="$3"
    if [[ $# -eq 4 ]]; then
      [[ "$4" == "--confirm-live" ]] || die "unknown option: $4"
      confirmed=1
    fi
    [[ $confirmed -eq 1 ]] || die "refusing a live push without --confirm-live (run dry-run and get user approval first)"
    ;;
  *)
    die "unknown command: $command_name (see --help)"
    ;;
esac

[[ -d "$build_dir" ]] || die "build directory not found: $build_dir"
[[ "$build_dir" != -* ]] || build_dir="./$build_dir"

if [[ "$command_name" != "validate" ]]; then
  [[ "$target" =~ ^[A-Za-z0-9_][A-Za-z0-9_-]*/[A-Za-z0-9_][A-Za-z0-9_-]*:[A-Za-z0-9_][A-Za-z0-9_.-]*$ ]] ||
    die "target must look like user/game:channel"
  [[ -n "$version" && "$version" != -* ]] || die "version must be a non-empty value that does not start with a dash"
fi

if [[ "$command_name" == "push" ]]; then
  [[ -n "${BUTLER_API_KEY:-}" ]] || die "BUTLER_API_KEY is not set in the environment"
  [[ "${ALLOW_LIVE_PUBLISH:-}" == "1" ]] || die "set ALLOW_LIVE_PUBLISH=1 only after the user approved this live publish"
fi

command -v butler >/dev/null 2>&1 || die "butler was not found on PATH (install an official release and verify its checksum)"
unset BUTLER_DEBUG_PORT

status=0
case "$command_name" in
  validate) butler validate "$build_dir" || status=$? ;;
  dry-run) butler push --dry-run --if-changed --userversion "$version" "$build_dir" "$target" || status=$? ;;
  push) butler push --if-changed --userversion "$version" "$build_dir" "$target" || status=$? ;;
esac

[[ $status -eq 0 ]] || { printf 'butler_release.sh: butler exited with %s\n' "$status" >&2; exit 1; }
