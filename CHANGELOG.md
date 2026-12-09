# Changelog

## [Unreleased]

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
