# OpenWeb

**[English](README.md)** · **[Русский](README.ru.md)** · **[简体中文](README.zh.md)**

Open-source browser automation for AI agents. Control Chrome, Firefox, and Edge from Claude Code, Cursor, Windsurf, OpenCode, or any MCP-compatible tool.

## Architecture

```
AI Agent (Claude/Cursor/Windsurf)
    ↓ MCP (stdio)
MCP Server (mcp/server.js)
    ↓ WebSocket
Daemon (src/daemon.js)        ← load-aware routing, security, recording
    ↓ WebSocket
Browser Extension             ← Chrome / Firefox / Edge
    ↓ CDP
Browser
```

## Quick start

You do **not** need Node.js or npm installed. The bootstrap works on macOS, Windows and Linux with glibc (x64/arm64), reuses Node.js 22.13+ when available, or installs a private Node.js 24 runtime in your user directory. It downloads the selected GitHub release and verifies its SHA-256 checksum before installing it offline. Internet access is required for the first install. Safari is unsupported.

For the current preview release, run one of these:

**macOS / Linux**

```bash
curl -fsSL https://raw.githubusercontent.com/QWKiks/openweb/v1.8.0-beta.3/scripts/bootstrap-install.sh -o /tmp/openweb-bootstrap-install.sh
bash /tmp/openweb-bootstrap-install.sh --channel preview --agents codex,claude
```

**Windows PowerShell**

```powershell
$installer = Join-Path $env:TEMP "openweb-bootstrap-install.ps1"
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
Invoke-WebRequest -UseBasicParsing -Uri "https://raw.githubusercontent.com/QWKiks/openweb/v1.8.0-beta.3/scripts/bootstrap-install.ps1" -OutFile $installer
powershell -NoProfile -ExecutionPolicy Bypass -File $installer -Channel preview -Agents "codex,claude"
```

Use `--channel stable` on macOS/Linux or `-Channel stable` on Windows to select the latest stable GitHub release. The preview installer selects the newest GitHub prerelease. Add `--all` / `-All` to configure every supported AI client, or change the client list passed to `--agents` / `-Agents`.

This project currently publishes prereleases on GitHub, not npm. The installer uses the release `.tgz` directly, so users do not run `npm ci` or download and unpack a tarball themselves. `npm ci` is only needed to work from a source checkout:

```bash
npm ci
node cli.js setup --agents codex,claude
```

GitHub-only prereleases are not visible to the npm-based `update --check` command. Run the bootstrap installer again to install the newest GitHub preview. npm `latest` / `next` updates will be available after npm publication is configured.

`setup` asks which detected AI clients to configure when run interactively. Use `--agents codex,claude` for explicit selection, or `--all` to write configs for every supported client. `--channel stable|preview` selects the **future update channel** and uses the package from which setup was invoked; it does not resolve or download a different release during setup. Ordinary setup runs reuse the active managed runtime and preserve an exact-version pin. Use `setup --reinstall` to explicitly install the currently invoked package again, for example after changing a source checkout.

On first run, setup installs the current package into a persistent per-user directory. It registers an absolute `node` path and `launcher.mjs`, builds the extension folders, and reuses a healthy compatible daemon or starts a missing local daemon. The AI-client configuration does not depend on the source checkout or an npx cache. By default setup waits up to 30 seconds for an extension connection; `--wait 0` returns immediately after checking. For configuration without starting a daemon:

```bash
node cli.js setup --agents codex,claude --no-start --wait 0
```

Setup prints the exact command for the persistent CLI, including the Node executable path. Copy it for later operations. The examples below use `node` as shorthand; if the bootstrap installed a private runtime, replace `node` with the executable path printed by setup. Replace `<state-directory>` with the printed directory:

```bash
node "<state-directory>/launcher.mjs" doctor
```

Running setup through npx does not add a global `openweb` executable to your PATH. After publication you can also run `npx -y openweb@latest doctor` or `npx -y openweb@latest update`: these commands forward to the active managed installation. Use the printed launcher to show that installation's offline version.

### Connect the browser

For Chrome and Edge, use the stable `extensions` directory printed by setup or extract the matching release ZIP. Keep the folder in place across updates to preserve the extension ID.

