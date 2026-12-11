#!/usr/bin/env node
// Registers the OpenWeb MCP server with AI agents. Every config format here was checked
// against what the tool itself writes or documents.
//
//   node scripts/setup-mcp.js                 register with every agent found on this machine
//   node scripts/setup-mcp.js codex agy       only these
//   node scripts/setup-mcp.js --all           every supported agent, installed or not
//   node scripts/setup-mcp.js --check         show what is registered now, change nothing
//   node scripts/setup-mcp.js print           snippets for any other agent
//   options: --remove --dry-run --debug --token

import { readFileSync, writeFileSync, existsSync, mkdirSync, copyFileSync, realpathSync } from "node:fs";
import { join, dirname, delimiter, resolve } from "node:path";
import { homedir, platform } from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";
import { stateDir } from "../src/paths.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
export const SERVER = process.env.OPENWEB_MCP_LAUNCHER || join(ROOT, "mcp", "server.js");
const SERVER_ARGS = process.env.OPENWEB_MCP_LAUNCHER ? [SERVER, "mcp"] : [SERVER];
const NAME = "openweb";
const LEGACY_NAMES = ["webbridge"];
const OS = platform();

const home = (...p) => join(homedir(), ...p);
const appData = (...p) => ({
  darwin: home("Library", "Application Support", ...p),
  win32: join(process.env.APPDATA || home("AppData", "Roaming"), ...p),
}[OS] || home(".config", ...p));

const onPath = (command) => (process.env.PATH || "").split(delimiter)
  .map((dir) => join(dir, OS === "win32" ? `${command}.exe` : command))
  .find((file) => existsSync(file));

// Desktop apps do not inherit the shell PATH, so "node" alone often fails there.
// The PATH entry is kept unresolved: it survives Node upgrades, the resolved path would not.
const NODE = onPath("node") || process.execPath;

/* ---------- reading JSON ---------- */

function readJson(file) {
  if (!existsSync(file)) return {};
  const raw = readFileSync(file, "utf8");
  if (!raw.trim()) return {};
  try {
    return JSON.parse(raw);
  } catch {
    // comments or trailing commas: rewriting would lose them, so the user has to edit by hand
    throw new Error("not plain JSON (comments or a syntax error), left unchanged");
  }
}

const toJson = (config) => `${JSON.stringify(config, null, 2)}\n`;

/* ---------- formats ---------- */

/** A JSON file with a map of servers somewhere inside. */
function jsonFormat(mapPath, entry) {
  const map = (config, create) => {
    let node = config;
    for (const key of mapPath(config)) {
      if (!node[key]) {
        if (!create) return {};
        node[key] = {};
      }
      node = node[key];
    }
    return node;
  };
  const isOurs = (value) => JSON.stringify(value ?? "").toLowerCase().includes(NAME);

  return {
    add(file, env) {
      const config = readJson(file);
      const servers = map(config, true);
      // an entry under an old name that points at this project would start it twice
      for (const old of LEGACY_NAMES) if (isOurs(servers[old])) delete servers[old];
      servers[NAME] = entry(env);
      return toJson(config);
    },
    remove(file) {
      const config = readJson(file);
      const servers = map(config, false);
      if (!servers[NAME]) return null;
      delete servers[NAME];
      return toJson(config);
    },
    current(file) {
      const servers = map(readJson(file), false);
      const legacy = LEGACY_NAMES.filter((old) => isOurs(servers[old]));
      return { entry: servers[NAME], legacy };
    },
    snippet(env) {
      const config = {};
      map(config, true)[NAME] = entry(env);
      return toJson(config);
    },
  };
}

const withEnv = (object, env, key = "env") => (Object.keys(env).length ? { ...object, [key]: env } : object);

const standard = jsonFormat(() => ["mcpServers"], (env) => withEnv({ command: NODE, args: SERVER_ARGS }, env));
const claude = jsonFormat(() => ["mcpServers"], (env) => ({ type: "stdio", command: NODE, args: SERVER_ARGS, env }));
const vscode = jsonFormat(() => ["servers"], (env) => withEnv({ type: "stdio", command: NODE, args: SERVER_ARGS }, env));
const zed = jsonFormat(() => ["context_servers"], (env) => ({ command: NODE, args: SERVER_ARGS, env }));
// opencode 1 reads mcp.<name>; opencode 2 reads that too, or mcp.servers.<name> if the file uses it
const opencode = jsonFormat(
  (config) => (config.mcp?.servers ? ["mcp", "servers"] : ["mcp"]),
  (env) => withEnv({ type: "local", command: [NODE, ...SERVER_ARGS], enabled: true }, env, "environment"),
);

