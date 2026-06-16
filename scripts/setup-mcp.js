#!/usr/bin/env node

import { readFileSync, writeFileSync, existsSync, mkdirSync, copyFileSync } from "fs";
import { join, dirname } from "path";
import { homedir, platform } from "os";
import { fileURLToPath } from "url";
import { execSync } from "child_process";

const __filename = fileURLToPath(import.meta.url);
const PROJECT_ROOT = join(dirname(__filename), "..");
const HOST_OS = platform();

let _pkg = null;
function getPackageVersion() {
  if (!_pkg) {
    try {
      const pkgPath = join(PROJECT_ROOT, "package.json");
      _pkg = JSON.parse(readFileSync(pkgPath, "utf8"));
    } catch {
      _pkg = { version: "unknown" };
    }
  }
  return _pkg.version;
}

function resolveConfigPath(spec) {
  return typeof spec === "function" ? spec() : spec;
}

function vscodeConfigDir(os) {
  switch (os) {
    case "darwin": return join(homedir(), "Library", "Application Support", "Code", "User");
    case "linux": return join(homedir(), ".config", "Code", "User");
    case "win32": return join(process.env.APPDATA || join(homedir(), "AppData", "Roaming"), "Code", "User");
    default: return join(homedir(), ".config", "Code", "User");
  }
}

function claudeDesktopConfigDir(os) {
  switch (os) {
    case "darwin": return join(homedir(), "Library", "Application Support", "Claude");
    case "linux": return join(homedir(), ".config", "Claude");
    case "win32": return join(process.env.APPDATA || join(homedir(), "AppData", "Roaming"), "Claude");
    default: return join(homedir(), ".config", "Claude");
  }
}

function zedConfigDir(os) {
  switch (os) {
    case "darwin": return join(homedir(), ".config", "zed");
    case "linux": return join(homedir(), ".config", "zed");
    case "win32": return join(process.env.APPDATA || join(homedir(), "AppData", "Roaming"), "Zed");
    default: return join(homedir(), ".config", "zed");
  }
}

function safeParseJSON(filePath) {
  let raw;
  try {
    raw = readFileSync(filePath, "utf8");
  } catch {
    return {};
  }
  const cleaned = raw
    .replace(/\/\/.*$/gm, "")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/,\s*([\]}])/g, "$1")
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, (c) => {
      if (c === "\n") return "\\n";
      if (c === "\r") return "\\r";
      if (c === "\t") return "\\t";
      return "";
    });
  try {
    return JSON.parse(cleaned);
  } catch {
    return null;
  }
}

function validateNode() {
  try {
    const version = execSync("node --version", { encoding: "utf8", stdio: "pipe" }).trim();
    return { ok: true, version };
  } catch {
    return { ok: false, version: null };
  }
}

function backupFile(filePath) {
  if (!existsSync(filePath)) return false;
  const bakPath = filePath + ".bak";
  copyFileSync(filePath, bakPath);
  return true;
}

function mcpEntry(serverPath, env) {
  const entry = {
    command: "node",
    args: [serverPath],
  };
  if (Object.keys(env).length > 0) entry.env = env;
  return entry;
}

function makeTarget({ name, label, configPath, write, fallbackWrite }) {
  return {
    name,
    label,
    configPath,
    generate(self, serverPath, env, os) {
      const cp = resolveConfigPath(self.configPath);
      return write(cp, serverPath, env, os);
    },
    fallback: fallbackWrite ? (serverPath, env, os) => fallbackWrite(serverPath, env, os) : undefined,
    fallbackPath: fallbackWrite ? () => resolveConfigPath(fallbackWrite._path) : undefined,
  };
}

