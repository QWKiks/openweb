#!/usr/bin/env node
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { createInterface } from "node:readline/promises";
import semver from "semver";
import { ROOT, PACKAGE, VERSION } from "./src/metadata.js";
import { stateDir, readState, daemonURL } from "./src/paths.js";
import { getUpdate, updateChannel } from "./src/updates.js";
import { installPackage, activateInstall, packCurrent, launcherPath, extensionPath, installationMethod } from "./src/install.js";
import { transitionInstall } from "./src/install-transition.js";
import { withCurrentInstall } from "./src/install-lock.js";
import { runNpm } from "./src/npm.js";
import { daemonStatus, ensureDaemon, stopDaemon } from "./src/runtime.js";
import { diagnose } from "./src/doctor.js";

const argv = process.argv.slice(2);
const command = argv.shift() || "help";

function options(args, allowed = []) {
  const result = { words: [] };
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (!arg.startsWith("--")) { result.words.push(arg); continue; }
    const key = arg.slice(2);
    if (!allowed.includes(key)) throw new Error(`Unknown option: ${arg}`);
    if (["channel", "version", "agents", "browser", "wait"].includes(key)) {
      if (!args[i + 1] || args[i + 1].startsWith("--")) throw new Error(`${arg} needs a value`);
      result[key] = args[++i];
    } else result[key] = true;
  }
  if (result.channel && !["stable", "preview"].includes(result.channel)) throw new Error("Use --channel stable or --channel preview");
  return result;
}

function runNode(script, args = [], env = process.env) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [script, ...args], { env, stdio: "inherit", windowsHide: true });
    child.on("error", reject);
    child.on("close", (code, signal) => code === 0 ? resolve() : reject(new Error(`${script} exited with ${signal || code}`)));
  });
}

function printReport(report, json) {
  if (json) { console.log(JSON.stringify(report, null, 2)); return; }
  for (const check of report.checks) {
    console.log(`${check.ok ? "✓" : "✗"} ${check.name}: ${check.detail}`);
    if (!check.ok && check.fix) console.log(`  Fix: ${check.fix}`);
  }
  console.log(report.ok ? "OpenWeb is ready." : "OpenWeb is not ready. Resolve the checks above.");
}

