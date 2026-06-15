# TODO — OpenWeb

> Аудит от 2026-06-15. 82 файла, ~16,600 строк. Архитектура: MCP Server → Daemon → Extension.

---

## Security — CRITICAL (немедленно)

- [ ] **SEC-01**: Ротировать `OPENAI_API_KEY` — ключ в открытом виде в `.env:1`. Проверить git history на утечки.
- [x] **SEC-02**: Добавить `.env` в фильтр `build.js:37` — сейчас build копирует `.env` с секретами в `dist/`.
- [x] **SEC-03**: Исправить `isOriginAllowed` в `daemon.js:46` — `null` origin принимается без проверки. Отклонять все кроме `chrome-extension://` и `localhost`.

## Security — HIGH (неделя)

- [x] **SEC-04**: Добавить `OPENWEB_TOKEN` в `.env.example` — сейчас не документирован, пользователи запускают без auth.
- [x] **SEC-05**: Добавить URL validation в `tools/navigate.js:9` — блокировать `file://`, `chrome://`, `data:`, RFC 1918, 169.254.
- [x] **SEC-06**: Добавить URL validation в `mcp/server.js:482` (`downloadMedia`) — блокировать произвольный fetch.
- [x] **SEC-07**: Убрать `evaluate` из `READ_ONLY_TOOLS` в `mcp/server.js:80` — выполняет произвольный JS.
- [x] **SEC-08**: Ограничить `maxPayload` в `daemon.js:95` — сейчас 50MB, достаточно 5MB.
- [x] **SEC-09**: Добавить auth на `/health` endpoint в `daemon.js:686`.
- [x] **SEC-10**: SSE auth — заменить `===` на `crypto.timingSafeEqual` в `mcp/server.js:1197`.
- [x] **SEC-11**: Добавить connection limit в `daemon.js:173` — max 20 concurrent connections.
- [x] **SEC-12**: Добавить CSP в `manifest.json` — `connect-src: ws://127.0.0.1:10086`.
- [x] **SEC-13**: Добавить `npm audit --audit-level=high` в CI pipeline.

## Security — LOW

- [x] **SEC-14**: Health endpoint — скрыть browser IDs и extension counts.
- [x] **SEC-15**: Убрать `web_accessible_resources` для `offscreen-worker.js` (пустой файл).

---

## Memory Leaks

- [x] **MEM-01**: Ограничить `metricStore` в `lib/logger.js:58` — max 10,000 entries, FIFO eviction.
- [x] **MEM-02**: Ограничить `idempotencyCache` в `mcp/server.js:174` — max 1,000 entries.
- [x] **MEM-03**: Добавить cleanup для `metricStore` — FIFO eviction при превышении лимита.

---

## Code Quality

- [x] **QC-01**: Исправить `replay.js` — битый код, `currentIdx` используется до объявления.
- [ ] **QC-02**: Заменить пустые `catch {}` блоки —cleanup операции,.acceptable.
- [x] **QC-03**: Синхронизировать версии: `manifest.json` = `package.json` (1.6.2).
- [x] **QC-04**: Исправить CI: `.github/workflows/ci.yml` — использует fs.readFileSync вместо require().
- [x] **QC-05**: Удалить `form-data` из `package.json` — не используется.
- [ ] **QC-06**: Удалить пустой `offscreen-worker.js` или реализовать.
- [ ] **QC-07**: Вынести `handleSpeechToText` и `handleTranslate` из `mcp/server.js` в отдельный модуль.
- [ ] **QC-08**: Добавить `outputSchema` для 49 из 51 tools.

---

## Feature: Caching

### Snapshot Cache

- [x] **CACHE-01**: Snapshot cache status — `cached: true/false` в response.
- [x] **CACHE-02**: Snapshot cache invalidation — click/fill/evaluate инвалидируют кэш.
- [x] **CACHE-03**: In-memory cache — вместо chrome.storage.session для производительности.
- [ ] **CACHE-04**: Auto TTL detection — определять dynamic/static по URL паттернам.
- [ ] **CACHE-05**: `force: true` param — уже работает в unchanged detection.

### Other Caching