const defineTargets = (os) => [
  makeTarget({
    name: "codex",
    label: "OpenAI Codex / MiMo Code",
    configPath: join(homedir(), ".codex/config.json"),
    write(cp, serverPath, env) {
      const config = existsSync(cp) ? JSON.parse(readFileSync(cp, "utf8")) : {};
      config.mcpServers = config.mcpServers || {};
      config.mcpServers.openweb = mcpEntry(serverPath, env);
      return JSON.stringify(config, null, 2);
    },
  }),
  makeTarget({
    name: "claude",
    label: "Claude Code (Anthropic)",
    configPath: join(homedir(), ".claude/settings.json"),
    write(cp, serverPath, env) {
      const config = existsSync(cp) ? JSON.parse(readFileSync(cp, "utf8")) : {};
      config.mcpServers = config.mcpServers || {};
      config.mcpServers.openweb = mcpEntry(serverPath, env);
      return JSON.stringify(config, null, 2);
    },
  }),
  makeTarget({
    name: "claude-desktop",
    label: "Claude Desktop",
    configPath: () => join(claudeDesktopConfigDir(os), "claude_desktop_config.json"),
    write(cp, serverPath, env) {
      const config = existsSync(cp) ? JSON.parse(readFileSync(cp, "utf8")) : {};
      config.mcpServers = config.mcpServers || {};
      config.mcpServers.openweb = mcpEntry(serverPath, env);
      return JSON.stringify(config, null, 2);
    },
  }),
  makeTarget({
    name: "cursor",
    label: "Cursor IDE",
    configPath: join(homedir(), ".cursor/mcp.json"),
    write(cp, serverPath, env) {
      const config = existsSync(cp) ? JSON.parse(readFileSync(cp, "utf8")) : {};
      config.mcpServers = config.mcpServers || {};
      config.mcpServers.openweb = mcpEntry(serverPath, env);
      return JSON.stringify(config, null, 2);
    },
  }),
  makeTarget({
    name: "vscode",
    label: "VS Code (GitHub Copilot)",
    configPath: () => join(vscodeConfigDir(os), "settings.json"),
    write(cp, serverPath, env) {
      const config = safeParseJSON(cp);
      if (config === null) return null;
      config.mcp = config.mcp || {};
      config.mcp.servers = config.mcp.servers || {};
      config.mcp.servers.openweb = mcpEntry(serverPath, env);
      return JSON.stringify(config, null, "\t");
    },
    fallbackWrite: Object.assign(
      (serverPath, env) => JSON.stringify({
        mcp: { servers: { openweb: mcpEntry(serverPath, env) } },
      }, null, "\t"),
      { _path: () => join(vscodeConfigDir(os), "mcp.json") }
    ),
  }),
  makeTarget({
    name: "windsurf",
    label: "Windsurf (Codeium)",
    configPath: join(homedir(), ".codeium", "windsurf", "mcp_config.json"),
    write(cp, serverPath, env) {
      const config = existsSync(cp) ? JSON.parse(readFileSync(cp, "utf8")) : {};
      config.mcpServers = config.mcpServers || {};
      config.mcpServers.openweb = mcpEntry(serverPath, env);
      return JSON.stringify(config, null, 2);
    },
  }),
  makeTarget({
    name: "zed",
    label: "Zed IDE",
    configPath: () => join(zedConfigDir(os), "settings.json"),
    write(cp, serverPath, env) {
      const config = safeParseJSON(cp);
      if (config === null) return null;
      config.context_servers = config.context_servers || {};
      config.context_servers.openweb = {
        command: "node",
        args: [serverPath],
        ...(Object.keys(env).length > 0 ? { settings: env } : {}),
      };
      return JSON.stringify(config, null, "\t");
    },
  }),
  makeTarget({
    name: "opencode",
    label: "OpenCode",
    configPath: join(homedir(), ".config", "opencode", "config.json"),
    write(cp, serverPath, env) {
      const config = existsSync(cp) ? JSON.parse(readFileSync(cp, "utf8")) : {};
      config.mcpServers = config.mcpServers || {};
      config.mcpServers.openweb = mcpEntry(serverPath, env);
      return JSON.stringify(config, null, 2);
    },
  }),
];

const args = process.argv.slice(2);
const targetNames = args.filter(a => !a.startsWith("--"));
const flags = args.filter(a => a.startsWith("--"));
const dryRun = flags.includes("--dry-run");
const removeMode = flags.includes("--remove");
const showVersion = flags.includes("--version") || flags.includes("-v");
const serverPath = join(PROJECT_ROOT, "mcp", "server.js");

if (showVersion) {
  console.log(`openweb setup-mcp v${getPackageVersion()}`);
  process.exit(0);
}

const env = {};
if (flags.includes("--debug")) env.OPENWEB_DEBUG = "1";
if (flags.includes("--token")) {
  const token = process.env.OPENWEB_TOKEN;
  if (token) env.OPENWEB_TOKEN = token;
}

const osFlag = flags.find(f => f.startsWith("--os="));
const targetOS = osFlag ? osFlag.split("=")[1] : HOST_OS;

const targets = defineTargets(targetOS);