async function setup(args, expectedInstall) {
  const opts = options(args, ["agents", "all", "browser", "channel", "no-start", "wait", "reinstall"]);
  const wait = Number(opts.wait ?? 30);
  if (!Number.isInteger(wait) || wait < 0 || wait > 120) throw new Error("--wait must be an integer from 0 to 120 seconds");
  if (opts.agents && opts.words.length) throw new Error("Use --agents or positional client names, not both");
  let agents = opts.agents ? opts.agents.split(",").map((name) => name.trim()).filter(Boolean) : opts.words;
  if (opts.all && agents.length) throw new Error("Use --all or specific clients, not both");
  if (opts.browser) process.env.OPENWEB_BROWSER = opts.browser.toLowerCase();
  const { TARGETS, isInstalled } = await import("./scripts/setup-mcp.js");
  const known = (name) => TARGETS.find((target) => target.name === name || target.aliases?.includes(name));
  if (agents.some((name) => !known(name))) throw new Error(`Unknown client. Supported: ${TARGETS.map((target) => target.name).join(", ")}`);
  if (!agents.length && !opts.all && process.stdin.isTTY) {
    const detected = TARGETS.filter(isInstalled).map((target) => target.name);
    console.log(`Detected clients: ${detected.join(", ") || "none"}`);
    console.log(`Supported: ${TARGETS.map((target) => target.name).join(", ")}`);
    const prompt = createInterface({ input: process.stdin, output: process.stdout });
    try { agents = (await prompt.question("Clients to configure (comma-separated; Enter uses detected clients): ")).split(",").map((name) => name.trim()).filter(Boolean); }
    finally { prompt.close(); }
    if (agents.some((name) => !known(name))) throw new Error("Unknown client selected");
  }
  if (!agents.length && !opts.all && !TARGETS.some(isInstalled)) throw new Error("No AI client detected. Run setup --agents codex,claude (or another supported client).");
  await withCurrentInstall(async () => {
    const channel = opts.channel || updateChannel();
    let root = ROOT;
    console.log(`Installing OpenWeb ${VERSION} (${channel}) in ${stateDir()}`);
    if (opts.reinstall || installationMethod() !== "managed" || readState("install.json")?.root !== ROOT) {
      const packed = await packCurrent();
      try { ({ root } = await installPackage(packed.path, { expectedVersion: VERSION })); }
      finally { packed.cleanup(); }
    }
    const previous = readState("install.json");
    await transitionInstall(root, channel, { mode: opts["no-start"] ? "skip" : "ensure", pinned: !opts.channel && previous?.version === VERSION ? previous.pinned : null });
    const registration = opts.all ? ["--all"] : agents;
    await runNode(join(root, "scripts", "setup-mcp.js"), registration, {
      ...process.env, OPENWEB_HOME: stateDir(), OPENWEB_MCP_LAUNCHER: launcherPath(),
    });
  }, expectedInstall);
  console.log(`\nExtension files (stable path): ${extensionPath()}`);
  console.log("\nChrome/Edge: open chrome://extensions or edge://extensions, enable Developer mode, then Load unpacked → chrome or edge in the folder above.");
  console.log("Firefox: about:debugging → This Firefox → Load Temporary Add-on → firefox/manifest.json in that folder (temporary until Firefox restarts).");
  console.log(`OpenWeb connects to the local daemon automatically after loading the extension. Restart your AI client.\nCLI: ${process.execPath} ${JSON.stringify(launcherPath())}`);
  if (opts["no-start"]) { console.log("Installed and configured. Daemon startup skipped; run openweb daemon start, then openweb doctor."); return; }
  const until = Date.now() + wait * 1000;
  let status;
  do {
    status = await daemonStatus();
    if (status.browsers?.length || Date.now() >= until) break;
    await new Promise((resolve) => setTimeout(resolve, 500));
  } while (true);
  if (!status.browsers?.length) console.log("Installed and configured; waiting for the browser connection. Load the extension in Chrome and keep the browser open, then run openweb doctor.");
  else printReport(await diagnose(), false);
}

async function update(args) {
  const opts = options(args, ["check", "channel", "version", "rollback", "json"]);
  if (opts.words.length) throw new Error("Unexpected update arguments");
  if (opts.rollback && (opts.check || opts.version || opts.channel)) throw new Error("--rollback cannot be combined with --check, --version or --channel");
  const settings = readState("install.json");
  if (opts.rollback) {
    if (installationMethod() !== "managed") throw new Error("Rollback is available after openweb setup creates a managed installation");
    if (!settings?.previous?.root || !existsSync(join(settings.previous.root, "cli.js"))) throw new Error("No previous installation is available for rollback");
    const previous = settings.previous;
    await transitionInstall(previous.root, previous.channel, { pinned: previous.pinned });
    console.log(`Restored OpenWeb ${previous.version}. Restart your AI client.`);
    return;
  }
  const channel = opts.channel || updateChannel();
  const current = settings?.version || VERSION;
  const result = await getUpdate({ current, channel, version: opts.version, force: true });
  if (opts.check) {
    if (opts.json) console.log(JSON.stringify(result, null, 2));
    else console.log(result.error || `Installed ${current}; ${channel} ${result.latest}${result.available ? " (update available)" : ""}`);
    if (result.error) process.exitCode = 1;
    return;
  }
  if (opts.json) throw new Error("--json is supported with update --check");
  if (result.error) throw new Error(result.error);
  if (settings?.pinned && !opts.version && !opts.channel) throw new Error(`Pinned to ${settings.pinned}. Choose --version <version> or --channel stable|preview explicitly.`);
  const method = installationMethod();
  if (method === "homebrew") throw new Error("Update this Homebrew installation with: brew update && brew upgrade openweb && brew services restart openweb");
  if (method === "source") throw new Error("This is a source checkout. Run openweb setup to create an updatable installation; keep Git changes under your control.");
  if (method === "npm") {
    await runNpm(["install", "--global", "--ignore-scripts", `${PACKAGE.name}@${result.latest}`], { inherit: true });
    console.log(`Installed ${result.latest}. Run openweb setup to configure a persistent installation, then restart your AI client.`);
    return;
  }
  if (result.latest === current) {
    activateInstall(settings.root, channel, { pinned: opts.version || null });
    console.log(`OpenWeb ${current}; channel ${channel}${opts.version ? `; pinned ${opts.version}` : ""}.`);
    return;
  }
  if (!opts.version && !opts.channel && semver.lt(result.latest, current)) throw new Error("The registry version is older. Choose --channel or --version explicitly to downgrade.");
  console.log(`Installing ${PACKAGE.name}@${result.latest}…`);
  const installed = await installPackage(`${PACKAGE.name}@${result.latest}`, { expectedVersion: result.latest });
  await transitionInstall(installed.root, channel, { pinned: opts.version || null });
  console.log(`Updated to ${installed.version}. Restart your AI client. Reload your unpacked extension (the folder is still ${extensionPath()}), or wait for its browser-store update.`);
}

