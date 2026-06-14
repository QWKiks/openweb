# TODO — OpenWeb

## Critical (Must Fix)

- [x] **C1**: Fix `const` reassignment crash in `solve_captcha` auto-injection (`mcp/server.js:1095`)
- [x] **C2**: Fix SSE transport singleton — use `Map<sessionId, transport>` (`mcp/server.js:1198`)
- [x] **C3**: Fix JS injection via `scrape_table` selector (`mcp/composites.js:178`)
- [x] **C4**: Fix `handleToolCall` not awaited in `ws-client.js:160`
- [x] **C5**: Fix `recordToolResult` not recording tool name (`lib/recorder.js:41`)
- [x] **C6**: Fix CSS injection in `semantic-selector.js:12`
- [x] **C7**: Fix `context.currentUrl` never set — dead `url_contains` condition (`mcp/workflow-engine.js`)
- [x] **C8**: Remove dead REPL code in `daemon.js:564-712`
- [x] **C9**: Fix `close_tab` — add confirmation guard in extension (handled at MCP level)

## Medium (Should Fix)

- [x] **M1**: Fix `wait.js` ↔ `network.js` Network.enable/disable conflict
- [ ] **M2**: Fix `dialog.js` global listener leak — remove on tab switch
- [ ] **M3**: Fix `snapshot-refs.js` global refMap — scope per tab
- [ ] **M4**: Fix `click.js`/`humanize.js` lastMouseX/Y state per tab
- [x] **M5**: Add composite-level timeout in WorkflowEngine
- [x] **M6**: Fix `thinking-subagent` double snapshot tree inclusion
- [x] **M7**: Fix `matchRef` redundant fallback loop
- [x] **M8**: Fix `auth_and_extract` hardcoded field names
- [ ] **M9**: Fix `multi_tab_extract` claim vs sequential reality (documentation fix)
- [x] **M10**: Add `idempotencyCache` TTL eviction
- [x] **M11**: Add `subscribers` cleanup on disconnect
- [x] **M12**: Fix REPL timeout leaking `extActiveRequests`
- [x] **M13**: Fix `setInterval` timers not cleared on shutdown
- [x] **M14**: Fix `tab-manager.js` `tabIds: tabId` → `tabIds: [tabId]`
- [ ] **M15**: Fix `coverpage.js` reloads page — use existing state
- [ ] **M16**: Fix `fill.js`/`form-fill.js` React/Vue value setters
- [x] **M17**: Fix `thinking-subagent.js` greedy JSON regex
- [x] **M18**: Fix `thinking-subagent.js` missing timeout on createMessage

## Low (Nice to Have)

- [ ] **L1**: Extract shared `getCSSSelector` to lib/
- [ ] **L2**: Fix `snapshot-refs.js` hash collision — use longer hash
- [ ] **L3**: Add `refMap` cleanup on `beginSnapshot()`
- [ ] **L4**: Add `message-validator.js` field length limits
- [ ] **L5**: Add concurrency guard on `cdp.js` `attach()`
- [ ] **L6**: Wrap `ws.send()` in try/catch in daemon
- [ ] **L7**: Fix `recorder.js` — remove unused `mkdirSync`, add error handler
- [ ] **L8**: Add `discover_tools` enum "composites" to tools.js
- [ ] **L9**: Fix `close_tab` confirmation on stdio transport
- [ ] **L10**: Fix `snapshot.js` beginSnapshot cleanup on error
- [ ] **L11**: Fix `navigate.js` waitForLoad timeout handling
- [ ] **L12**: Fix `select-autocomplete.js` delay and dropdown detection
