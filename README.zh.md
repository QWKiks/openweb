# OpenWeb

**[English](README.md)** · **[Русский](README.ru.md)** · **[简体中文](README.zh.md)**

面向 AI 代理的开源浏览器自动化工具，通过 MCP 从 Claude Code、Codex、Cursor 等客户端控制 Chrome、Edge 和 Firefox。

## 快速开始

无需预先安装 Node.js 或 npm。安装程序支持 macOS、Windows 和 Linux（glibc，x64/arm64）：如果已有 Node.js 22.13+ 和 npm，则复用；否则会在用户目录安装独立的 Node.js 24。它会下载所选 GitHub 发行版，并在离线安装前验证 SHA-256。首次安装需要网络。Safari 不受支持。

安装当前 preview 版本：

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

在 macOS/Linux 使用 `--channel stable`，或在 Windows 使用 `-Channel stable`，即可选择最新稳定 GitHub 发行版。Preview 安装程序会选择最新 prerelease。使用 `--all` / `-All` 可配置所有支持的 AI 客户端，也可以调整 `--agents` / `-Agents` 的客户端列表。

目前 prerelease 发布在 GitHub，尚未发布到 npm。用户无需运行 `npm ci`，也无需手动下载或解压 `.tgz`；`npm ci` 仅用于从源码仓库安装：

```bash
npm ci
node cli.js setup --agents codex,claude
```

GitHub-only prerelease 不会出现在基于 npm 的 `update --check` 中。再次运行 bootstrap 安装程序即可获取最新 GitHub preview。npm `latest` / `next` 更新将在 npm 发布配置完成后提供。

交互式 `setup` 会列出已检测到的 AI 客户端，供您选择。使用 `--agents codex,claude` 可明确指定；`--all` 为所有受支持客户端写入配置。`--channel stable|preview` 选择**今后的更新通道**，并使用调用 setup 的包，不会解析或下载另一个发行版本。普通的重复 setup 会复用活动托管安装并保留精确版本固定。使用 `setup --reinstall` 可明确重新安装当前调用的包，例如源码变更后。

首次运行时，setup 将当前包安装到持久的用户目录。它配置绝对 Node.js 路径和 `launcher.mjs`，构建扩展目录，复用健康且兼容的守护进程，或启动缺失的本地守护进程。客户端配置不会依赖源码目录或 npx 临时缓存。默认等待扩展连接最多 30 秒，`--wait 0` 不等待。如需只安装和配置：

```bash
node cli.js setup --agents codex,claude --no-start --wait 0
```

Setup 会输出持久 CLI 的完整命令以及 Node.js 可执行文件路径。请复制该命令用于后续操作。以下示例用 `node` 作为简写；如果安装程序添加了独立运行时，请将 `node` 替换为 setup 输出中的可执行文件路径，并将 `<state-directory>` 替换为输出目录：

```bash
node "<state-directory>/launcher.mjs" doctor
```

通过 npx 运行 setup 不会把全局 `openweb` 命令加入 PATH。发布后也可运行 `npx -y openweb@latest doctor` 或 `npx -y openweb@latest update`，命令会转交给活动的托管安装。请使用输出的 launcher 查看该安装的离线版本。

## 连接浏览器

对于 Chrome 和 Edge，请使用 setup 输出的 `extensions` 目录，或解压对应浏览器的 ZIP 文件。更新时保持目录路径不变，以保留扩展 ID。

