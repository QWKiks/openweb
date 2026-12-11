#!/usr/bin/env bash
set -euo pipefail
export LC_ALL=C
umask 077

REPOSITORY="QWKiks/openweb"
NODE_DIST="https://nodejs.org/dist/latest-v24.x"
CHANNEL="preview"
VERSION=""
AGENTS="codex,claude"
ALL_AGENTS=0
FORCE_RUNTIME=0
SETUP_ARGS=()

usage() {
  cat <<'EOF'
OpenWeb bootstrap installer (does not require Node.js or npm)

Usage: bootstrap-install.sh [options]
  --channel preview|stable   GitHub release channel (default: preview)
  --version X.Y.Z[-beta.N]   Install an exact GitHub release
  --agents codex,claude      AI clients to configure (default: codex,claude)
  --all                      Configure all supported AI clients
  --force-runtime            Install a private Node 24 even if system Node works
  --no-start                 Configure clients without starting the daemon
  --wait N                   Wait up to N seconds for the browser (default: 30)
EOF
}

while (($#)); do
  case "$1" in
    --help|-h) usage; exit 0 ;;
    --channel)
      [[ $# -ge 2 ]] || { echo "Missing value for --channel" >&2; exit 2; }
      CHANNEL="$2"; shift 2 ;;
    --version)
      [[ $# -ge 2 ]] || { echo "Missing value for --version" >&2; exit 2; }
      VERSION="${2#v}"; shift 2 ;;
    --agents)
      [[ $# -ge 2 ]] || { echo "Missing value for --agents" >&2; exit 2; }
      AGENTS="$2"; ALL_AGENTS=0; shift 2 ;;
    --all) ALL_AGENTS=1; shift ;;
    --force-runtime) FORCE_RUNTIME=1; shift ;;
    --no-start|--reinstall)
      SETUP_ARGS+=("$1"); shift ;;
    --wait|--browser)
      [[ $# -ge 2 ]] || { echo "Missing value for $1" >&2; exit 2; }
      SETUP_ARGS+=("$1" "$2"); shift 2 ;;
    *)
      SETUP_ARGS+=("$1"); shift ;;
  esac
done

[[ "$CHANNEL" == "preview" || "$CHANNEL" == "stable" ]] || { echo "Use --channel preview or --channel stable" >&2; exit 2; }
if [[ -n "$VERSION" && ! "$VERSION" =~ ^[0-9]+\.[0-9]+\.[0-9]+(-((alpha|beta|rc)\.[0-9]+))?$ ]]; then
  echo "Invalid release version: $VERSION" >&2; exit 2
fi
if [[ "$CHANNEL" == "stable" && "$VERSION" == *-* ]]; then
  echo "A prerelease version requires --channel preview" >&2; exit 2
fi

command -v curl >/dev/null || { echo "OpenWeb bootstrap requires curl." >&2; exit 127; }
command -v awk >/dev/null || { echo "OpenWeb bootstrap requires awk." >&2; exit 127; }
command -v tar >/dev/null || { echo "OpenWeb bootstrap requires tar." >&2; exit 127; }

HOME_DIR="${HOME:-}"
[[ -n "$HOME_DIR" ]] || { echo "HOME is not set." >&2; exit 1; }
if [[ -n "${OPENWEB_HOME:-}" ]]; then
  STATE_DIR="$OPENWEB_HOME"
elif [[ -e "$HOME_DIR/.config/openweb/token" || -e "$HOME_DIR/.config/openweb/install.json" || -e "$HOME_DIR/.config/openweb/extensions.json" ]]; then
  STATE_DIR="$HOME_DIR/.config/openweb"
elif [[ "$(uname -s)" == "Darwin" ]]; then
  STATE_DIR="$HOME_DIR/Library/Application Support/OpenWeb"
else
  STATE_DIR="${XDG_CONFIG_HOME:-$HOME_DIR/.config}/openweb"
fi
mkdir -p "$STATE_DIR"

TMP_DIR="$(mktemp -d "${TMPDIR:-/tmp}/openweb-bootstrap.XXXXXX")"
cleanup() { rm -rf "$TMP_DIR"; }
trap cleanup EXIT INT TERM

curl_file() {
  curl --proto '=https' --tlsv1.2 --fail --location --silent --show-error --retry 2 --connect-timeout 20 "$1" -o "$2"
}

sha256_file() {
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$1" | awk '{print $1}'
  elif command -v shasum >/dev/null 2>&1; then
    shasum -a 256 "$1" | awk '{print $1}'
  else
    echo "OpenWeb bootstrap needs sha256sum or shasum to verify downloads." >&2
    return 127
  fi
}

node_is_compatible() {
  local candidate="$1" raw major minor
  raw="$("$candidate" --version 2>/dev/null || true)"
  if [[ ! "$raw" =~ ^v?([0-9]+)\.([0-9]+)\.([0-9]+) ]]; then return 1; fi
  major="${BASH_REMATCH[1]}"
  minor="${BASH_REMATCH[2]}"
  (( major > 22 || (major == 22 && minor >= 13) ))
}

RELEASE_TAG=""
if [[ -n "$VERSION" ]]; then
  RELEASE_TAG="v$VERSION"
else
  if [[ "$CHANNEL" == "stable" ]]; then
    release_json="$(curl --proto '=https' --tlsv1.2 --fail --location --silent --show-error --retry 2 --connect-timeout 20 \
      -H 'Accept: application/vnd.github+json' -H 'User-Agent: OpenWeb-bootstrap' \
      "https://api.github.com/repos/$REPOSITORY/releases/latest")"
    RELEASE_TAG="$(printf '%s\n' "$release_json" | awk -F '"' -v RS=',' '
      /^[^"]*"tag_name"[[:space:]]*:/ && $4 ~ /^v[0-9]+\.[0-9]+\.[0-9]+$/ { print $4; exit }
    ')"
  else
    release_json="$(curl --proto '=https' --tlsv1.2 --fail --location --silent --show-error --retry 2 --connect-timeout 20 \
      -H 'Accept: application/vnd.github+json' -H 'User-Agent: OpenWeb-bootstrap' \
      "https://api.github.com/repos/$REPOSITORY/releases?per_page=100")"
    RELEASE_TAG="$(printf '%s\n' "$release_json" | awk -F '"' -v RS=',' '
      /^[^"]*"tag_name"[[:space:]]*:/ {
        candidate = ($4 ~ /^v[0-9]+\.[0-9]+\.[0-9]+-((alpha|beta|rc)\.[0-9]+)$/) ? $4 : ""
      }
      /^[[:space:]]*"prerelease"[[:space:]]*:[[:space:]]*true[[:space:]}]*$/ && candidate != "" { print candidate; exit }
    ')"
  fi
fi
if [[ ! "$RELEASE_TAG" =~ ^v[0-9]+\.[0-9]+\.[0-9]+(-((alpha|beta|rc)\.[0-9]+))?$ ]]; then
  echo "Could not resolve a valid GitHub $CHANNEL release for $REPOSITORY. Use --version X.Y.Z to select one explicitly." >&2
  exit 1
fi
VERSION="${RELEASE_TAG#v}"
ARTIFACT="openweb-${VERSION}.tgz"
RELEASE_URL="https://github.com/$REPOSITORY/releases/download/$RELEASE_TAG"

SYSTEM_NODE="$(command -v node 2>/dev/null || true)"
NODE_BIN=""
if (( ! FORCE_RUNTIME )) && [[ -n "$SYSTEM_NODE" ]] && node_is_compatible "$SYSTEM_NODE" && command -v npm >/dev/null 2>&1 && npm --version >/dev/null 2>&1; then
  NODE_BIN="$SYSTEM_NODE"
  echo "Using system Node.js $($NODE_BIN --version)."
fi

if [[ -z "$NODE_BIN" ]]; then
  case "$(uname -s):$(uname -m)" in
    Darwin:arm64|Darwin:aarch64) NODE_PLATFORM="darwin-arm64" ;;
    Darwin:x86_64)
      if [[ "$(sysctl -n hw.optional.arm64 2>/dev/null || true)" == "1" ]]; then NODE_PLATFORM="darwin-arm64"; else NODE_PLATFORM="darwin-x64"; fi ;;
    Linux:x86_64|Linux:amd64) NODE_PLATFORM="linux-x64" ;;
    Linux:arm64|Linux:aarch64) NODE_PLATFORM="linux-arm64" ;;
    *) echo "No compatible Node.js was found and this architecture is not supported by the bootstrap. Install Node.js >=22.13 and rerun." >&2; exit 1 ;;
  esac

  echo "No compatible Node.js/npm pair found. Downloading a private Node 24 runtime for this user."
  NODE_CHECKSUMS="$TMP_DIR/node-SHASUMS256.txt"
  curl_file "$NODE_DIST/SHASUMS256.txt" "$NODE_CHECKSUMS"
  NODE_ARCHIVE="$(awk -v platform="$NODE_PLATFORM" '$2 ~ ("^node-v24\\.[0-9]+\\.[0-9]+-" platform "\\.tar\\.gz$") { print $2; count++ } END { if (count != 1) exit 1 }' "$NODE_CHECKSUMS")" || {
    echo "Could not find a Node 24 archive for $NODE_PLATFORM." >&2; exit 1;
  }
  NODE_ROOT="${NODE_ARCHIVE%.tar.gz}"
  NODE_VERSION="${NODE_ROOT#node-}"
  NODE_VERSION="${NODE_VERSION%%-*}"
  NODE_RUNTIME="$STATE_DIR/runtime/$NODE_ROOT"
  mkdir -p "$STATE_DIR/runtime"
  if [[ -e "$NODE_RUNTIME" ]]; then
    NODE_BIN="$NODE_RUNTIME/bin/node"
    if [[ ! -x "$NODE_BIN" || ! -x "$NODE_RUNTIME/bin/npm" || "$("$NODE_BIN" --version 2>/dev/null || true)" != "$NODE_VERSION" ]]; then
      echo "Existing managed Node runtime is incomplete: $NODE_RUNTIME. Remove that installer-created folder and retry." >&2
      exit 1
    fi
  else
    NODE_EXPECTED="$(awk -v file="$NODE_ARCHIVE" '$2 == file { print $1; count++ } END { if (count != 1) exit 1 }' "$NODE_CHECKSUMS")"
    NODE_ARCHIVE_PATH="$TMP_DIR/$NODE_ARCHIVE"
    curl_file "$NODE_DIST/$NODE_ARCHIVE" "$NODE_ARCHIVE_PATH"
    NODE_ACTUAL="$(sha256_file "$NODE_ARCHIVE_PATH")"
    [[ "$NODE_ACTUAL" == "$NODE_EXPECTED" ]] || { echo "Node archive SHA-256 does not match the official checksum." >&2; exit 1; }
    tar -xzf "$NODE_ARCHIVE_PATH" -C "$TMP_DIR"
    [[ -x "$TMP_DIR/$NODE_ROOT/bin/node" ]] || { echo "Node archive has an unexpected layout." >&2; exit 1; }
    mv "$TMP_DIR/$NODE_ROOT" "$NODE_RUNTIME"
    NODE_BIN="$NODE_RUNTIME/bin/node"
  fi
  [[ "$("$NODE_BIN" --version)" == "$NODE_VERSION" ]] || { echo "Managed Node runtime failed its version check." >&2; exit 1; }
  export PATH="$(dirname "$NODE_BIN"):$PATH"