const targetsToProcess = targetNames.length > 0
  ? targets.filter(t => targetNames.includes(t.name))
  : targets;

if (targetNames.includes("list")) {
  console.log("Available targets:\n");
  console.log(`  Host platform: ${HOST_OS}`);
  console.log(`  Target platform: ${targetOS}\n`);
  for (const t of targets) {
    const cp = resolveConfigPath(t.configPath);
    console.log(`  ${t.label}`);
    console.log(`    name:  ${t.name}`);
    console.log(`    path:  ${cp}`);
    console.log();
  }
  process.exit(0);
}

const nodeCheck = validateNode();
if (!nodeCheck.ok) {
  console.error("Error: Node.js is not installed or not in PATH.");
  console.error("Install from https://nodejs.org/ and try again.");
  process.exit(1);
}

console.log("OpenWeb MCP Config Generator\n");
console.log(`  Host:     ${HOST_OS}`);
console.log(`  Target:   ${targetOS}`);
console.log(`  Server:   ${serverPath}`);
console.log(`  Node:     ${nodeCheck.version}`);
if (dryRun) console.log(`  Mode:     DRY RUN (no files will be written)`);
if (removeMode) console.log(`  Mode:     REMOVE`);
console.log();

for (const target of targetsToProcess) {
  const configPath = resolveConfigPath(target.configPath);
  const dir = dirname(configPath);

  if (removeMode) {
    if (!existsSync(configPath)) {
      console.log(`  [SKIP] ${target.label}: config not found`);
      continue;
    }
    try {
      const config = JSON.parse(readFileSync(configPath, "utf8"));
      let changed = false;
      if (config.mcpServers?.openweb) {
        delete config.mcpServers.openweb;
        if (Object.keys(config.mcpServers).length === 0) delete config.mcpServers;
        changed = true;
      }
      if (config.mcp?.servers?.openweb) {
        delete config.mcp.servers.openweb;
        if (Object.keys(config.mcp.servers).length === 0) delete config.mcp;
        changed = true;
      }
      if (config.context_servers?.openweb) {
        delete config.context_servers.openweb;
        if (Object.keys(config.context_servers).length === 0) delete config.context_servers;
        changed = true;
      }
      if (changed) {
        if (dryRun) {
          console.log(`  [DRY] ${target.label}: would remove openweb from ${configPath}`);
        } else {
          backupFile(configPath);
          writeFileSync(configPath, JSON.stringify(config, null, 2), "utf8");
          console.log(`  [OK] ${target.label}: removed openweb from ${configPath}`);
        }
      } else {
        console.log(`  [SKIP] ${target.label}: no openweb entry found`);
      }
    } catch (e) {
      console.error(`  [FAIL] ${target.label}: ${e.message}`);
    }
    continue;
  }

  if (!existsSync(dir)) {
    if (dryRun) {
      console.log(`  [DRY] Would create: ${dir}`);
    } else {
      mkdirSync(dir, { recursive: true });
      console.log(`  Created: ${dir}`);
    }
  }

  try {
    const content = target.generate(target, serverPath, env, targetOS);
    if (content === null && target.fallback) {
      const fp = resolveConfigPath(target.fallbackPath());
      const fpDir = dirname(fp);
      if (!existsSync(fpDir)) {
        if (dryRun) {
          console.log(`  [DRY] Would create: ${fpDir}`);
        } else {
          mkdirSync(fpDir, { recursive: true });
        }
      }
      const fallbackContent = target.fallback(serverPath, env, targetOS);
      if (dryRun) {
        console.log(`  [DRY] ${target.label}: would write fallback to ${fp}`);
      } else {
        backupFile(fp);
        writeFileSync(fp, fallbackContent, "utf8");
        console.log(`  [OK] ${target.label} -> ${fp} (fallback)`);
      }
    } else if (content === null) {
      console.error(`  [SKIP] ${target.label}: could not parse existing config at ${configPath}`);
    } else {
      if (dryRun) {
        console.log(`  [DRY] ${target.label}: would write to ${configPath}`);
      } else {
        backupFile(configPath);
        writeFileSync(configPath, content, "utf8");
        console.log(`  [OK] ${target.label} -> ${configPath}`);
      }
    }
  } catch (e) {
    console.error(`  [FAIL] ${target.label}: ${e.message}`);
  }
}

console.log("\nDone. Restart your IDE/CLI to pick up the new config.");
