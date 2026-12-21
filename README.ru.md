# OpenWeb

**[English](README.md)** · **[Русский](README.ru.md)** · **[简体中文](README.zh.md)**

Браузерная автоматизация с открытым исходным кодом для AI-агентов: Chrome, Edge и Firefox из Claude Code, Codex, Cursor и других MCP-клиентов.

## Быстрый старт

Node.js и npm заранее **не нужны**. Установщик работает на macOS, Windows и Linux (glibc, x64/arm64): использует Node.js 22.13+ с npm, если он уже установлен, иначе загружает отдельный Node.js 24 в папку пользователя. Он скачивает выбранный GitHub-релиз и проверяет SHA-256 перед локальной установкой. Для первой установки нужен интернет. Safari не поддерживается.

Для текущего preview-релиза выполните одну из команд:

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

Чтобы выбрать последний стабильный GitHub-релиз, передайте `--channel stable` на macOS/Linux или `-Channel stable` в Windows. Preview-установщик сам выберет последний prerelease. Параметр `--all` / `-All` настраивает все поддерживаемые AI-клиенты; иначе измените список в `--agents` / `-Agents`.

Сейчас prerelease публикуются на GitHub, но не в npm. Установщик берёт `.tgz` прямо из релиза, поэтому пользователю не нужно выполнять `npm ci` или вручную скачивать и распаковывать архив. `npm ci` нужен только для установки из исходников:

```bash
npm ci
node cli.js setup --agents codex,claude
```

GitHub-only prerelease не видны команде `update --check`, которая проверяет npm. Запустите bootstrap ещё раз, чтобы установить последний GitHub preview. Проверка и установка через npm `latest` / `next` появятся после настройки публикации npm.

Интерактивный `setup` предлагает выбрать обнаруженных AI-клиентов. `--agents codex,claude` задаёт выбор явно; `--all` создаёт настройки для всех поддерживаемых клиентов. Параметр `--channel stable|preview` выбирает **канал будущих обновлений** и использует пакет, из которого вызван setup; другую версию он не ищет и не скачивает. Обычный повторный setup использует активную управляемую установку и сохраняет закреплённую версию. `setup --reinstall` явно устанавливает вызванный пакет заново, например после изменения исходников.

При первом запуске setup сохраняет текущий пакет в постоянной пользовательской папке. Он регистрирует абсолютный путь к Node.js и `launcher.mjs`, собирает расширения и использует работающий совместимый демон либо запускает отсутствующий локальный демон. Конфигурация агента не зависит от исходного checkout или временного кэша npx. По умолчанию setup ждёт расширение до 30 секунд; `--wait 0` отключает ожидание. Для настройки без запуска демона:

```bash
node cli.js setup --agents codex,claude --no-start --wait 0
```

Setup выводит точную команду постоянного CLI вместе с путём к Node.js. Скопируйте её для дальнейшей работы. В примерах `node` — сокращение: если установщик добавил отдельный Node.js, замените `node` путём к исполняемому файлу из вывода setup. Замените `<папка-состояния>` выведенным путём:

```bash
node "<папка-состояния>/launcher.mjs" doctor
```

Запуск setup через npx не добавляет глобальную команду `openweb` в PATH. После публикации также можно выполнить `npx -y openweb@latest doctor` или `npx -y openweb@latest update`: эти команды передают управление активной управляемой установке. Для показа её версии без сети используйте выведенный launcher.

## Подключение браузера

Для Chrome и Edge используйте папку `extensions`, которую вывел setup, или распакуйте ZIP для своего браузера. Сохраните путь к папке при обновлениях, чтобы идентификатор расширения не изменился.

