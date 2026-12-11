import { spawn, execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, mkdirSync, rmSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { runNpm } from "../src/npm.js";
import { releaseInfo, syncVersions } from "./version.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

export function getReleaseArtifact(directory = join(ROOT, "dist", "release")) {
  const info = JSON.parse(readFileSync(join(directory, "release.json"), "utf8"));
  const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));
  const expected = releaseInfo(pkg.version, info.tag);
  const filename = `${pkg.name.replace(/^@/, "").replaceAll("/", "-")}-${pkg.version}.tgz`;
  if (Object.entries(expected).some(([key, value]) => info[key] !== value) || info.npmArtifact !== filename) throw new Error("Release artifact metadata does not match this package");
  const lines = readFileSync(join(directory, "SHA256SUMS"), "utf8").trim().split(/\r?\n/);
  const matching = lines.map((line) => line.match(/^([a-f0-9]{64}) {2}(.+)$/)).filter((match) => match?.[2] === filename);
  const artifact = join(directory, filename);
  const hash = createHash("sha256").update(readFileSync(artifact)).digest("hex");
  if (matching.length !== 1 || matching[0][1] !== hash) throw new Error("Release tarball checksum does not match SHA256SUMS");
  return artifact;
}

export function assertPackageFiles(files) {
  for (const { path } of files) {
    if (path.split("/").includes(".package-lock.json")) throw new Error(`Private or development file in package: ${path}`);
    if (path.startsWith("node_modules/")) continue;
    if (/(^|\/)(?:\.env(?:\..*)?|\.git|\.github|\.codex|\.agents|\.npmrc|test|tests|coverage|dist)(?:\/|$)/.test(path)) {
      throw new Error(`Private or development file in package: ${path}`);
    }
  }
}

function runNodeSync(stage, args, options) {
  console.log(`[package smoke] ${stage}`);
  try {
    return execFileSync(process.execPath, args, options);
  } catch (error) {
    const output = [error.stdout, error.stderr]
      .map((value) => Buffer.isBuffer(value) ? value.toString("utf8") : String(value || ""))
      .filter(Boolean)
      .map((value) => value.slice(-4000))
      .join("\n");
    throw new Error(`${stage} failed: ${error.message}${output ? `\n${output}` : ""}`, { cause: error });
  }
}

export async function packPackage(destination) {
  syncVersions();
  const cache = mkdtempSync(join(tmpdir(), "openweb-pack-cache-"));
  try {
    const [packed] = JSON.parse(await runNpm(["pack", "--ignore-scripts", "--json", "--pack-destination", destination], { cwd: ROOT, env: { ...process.env, npm_config_cache: cache } }));
    assertPackageFiles(packed.files);
    const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));
    const missing = Object.keys(pkg.dependencies || {}).filter((name) => !packed.bundled?.includes(name));
    if (missing.length) throw new Error(`Production dependencies must be bundled before packing: ${missing.join(", ")}`);
    return { ...packed, path: join(destination, packed.filename) };
  } finally { rmSync(cache, { recursive: true, force: true }); }
}