- [ ] **CACHE-06**: DOM cache — кэшировать querySelector результаты, 10s TTL.
- [ ] **CACHE-07**: Page metadata cache — URL→title, URL→forms, 60s TTL.
- [ ] **CACHE-08**: Tool result cache — для идемпотентных операций, 5min TTL.
- [ ] **CACHE-09**: LRU eviction — max-size + TTL для всех кэшей.

---

## Feature: Token Savings

- [x] **TOK-01**: Adaptive snapshot depth — авто-уменьшение maxDepth для простых страниц.
- [ ] **TOK-02**: Diff-based snapshots — возвращать только ИЗМЕНЕНИЯ дерева.
- [ ] **TOK-03**: Response compression — сжимать длинные ответы.
- [ ] **TOK-04**: Smart tool batching — группировать однотипные вызовы.
- [ ] **TOK-05**: Token budget tracker — отслеживать токены в сессии.
- [ ] **TOK-06**: Lazy schema loading — загружать схемы только при первом вызове.
- [ ] **TOK-07**: Smart wait — авто-определение нужен ли wait.

---

## Feature: Neural Network Understanding

- [x] **DEC-01**: Decision tree в instructions — чёткое дерево: intent → tool.
- [x] **DEC-02**: Error recovery matrix — ordered fallback strategies.
- [x] **DEC-03**: Anti-patterns — "НЕ делай" список.
- [ ] **DEC-04**: Page-state awareness — после snapshot: "Это login форма → login_flow".
- [ ] **DEC-05**: Workflow templates — pre-built: "research", "form fill", "scrape".
- [ ] **DEC-06**: Real-time hints — после каждого tool call: "Следующий шаг: ...".
- [ ] **DEC-07**: Contextual examples — примеры на основе текущей страницы.
- [ ] **DEC-08**: Tool selection matrix — таблица: "Intent → Tool → When".
- [ ] **DEC-09**: Progressive disclosure — сначала простые инструменты.
- [ ] **DEC-10**: Context injection — URL, element count, forms после snapshot.

---

## Feature: Docker & Local Machine Access

- [ ] **FEAT-01**: `shell_exec(command)` — выполнить shell-команду на хосте.
- [ ] **FEAT-02**: `docker_list()` — список контейнеров через Docker API.
- [ ] **FEAT-03**: `docker_exec(container, command)` — выполнить команду в контейнере.
- [ ] **FEAT-04**: `docker_logs(container)` — логи контейнера.
- [ ] **FEAT-05**: `file_read(path)` — прочитать файл с хоста.
- [ ] **FEAT-06**: `file_write(path, data)` — записать файл на хост.
- [ ] **FEAT-07**: `process_list()` — список процессов.
- [ ] **FEAT-08**: Конфиг `--enable-local-access` — по умолчанию выключен.

---

## Feature: Orchestrator Improvements

- [ ] **ORCH-01**: Параллельные шаги в WorkflowEngine.
- [ ] **ORCH-02**: Auto-retry — maxRetries до 3 по умолчанию.
- [ ] **ORCH-03**: Transaction-like workflow — rollback при ошибке.
- [ ] **ORCH-04**: State machine — FSM с явными состояниями.
- [ ] **ORCH-05**: Step timeout — individual timeout per step.

---

## Feature: Sub-MCP & Skills Management

- [ ] **MCP-01**: `mcp_list()` — список доступных MCP серверов.
- [ ] **MCP-02**: `mcp_connect(name, url)` — подключить внешний MCP.
- [ ] **MCP-03**: `mcp_call(server, tool, args)` — вызвать инструмент внешнего MCP.
- [ ] **MCP-04**: `skill_install(name, source)` — установить скилл.
- [ ] **MCP-05**: `skill_list()` — список установленных скиллов.
- [ ] **MCP-06**: Skill marketplace — реестр скиллов с версиями.

---

## Feature: Internal Rules

- [ ] **RULES-01**: YAML конфиг правил: `~/.openweb/rules.yaml`.
- [ ] **RULES-02**: Safety rules: `never_navigate_to`, `max_tabs`.
- [ ] **RULES-03**: Performance rules: `prefer_composites`, `max_retries`.
- [ ] **RULES-04**: Stealth rules: `default_mode`, `avoid_detection`.
- [ ] **RULES-05**: Context rules: `auto_screenshot`, `track_history`.

