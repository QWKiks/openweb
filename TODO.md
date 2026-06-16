# TODO — OpenWeb

> Аудит от 2026-06-15. 82 файла, ~16,600 строк. Архитектура: MCP Server → Daemon → Extension.

---

## Security — CRITICAL (немедленно)

- [x] **SEC-01**: Ротировать `OPENAI_API_KEY` — ключ в открытом виде в `.env:1`. Проверить git history на утечки. Создан скрипт `scripts/rotate-api-key.sh`.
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
| Security Deep Analysis | 38 | 38 | ✅ |
| Security Improvements | 21 | 21 | ✅ |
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
| DAST | 6 | 6 | ✅ |
| SCA | 5 | 5 | ✅ |
| Auth Deep Testing | 6 | 6 | ✅ |
| Business Logic | 5 | 5 | ✅ |
| Server Config | 5 | 5 | ✅ |
| ML-based Risk | 5 | 5 | ✅ |
| Real-time Monitoring | 5 | 5 | ✅ |
| API Security Deep | 7 | 7 | ✅ |
| Advanced Injection | 6 | 6 | ✅ |
| Advanced XSS | 6 | 6 | ✅ |
| Advanced Crypto | 5 | 5 | ✅ |
| Infrastructure Deep | 5 | 5 | ✅ |
| Penetration Testing | 5 | 5 | ✅ |
| Threat Intelligence | 5 | 5 | ✅ |
| Compliance Reporting | 5 | 5 | ✅ |
| Continuous Monitoring | 5 | 5 | ✅ |
| Storage Security | 3 | 3 | ✅ |
| Cookie Attribute Deep | 3 | 3 | ✅ |
| CSP Deep Analysis | 3 | 3 | ✅ |
| Fingerprinting Detection | 4 | 4 | ✅ |
| Privacy Leak Detection | 3 | 3 | ✅ |
| Exposed Secrets Detection | 3 | 3 | ✅ |
| Service Worker Security | 2 | 2 | ✅ |
| Link Security | 2 | 2 | ✅ |
| Browser Permissions | 2 | 2 | ✅ |
| Timing Attack Analysis | 2 | 2 | ✅ |
| Admin/Debug Detection | 2 | 2 | ✅ |
| Source Code Exposure | 2 | 2 | ✅ |
| Default Credentials | 2 | 2 | ✅ |
| Backend Vulnerabilities | 6 | 6 | ✅ |
| Frontend Vulnerabilities Deep | 6 | 6 | ✅ |
| API Security Deep | 4 | 4 | ✅ |
| Cryptographic Deep | 4 | 4 | ✅ |
| Infrastructure Advanced | 4 | 4 | ✅ |
| **Total** | **321** | **237** | **74%** |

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

---

## Security Deep Analysis — Level 2: Active Testing

- [x] **SECDEEP-01**: XSS injection testing — ввести payload в input поля, проверить выполнение.
- [x] **SECDEEP-02**: SQL injection testing — тестировать параметры URL и форм.
- [x] **SECDEEP-03**: Command injection testing — проверить формы ввода на command injection.
- [x] **SECDEEP-04**: Path traversal testing — попробовать ../../../ в URL параметрах.
- [x] **SECDEEP-05**: Open redirect testing — проверить redirect параметры.
- [x] **SECDEEP-06**: SSRF testing — тестировать URL параметры для SSRF.

## Security Deep Analysis — Level 3: Network Analysis

- [x] **SECDEEP-07**: HTTP traffic capture — перехватить все запросы через network tool.
- [x] **SECDEEP-08**: API discovery — найти все API endpoints на странице.
- [x] **SECDEEP-09**: WebSocket analysis — проверить WS соединения на безопасность.
- [x] **SECDEEP-10**: Cookie analysis — проанализировать все cookies.
- [x] **SECDEEP-11**: Cache poisoning testing — тестировать кэширование.
- [x] **SECDEEP-12**: CORS testing — проверить CORS политики.

## Security Deep Analysis — Level 4: Authentication

- [x] **SECDEEP-13**: Session management analysis — анализ сессий.
- [x] **SECDEEP-14**: JWT token analysis — проверка JWT токенов.
- [x] **SECDEEP-15**: Password policy testing — тестирование политик паролей.
- [x] **SECDEEP-16**: MFA testing — проверка многофакторной аутентификации.
- [x] **SECDEEP-17**: Privilege escalation testing — тестирование повышения привилегий.
- [x] **SECDEEP-18**: IDOR testing — проверка на IDOR уязвимости.