export async function initializeMCP(root, env, version) {
  const child = spawn(process.execPath, [join(root, "cli.js"), "mcp"], { cwd: root, env, stdio: ["pipe", "pipe", "pipe"] });
  let buffer = "";
  let errors = "";
  child.stderr.on("data", (data) => { errors = (errors + data).slice(-6000); });
  try {
    await new Promise((resolvePromise, reject) => {
      const timer = setTimeout(() => reject(new Error(`MCP handshake timed out: ${errors}`)), 10000);
      const fail = (error) => { clearTimeout(timer); reject(error); };
      child.once("error", fail);
      child.once("exit", (code) => fail(new Error(`MCP exited (${code}): ${errors}`)));
      child.stdout.on("data", (data) => {
        buffer += data;
        while (buffer.includes("\n")) {
          const end = buffer.indexOf("\n");
          const line = buffer.slice(0, end);
          buffer = buffer.slice(end + 1);
          let message;
          try { message = JSON.parse(line); } catch { fail(new Error(`Non-JSON MCP stdout: ${line}`)); return; }
          if (message.id === 1) {
            if (message.error || message.result?.serverInfo?.version !== version) {
              fail(new Error(`Invalid MCP initialize response: ${line}`)); return;
            }
            child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" })}\n`);
            child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list" })}\n`);
          } else if (message.id === 2) {
            if (!message.result?.tools?.length) { fail(new Error(`No MCP tools: ${line}`)); return; }
            clearTimeout(timer);
            resolvePromise();
          }
        }
      });
      child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "openweb-package-smoke", version: "1.0.0" } } })}\n`);
    });
  } finally {
    child.kill();
    if (child.exitCode === null && child.signalCode === null) await new Promise((resolvePromise) => child.once("exit", resolvePromise));
  }
}

export async function smokePackage(tarball) {
  const scratch = mkdtempSync(join(tmpdir(), "openweb package smoke "));
  try {
    const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));
    const home = join(scratch, "home");
    mkdirSync(home);
    const env = { ...process.env, HOME: home, USERPROFILE: home, APPDATA: join(home, "AppData", "Roaming"), XDG_CONFIG_HOME: join(home, ".config"), CODEX_HOME: join(home, ".codex"), OPENWEB_HOME: join(home, "state"), OPENWEB_AUTOSTART: "0", OPENWEB_NO_UPDATE_CHECK: "1", OPENWEB_WS_URL: "ws://127.0.0.1:1/ws", OPENWEB_TOKEN: "package-smoke-token", npm_config_cache: join(scratch, "npm-cache") };
    const artifact = tarball || (await packPackage(scratch)).path;
    const prefix = join(scratch, "installed");
    console.log("[package smoke] Install the release tarball offline");
    await runNpm(["install", "--prefix", prefix, "--offline", "--ignore-scripts", "--omit=dev", "--no-audit", "--no-fund", resolve(artifact)], { cwd: scratch, env });
    const installedRoot = join(prefix, "node_modules", ...pkg.name.split("/"));
    const version = runNodeSync("Installed CLI version", [join(installedRoot, "cli.js"), "--version"], { cwd: home, env, encoding: "utf8", timeout: 10000 });
    if (!version.includes(pkg.version)) throw new Error(`Installed CLI version mismatch: ${version}`);
    console.log("[package smoke] MCP initialize/tools/list");
    await initializeMCP(installedRoot, env, pkg.version);
    const setupOutput = runNodeSync("First persistent setup", [join(installedRoot, "cli.js"), "setup", "--agents", "codex,claude", "--no-start", "--wait", "0"], { cwd: home, env: { ...env, npm_config_offline: "true" }, timeout: 180000, encoding: "utf8" });
    const settings = JSON.parse(readFileSync(join(env.OPENWEB_HOME, "install.json"), "utf8"));
    const launcher = join(env.OPENWEB_HOME, "launcher.mjs");
    writeFileSync(join(env.OPENWEB_HOME, "install.json"), JSON.stringify({ ...settings, pinned: pkg.version }));
    runNodeSync("Repeat setup through the persistent launcher", [launcher, "setup", "--agents", "codex", "--no-start", "--wait", "0"], { cwd: home, env: { ...env, npm_config_offline: "true" }, timeout: 180000 });
    if (JSON.parse(readFileSync(join(env.OPENWEB_HOME, "install.json"), "utf8")).pinned !== pkg.version) throw new Error("Reconfiguring a client cleared the pinned version");
    let configs;
    try { configs = [join(home, ".codex", "config.toml"), join(home, ".claude.json")].map((path) => readFileSync(path, "utf8")); }
    catch (error) { throw new Error(`${error.message}\nSetup output:\n${setupOutput}`); }
    if (configs.some((text) => text.includes(installedRoot) || !text.includes("launcher.mjs"))) throw new Error("Setup registered a temporary package path");
    rmSync(prefix, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    const persistent = runNodeSync("Persistent launcher after source removal", [launcher, "--version"], { env, encoding: "utf8", timeout: 10000 });
    if (persistent.trim() !== `OpenWeb ${pkg.version}`) throw new Error("Persistent launcher broke after deleting the original installation");
    await initializeMCP(settings.root, env, pkg.version);
    console.log(`Packed package passed offline install, persistent setup, CLI and MCP initialize/tools/list on ${process.platform}/${process.arch}`);
  } finally {
    rmSync(scratch, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(resolve(process.argv[1]))).href) {
  Promise.resolve().then(() => {
    if (process.argv.length > 3) throw new Error("Use smoke-package.js [tarball|--release]");
    return smokePackage(process.argv[2] === "--release" ? getReleaseArtifact() : process.argv[2]);
  }).catch((error) => { console.error(error.message); process.exitCode = 1; });
}