- **Chrome / Edge и совместимые Chromium-браузеры:** откройте `chrome://extensions` или `edge://extensions`, включите режим разработчика, нажмите «Загрузить распакованное расширение» и выберите соответствующую папку `extensions/chrome` или `extensions/edge`.
- **Firefox для компьютера 140 и новее** — [Скачайте подписанный Mozilla файл XPI для OpenWeb 1.8.0-beta.3](https://github.com/QWKiks/openweb/releases/download/v1.8.0-beta.3/openweb-1.8.0-beta.3-firefox.xpi). В Firefox откройте `about:addons`, нажмите на шестерёнку, выберите «Установить дополнение из файла…» и укажите XPI. Подтвердите установку. Расширение сохранится после перезапуска Firefox.

Обновите расширение, MCP-сервер и демон вместе. Внешним серверам нужен `wss://`. Перед восстановлением данных прочитайте [о приватности и переходе с beta.2](docs/firefox.md).

Расширение автоматически подключается к `ws://127.0.0.1:10086/ws`; основной кнопки «Подключиться» нет. Откройте его окно, чтобы проверить готовность. Если использовали `--no-start`, запустите выведенную команду CLI с `daemon start` и дождитесь подключения. Перезапустите AI-клиент. Первый запрос: «Открой https://example.com и прочитай заголовок страницы».

MCP сам запускает отсутствующий локальный демон при первой браузерной операции. Отдельная служба ОС необязательна; `OPENWEB_AUTOSTART=0` отключает автоматический запуск.

В Firefox недоступны ответ на уже открытый диалог (заранее используйте `dialog(cmd: "auto")`), `save_as_pdf`, `emulate` и изменение HTTP-статуса подменённого ответа. Загрузка файлов ограничена 3 МБ. Для выбора из нескольких подключённых браузеров задайте `OPENWEB_BROWSER=chrome`, `edge`, `firefox`, `brave` и т. п.; иначе используется первый подключённый браузер.

## Диагностика и обновления

```bash
node "<папка-состояния>/launcher.mjs" --version
node "<папка-состояния>/launcher.mjs" doctor
node "<папка-состояния>/launcher.mjs" doctor --json --updates
node "<папка-состояния>/launcher.mjs" daemon status
node "<папка-состояния>/launcher.mjs" daemon start
node "<папка-состояния>/launcher.mjs" daemon stop
```

`doctor` проверяет регистрацию MCP, авторизацию у демона, совместимость протокола, подключённые расширения и выполнение `list_tabs` в браузере. Без браузера готовность не подтверждается. `--no-smoke` пропускает браузерный запрос; `--updates` добавляет проверку npm. При неуспешной проверке код завершения ненулевой. `--version` работает без сети.

```bash
node "<папка-состояния>/launcher.mjs" update --check
node "<папка-состояния>/launcher.mjs" update --check --json
node "<папка-состояния>/launcher.mjs" update
node "<папка-состояния>/launcher.mjs" update --channel preview
node "<папка-состояния>/launcher.mjs" update --channel stable
node "<папка-состояния>/launcher.mjs" update --version 1.7.2
node "<папка-состояния>/launcher.mjs" update --rollback
```

Сейчас команда `update` использует npm-теги `latest` для stable и `next` для preview. GitHub-only prerelease не публикуются в эти npm-теги; запустите bootstrap ещё раз, чтобы установить последний GitHub preview. Точный номер закрепляет версию до явного выбора другой версии или канала. Обновление сначала устанавливает и проверяет отдельный пакет, затем переключает активную установку. Rollback возвращает предыдущую управляемую установку. Обновление и откат сохраняют состояние запуска демона. После обновления или отката перезапустите AI-клиент; распакованное расширение перезагрузите из той же постоянной папки `extensions`. Обновления расширений из магазинов после их публикации будут происходить отдельно. Совместимость определяется версией протокола OpenWeb, а не строгим совпадением версий приложения.

`update` не меняет исходный Git-checkout: обновите его самостоятельно, выполните `npm ci`, затем `node cli.js setup --reinstall`, чтобы установить изменённые исходники. Для прямой установки Homebrew используйте `brew update`, `brew upgrade openweb` и, если служба запущена, `brew services restart openweb`. Первый setup из исходников или Homebrew создаёт отдельную управляемую установку; для её обновления используйте выведенный launcher.

В артефакты входят MCPB для совместимых настольных клиентов и метаданные MCP Registry. Создание файлов не публикует проект в каталогах или магазинах. Подробности: [выпуск релиза](docs/releasing.md).

Поддерживаемые клиенты: `claude`, `claude-desktop`, `codex`, `antigravity` / `agy`, `gemini`, `opencode`, `cursor`, `windsurf`, `vscode`, `zed`, `qwen`, `kimi`.

Для разработки можно зарегистрировать MCP напрямую из checkout:

```bash
npm run setup-mcp -- codex agy
npm run setup-mcp -- --check
npm run setup-mcp -- print
npm run setup-mcp -- --remove
```

## Пользовательские файлы

Папка состояния: macOS — `~/Library/Application Support/OpenWeb`, Windows — `%APPDATA%/OpenWeb`, Linux — `$XDG_CONFIG_HOME/openweb` или `~/.config/openweb`. Если найдены прежние токен/настройки в `~/.config/openweb`, используется старая папка. `OPENWEB_HOME` задаёт другой путь. Здесь хранятся токен, доверенные расширения, `releases/`, `extensions/`, `install.json` и `launcher.mjs`. Setup сохраняет путь в настройках AI-клиентов.

`OPENWEB_TOKEN` задаёт собственный токен, `OPENWEB_NO_UPDATE_CHECK=1` отключает фоновые уведомления об обновлении, `OPENWEB_DEBUG=1` включает отладку. Токен не нужен в переписке с агентом.

## Инструменты

| Инструмент | Описание |
|------------|----------|
| `navigate` | Открыть URL (новая вкладка или текущая) |
| `navigate_smart` | Открыть URL + закрыть оверлеи + сделать снимок за один вызов |
| `snapshot` | Снять дерево доступности с рефами элементов (`@e1`, `@e2`...) |
| `screenshot` | Сделать скриншот в формате PNG |
| `click` | Кликнуть элемент (CSS, `@e` реф, семантический). Поддерживает DOM-клик (default) или физический CDP-клик |
| `fill` | Заполнить поле формы по CSS-селектору или `@e` рефу |
| `hover` | Навести курсор на элемент (вызывает mouseover/mouseenter) |
| `select` | Выбрать опцию в выпадающем списке `<select>` |
| `scroll` | Прокрутить страницу или элемент (вниз/вверх/наверх/вниз) |
| `get_text` | Извлечь чистый текст, исходный HTML или структурированные данные страницы |
| `get_markdown` | Извлечь контент страницы в формате Markdown |
| `get_element_bounds` | Получить координаты и размеры элемента |
| `send_keys` | Отправить комбинацию клавиш (Enter, Ctrl+A, Tab и т.д.) |
| `drag_drop` | Перетащить элемент и бросить на другой |
| `wait` | Дождаться появления или исчезновения элемента, навигации или простоя сети |
| `evaluate` | Выполнить JavaScript на странице |
| `list_tabs` | Показать все открытые вкладки |
| `find_tab` | Найти вкладку по шаблону URL |
| `close_tab` | Закрыть вкладку по ID |
| `network` | Захватить/показать/инспектировать HTTP-запросы |
| `state` | Управление cookies, localStorage, sessionStorage |
| `history` | Назад, вперёд или обновить страницу |
| `console` | Захватить и прочитать вывод консоли браузера |
| `dialog` | Обработать JS-диалоги (alert, confirm, prompt) |
| `emulate` | Эмулировать мобильное устройство, геолокацию, user agent |

## REPL демона

У демона есть встроенный REPL для быстрого тестирования:

```
openweb> navigate https://example.com
openweb> snapshot
openweb> click a
openweb> screenshot
openweb> evaluate document.title
openweb> help
openweb> quit
```

## MCP-сервер

MCP-сервер подключается к демону через WebSocket и предоставляет все инструменты через Model Context Protocol.

**Режимы транспорта:**

```bash
# stdio (по умолчанию) — для Claude Desktop, Cursor, Windsurf
node mcp/server.js

# SSE — для HTTP-клиентов
node mcp/server.js --transport sse --port 3001
```

**Свой URL демона:**

```bash
OPENWEB_WS_URL=ws://127.0.0.1:10086/ws node mcp/server.js
```

## Безопасность

Локальный демон требует токен для контроллеров и проверяет доверенное расширение. По умолчанию токен создаётся в папке состояния; `OPENWEB_TOKEN` задаёт другой токен. SSE-транспорт требует Bearer-токен в `Authorization`. Не публикуйте токены и не открывайте локальные порты во внешнюю сеть. Модель угроз и ограничения описаны в [SECURITY.md](SECURITY.md).

## Структура проекта

```
openweb/
├── src/
│   └── daemon.js              # WebSocket-демон + REPL + безопасность
├── mcp/                       # MCP-сервер
│   ├── server.js              # Ядро MCP-сервера
│   ├── tools.js               # Схемы инструментов (41 инструмент)
│   ├── composites.js          # Композитные рабочие процессы (5 инструментов)
│   ├── workflow-engine.js     # Движок выполнения рабочих процессов
│   └── prompts.js             # Шаблоны промптов
├── tools/                     # Реализации инструментов
│   ├── browser/               # Инструменты взаимодействия с браузером
│   ├── security/              # Инструменты безопасности
│   ├── network/               # Сетевые инструменты
│   ├── content/               # Инструменты извлечения контента
│   └── system/                # Системные инструменты
├── lib/                       # Общие библиотеки
│   ├── cdp.js                 # Chrome DevTools Protocol
│   ├── ws-client.js           # WebSocket-клиент
│   ├── tab-manager.js         # Отслеживание вкладок
│   └── snapshot-refs.js       # Система рефов дерева доступности
├── scripts/                   # Утилиты
│   ├── build.js               # Кросс-браузерная сборка
│   └── setup-mcp.js           # Регистрация MCP
├── config/                    # Конфигурация манифестов
├── popup/                     # UI всплывающего окна
├── background.js              # Service worker
├── cli.js                     # CLI
└── package.json
```

## Лицензия

GNU GPLv3