/** Codex keeps TOML. Only our own tables are rewritten, the rest of the file is untouched. */
const toml = {
  strip(text) {
    const out = [];
    let ours = false;
    for (const line of text.split("\n")) {
      const header = line.match(/^\s*\[+\s*([^\]]+?)\s*\]+/);
      if (header) ours = new RegExp(`^mcp_servers\\.(${[NAME, ...LEGACY_NAMES].join("|")})(\\.|$)`).test(header[1].replace(/"/g, ""));
      if (!ours) out.push(line);
    }
    return out.join("\n").replace(/\n{3,}/g, "\n\n");
  },
  snippet(env) {
    const lines = [`[mcp_servers.${NAME}]`, `command = ${JSON.stringify(NODE)}`, `args = ${JSON.stringify(SERVER_ARGS)}`, "startup_timeout_sec = 20", "tool_timeout_sec = 180"];
    if (Object.keys(env).length) lines.push("", `[mcp_servers.${NAME}.env]`, ...Object.entries(env).map(([k, v]) => `${k} = ${JSON.stringify(v)}`));
    return `${lines.join("\n")}\n`;
  },
  add(file, env) {
    const rest = existsSync(file) ? toml.strip(readFileSync(file, "utf8")).trimEnd() : "";
    return `${rest ? `${rest}\n\n` : ""}${toml.snippet(env)}`;
  },
  remove(file) {
    if (!existsSync(file)) return null;
    const text = readFileSync(file, "utf8");
    const rest = toml.strip(text);
    return rest === text ? null : `${rest.trimEnd()}\n`;
  },
  current(file) {
    const text = existsSync(file) ? readFileSync(file, "utf8") : "";
    const table = text.split(/^\s*\[/m).find((t) => t.startsWith(`mcp_servers.${NAME}]`));
    const legacy = LEGACY_NAMES.filter((old) => text.includes(`[mcp_servers.${old}]`));
    return { entry: table, legacy };
  },
};

/* ---------- agents ---------- */

const firstExisting = (...files) => files.find((f) => existsSync(f)) || files[0];
const codexHome = () => process.env.CODEX_HOME || home(".codex");
const opencodeDir = () => join(process.env.XDG_CONFIG_HOME || home(".config"), "opencode");
const zedFile = () => (OS === "win32" ? appData("Zed", "settings.json") : home(".config", "zed", "settings.json"));

export const TARGETS = [
  { name: "claude", label: "Claude Code", format: claude, files: () => [home(".claude.json")], command: "claude" },
  { name: "claude-desktop", label: "Claude Desktop", format: standard, files: () => [appData("Claude", "claude_desktop_config.json")] },
  { name: "codex", label: "Codex (CLI, app, IDE)", format: toml, files: () => [join(codexHome(), "config.toml")], command: "codex" },
  {
    name: "antigravity",
    aliases: ["agy", "antigravity-cli", "antigravity-ide"],
    label: "Antigravity (app, IDE, agy CLI)",
    format: standard,
    // the shared file, plus the separate IDE file where one already exists
    files: () => [home(".gemini", "config", "mcp_config.json"), ...[home(".gemini", "antigravity-ide", "mcp_config.json")].filter((f) => existsSync(f))],
    command: "agy",
    present: () => existsSync(home(".gemini", "antigravity")) || existsSync(home(".gemini", "antigravity-ide")),
  },
  { name: "gemini", label: "Gemini CLI", format: standard, files: () => [home(".gemini", "settings.json")], command: "gemini" },
  { name: "opencode", label: "OpenCode", format: opencode, files: () => [firstExisting(join(opencodeDir(), "opencode.json"), join(opencodeDir(), "opencode.jsonc"))], command: "opencode" },
  { name: "cursor", label: "Cursor", format: standard, files: () => [home(".cursor", "mcp.json")], command: "cursor-agent" },
  { name: "windsurf", label: "Windsurf", format: standard, files: () => [home(".codeium", "windsurf", "mcp_config.json")], command: "windsurf" },
  { name: "vscode", label: "VS Code (Copilot)", format: vscode, files: () => [appData("Code", "User", "mcp.json")], command: "code" },
  { name: "zed", label: "Zed", format: zed, files: () => [zedFile()], command: "zed" },
  { name: "qwen", label: "Qwen Code", format: standard, files: () => [home(".qwen", "settings.json")], command: "qwen" },
  { name: "kimi", label: "Kimi CLI", format: standard, files: () => [home(".kimi", "mcp.json")], command: "kimi" },
];

export const isInstalled = (target) =>
  Boolean(target.command && onPath(target.command)) ||
  (target.present ? target.present() : target.files().some((f) => existsSync(f)));

export function usesEntrypoint(entry, path) {
  if (typeof entry === "string") {
    const args = entry.match(/^args\s*=\s*(\[[^\n]*\])/m)?.[1];
    try { return JSON.parse(args).includes(path); } catch { return false; }
  }
  return Array.isArray(entry?.args) ? entry.args.includes(path)
    : Array.isArray(entry?.command) && entry.command.includes(path);
}

export function checkTargets() {
  return TARGETS.filter(isInstalled).map((target) => {
    const files = target.files().map((file) => {
      try {
        const { entry, legacy } = target.format.current(file);
        const valid = [SERVER, join(stateDir(), "launcher.mjs")].some((path) => existsSync(path) && usesEntrypoint(entry, path));
        const state = !entry ? "not registered" : valid ? "ok" : "points elsewhere";
        return { file, state, legacy };
      } catch (err) {
        return { file, state: err.message, legacy: [] };
      }
    });
    return { name: target.name, label: target.label, files };
  });
}

function save(file, content, dryRun) {
  if (existsSync(file) && readFileSync(file, "utf8") === content) return "already up to date";
  if (dryRun) return "would be written";
  mkdirSync(dirname(file), { recursive: true });
  if (existsSync(file)) copyFileSync(file, `${file}.bak`);
  writeFileSync(file, content, { encoding: "utf8", mode: 0o600 });
  return "written";
}

function main(argv) {
  const flags = new Set(argv.filter((a) => a.startsWith("--")).map((a) => a.slice(2)));
  const known = (word) => TARGETS.find((t) => t.name === word || t.aliases?.includes(word));
  const words = [...argv.filter((a) => !a.startsWith("--")), ...[...flags].filter(known)];

  const env = {};
  for (const key of ["OPENWEB_HOME", "OPENWEB_PORT", "OPENWEB_WS_URL", "OPENWEB_BROWSER", "OPENWEB_AUTOSTART", "OPENWEB_NO_UPDATE_CHECK"]) {
    if (process.env[key]) env[key] = process.env[key];
  }
  if (flags.has("debug")) env.OPENWEB_DEBUG = "1";
  if (flags.has("token") && process.env.OPENWEB_TOKEN) env.OPENWEB_TOKEN = process.env.OPENWEB_TOKEN;

  if (words.includes("print")) {
    console.log(`Most agents (JSON, "mcpServers"):\n${standard.snippet(env)}\nCodex (~/.codex/config.toml):\n${toml.snippet(env)}`);
    console.log(`VS Code (mcp.json):\n${vscode.snippet(env)}\nOpenCode (opencode.json):\n${opencode.snippet(env)}`);
    return 0;
  }

  if (flags.has("check") || words.includes("check")) {
    for (const { label, files } of checkTargets()) {
      for (const { file, state, legacy } of files) {
        console.log(`  ${state === "ok" ? "✓" : "✗"} ${label.padEnd(32)} ${state}${legacy.length ? `, old entry "${legacy.join('", "')}"` : ""}  ${file}`);
      }
    }
    return 0;
  }

  const unknown = words.filter((w) => !known(w) && w !== "list");
  if (unknown.length) {
    console.error(`Unknown agent: ${unknown.join(", ")}. Known: ${TARGETS.map((t) => t.name).join(", ")}`);
    return 1;
  }
  if (words.includes("list")) {
    for (const t of TARGETS) console.log(`  ${t.name.padEnd(16)} ${isInstalled(t) ? "installed" : "         "}  ${t.files()[0]}`);
    return 0;
  }

  const chosen = words.length ? [...new Set(words.map(known))] : flags.has("all") ? TARGETS : TARGETS.filter(isInstalled);
  const remove = flags.has("remove");
  let failed = 0;
  console.log(`OpenWeb MCP: ${remove ? "removing from" : "registering with"} ${chosen.length} agents\n  node:   ${NODE}\n  server: ${SERVER}\n`);

  for (const target of chosen) {
    for (const file of target.files()) {
      try {
        const content = remove ? target.format.remove(file) : target.format.add(file, env);
        const outcome = content === null ? "nothing to remove" : save(file, content, flags.has("dry-run"));
        console.log(`  ✓ ${target.label}: ${outcome}  ${file}`);
      } catch (err) {
        failed++;
        console.error(`  ✗ ${target.label}: ${err.message}  ${file}`);
        if (!remove) console.error(`    Add this by hand:\n${target.format.snippet(env).replace(/^/gm, "      ")}`);
      }
    }
  }
  console.log("\nDone. Restart the agent to pick up the change.");
  return failed ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(resolve(process.argv[1]))).href) {
  process.exitCode = main(process.argv.slice(2));
}