## Security Deep Analysis — Level 5: Business Logic

- [x] **SECDEEP-19**: Race condition testing — параллельные запросы.
- [x] **SECDEEP-20**: Price manipulation testing — изменение цен в формах.
- [x] **SECDEEP-21**: Workflow bypass testing — обход бизнес-процессов.
- [x] **SECDEEP-22**: Data validation testing — проверка валидации данных.
- [x] **SECDEEP-23**: Rate limiting testing — тестирование ограничений.

## Security Deep Analysis — Level 6: Cryptography

- [x] **SECDEEP-24**: SSL/TLS analysis — версия протокола, шифры.
- [x] **SECDEEP-25**: Certificate validation — проверка сертификатов.
- [x] **SECDEEP-26**: Key strength analysis — сила ключей шифрования.
- [x] **SECDEEP-27**: Random generation analysis — качество генератора случайных чисел.
- [x] **SECDEEP-28**: Hash algorithm analysis — использование хеш-функций.

## Security Deep Analysis — Level 7: Infrastructure

- [x] **SECDEEP-29**: DNS security check — DNSSEC, DNS over HTTPS.
- [x] **SECDEEP-30**: CDN analysis — проверка CDN конфигурации.
- [x] **SECDEEP-31**: Cloud security check — AWS/GCP/Azure конфигурация.
- [x] **SECDEEP-32**: Container security — Docker/Kubernetes.
- [x] **SECDEEP-33**: CI/CD security — Pipeline безопасности.

## Security Deep Analysis — Level 8: Compliance

- [x] **SECDEEP-34**: OWASP Top 10 check — проверка всех пунктов.
- [x] **SECDEEP-35**: PCI-DSS check — для платежных систем.
- [x] **SECDEEP-36**: GDPR check — защита персональных данных.
- [x] **SECDEEP-37**: HIPAA check — медицинские данные.
- [x] **SECDEEP-38**: SOC 2 check — контроль доступа.

---

## Security Improvements — Framework-Specific

- [x] **SECFW-01**: React security checks — dangerouslySetInnerHTML, development mode.
- [x] **SECFW-02**: Vue.js security checks — v-html directive, development mode.
- [x] **SECFW-03**: Angular security checks — bypassSecurityTrust, innerHTML binding.
- [x] **SECFW-04**: Next.js security checks — SSR exposure, API routes.
- [x] **SECFW-05**: WordPress security checks — XML-RPC, user enumeration.
- [x] **SECFW-06**: Shopify security checks — store security, API access.

## Security Improvements — Report Format

- [x] **SECRPT-01**: Neural report format — оптимизированный формат для AI.
- [x] **SECRPT-02**: Fix guide generation — пошаговые инструкции по исправлению.
- [x] **SECRPT-03**: Attack path visualization — визуализация цепочек атак.
- [x] **SECRPT-04**: Severity mapping — контекст-осознанное определение серьезности.
- [x] **SECRPT-05**: Historical comparison — сравнение с предыдущими сканами.

## Security Improvements — Integration

- [x] **SECINT-01**: Network tool integration — перехват HTTP заголовков.
- [x] **SECINT-02**: Snapshot integration — понимание структуры страницы.
- [x] **SECINT-03**: Console integration — проверка ошибок.
- [x] **SECINT-04**: Evaluate integration — выполнение тестов.
- [x] **SECINT-05**: Real-time monitoring — отслеживание изменений.
- [x] **SECINT-06**: GraphQL interception — перехват graphql

## Security Improvements — False Positive Reduction

- [x] **SECFP-01**: Context-aware analysis — определение контекста использования.
- [x] **SECFP-02**: Sanitization detection — определение санитизации.
- [x] **SECFP-03**: Development mode detection — определение dev/repro.
- [x] **SECFP-04**: Framework-specific rules — специфичные правила для фреймворков.

---

## Security Deep Analysis — Level 9: DAST (Dynamic Application Security Testing)

- [x] **DAST-01**: XSS payload injection — инъекция XSS payloads в формы и URL параметры.
- [x] **DAST-02**: SQL injection fuzzing — тестирование SQL injection через параметры.
- [x] **DAST-03**: Header fuzzing — fuzzing HTTP заголовков для обнаружения уязвимостей.
- [x] **DAST-04**: Cookie manipulation — тестирование манипуляции с куки.
- [x] **DAST-05**: Form parameter tampering — тестирование.hidden полей и цен.
- [x] **DAST-06**: Input validation bypass — обход валидации входных данных.