---

## Bug Fixes (Medium)

- [ ] **BUG-01**: `dialog.js` — global listener leak, удалять при tab switch.
- [ ] **BUG-02**: `snapshot-refs.js` — global refMap, scope per tab.
- [ ] **BUG-03**: `click.js`/`humanize.js` — lastMouseX/Y state per tab.
- [ ] **BUG-04**: `multi_tab_extract` — documentation fix.
- [ ] **BUG-05**: `coverpage.js` — reloads page, использовать existing state.
- [ ] **BUG-06**: `fill.js`/`form-fill.js` — React/Vue value setters.

---

## Improvements (Low)

- [ ] **IMP-01**: Extract shared `getCSSSelector` to lib/.
- [ ] **IMP-02**: `snapshot-refs.js` — longer hash для предотвращения коллизий.
- [ ] **IMP-03**: `refMap` cleanup на `beginSnapshot()`.
- [ ] **IMP-04**: `message-validator.js` — field length limits.
- [ ] **IMP-05**: `cdp.js` `attach()` — concurrency guard.
- [ ] **IMP-06**: `daemon.js` — wrap `ws.send()` в try/catch.
- [ ] **IMP-07**: `recorder.js` — remove unused `mkdirSync`, add error handler.
- [ ] **IMP-08**: `discover_tools` — add enum "composites" to tools.js.
- [ ] **IMP-09**: `close_tab` confirmation на stdio transport.
- [ ] **IMP-10**: `snapshot.js` — beginSnapshot cleanup on error.
- [ ] **IMP-11**: `navigate.js` — waitForLoad timeout handling.
- [ ] **IMP-12**: `select-autocomplete.js` — delay и dropdown detection.

---

## Tests

- [x] **TEST-01**: Добавить тесты для URL validation (SSRF prevention).
- [x] **TEST-02**: Добавить тесты для snapshot cache invalidation.
- [x] **TEST-03**: Добавить тесты для adaptive snapshot depth.
- [x] **TEST-04**: Добавить тесты для memory bounds (metricStore, idempotencyCache).
- [x] **TEST-05**: Добавить тесты для connection limits.
- [ ] **TEST-06**: Добавить тесты для `message-validator.js`.
- [ ] **TEST-07**: Добавить тесты для `snapshot-refs.js`.
- [ ] **TEST-08**: Добавить интеграционные тесты daemon+extension pipeline.
- [ ] **TEST-09**: Добавить `c8` для измерения покрытия.
- [ ] **TEST-10**: Исправить/удалить `test/unit/failing.test.ignore.js`.

---

## Statistics

| Category | Total | Done | Status |
|----------|-------|------|--------|
| Security Critical | 3 | 2 | 🟠 |
| Security High | 10 | 10 | ✅ |
| Security Low | 2 | 2 | ✅ |
| Memory Leaks | 3 | 3 | ✅ |
| Code Quality | 8 | 5 | 🟡 |
| Caching | 9 | 3 | 🟡 |
| Token Savings | 7 | 1 | 🟡 |
| Neural Network Understanding | 10 | 3 | 🟡 |
| Feature: Docker | 8 | 0 | 🔵 |
| Feature: Orchestrator | 5 | 0 | 🔵 |
| Feature: Sub-MCP | 6 | 0 | 🔵 |
| Feature: Rules | 5 | 0 | 🔵 |
| Bug Fixes | 6 | 0 | 🟠 |
| Improvements | 12 | 0 | ⚪ |
| Tests | 10 | 5 | 🟡 |
| **Total** | **104** | **37** | **36%** |

### Previously Completed (from original TODO)
- C1–C9: ✅ Done
- M1, M5–M8, M10–M14, M17–M18: ✅ Done

### This Session (22 commits)
- Security: SEC-02 through SEC-15 (13 fixes)
- Memory: MEM-01, MEM-02, MEM-03
- Code Quality: QC-01, QC-03, QC-04, QC-05
- Caching: CACHE-01, CACHE-02, CACHE-03
- Tokens: TOK-01
- Context: DEC-01, DEC-02, DEC-03
- Tests: 20 new tests, all passing
