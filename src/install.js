import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync, renameSync, rmSync, realpathSync, cpSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { tmpdir } from "node:os";
import { execFileSync } from "node:child_process";
import { ROOT, PACKAGE } from "./metadata.js";
import { stateDir, stateFile, readState, writeState } from "./paths.js";
import { runNpm } from "./npm.js";
import { validateVersion } from "./updates.js";

export const launcherPath = () => stateFile("launcher.mjs");
export const extensionPath = () => stateFile("extensions");
const samePath = (a, b) => {
  try { return realpathSync(a) === realpathSync(b); } catch { return false; }
};

export function installationMethod(root = ROOT) {
  const settings = readState("install.json");
  if (settings?.root && samePath(settings.root, root)) return "managed";
  if (/[\\/](Cellar|Homebrew)[\\/]/i.test(root)) return "homebrew";
  if (existsSync(join(root, ".git"))) return "source";
  return "npm";
}

export async function packCurrent({ run = runNpm } = {}) {
  const temp = mkdtempSync(join(tmpdir(), "openweb-pack-"));
  try {
    const output = await run(["pack", "--ignore-scripts", "--json", "--pack-destination", temp], { cwd: ROOT });
    const [packed] = JSON.parse(output);
    if (!packed?.filename || packed.filename !== packed.filename.split(/[\\/]/).pop()) throw new Error("Unexpected npm pack filename");
    return { path: join(temp, packed.filename), cleanup: () => rmSync(temp, { recursive: true, force: true }) };
  } catch (error) { rmSync(temp, { recursive: true, force: true }); throw error; }
}

export async function installPackage(source, { expectedVersion, run = runNpm } = {}) {
  mkdirSync(stateFile("releases"), { recursive: true, mode: 0o700 });
  const stage = mkdtempSync(join(stateFile("releases"), "release-"));
  try {
    const args = ["install", "--prefix", stage, "--omit=dev", "--ignore-scripts", "--no-audit", "--no-fund", "--no-package-lock"];
    if (isAbsolute(source) && existsSync(source)) args.push("--offline");
    await run([...args, source], { cwd: stage });
    const root = join(stage, "node_modules", ...PACKAGE.name.split("/"));
    const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
    if (pkg.name !== PACKAGE.name || !validateVersion(pkg.version) || (expectedVersion && pkg.version !== expectedVersion)) throw new Error("Installed package identity/version does not match the requested release");
    for (const file of ["cli.js", "mcp/server.js", "src/daemon.js", "scripts/setup-mcp.js"]) {
      if (!existsSync(join(root, file))) throw new Error(`Installed package is missing ${file}`);
    }
    const version = execFileSync(process.execPath, [join(root, "cli.js"), "--version"], {
      env: { ...process.env, OPENWEB_NO_UPDATE_CHECK: "1" }, encoding: "utf8", timeout: 5000, windowsHide: true,
    }).trim();
    if (version !== `OpenWeb ${pkg.version}`) throw new Error("Installed CLI failed its version check");
    return { root: realpathSync(root), version: pkg.version };
  } catch (error) { rmSync(stage, { recursive: true, force: true }); throw error; }
}

export function activateInstall(root, channel = "stable", { pinned = null } = {}) {
  if (!["stable", "preview"].includes(channel)) throw new Error("Unknown update channel");
  const version = JSON.parse(readFileSync(join(root, "package.json"), "utf8")).version;
  const previous = readState("install.json");
  mkdirSync(stateDir(), { recursive: true, mode: 0o700 });
  const content = `import { readFileSync } from 'node:fs';\nimport { pathToFileURL } from 'node:url';\nimport { join } from 'node:path';\nconst settings = JSON.parse(readFileSync(${JSON.stringify(stateFile("install.json"))}, 'utf8'));\nprocess.env.OPENWEB_HOME = ${JSON.stringify(stateDir())};\nawait import(pathToFileURL(join(settings.root, 'cli.js')).href);\n`;
  const temporary = `${launcherPath()}.tmp-${process.pid}`;
  try {
    writeFileSync(temporary, content, { mode: 0o600 });
    renameSync(temporary, launcherPath());
    writeState("install.json", {
      root: realpathSync(root), version, channel, pinned,
      previous: previous?.root && !samePath(previous.root, root) ? { root: previous.root, version: previous.version, channel: previous.channel, pinned: previous.pinned || null } : previous?.previous || null,
    });
  } finally { rmSync(temporary, { force: true }); }
}

export function stageExtensions(root) {
  mkdirSync(stateDir(), { recursive: true, mode: 0o700 });
  const stage = mkdtempSync(stateFile(".extensions-"));
  const backup = `${stage}-previous`;
  try {
    for (const browser of ["chrome", "edge", "firefox"]) {
      execFileSync(process.execPath, [join(root, "scripts", "build.js"), browser], { cwd: root, stdio: "pipe", windowsHide: true });
      cpSync(join(root, "dist", browser), join(stage, browser), { recursive: true });
    }
  } catch (error) {
    rmSync(stage, { recursive: true, force: true });
    throw error;
  }
  let committed = false;
  let backedUp = false;
  return {
    commit() {
      if (existsSync(extensionPath())) { renameSync(extensionPath(), backup); backedUp = true; }
      try { renameSync(stage, extensionPath()); committed = true; }
      catch (error) { if (backedUp) { renameSync(backup, extensionPath()); backedUp = false; } throw error; }
    },
    rollback() {
      if (committed) rmSync(extensionPath(), { recursive: true, force: true });
      if (backedUp) { renameSync(backup, extensionPath()); backedUp = false; }
      committed = false;
    },
    finish({ success = false } = {}) {
      rmSync(stage, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
      if (success || !backedUp) {
        try { rmSync(backup, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch {}
      }
    },
  };
}

export function rollbackInstall() {
  const current = readState("install.json");
  const previous = current?.previous;
  if (!previous?.root || !existsSync(join(previous.root, "cli.js"))) throw new Error("No previous installation is available for rollback");
  activateInstall(previous.root, previous.channel, { pinned: previous.pinned });
  return previous;
}