try {
  const readsInstall = !["--version", "-v", "version", "help", "--help", "-h"].includes(command);
  const canDelegate = readsInstall
    && !(command === "setup" && (argv.includes("--reinstall") || argv.includes("--channel")));
  const active = readsInstall ? readState("install.json") : null;
  const delegate = canDelegate && active?.root && active.root !== ROOT && existsSync(join(active.root, "cli.js"));
  if (delegate) await import(pathToFileURL(join(active.root, "cli.js")).href);
  else switch (command) {
    case "--version": case "-v":
      if (argv.length) throw new Error("--version takes no arguments; use update --check for an online check");
      console.log(`OpenWeb ${VERSION}`); break;
    case "version":
      if (!argv.length) console.log(`OpenWeb ${VERSION}`);
      else if (argv.length === 1 && argv[0] === "--check") await update(["--check"]);
      else throw new Error("Use version or version --check");
      break;
    case "setup": await setup(argv, active); break;
    case "update": await withCurrentInstall(() => update(argv), active); break;
    case "doctor": {
      const opts = options(argv, ["json", "no-smoke", "updates"]);
      if (opts.words.length) throw new Error("Unexpected doctor arguments");
      const report = await diagnose({ smoke: !opts["no-smoke"], updates: opts.updates });
      printReport(report, opts.json);
      process.exitCode = report.ok ? 0 : 1;
      break;
    }
    case "daemon": {
      const action = argv.shift() || "start";
      if (argv.length) throw new Error("Unexpected daemon arguments");
      if (action === "run") await import("./src/daemon.js");
      else if (action === "start") console.log(`Daemon ready (pid ${(await ensureDaemon()).pid || "legacy"}) at ${daemonURL()}`);
      else if (action === "stop") console.log(await stopDaemon() ? "Daemon stopped." : "Daemon was not running.");
      else if (action === "restart") { await stopDaemon(); console.log(`Daemon ready (pid ${(await ensureDaemon()).pid})`); }
      else if (action === "status") console.log(JSON.stringify(await daemonStatus(), null, 2));
      else throw new Error("Use daemon start|stop|restart|status|run");
      break;
    }
    case "mcp": await import("./mcp/server.js"); break;
    case "help": case "--help": case "-h":
      console.log(`OpenWeb — CLI\n\nUsage: openweb <command>\n\n  setup [--agents codex,claude] [--all] [--browser chrome]\n        [--channel stable|preview] [--reinstall] [--no-start] [--wait 0..120]\n  mcp                              Start MCP (stdio; auto-starts local daemon)\n  daemon start|stop|restart|status|run\n  doctor [--json] [--updates] [--no-smoke]\n  update [--check [--json]] [--channel stable|preview] [--version X.Y.Z]\n  update --rollback\n  --version                        Show version offline\n\nNode.js >=22.13 required. Setup installs a persistent copy without Git.\n`);
      break;
    default: throw new Error(`Unknown command: ${command}. Run openweb help.`);
  }
} catch (error) {
  console.error(`OpenWeb: ${error.message}`);
  process.exitCode = 1;
}
