# OpenWeb

**[English](README.md)** · **[Русский](README.ru.md)** · **[简体中文](README.zh.md)**

MCP server and browser extension for AI agents. Control Chrome, Firefox, and Edge from Claude Code, Cursor, Windsurf, OpenCode, Codex, or any MCP-compatible tool through CDP.

[![GitHub tag](https://img.shields.io/github/v/tag/QWKiks/openweb?label=latest%20tag)](https://github.com/QWKiks/openweb/releases)
[![Node.js](https://img.shields.io/badge/Node.js-%3E%3D22.13.0-339933?logo=node.js&logoColor=white)](https://github.com/QWKiks/openweb/blob/v1.8.0-beta.3/package.json)
[![License](https://img.shields.io/github/license/QWKiks/openweb)](LICENSE)
[![GitHub stars](https://img.shields.io/github/stars/QWKiks/openweb)](https://github.com/QWKiks/openweb/stargazers)

OpenWeb connects MCP clients to browser tabs through a local daemon and a browser extension for Chrome, Firefox, and Edge.

## OpenWeb vs Playwright MCP

Both projects let MCP clients automate browsers. OpenWeb fits extension based workflows across Chrome, Firefox, and Edge; Playwright MCP fits workflows built around Playwright's browser automation stack.

| Workflow | OpenWeb | Playwright MCP |
| --- | --- | --- |
| Browser connection | OpenWeb extension connects supported browsers to a local daemon | Launches a Playwright browser; extension mode can attach to existing Chrome or Edge tabs |
| Firefox | Supported through the OpenWeb Firefox extension | Supported through Playwright's Firefox browser |
| Agent interface | MCP server with browser, page, network, and utility tools | MCP server with Playwright browser tools |
| Good fit when | You want the OpenWeb extension workflow, including Firefox tabs | You want Playwright's browser APIs and browser automation stack |

See [Playwright MCP's browser connection modes](https://playwright.dev/mcp/configuration/browser-extension) for its current extension and CDP options.

## Architecture

```
AI Agent (Claude/Cursor/Windsurf)
    ↓ MCP (stdio)
MCP Server (mcp-server.js)
    ↓ WebSocket
Daemon (daemon.js)          ← load-aware routing, security, recording
    ↓ WebSocket
Browser Extension           ← Chrome / Firefox / Edge
    ↓ CDP
Browser
```

## Quick Start

> **Firefox Desktop 140+** — [Download the Mozilla-signed XPI for OpenWeb 1.8.0-beta.3](https://github.com/QWKiks/openweb/releases/download/v1.8.0-beta.3/openweb-1.8.0-beta.3-firefox.xpi). In Firefox, open `about:addons`, click the gear icon, choose **Install Add-on From File…** and select the XPI. Confirm installation. The extension stays installed after Firefox restarts.
>
> For the private browsing fixes, [update the MCP server and daemon to beta.3](https://github.com/QWKiks/openweb/blob/v1.8.0-beta.3/README.md) as well. See the [migration guide](https://github.com/QWKiks/openweb/blob/v1.8.0-beta.3/docs/firefox.md) before restoring saved sessions.

### Installation

For macOS users, installing natively via **Homebrew** is highly recommended as it provides automated integrity verification:

**macOS (Homebrew - Recommended):**
```bash
# Tap our repository directly and install OpenWeb:
brew tap qwkiks/openweb https://github.com/QWKiks/openweb.git
brew install openweb

# Start the background daemon service:
brew services start openweb
```

For other environments, we strongly recommend a secure **two-step installation** to inspect script integrity before execution:

**Windows (PowerShell - Recommended):**
```powershell
# 1. Download the installer script:
Invoke-WebRequest -Uri "https://raw.githubusercontent.com/QWKiks/openweb/main/install.ps1" -OutFile "install.ps1"

# 2. Inspect the script to ensure integrity:
Get-Content install.ps1

# 3. Execute the script:
.\install.ps1
```

**macOS / Linux (Bash - Recommended):**
```bash
# 1. Download the installer script:
curl -fsSL -o install.sh https://raw.githubusercontent.com/QWKiks/openweb/main/install.sh

# 2. Inspect the script to ensure integrity:
cat install.sh

# 3. Execute the script:
bash install.sh
```

*(Alternatively, for quick automated setup, you can pipeline directly at your own risk: `irm https://raw.githubusercontent.com/QWKiks/openweb/main/install.ps1 | iex` or `curl -fsSL https://raw.githubusercontent.com/QWKiks/openweb/main/install.sh | bash`)*

This will:
1. Clone the repo and install dependencies
2. Register the MCP server with all detected AI tools
3. Print instructions for loading the Chrome extension

### Manual Install

```bash
git clone https://github.com/QWKiks/openweb.git
cd openweb
npm install
```

### Step 1: Start the Daemon

The daemon is the WebSocket relay between the MCP server and the Chrome extension.

```bash
npm start
# or: node daemon.js
```

You should see:
```
[daemon] listening on ws://127.0.0.1:10086/ws
```

> **Auth (optional):** Set `OPENWEB_TOKEN` env var to require Bearer auth for controllers and SSE transport.
> OPENWEB_TOKEN=mysecret npm start
- **Auth token** — optional `OPENWEB_TOKEN` env var for Bearer auth

### Step 2: Register MCP with your AI Tools

We provide an interactive CLI tool to automatically register OpenWeb as an MCP server in your favorite AI clients:

```bash
# Interactive mode (detects installed tools and shows options)
npm run setup-mcp

# Register with all detected tools automatically
npm run setup-mcp -- --all

# Or target specific tools
npm run setup-mcp -- --claude       # Claude Code
npm run setup-mcp -- --cursor       # Cursor IDE
npm run setup-mcp -- --windsurf     # Windsurf IDE
npm run setup-mcp -- --gemini       # Gemini CLI
npm run setup-mcp -- --antigravity  # Google Antigravity
npm run setup-mcp -- --opencode     # OpenCode
npm run setup-mcp -- --codex        # OpenAI Codex CLI

# Remove OpenWeb MCP from all tools
npm run setup-mcp -- --remove
```

*Restart your AI tool after registration to apply changes.*

## Observability

```bash
# Structured JSON logging
LOG_FORMAT=json npm start

# Debug mode (all namespaces)
DEBUG=* npm start

# Specific namespaces
DEBUG=daemon,ws npm start

# Health check
curl http://127.0.0.1:10087/health

# Diagnose the full chain
node cli.js doctor
```

## Daemon REPL

The daemon has a built-in REPL for quick testing:

```
openweb> navigate https://example.com
openweb> snapshot
openweb> click a
openweb> screenshot
openweb> evaluate document.title
openweb> help
openweb> quit
```

## MCP Server

The MCP server connects to the daemon via WebSocket and exposes all tools through the Model Context Protocol.

**Transport modes:**

```bash
# stdio (default) — for Claude Desktop, Cursor, Windsurf
node mcp-server.js

# SSE — for HTTP-based clients
node mcp-server.js --transport sse --port 3001
```

**Custom daemon URL:**

```bash
OPENWEB_WS_URL=ws://192.168.1.100:10086/ws node mcp-server.js
```

## Cross-Browser Build

```bash
# Chrome / Edge (default)
npm run build:chrome

# Firefox (MV2 + browser polyfill)
npm run build:firefox

# Edge (same as Chrome)
npm run build:edge
```

Output goes to `dist/<browser>/`.

## Testing

```bash
# Unit tests (no browser required)
npm test

# E2E tests (requires running daemon + extension)
npm run test:e2e

# All tests
npm run test:all

# Diagnose issues
node cli.js doctor
```

## Project Structure

```
openweb/
├── manifest.chrome.json      # Chrome/Edge MV3 manifest
├── manifest.firefox.json     # Firefox MV2 manifest
├── build.js                  # Cross-browser build script
├── background.js             # Service worker entry point
├── daemon.js                 # WebSocket daemon + REPL + security + recording
├── mcp-server.js             # MCP server (stdio/SSE)
├── replay.js                 # Session replay script
├── cloud.js                  # Remote browser cloud connector
├── cli.js                    # CLI (setup, daemon, mcp, doctor)
├── setup-mcp.js              # MCP registration script
├── package.json
├── services/
│   └── whisper/              # Local Whisper server & transcription storage
├── _locales/                 # i18n (en, ru, zh_CN)
├── icon/                     # Extension icons
├── popup/                    # Extension popup UI
├── devtools/                 # Chrome DevTools panel
├── lib/                      # Shared libraries
│   ├── cdp.js                # Chrome DevTools Protocol manager
│   ├── ws-client.js          # WebSocket client (extension side)
│   ├── tab-manager.js        # Tab tracking & grouping
│   ├── logger.js             # Structured logging + metrics
│   ├── recorder.js           # Tool call recording
│   ├── semantic-selector.js  # AI-native selector resolution
│   ├── browser-polyfill.min.js  # WebExtension API polyfill
│   ├── snapshot-refs.js      # Accessibility tree ref system
│   └── match-pattern.js      # URL match pattern parser
├── test/                     # Test suite
│   ├── unit/                 # Unit tests (node:test)
│   └── test-all-tools.js     # E2E test suite
└── tools/                    # Browser automation tools
    ├── registry.js           # Tool registry & dispatcher
    ├── navigate.js
    ├── click.js              # ← supports semantic selectors
    ├── fill.js               # ← supports semantic selectors
    └── ...                   # 30+ tools total
```

## Security & Verifiability

* **Vulnerability Disclosure**: Read our [SECURITY.md](SECURITY.md) to learn about our threat model, localhost binding, and origin verification.
* **VirusTotal Clean Scan**: The repository files and extension builds are verified clean. [0/70 Detections (Clean) Report](https://www.virustotal.com/gui/file/0df903347798d335ab622f8cb27c13c38a086e1d2f5936c8d099840f76b82802?nocache=1)

## License

GNU GPLv3