## Security Deep Analysis — Level 10: SCA (Software Composition Analysis)

- [x] **SCA-01**: Dependency vulnerability scan — проверка npm/pip packages на CVE.
- [x] **SCA-02**: SRI hash verification — проверка SRI для всех внешних скриптов.
- [x] **SCA-03**: CDN version audit — анализ версий CDN на устаревшие.
- [x] **SCA-04**: License compliance — проверка лицензий зависимостей.
- [x] **SCA-05**: Outdated dependencies — обнаружение устаревших пакетов.

## Security Deep Analysis — Level 11: Authentication Deep Testing

- [x] **AUTH-01**: Brute-force protection — тестирование защиты от перебора.
- [x] **AUTH-02**: Rate limiting on login — проверка rate limiting на вход.
- [x] **AUTH-03**: Session management — анализ управления сессиями.
- [x] **AUTH-04**: Password policy — проверка политик паролей.
- [x] **AUTH-05**: Token expiration — проверка истечения токенов.
- [x] **AUTH-06**: Multi-factor authentication — проверка MFA.

## Security Deep Analysis — Level 12: Business Logic Testing

- [x] **BIZ-01**: Race condition testing — тестирование гонок в формах.
- [x] **BIZ-02**: Price manipulation — манипуляция ценами через hidden fields.
- [x] **BIZ-03**: Workflow bypass — обход шагов в wizards.
- [x] **BIZ-04**: Quantity manipulation — манипуляция количеством товаров.
- [x] **BIZ-05**: Discount abuse — тестирование злоупотребления скидками.

## Security Deep Analysis — Level 13: Server Configuration Analysis

- [x] **SRV-01**: Security headers audit — проверка security headers через HTTP.
- [x] **SRV-02**: TLS configuration — анализ конфигурации TLS.
- [x] **SRV-03**: Server version disclosure — проверка утечки версии сервера.
- [x] **SRV-04**: Directory listing — проверка листинга директорий.
- [x] **SRV-05**: Error page analysis — анализ страниц ошибок.

## Security Deep Analysis — Level 14: ML-based Risk Scoring

- [x] **ML-01**: Context-aware severity — контекстно-зависимая оценка серьезности.
- [x] **ML-02**: Exploitability prediction — предсказание эксплуатируемости.
- [x] **ML-03**: Impact assessment — оценка реального воздействия.
- [x] **ML-04**: Priority ranking — приоритизация по реальному impact.
- [x] **ML-05**: False positive ML — ML для снижения false positives.

## Security Deep Analysis — Level 15: Real-time Monitoring

- [x] **MON-01**: DOM mutation tracking — отслеживание изменений DOM.
- [x] **MON-02**: Network request interception — перехват network requests.
- [x] **MON-03**: Anomaly detection — детекция аномалий.
- [x] **MON-04**: Behavioral analysis — анализ поведения пользователя.
- [x] **MON-05**: Threat intelligence — интеграция с threat intelligence.

---

## Security Deep Analysis — Level 16: API Security Deep Testing

- [x] **API-01**: GraphQL introspection — проверка включения интроспекции.
- [x] **API-02**: GraphQL batch queries — тестирование batch атак.
- [x] **API-03**: REST method fuzzing — тестирование HTTP методов (PUT, PATCH, DELETE).
- [x] **API-04**: JWT algorithm confusion — атака на алгоритм JWT.
- [x] **API-05**: JWT none algorithm — обход алгоритма JWT.
- [x] **API-06**: OAuth redirect_uri — обход валидации redirect URI.
- [x] **API-07**: API rate limiting — тестирование ограничений API.

## Security Deep Analysis — Level 17: Advanced Injection

- [x] **INJ-01**: NoSQL injection — инъекция MongoDB операторов ($gt, $ne, $regex).
- [x] **INJ-02**: Template injection (SSTI) — инъекция шаблонов (Jinja2, Twig, ERB).
- [x] **INJ-03**: XPath injection — инъекция XPath запросов.
- [x] **INJ-04**: LDAP injection — инъекция LDAP запросов.
- [x] **INJ-05**: CRLF injection — инъекция заголовков (\\r\\n).
- [x] **INJ-06**: Header injection — инъекция в HTTP заголовки.

## Security Deep Analysis — Level 18: Advanced XSS