- **Chrome / Edge and compatible Chromium browsers:** open `chrome://extensions` or `edge://extensions`, enable Developer mode, select **Load unpacked**, and choose the corresponding `extensions/chrome` or `extensions/edge` folder.
- **Firefox Desktop 140+** — [Download the Mozilla-signed XPI for OpenWeb 1.8.0-beta.3](https://github.com/QWKiks/openweb/releases/download/v1.8.0-beta.3/openweb-1.8.0-beta.3-firefox.xpi). In Firefox, open `about:addons`, click the gear icon, choose **Install Add-on From File…** and select the XPI. Confirm installation. The extension stays installed after Firefox restarts.

Update the extension, MCP server and daemon together. Remote endpoints require `wss://`. Review the [privacy and migration notes](docs/firefox.md) before restoring saved state.

The extension automatically connects to `ws://127.0.0.1:10086/ws`; there is no main Connect button. Open its popup to check readiness. If you used `--no-start`, run the printed CLI with `daemon start` and wait for the connection. Restart your AI client. First request: “Open https://example.com and read its title.” MCP also starts a missing local daemon on the first browser operation, so a separate OS service is optional. Set `OPENWEB_AUTOSTART=0` to disable this behavior.

Firefox has no debugger API, so answering an already-open dialog (use `dialog(cmd: "auto")` beforehand), `save_as_pdf`, `emulate`, and changing a mocked response's status code are Chromium-only. Firefox uploads are limited to 3 MB.

With multiple connected browsers, `OPENWEB_BROWSER` selects `chrome`, `edge`, `firefox`, `brave`, etc. Without it, calls use the first connected browser.

### Diagnostics and daemon commands

```bash
node "<state-directory>/launcher.mjs" doctor
node "<state-directory>/launcher.mjs" doctor --json --updates
node "<state-directory>/launcher.mjs" daemon status
node "<state-directory>/launcher.mjs" daemon start
node "<state-directory>/launcher.mjs" daemon stop
```

`doctor` checks MCP registration, authenticated daemon access, protocol compatibility, connected extensions and a `list_tabs` browser roundtrip. No connected browser is a failed readiness check. `--no-smoke` skips the roundtrip; `--updates` adds an online registry check. Exit status is nonzero when a check fails. `--version` is offline.

### Update channels and rollback

Use the persistent CLI printed by setup:

```bash
node "<state-directory>/launcher.mjs" update --check
node "<state-directory>/launcher.mjs" update --check --json
node "<state-directory>/launcher.mjs" update
node "<state-directory>/launcher.mjs" update --channel preview
node "<state-directory>/launcher.mjs" update --channel stable
node "<state-directory>/launcher.mjs" update --version 1.7.2
node "<state-directory>/launcher.mjs" update --rollback
```

The update command currently follows npm `latest` for stable and npm `next` for preview. GitHub-only prereleases are not published to either npm tag; rerun the bootstrap installer to install the newest GitHub preview. An exact version pins the installation until you explicitly select another version or channel. Updates install and validate a separate package before changing the active installation. Rollback restores the previous managed installation. Updates and rollback preserve whether the daemon was running. Restart AI clients after update/rollback. Reload unpacked extensions using the same stable `extensions` folder; browser-store versions, when published, will update separately. Compatibility is determined by the OpenWeb protocol version, not exact application-version equality.

A source checkout is not modified by `update`: use Git under your control, run `npm ci`, then run `node cli.js setup --reinstall` to install the changed checkout. A direct Homebrew installation uses `brew update`, `brew upgrade openweb` and, if running its service, `brew services restart openweb`. The first setup from a checkout or Homebrew creates a separate managed installation; use its printed launcher to update that copy.

Release artifacts also include an MCPB bundle for compatible desktop clients and MCP Registry metadata. Creating those files does not publish to a directory or browser store. See [release instructions](docs/releasing.md).

Supported AI clients: `claude`, `claude-desktop`, `codex`, `antigravity` / `agy`, `gemini`, `opencode`, `cursor`, `windsurf`, `vscode`, `zed`, `qwen`, `kimi`.

For development-only registration pointing directly at this checkout:

```bash
npm run setup-mcp -- codex agy
npm run setup-mcp -- --check
npm run setup-mcp -- print
npm run setup-mcp -- --remove
```

## Project Structure

```
openweb/
├── src/
│   └── daemon.js              # WebSocket daemon + REPL + security
├── mcp/                       # MCP server layer
│   ├── server.js              # Core MCP server
│   ├── resources.js           # Resource definitions
│   ├── tools.js               # Tool schemas (41 tools)
│   ├── composites.js          # Composite workflows (5 tools)
│   ├── workflow-engine.js     # Workflow execution engine
│   ├── thinking-subagent.js   # LLM-assisted decisions
│   └── prompts.js             # Prompt templates
├── tools/                     # Tool implementations
│   ├── browser/               # Browser interaction tools
│   ├── security/              # Security audit tools
│   ├── network/               # Network tools
│   ├── content/               # Content extraction tools
│   ├── system/                # System/utility tools
│   └── registry.js            # Tool registry
├── lib/                       # Shared libraries
│   ├── cdp.js                 # Chrome DevTools Protocol
│   ├── ws-client.js           # WebSocket client
│   ├── tab-manager.js         # Tab tracking
│   ├── logger.js              # Logging + metrics
│   ├── snapshot-refs.js       # Accessibility tree refs
│   └── ...
├── scripts/                   # Utility scripts
│   ├── build.js               # Cross-browser build
│   ├── setup-mcp.js           # MCP registration
│   ├── replay.js              # Session replay
│   └── install.*              # Installation scripts
├── config/                    # Configuration files
│   ├── manifest.chrome.json   # Chrome/Edge manifest
│   ├── manifest.firefox.json  # Firefox manifest
│   ├── .eslintrc.json
│   └── .prettierrc
├── test/                      # Test suite
├── popup/                     # Extension popup
├── devtools/                  # DevTools panel
├── background.js              # Extension service worker
├── cli.js                     # CLI entry point
└── package.json
```

## Tools (41 core + 5 composite = 46 total)

### Core Browser Tools
`navigate` · `navigate_smart` · `snapshot` · `screenshot` · `click` · `fill` · `send_keys` · `evaluate` · `hover` · `select` · `scroll` · `wait` · `upload` · `drag_drop`

### Forms & Elements
`form_fill` · `select_autocomplete` · `find_by_text` · `dismiss_overlay`

### Content Extraction
`get_text` · `get_markdown` · `get_element_bounds` · `design_clone` · `swagger_parser` · `save_as_pdf`

### Security & Auditing
`security_scan` · `audit`

### Network
`network`

### Session & State
`state` (cookies, local_storage, tabs) · `list_tabs` · `find_tab` · `close_tab` · `history`

### System
`console` · `dialog` · `emulate` · `dom_mutations` · `service_worker` · `shadow_dom` · `iframe_list` · `daemon_status` · `discover_tools`

### Composite Workflows
`smart_fill` · `login_flow` · `multi_tab_extract` · `form_wizard` · `search_extract`

## Security Features

- **Always-on Auth**: Controllers must present a token, generated on first run
- **Extension Pinning**: The first extension to connect is trusted, others are rejected
- **URL Validation**: Blocks `file://`, `chrome://`, `data:`, internal IP addresses, cloud metadata endpoints (`localhost` by name stays available)
- **Timing-Safe Auth**: Uses `crypto.timingSafeEqual` for token comparison
- **Connection Limit**: Max 20 concurrent WebSocket connections
- **CSP**: Strict Content Security Policy for extension pages
- **Origin Validation**: Accepts only extension origins and local non-browser clients (no Origin header)
- **Rate Limiting**: Per-IP rate limiting with burst protection

## Token Savings

- **Progressive Discovery**: 25 tools are listed at start (~2.7k tokens), the rest are enabled with `discover_tools`
- **Compact answers**: plain text instead of JSON where possible; long security reports go to a file
- **Composite Tools**: One call instead of 8-15 atomic calls
- **Adaptive Snapshot Depth**: Auto-adjusts based on page complexity
- **Snapshot Cache**: Invalidation on write operations
- **Unchanged Detection**: Skips re-sending unchanged snapshots

## Testing

```bash
npm test                       # Unit tests
npm run test:e2e               # E2E tests (requires daemon + extension)
node scripts/build.js chrome   # Build for Chrome
npm run version:check            # Validate synchronized release metadata
npm run test:package             # Offline npm-package install and MCP handshake
npm run test:chrome              # Shared release tarball in a fresh Chrome for Testing profile
npm run release:artifacts        # ZIPs, npm tarball, MCPB, formula and checksums
```

## Configuration

### Environment Variables

```bash
OPENWEB_TOKEN=secret           # Optional explicit token; otherwise generated in the state directory
OPENWEB_HOME=/path/to/state    # Override state, tokens, managed releases and extensions
OPENWEB_AUTOSTART=0            # Disable lazy local daemon startup
OPENWEB_NO_UPDATE_CHECK=1      # Disable background npm update notifications
OPENWEB_EXTENSION_IDS=id1,id2  # Allowed extension IDs (default: first one to connect)
OPENWEB_WS_URL=wss://...       # Custom remote daemon URL
OPENWEB_DEBUG=1                # Enable debug logging
LOG_FORMAT=json                # JSON logging
```

State defaults: macOS `~/Library/Application Support/OpenWeb`, Windows `%APPDATA%/OpenWeb`, Linux `$XDG_CONFIG_HOME/openweb` or `~/.config/openweb`. Existing legacy state in `~/.config/openweb` is retained. Setup stores the state path in AI-client configs.

### MCP Server Options

Claude Code gets a short tool list and enables the rest on demand. Other agents get every tool,
because they do not re-read the list. Override with `OPENWEB_TOOLS=all` or `core`.

```bash
node mcp/server.js                          # stdio (default)
node mcp/server.js --transport sse          # SSE transport
node mcp/server.js --transport sse --port 3001  # Custom port
```

## Security

See [SECURITY.md](SECURITY.md) for threat model and vulnerability disclosure.

## License

GNU GPLv3
