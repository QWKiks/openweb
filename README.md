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

## Quick Start

### Installation

**macOS (Homebrew - Recommended):**
```bash
brew tap qwkiks/openweb https://github.com/QWKiks/openweb.git
brew install openweb
brew services start openweb
```

**Manual Install:**
```bash
git clone https://github.com/QWKiks/openweb.git
cd openweb
npm install
```

### Step 1: Start the Daemon

```bash
npm start
# or: node src/daemon.js
```

### Step 2: Load the Browser Extension

**Chrome, Edge, Brave, Opera, Vivaldi, Yandex, Arc**

1. Open the extensions page (`chrome://extensions`, `edge://extensions`, ...)
2. Enable **Developer mode**
3. Click **Load unpacked** and select the `openweb` project folder

**Firefox 128+**

1. `npm run build:firefox`
2. Open `about:debugging` → **This Firefox** → **Load Temporary Add-on**
3. Select `dist/firefox/manifest.json`. Firefox removes temporary add-ons on restart.

Firefox does not let extensions use the debugging protocol, so these work only in Chromium browsers:
answering an already open alert/confirm (use `dialog(cmd: "auto")` beforehand), `save_as_pdf`, `emulate`,
and changing the status code of a mocked response. Uploads in Firefox are limited to 3 MB.

Safari is not supported.

When several browsers are connected, all calls go to the first one. Set `OPENWEB_BROWSER`
(`chrome`, `edge`, `firefox`, `brave`, ...) in the agent's MCP settings to choose.

### Step 3: Connect the Extension

1. Click the OpenWeb icon in your toolbar
2. Click **Connect** — the status turns green with an animated border

### Step 4: Register MCP with your AI Tools

```bash
npm run setup-mcp                  # every agent found on this machine
npm run setup-mcp -- codex agy     # only these
npm run setup-mcp -- --check       # what is registered now, changes nothing
npm run setup-mcp -- print         # snippets for any other agent
npm run setup-mcp -- --remove
```

Supported: `claude`, `claude-desktop`, `codex`, `antigravity` (app, IDE and `agy` CLI), `gemini`,
`opencode`, `cursor`, `windsurf`, `vscode`, `zed`, `qwen`, `kimi`. Restart the agent afterwards.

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
```

## Configuration

### Environment Variables

```bash
OPENWEB_TOKEN=secret           # Auth token (default: random, in ~/.config/openweb/token)
OPENWEB_HOME=~/.config/openweb # Where the token and trusted extension IDs are kept
OPENWEB_EXTENSION_IDS=id1,id2  # Allowed extension IDs (default: first one to connect)
OPENWEB_WS_URL=ws://...        # Custom daemon URL
OPENWEB_DEBUG=1                # Enable debug logging
LOG_FORMAT=json                # JSON logging
```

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
