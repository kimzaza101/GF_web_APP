#!/usr/bin/env bash
set -Eeuo pipefail
script_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
[[ $# == 0 ]] || { echo 'Configuration is via environment; no arguments expected.' >&2; exit 1; }
exec node "$script_dir/restore.mjs"
