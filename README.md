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

1. Open `chrome://extensions` (or `edge://extensions`)
2. Enable **Developer mode** (toggle in top right)
3. Click **Load unpacked** and select the `openweb` project folder
4. The OpenWeb icon appears in your toolbar

### Step 3: Connect the Extension

1. Click the OpenWeb icon in your toolbar
2. Click **Connect** — the status turns green with an animated border

### Step 4: Register MCP with your AI Tools

```bash
npm run setup-mcp              # Interactive mode
npm run setup-mcp -- --all     # Register with all detected tools
npm run setup-mcp -- --claude  # Register with Claude Code
```

## Project Structure

```
openweb/
├── src/
│   └── daemon.js              # WebSocket daemon + REPL + security
├── mcp/                       # MCP server layer
│   ├── server.js              # Core MCP server
│   ├── resources.js           # Resource definitions
│   ├── tools.js               # Tool schemas (56 tools)
│   ├── composites.js          # Composite workflows (7 tools)
│   ├── workflow-engine.js     # Workflow execution engine
│   ├── thinking-subagent.js   # LLM-assisted decisions
│   └── prompts.js             # Prompt templates
├── tools/                     # Tool implementations (65 files)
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
├── test/                      # Test suite (329 tests)
├── popup/                     # Extension popup
├── devtools/                  # DevTools panel
├── background.js              # Extension service worker
├── cli.js                     # CLI entry point
└── package.json
```

## Tools (56 core + 7 composite = 63 total)

### Core Browser Tools
`navigate` · `navigate_smart` · `snapshot` · `screenshot` · `click` · `fill` · `send_keys` · `evaluate` · `hover` · `select` · `scroll` · `wait` · `upload` · `drag_drop`

### Content Extraction
`get_text` · `get_markdown` · `get_element_bounds` · `extract_page` · `design_clone` · `color_palette` · `swagger_parser`

### Security & Auditing
`security_scan` · `audit` · `coverage`

### Network
`network` · `speech_to_text` · `translate` · `solve_captcha`

### Session & State
`state` (cookies, local_storage, tabs) · `list_tabs` · `find_tab` · `close_tab`

### System
`console` · `dialog` · `emulate` · `dom_mutations` · `service_worker` · `shadow_dom` · `iframe_list` · `responsive_test`

### Composite Workflows
`smart_fill` · `login_flow` · `scrape_table` · `multi_tab_extract` · `form_wizard` · `search_extract` · `auth_and_extract`

### Self-Management
`shutdown` · `daemon_status` · `discover_tools` · `stealth` · `humanize` · `dismiss_overlay` · `click_and_verify` · `select_autocomplete` · `find_by_text` · `wait_stale` · `form_fill` · `save_as_pdf`

## Security Features

- **URL Validation**: Blocks `file://`, `chrome://`, `data:`, RFC 1918, cloud metadata endpoints
- **Timing-Safe Auth**: Uses `crypto.timingSafeEqual` for token comparison
- **Connection Limit**: Max 20 concurrent WebSocket connections
- **CSP**: Strict Content Security Policy for extension pages
- **Origin Validation**: Rejects null/missing origins
- **Rate Limiting**: Per-IP rate limiting with burst protection

## Token Savings

- **Progressive Discovery**: Only 29 core tools loaded initially, rest via `discover_tools`
- **Composite Tools**: One call instead of 8-15 atomic calls
- **Adaptive Snapshot Depth**: Auto-adjusts based on page complexity
- **Snapshot Cache**: Invalidation on write operations
- **Unchanged Detection**: Skips re-sending unchanged snapshots

## Testing

```bash
npm test                       # Unit tests (329 tests)
npm run test:e2e               # E2E tests (requires daemon + extension)
node scripts/build.js chrome   # Build for Chrome
```

## Configuration

### Environment Variables

```bash
OPENWEB_TOKEN=secret           # Auth token for daemon
OPENWEB_WS_URL=ws://...        # Custom daemon URL
OPENWEB_DEBUG=1                # Enable debug logging
LOG_FORMAT=json                # JSON logging
CAPTCHA_API_KEY=xxx            # 2Captcha API key
```

### MCP Server Options

```bash
node mcp/server.js                          # stdio (default)
node mcp/server.js --transport sse          # SSE transport
node mcp/server.js --transport sse --port 3001  # Custom port
```

## Security

See [SECURITY.md](SECURITY.md) for threat model and vulnerability disclosure.

## License

GNU GPLv3