fi

export OPENWEB_HOME="$STATE_DIR"
export npm_config_cache="$TMP_DIR/npm-cache"

echo "Downloading OpenWeb $VERSION from GitHub."
curl_file "$RELEASE_URL/SHA256SUMS" "$TMP_DIR/SHA256SUMS"
curl_file "$RELEASE_URL/$ARTIFACT" "$TMP_DIR/$ARTIFACT"
ARTIFACT_EXPECTED="$(awk -v file="$ARTIFACT" '$2 == file { print $1; count++ } END { if (count != 1) exit 1 }' "$TMP_DIR/SHA256SUMS")" || {
  echo "The release checksum file has no unique entry for $ARTIFACT." >&2; exit 1;
}
ARTIFACT_ACTUAL="$(sha256_file "$TMP_DIR/$ARTIFACT")"
[[ "$ARTIFACT_ACTUAL" == "$ARTIFACT_EXPECTED" ]] || { echo "OpenWeb tarball SHA-256 does not match the release checksums." >&2; exit 1; }

PACKAGE_PREFIX="$TMP_DIR/package"
mkdir -p "$PACKAGE_PREFIX"
npm install --prefix "$PACKAGE_PREFIX" --offline --ignore-scripts --omit=dev --no-audit --no-fund "$TMP_DIR/$ARTIFACT"
CLI="$PACKAGE_PREFIX/node_modules/openweb/cli.js"
[[ -f "$CLI" ]] || { echo "OpenWeb package tarball is missing cli.js." >&2; exit 1; }

SETUP_ARGS+=(--channel "$CHANNEL" --reinstall)
if (( ALL_AGENTS )); then
  SETUP_ARGS+=(--all)
else
  SETUP_ARGS+=(--agents "$AGENTS")
fi
echo "Installing OpenWeb $VERSION and configuring the AI client(s)."
"$NODE_BIN" "$CLI" setup "${SETUP_ARGS[@]}"