- **Chrome / Edge 及兼容的 Chromium 浏览器：** 打开 `chrome://extensions` 或 `edge://extensions`，启用开发者模式，选择“加载已解压的扩展程序”，并选择对应的 `extensions/chrome` 或 `extensions/edge`。
- **Firefox 桌面版 140 及以上版本** — [下载经 Mozilla 签名的 OpenWeb 1.8.0-beta.3 XPI 文件](https://github.com/QWKiks/openweb/releases/download/v1.8.0-beta.3/openweb-1.8.0-beta.3-firefox.xpi)。在 Firefox 中打开 `about:addons`，点击齿轮图标，选择“从文件安装附加组件…”，选中 XPI 文件并确认安装。重启 Firefox 后扩展仍会保留。

请同时更新扩展、MCP 服务和守护进程。远程连接必须使用 `wss://`。恢复数据前请阅读[隐私与升级说明](docs/firefox.md)。

扩展会自动连接到 `ws://127.0.0.1:10086/ws`，主界面没有“连接”按钮。打开扩展弹窗检查就绪状态。如果使用了 `--no-start`，请在输出的 CLI 命令后加上 `daemon start`，等待连接后重启 AI 客户端。第一个请求可以是：“打开 https://example.com 并读取页面标题。”

MCP 在首次浏览器操作时自动启动缺失的本地守护进程，因此无需单独安装系统服务。设置 `OPENWEB_AUTOSTART=0` 可禁用自动启动。

Firefox 不支持应答已打开的对话框（请提前使用 `dialog(cmd: "auto")`）、`save_as_pdf`、`emulate` 或修改模拟响应的 HTTP 状态码；文件上传限制为 3 MB。多个浏览器连接时，使用 `OPENWEB_BROWSER=chrome`、`edge`、`firefox`、`brave` 等选择目标；默认使用最先连接的浏览器。

## 诊断和更新

```bash
node "<state-directory>/launcher.mjs" --version
node "<state-directory>/launcher.mjs" doctor
node "<state-directory>/launcher.mjs" doctor --json --updates
node "<state-directory>/launcher.mjs" daemon status
node "<state-directory>/launcher.mjs" daemon start
node "<state-directory>/launcher.mjs" daemon stop
```

`doctor` 检查 MCP 注册、守护进程身份验证、协议兼容性、扩展连接，以及实际的 `list_tabs` 浏览器请求。未连接浏览器时不会报告就绪。`--no-smoke` 跳过浏览器请求；`--updates` 添加在线 npm 检查。检查失败时退出码非零。`--version` 不访问网络。

```bash
node "<state-directory>/launcher.mjs" update --check
node "<state-directory>/launcher.mjs" update --check --json
node "<state-directory>/launcher.mjs" update
node "<state-directory>/launcher.mjs" update --channel preview
node "<state-directory>/launcher.mjs" update --channel stable
node "<state-directory>/launcher.mjs" update --version 1.7.2
node "<state-directory>/launcher.mjs" update --rollback
```

当前更新命令使用 npm `latest`（stable）和 `next`（preview）。GitHub-only prerelease 不会发布到这些 npm 标签；再次运行 bootstrap 安装程序以获取最新 GitHub preview。指定精确版本后会固定该版本，直到明确选择另一个版本或通道。更新先安装并验证独立包，再切换活动安装；rollback 恢复之前的托管安装。更新和回滚会保留守护进程原先是否运行的状态。更新/回滚后请重启 AI 客户端，并从同一个稳定 `extensions` 目录重新载入解压的扩展。未来发布到商店的扩展将单独更新。兼容性由 OpenWeb 协议版本决定，而非应用版本必须完全相同。

`update` 不会修改 Git 源码目录。请自行更新源码，运行 `npm ci`，再执行 `node cli.js setup --reinstall` 以安装变更后的源码。直接通过 Homebrew 安装的副本使用 `brew update`、`brew upgrade openweb`，以及在使用服务时的 `brew services restart openweb`。首次从源码或 Homebrew 运行 setup 会创建单独的托管安装；请使用其输出的 launcher 更新该副本。

发行文件还包括供兼容桌面客户端使用的 MCPB 包及 MCP Registry 元数据。生成文件本身不会发布到目录或浏览器商店。参见[发布说明](docs/releasing.md)。

支持的客户端：`claude`、`claude-desktop`、`codex`、`antigravity` / `agy`、`gemini`、`opencode`、`cursor`、`windsurf`、`vscode`、`zed`、`qwen`、`kimi`。

开发时可以直接注册源码中的 MCP：

```bash
npm run setup-mcp -- codex agy
npm run setup-mcp -- --check
npm run setup-mcp -- print
npm run setup-mcp -- --remove
```

## 用户文件

默认状态目录：macOS 为 `~/Library/Application Support/OpenWeb`，Windows 为 `%APPDATA%/OpenWeb`，Linux 为 `$XDG_CONFIG_HOME/openweb` 或 `~/.config/openweb`。如果旧的 `~/.config/openweb` 中已有令牌或配置，将继续使用旧目录。`OPENWEB_HOME` 可覆盖路径。该目录保存令牌、受信任扩展、`releases/`、`extensions/`、`install.json` 和 `launcher.mjs`。Setup 将此路径写入 AI 客户端配置。

`OPENWEB_TOKEN` 指定令牌，`OPENWEB_NO_UPDATE_CHECK=1` 禁用后台更新通知，`OPENWEB_DEBUG=1` 启用调试。无需把令牌发送给 AI 聊天。

## 工具列表

| 工具 | 说明 |
|------|------|
| `navigate` | 打开 URL（新标签页或当前标签页） |
| `navigate_smart` | 打开 URL + 关闭弹窗 + 截取快照（一步完成） |
| `snapshot` | 捕获无障碍树，返回元素引用（`@e1`、`@e2`...） |
| `screenshot` | 截取 PNG 截图 |
| `click` | 点击元素（CSS 选择器、`@e` 引用、语义化选择器）。支持合成（默认）或物理 CDP 点击 |
| `fill` | 通过 CSS 选择器或 `@e` 引用填写表单字段 |
| `hover` | 悬停在元素上（触发 mouseover/mouseenter） |
| `select` | 在 `<select>` 下拉框中选择选项 |
| `scroll` | 滚动页面或元素（下/上/顶部/底部） |
| `get_text` | 提取纯文本、原始 HTML 或结构化页面源码与元数据 |
| `get_markdown` | 提取页面内容为 Markdown 格式 |
| `get_element_bounds` | 获取元素的坐标和尺寸 |
| `send_keys` | 发送组合键（Enter、Ctrl+A, Tab 等） |
| `drag_drop` | 拖拽元素到另一个元素上 |
| `wait` | 等待元素出现或消失、导航完成或网络空闲 |
| `evaluate` | 在页面上执行 JavaScript |
| `list_tabs` | 列出所有打开的浏览器标签页 |
| `find_tab` | 通过 URL 模式查找标签页 |
| `close_tab` | 通过 ID 关闭标签页 |
| `network` | 捕获/列出/检查 HTTP 请求 |
| `state` | 管理 cookies、localStorage、sessionStorage |
| `history` | 后退、前进或刷新页面 |
| `console` | 捕获和读取浏览器控制台输出 |
| `dialog` | 处理 JS 对话框（alert、confirm、prompt） |
| `emulate` | 模拟移动设备、地理位置、用户代理 |

## 守护进程 REPL

守护进程内置 REPL，用于快速测试：

```
openweb> navigate https://example.com
openweb> snapshot
openweb> click a
openweb> screenshot
openweb> evaluate document.title
openweb> help
openweb> quit
```

## MCP 服务器

MCP 服务器通过 WebSocket 连接到守护进程，并通过 Model Context Protocol 暴露所有工具。

**传输模式：**

```bash
# stdio（默认）— 用于 Claude Desktop、Cursor、Windsurf
node mcp/server.js

# SSE — 用于基于 HTTP 的客户端
node mcp/server.js --transport sse --port 3001
```

**自定义守护进程 URL：**

```bash
OPENWEB_WS_URL=ws://127.0.0.1:10086/ws node mcp/server.js
```

## 安全性

本地守护进程要求控制器令牌，并检查受信任扩展。默认在状态目录生成令牌，或使用 `OPENWEB_TOKEN` 指定。SSE 传输要求 `Authorization` 中的 Bearer 令牌。不要公开令牌或将本地端口暴露到外部网络。威胁模型和限制见 [SECURITY.md](SECURITY.md)。

## 项目结构

```
openweb/
├── src/
│   └── daemon.js              # WebSocket 守护进程 + REPL + 安全
├── mcp/                       # MCP 服务器
│   ├── server.js              # MCP 服务器核心
│   ├── tools.js               # 工具定义（41 个工具）
│   ├── composites.js          # 复合工作流（5 个工具）
│   ├── workflow-engine.js     # 工作流执行引擎
│   └── prompts.js             # 提示词模板
├── tools/                     # 工具实现
│   ├── browser/               # 浏览器交互工具
│   ├── security/              # 安全审计工具
│   ├── network/               # 网络工具
│   ├── content/               # 内容提取工具
│   └── system/                # 系统工具
├── lib/                       # 共享库
│   ├── cdp.js                 # Chrome DevTools 协议
│   ├── ws-client.js           # WebSocket 客户端
│   ├── tab-manager.js         # 标签页跟踪
│   └── snapshot-refs.js       # 无障碍树引用系统
├── scripts/                   # 工具脚本
│   ├── build.js               # 跨浏览器构建
│   └── setup-mcp.js           # MCP 注册
├── config/                    # 清单配置
├── popup/                     # 扩展弹窗 UI
├── background.js              # Service Worker
├── cli.js                     # 命令行工具
└── package.json
```

## 许可证

GNU GPLv3