- [x] **XSS-01**: DOM clobbering — перезапись DOM свойств.
- [x] **XSS-02**: Mutation XSS (mXSS) — XSS через мутации DOM.
- [x] **XSS-03**: CSS injection — инъекция через CSS (url(), expression()).
- [x] **XSS-04**: SVG XSS — XSS через SVG файлы.
- [x] **XSS-05**: Blind XSS — слепой XSS через поле ввода.
- [x] **XSS-06**: Stored XSS indicators — индикаторы хранимого XSS.

## Security Deep Analysis — Level 19: Advanced Cryptographic

- [x] **CRYPTO-01**: Padding oracle indicators — индикаторы padding oracle.
- [x] **CRYPTO-02**: Hash length extension — атака удлинением хеша.
- [x] **CRYPTO-03**: Weak PRNG detection — обнаружение слабых ГСЧ.
- [x] **CRYPTO-04**: Timing attack vectors — векторы атак по времени.
- [x] **CRYPTO-05**: Key management issues — проблемы управления ключами.

## Security Deep Analysis — Level 20: Infrastructure Deep

- [x] **INFRA-01**: DNS rebinding — атака DNS rebinding.
- [x] **INFRA-02**: HTTP request smuggling — контрабанда HTTP запросов.
- [x] **INFRA-03**: Web cache poisoning deep — глубокое отравление кэша.
- [x] **INFRA-04**: Server-Side Request Forgery — SSRF через сервер.
- [x] **INFRA-05**: Subdomain takeover — захват поддоменов.

---

## Security Deep Analysis — Level 21: Penetration Testing Mode

- [x] **PEN-01**: Vulnerability verification — верификация найденных уязвимостей.
- [x] **PEN-02**: Exploitability assessment — оценка возможности эксплуатации.
- [x] **PEN-03**: Impact analysis — анализ реального воздействия.
- [x] **PEN-04**: Attack simulation — симуляция атаки на найденные векторы.
- [x] **PEN-05**: Risk quantification — количественная оценка рисков.

## Security Deep Analysis — Level 22: Threat Intelligence

- [x] **TI-01**: Domain reputation — проверка репутации домена.
- [x] **TI-02**: IP blacklist check — проверка IP в blacklist.
- [x] **TI-03**: CVE correlation — корреляция с известными CVE.
- [x] **TI-04**: Malware indicators — индикаторы malware.
- [x] **TI-05**: Phishing detection — обнаружение фишинга.

## Security Deep Analysis — Level 23: Compliance Reporting

- [x] **COMP-01**: OWASP Top 10 — чеклист OWASP Top 10 2021.
- [x] **COMP-02**: PCI-DSS — проверка соответствия PCI-DSS.
- [x] **COMP-03**: GDPR — проверка соответствия GDPR.
- [x] **COMP-04**: HIPAA — проверка соответствия HIPAA.
- [x] **COMP-05**: SOC 2 — проверка соответствия SOC 2.

## Security Deep Analysis — Level 24: Continuous Monitoring

- [x] **CM-01**: Webhook alerts — алерты через webhook.
- [x] **CM-02**: Scheduled scanning — сканирование по расписанию.
- [x] **CM-03**: Regression detection — обнаружение регрессий.
- [x] **CM-04**: Change tracking — отслеживание изменений.
- [x] **CM-05**: Trend analysis — анализ трендов.

## Security Deep Analysis — Level 25: Storage Security

- [x] **STOR-01**: LocalStorage sensitive data — чувствительные данные в localStorage.
- [x] **STOR-02**: SessionStorage analysis — анализ sessionStorage.
- [x] **STOR-03**: IndexedDB check — проверка IndexedDB.

## Security Deep Analysis — Level 26: Cookie Attribute Deep

- [x] **COOKIE-01**: Session ID strength — сила session ID.
- [x] **COOKIE-02**: Predictable tokens — предсказуемые токены.
- [x] **COOKIE-03**: Sensitive cookie detection — обнаружение чувствительных куки.

## Security Deep Analysis — Level 27: CSP Deep Analysis

- [x] **CSP-01**: Directive weaknesses — слабости директив CSP.
- [x] **CSP-02**: Missing directives — отсутствующие директивы.
- [x] **CSP-03**: Wildcard detection — обнаружение wildcard.

## Security Deep Analysis — Level 28: Fingerprinting Detection

