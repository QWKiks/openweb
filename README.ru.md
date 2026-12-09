# OpenWeb

**[English](README.md)** · **[Русский](README.ru.md)** · **[简体中文](README.zh.md)**

Браузерная автоматизация с открытым исходным кодом для AI-агентов. Управляйте Chrome из Claude Code, Cursor, Windsurf, OpenCode или любого MCP-совместимого инструмента.

## Архитектура

```
AI-агент (Claude/Cursor/Windsurf)
    ↓ MCP (stdio)
MCP-сервер (mcp-server.js)
    ↓ WebSocket
Демон (daemon.js)
    ↓ WebSocket
Расширение Chrome
    ↓ CDP
Браузер
```

## Быстрый старт

### Установка

Для пользователей macOS настоятельно рекомендуется нативная установка через **Homebrew**, так как она автоматически проверяет целостность пакетов:

**macOS (Homebrew - Рекомендуется):**
```bash
# Подключите наш репозиторий и установите OpenWeb:
brew tap qwkiks/openweb https://github.com/QWKiks/openweb.git
brew install openweb

# Запуск фонового сервиса демона:
brew services start openweb
```

Для других операционных систем мы настоятельно рекомендуем использовать безопасную **двухэтапную установку** для предварительной проверки целостности скриптов перед их выполнением:

**Windows (PowerShell - Рекомендуется):**
```powershell
# 1. Скачайте скрипт установщика:
Invoke-WebRequest -Uri "https://raw.githubusercontent.com/QWKiks/openweb/main/install.ps1" -OutFile "install.ps1"

# 2. Проверьте целостность и содержимое скрипта:
Get-Content install.ps1

# 3. Запустите скрипт:
.\install.ps1
```

**macOS / Linux (Bash - Рекомендуется):**
```bash
# 1. Скачайте скрипт установщика:
curl -fsSL -o install.sh https://raw.githubusercontent.com/QWKiks/openweb/main/install.sh

# 2. Проверьте целостность и содержимое скрипта:
cat install.sh

# 3. Запустите скрипт:
bash install.sh
```

*(Альтернативно вы можете запустить автоматическую установку одной строкой напрямую в shell на свой страх и риск: `irm https://raw.githubusercontent.com/QWKiks/openweb/main/install.ps1 | iex` или `curl -fsSL https://raw.githubusercontent.com/QWKiks/openweb/main/install.sh | bash`)*

Скрипт:
1. Клонирует репозиторий и установит зависимости
2. Зарегистрирует MCP-сервер во всех найденных AI-инструментах
3. Выведет инструкции по загрузке расширения Chrome

### Ручная установка

```bash
git clone https://github.com/QWKiks/openweb.git
cd openweb
npm install
```

### Шаг 1: Загрузите расширение

Для Firefox 128+: `npm run build:firefox`, затем `about:debugging` → «Этот Firefox» → «Загрузить временное дополнение» → `dist/firefox/manifest.json`. В Firefox нет ответа на уже открытый диалог, сохранения в PDF и эмуляции устройств.

Для Chrome, Edge, Brave, Opera, Vivaldi, Яндекс Браузера и Arc:

1. Откройте `chrome://extensions`
2. Включите **Режим разработчика** (справа вверху)
3. Нажмите **Загрузить распакованное расширение** → выберите папку `openweb`
4. Иконка расширения появится на панели инструментов

### Шаг 2: Подключите расширение

1. Нажмите на иконку OpenWeb на панели инструментов
2. Нажмите **Подключиться** — статус станет зелёным с анимированной рамкой

### Шаг 3: Зарегистрируйте MCP в вашем AI-инструменте

```bash
npm run setup-mcp                  # все агенты, найденные на машине
npm run setup-mcp -- codex agy     # только указанные
npm run setup-mcp -- --check       # что прописано сейчас, без изменений
npm run setup-mcp -- print         # настройки для любого другого агента
npm run setup-mcp -- --remove
```

Поддерживаются: `claude`, `claude-desktop`, `codex`, `antigravity` (приложение, IDE и CLI `agy`),
`gemini`, `opencode`, `cursor`, `windsurf`, `vscode`, `zed`, `qwen`, `kimi`. После регистрации перезапустите агент.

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
node mcp-server.js

# SSE — для HTTP-клиентов
node mcp-server.js --transport sse --port 3001
```

**Свой URL демона:**

```bash
OPENWEB_WS_URL=ws://192.168.1.100:10086/ws node mcp-server.js
```

## Безопасность

- **Антивирусный анализ (VirusTotal):** Исходный код и сборки расширения проверены на отсутствие вредоносного ПО. [Отчет об анализе (0/70 чистый)](https://www.virustotal.com/gui/file/0df903347798d335ab622f8cb27c13c38a086e1d2f5936c8d099840f76b82802?nocache=1)
- **Политика безопасности:** Подробнее о модели угроз, привязке к localhost и проверке Origin читайте в нашем [SECURITY.md](SECURITY.md).
- **Аутентификация:** токен обязателен и создаётся при первом запуске в `~/.config/openweb/token`; свой можно задать через `OPENWEB_TOKEN`
- При включённом токене демон отклоняет незащищённые `ws://` подключения — используйте `wss://`
- SSE-транспорт также требует Bearer-токен в заголовке `Authorization`
- Сравнение токенов использует `crypto.timingSafeEqual` для защиты от timing-атак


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

