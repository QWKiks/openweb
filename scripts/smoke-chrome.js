import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtempSync, mkdirSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { createServer as createHTTPServer } from "node:http";
import { createServer as createTCPServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { runNpm } from "../src/npm.js";
import { getReleaseArtifact } from "./smoke-package.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const URL = "ws://127.0.0.1:10086/ws";
const sleep = (ms) => new Promise((resolvePromise) => setTimeout(resolvePromise, ms));

// The extension's first-run URL is fixed. Refuse to share either daemon port
// rather than stopping, trusting, or sending browser requests to an existing app.
export async function assertDefaultPortsFree() {
  const reservations = [];
  try {
    for (const port of [10086, 10087]) {
      const server = createTCPServer();
      await new Promise((resolvePromise, reject) => {
        server.once("error", (error) => reject(new Error(`Chrome smoke requires an unused 127.0.0.1:${port}; existing services are left untouched (${error.code})`)));
        server.listen({ host: "127.0.0.1", port, exclusive: true }, resolvePromise);
      });
      reservations.push(server);
    }
  } finally {
    await Promise.all(reservations.map((server) => new Promise((resolvePromise) => server.close(resolvePromise))));
  }
}

async function stopChild(child) {
  if (!child?.pid || child.exitCode !== null || child.signalCode !== null) return;
  await new Promise((resolvePromise) => {
    const timer = setTimeout(() => child.kill("SIGKILL"), 5000);
    child.once("exit", () => { clearTimeout(timer); resolvePromise(); });
    child.kill("SIGTERM");
  });
}

export async function smokeChrome(tarball = getReleaseArtifact()) {
  await assertDefaultPortsFree();
  const scratch = mkdtempSync(join(tmpdir(), "openweb chrome smoke "));
  let browser, daemon, fixture, mcp, controller;
  let daemonLog = "", mcpLog = "", stage = "install";
  try {
    const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));
    const home = join(scratch, "home");
    mkdirSync(home);
    const env = {
      ...process.env, HOME: home, USERPROFILE: home, APPDATA: join(home, "AppData", "Roaming"),
      LOCALAPPDATA: join(home, "AppData", "Local"), XDG_CONFIG_HOME: join(home, ".config"), CODEX_HOME: join(home, ".codex"),
      OPENWEB_HOME: join(home, "state"), OPENWEB_AUTOSTART: "0", OPENWEB_NO_UPDATE_CHECK: "1", OPENWEB_TOOLS: "all",
      OPENWEB_TOKEN: randomBytes(32).toString("hex"), OPENWEB_EXTENSION_IDS: "", OPENWEB_BROWSER: "", OPENWEB_MCP_LAUNCHER: "",
      OPENWEB_PORT: "10086", OPENWEB_WS_URL: URL, OPENWEB_DEBUG: "0", RECORDING: "",
      npm_config_cache: join(scratch, "npm-cache"), npm_config_offline: "true",
    };
    const prefix = join(scratch, "installed");
    await runNpm(["install", "--prefix", prefix, "--offline", "--ignore-scripts", "--omit=dev", "--no-audit", "--no-fund", resolve(tarball)], { cwd: scratch, env });
    const installedRoot = join(prefix, "node_modules", ...pkg.name.split("/"));
    stage = "persistent setup";
    try {
      execFileSync(process.execPath, [join(installedRoot, "cli.js"), "setup", "--agents", "codex", "--no-start", "--wait", "0"], { cwd: home, env, encoding: "utf8", timeout: 180000 });
    } catch (error) {
      const output = [error.stdout, error.stderr]
        .map((value) => Buffer.isBuffer(value) ? value.toString("utf8") : String(value || ""))
        .filter(Boolean)
        .map((value) => value.slice(-4000))
        .join("\n");
      throw new Error(`Persistent setup failed: ${error.message}${output ? `\n${output}` : ""}`, { cause: error });
    }
    const settings = JSON.parse(readFileSync(join(env.OPENWEB_HOME, "install.json"), "utf8"));
    assert.equal(settings.version, pkg.version, "Managed setup must install the shared tarball's version");
    const launcher = join(env.OPENWEB_HOME, "launcher.mjs");
    const extension = join(env.OPENWEB_HOME, "extensions", "chrome");
    // Prove the installed launcher/extension do not depend on the input directory.
    rmSync(prefix, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    const { connectController } = await import(pathToFileURL(join(settings.root, "src", "controller-client.js")).href);

    stage = "daemon";
    await assertDefaultPortsFree();
    daemon = spawn(process.execPath, [launcher, "daemon", "run"], { cwd: home, env, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    daemon.stdout.on("data", (data) => { daemonLog = (daemonLog + data).slice(-6000); });
    daemon.stderr.on("data", (data) => { daemonLog = (daemonLog + data).slice(-6000); });
    let daemonError;
    daemon.once("error", (error) => { daemonError = error; });
    const deadline = Date.now() + 10000;
    while (true) {
      if (daemonError) throw daemonError;
      if (daemon.exitCode !== null) throw new Error(`Test daemon exited (${daemon.exitCode})`);
      try {
        controller = await connectController({ url: URL, token: env.OPENWEB_TOKEN, timeout: 500 });
        assert.equal(controller.status.pid, daemon.pid, "Refusing to use a daemon not started by this test");
        break;
      } catch (error) {
        controller?.close(); controller = null;
        if (!["ECONNREFUSED", "TIMEOUT"].includes(error.code) || Date.now() >= deadline) throw error;
        await sleep(100);
      }
    }
    controller.close(); controller = null;

    stage = "Chrome extension startup";
    const { default: puppeteer } = await import("puppeteer");
    browser = await puppeteer.launch({
      headless: true, pipe: true, enableExtensions: [extension], userDataDir: join(scratch, "chrome-profile"), env,
      args: process.platform === "linux" ? ["--no-sandbox", "--disable-setuid-sandbox", "--disable-dev-shm-usage"] : [],
      dumpio: process.env.CI === "true",
      timeout: 30000,
    });
    const worker = await browser.waitForTarget((target) => target.type() === "service_worker" && /^chrome-extension:\/\//.test(target.url()) && target.url().endsWith("/background.js"), { timeout: 20000 });
    const extensionId = new globalThis.URL(worker.url()).hostname;
    const connectedBy = Date.now() + 20000;
    let status;
    do {
      controller = await connectController({ url: URL, token: env.OPENWEB_TOKEN, timeout: 1000 });
      status = controller.status;
      assert.equal(status.pid, daemon.pid, "Daemon identity changed during the test");
      controller.close(); controller = null;
      if (status.browsers?.length) break;
      if (Date.now() >= connectedBy) throw new Error("Unpacked extension did not automatically connect to the test daemon");
      await sleep(200);
    } while (true);

    stage = "authenticated browser request";
    controller = await connectController({ url: URL, token: env.OPENWEB_TOKEN, timeout: 10000 });
    const initialTabs = await controller.call("list_tabs");
    assert.equal(initialTabs.success, true);
    assert.ok(Array.isArray(initialTabs.tabs), "list_tabs must return a real extension result");
    controller.close(); controller = null;

    stage = "MCP navigation and page text";
    const marker = `OpenWeb fresh profile ${randomBytes(8).toString("hex")}`;
    fixture = createHTTPServer((_request, response) => {
      response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      response.end(`<!doctype html><title>OpenWeb Chrome Smoke</title><h1>${marker}</h1><p>Shared npm artifact browser test.</p>`);
    });
    await new Promise((resolvePromise, reject) => { fixture.once("error", reject); fixture.listen(0, "127.0.0.1", resolvePromise); });
    const fixtureURL = `http://localhost:${fixture.address().port}/`;
    const transport = new StdioClientTransport({ command: process.execPath, args: [launcher, "mcp"], cwd: home, env, stderr: "pipe" });
    transport.stderr?.on("data", (data) => { mcpLog = (mcpLog + data).slice(-6000); });
    mcp = new Client({ name: "openweb-chrome-smoke", version: "1.0.0" });
    await mcp.connect(transport, { timeout: 10000 });
    const call = async (name, args = {}) => {
      const result = await mcp.callTool({ name, arguments: args }, undefined, { timeout: 35000 });
      const text = result.content.filter((part) => part.type === "text").map((part) => part.text).join("\n");
      assert.ok(!result.isError, `${name}: ${text}`);
      return text;
    };
    assert.ok((await call("navigate", { url: fixtureURL, waitUntil: "domcontentloaded" })).includes(fixtureURL));
    assert.ok((await call("get_text")).includes(marker), "MCP must read the local fixture through the actual extension");
    assert.ok((await call("list_tabs")).includes(fixtureURL));

    stage = "doctor";
    const doctor = JSON.parse(execFileSync(process.execPath, [launcher, "doctor", "--json"], { cwd: home, env, encoding: "utf8", timeout: 15000 }));
    assert.equal(doctor.ok, true, JSON.stringify(doctor));
    console.log(JSON.stringify({ ok: true, platform: process.platform, arch: process.arch, package: pkg.name, version: pkg.version, browser: await browser.version(), extensionId, profile: "fresh temporary profile", checks: ["shared npm tarball", "offline install", "persistent setup", "MV3 service worker", "automatic extension connection", "authenticated list_tabs", "MCP navigate/get_text/list_tabs", "doctor"], manualLoadUnpacked: "not exercised" }, null, 2));
  } catch (error) {
    throw new Error(`Chrome smoke failed during ${stage}: ${error.message}\nDaemon output:\n${daemonLog}\nMCP output:\n${mcpLog}`, { cause: error });
  } finally {
    controller?.close();
    await Promise.allSettled([mcp?.close(), browser?.close()]);
    await stopChild(browser?.process());
    await stopChild(daemon);
    if (fixture?.listening) await new Promise((resolvePromise) => { fixture.close(resolvePromise); fixture.closeAllConnections(); });
    rmSync(scratch, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(resolve(process.argv[1]))).href) {
  Promise.resolve().then(() => {
    const [arg, ...rest] = process.argv.slice(2);
    if (rest.length || (arg?.startsWith("--") && !["--release", "--help"].includes(arg))) throw new Error("Use smoke-chrome.js [--release|tarball]");
    if (arg === "--help") { console.log("Use smoke-chrome.js [--release|tarball]. Requires Chrome for Testing (puppeteer browsers install chrome) and unused local ports 10086/10087. Uses only temporary profiles/state."); return; }
    return smokeChrome(!arg || arg === "--release" ? getReleaseArtifact() : resolve(arg));
  }).catch((error) => { console.error(error.message); process.exitCode = 1; });
}
