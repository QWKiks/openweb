#!/usr/bin/env bash
# Source-checkout wrapper. Install Node.js >=22.13 and run npm ci first.
set -euo pipefail

if ! command -v node >/dev/null 2>&1; then
  echo "OpenWeb: install Node.js LTS >=22.13 with npm, then run npm ci in the checkout." >&2
  exit 127
fi

OPENWEB_SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
exec node "$OPENWEB_SCRIPT_DIR/../cli.js" setup "$@"
