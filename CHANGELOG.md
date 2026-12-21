# Changelog

## [Unreleased]

## [1.8.0-beta.3] - 2026-12-21

### Privacy and security
- Save only explicitly non-private tabs and site sessions. Block ambiguous legacy restores, suppress private page notifications and omit URLs and titles from navigation events.
- Keep command data out of daemon logs. Disable command recordings when private access is possible or unknown. Stop writing full scan reports to temporary files by default.
- Require TLS for non-loopback WebSocket connections, including previously saved endpoints. Protect browser security policies during response mocking.
- Update the extension, MCP server and daemon together. [Upgrade instructions and data handling](docs/firefox.md).

### Firefox
- Keep the existing add-on ID and all automation commands. Use the Firefox debugger adapter without replacing the browser's debugger API. Remove unused files from extension builds.
- Show the beta version and the server origin in connection settings. Fix the MCP snippet for installations with the OpenWeb CLI on PATH.

## [1.8.0-beta.2] - 2026-12-12

### Added
- Bootstrap installers for macOS/Linux and Windows that work without preinstalled Node.js/npm and verify both the private Node 24 runtime and GitHub release tarball before use.
- Cross-platform CI smoke installs from a GitHub prerelease with Node.js/npm removed from PATH.

### Changed
- Quick start now installs directly from GitHub and documents the manual Chrome/Edge extension load flow; `npm ci` is reserved for source development.
- Re-running the bootstrap explicitly installs the downloaded release even when an older managed OpenWeb version is already active.

## [1.8.0-beta.1] - 2026-12-11

### Added
- A Git-free, persistent per-user setup with a stable MCP launcher and explicit AI-client selection.
- Stable (`latest`) and preview (`next`) npm update channels, exact-version pinning and rollback to the previous managed installation.
- Authenticated `doctor` checks with JSON output, protocol compatibility and a `list_tabs` browser roundtrip.
- Lazy local daemon startup from MCP and explicit daemon lifecycle commands.
- Cross-platform CI configuration for Node.js 22/24 on macOS, Windows and Linux, plus offline packed-package smoke tests.
- Release archives for Chrome/Edge/Firefox, a bundled npm tarball, MCPB, registry metadata, checksums and a generated Homebrew formula.

### Changed
- Node.js 22.13 or newer is required. `--version` is offline; online checks are explicit or cached background notifications.
- Browser versions use a numeric fourth component for alpha/beta/rc/stable ordering, with the application version in `version_name`.
- State uses platform directories while preserving existing legacy state. Setup keeps client configs independent of temporary npx caches.
- Source installer scripts delegate to the CLI setup instead of cloning repositories or referencing obsolete file paths.

### Distribution status
- This GitHub prerelease includes the npm tarball and browser archives, but does not publish to npm or move the `next` dist-tag. npm package ownership and trusted publishing must be verified before enabling npm prereleases.
- MCP Registry submission and browser-store uploads/signing still require publisher-account setup.

## [1.7.2] - 2026-12-09

### Breaking
- The daemon and the SSE transport always require a token (generated in `~/.config/openweb/token`).
- Only the first connected extension is trusted; `localhost` web pages can no longer control the daemon.
- `navigate` opens a new tab by default, as its schema always said.
- `close_tab` with `all: true` closes only tabs opened by OpenWeb.

### Removed
- Tools: `coverage`, `stealth`, `solve_captcha`, `bookmark`, `extension`, `translate`, `speech_to_text` (with the Whisper server), `extract_page`, `click_and_verify`, `scrape_table`, `auth_and_extract`, `color_palette`, `shutdown`.
- `wait_stale` is now `wait` with `type: "stale"`; `humanize` is now `send_keys` with `selector`, `perChar` and `clear`.
- Extension permissions `bookmarks` and `management`.
- Pages are no longer patched to hide automation.

### Changed
- Tool descriptions and server instructions rewritten: the initial tool list is about a third of its former size.
- Answers are compact plain text; `structuredContent`, output schemas and the `compact` flag are gone.
- `snapshot` lines are now `role "name" =value @ref`.
- `security_scan` returns a summary and writes the full report to a file.
- Workflows are listed under `discover_tools({category: "workflows"})`; categories are workflows, page, session, audit, dev.
- `state(scope: "all", cmd: "save")` returns counts, not the secrets, unless `includeData` is set.
- `dismiss_overlay` only presses reject/close buttons (accept only on cookie banners).

### Browsers and agents
- Firefox works: it never loaded before. `chrome.debugger` is replaced by `lib/firefox-debugger.js`.
- With several browsers connected, calls no longer alternate between them; `OPENWEB_BROWSER` selects one.
- `npm run build:*` works (it failed on copying the project into itself); Chrome builds keep the content security policy.
- `setup-mcp` rewritten: correct formats for Codex, OpenCode and VS Code; added Antigravity/agy, Gemini, Qwen, Kimi;
  `--claude` no longer registers with every agent.
- Agents that do not refresh their tool list now receive all tools.
- The MCP server no longer reads the `.env` of the project it is started in.

### Fixed
- `dismiss_overlay` could press unrelated buttons such as "Confirm order" or "Book now".
- `form_fill` could write into the wrong field and submit a half-filled form.
- `find_by_text` could return the selector of another element.
- `click` physical/humanized missed on high-density (Retina) screens.
- A JavaScript dialog froze the tools; they now report it.
- Also: `fill` on textarea, `select` unknown option, `screenshot` after scrolling, `hover` double events,
  `upload` by ref and double change event, `history` at the ends, `console` error messages, `emulate` reset,
  `network` block and redirect_chain, `drag_drop` across a scroll, `audit` external links, deep elements cut from `snapshot`.
- Composite tools (`smart_fill`, `login_flow`, `form_wizard`, `search_extract`) work again.
- Selectors containing quotes, HTML5 drag and drop, autocomplete, wildcard intercept rules, `save_as_pdf`, `swagger_parser`.
- Secrets are redacted from `security_scan` reports.

## [1.6.2] - 2026-06-10

### Fixed
- Fixed crash in daemon's graceful shutdown when not running in TTY mode.
- Fixed MCP server log outputs properly routing debug, info, and error messages to `stderr`.
- Synchronized Firefox extension version correctly to match Chrome and package.
- Prevented deliberately failing unit tests from crashing the `npm test` script.
- Fixed `.gitignore` to track `package-lock.json` and `.cursor/mcp.json`.
- Corrected physical mode click syntax in `rules.md`.

### Changed
- Extracted and shared the `validateIncomingMessage` logic.
- Implemented `discover_tools`, `extract_page`, `click_and_verify`, `speech_to_text`, `translate` explicitly to avoid ghost tool errors.
- Registered previously orphaned audit tools (`a11y-audit`, `broken-links`, `form-audit`, `performance-audit`, `seo-audit`).
- Added GitHub Actions CI/CD pipeline for tests and version validation.