- [x] **FP-01**: Canvas fingerprinting — canvas fingerprinting.
- [x] **FP-02**: WebGL fingerprinting — WebGL fingerprinting.
- [x] **FP-03**: Audio fingerprinting — аудио fingerprinting.
- [x] **FP-04**: Font detection — обнаружение шрифтов.

## Security Deep Analysis — Level 29: Privacy Leak Detection

- [x] **PRIV-01**: Email detection — обнаружение email.
- [x] **PRIV-02**: Phone detection — обнаружение телефонов.
- [x] **PRIV-03**: PII detection — обнаружение PII.

## Security Deep Analysis — Level 30: Exposed Secrets Detection

- [x] **SECRET-01**: API keys — обнаружение API ключей.
- [x] **SECRET-02**: Tokens — обнаружение токенов.
- [x] **SECRET-03**: Passwords — обнаружение паролей.

## Security Deep Analysis — Level 31: Service Worker Security

- [x] **SW-01**: Registration check — проверка регистрации.
- [x] **SW-02**: Scope analysis — анализ области видимости.

## Security Deep Analysis — Level 32: Link Security

- [x] **LINK-01**: External links — внешние ссылки.
- [x] **LINK-02**: Tabnabbing — атака tabnabbing.

## Security Deep Analysis — Level 33: Browser Permissions

- [x] **PERM-01**: Permission requests — запросы разрешений.
- [x] **PERM-02**: Risky permissions — опасные разрешения.

## Security Deep Analysis — Level 34: Timing Attack Analysis

- [x] **TIMING-01**: High-res timing — высокоточный timing.
- [x] **TIMING-02**: Side channels — побочные каналы.

## Security Deep Analysis — Level 35: Admin/Debug Detection

- [x] **ADMIN-01**: Admin panels — панели админа.
- [x] **ADMIN-02**: Debug mode — режим отладки.

## Security Deep Analysis — Level 36: Source Code Exposure

- [x] **SOURCE-01**: Sensitive files — чувствительные файлы.
- [x] **SOURCE-02**: Config files — файлы конфигурации.

## Security Deep Analysis — Level 37: Default Credentials

- [x] **CRED-01**: Default passwords — дефолтные пароли.
- [x] **CRED-02**: Pre-filled credentials — предзаполненные учетные данные.

## Security Deep Analysis — Level 38: Backend Vulnerabilities

- [x] **BACK-01**: XXE (XML External Entity) — индикаторы XXE.
- [x] **BACK-02**: Deserialization — индикаторы десериализации.
- [x] **BACK-03**: IDOR — индикаторы IDOR.
- [x] **BACK-04**: File upload — анализ загрузки файлов.
- [x] **BACK-05**: Host header injection — инъекция Host header.
- [x] **BACK-06**: Response splitting — разделение ответов.

## Security Deep Analysis — Level 39: Frontend Vulnerabilities Deep

- [x] **FRONT-01**: Prototype pollution — загрязнение прототипов.
- [x] **FRONT-02**: Open redirect — открытый редирект.
- [x] **FRONT-03**: Clickjacking — кликджекинг.
- [x] **FRONT-04**: Autofill exploitation — эксплуатация автозаполнения.
- [x] **FRONT-05**: Third-party scripts — уязвимости сторонних скриптов.
- [x] **FRONT-06**: WebRTC IP leak — утечка IP через WebRTC.

## Security Deep Analysis — Level 40: API Security Deep

- [x] **APIDEEP-01**: BOLA/IDOR — BOLA/IDOR уязвимости.
- [x] **APIDEEP-02**: Mass assignment — массовое присвоение.
- [x] **APIDEEP-03**: Excessive data exposure — чрезмерное раскрытие данных.
- [x] **APIDEEP-04**: Broken function level auth — нарушение авторизации.

## Security Deep Analysis — Level 41: Cryptographic Deep

- [x] **CRYPTODEEP-01**: Padding oracle — padding oracle индикаторы.
- [x] **CRYPTODEEP-02**: Side-channel attacks — атаки побочного канала.
- [x] **CRYPTODEEP-03**: Weak hash detection — обнаружение слабых хешей.
- [x] **CRYPTODEEP-04**: Key strength analysis — анализ силы ключей.

## Security Deep Analysis — Level 42: Infrastructure Advanced

- [x] **INFRAADV-01**: TLS analysis — анализ TLS.
- [x] **INFRAADV-02**: Certificate analysis — анализ сертификатов.
- [x] **INFRAADV-03**: DNS analysis — анализ DNS.
- [x] **INFRAADV-04**: CDN detection — обнаружение CDN.
