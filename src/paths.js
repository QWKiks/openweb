import { websocketURL } from "../lib/endpoint.js";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { randomUUID } from "node:crypto";

export function resolveStateDir({ home = homedir(), platform = process.platform, env = process.env } = {}) {
  if (env.OPENWEB_HOME) return resolve(env.OPENWEB_HOME);
  const legacy = join(home, ".config", "openweb");
  if (["token", "extensions.json", "install.json"].some((file) => existsSync(join(legacy, file)))) return legacy;
  if (platform === "darwin") return join(home, "Library", "Application Support", "OpenWeb");
  if (platform === "win32") return join(env.APPDATA || join(home, "AppData", "Roaming"), "OpenWeb");
  return join(env.XDG_CONFIG_HOME || join(home, ".config"), "openweb");
}

export const stateDir = () => resolveStateDir();
export const stateFile = (name) => join(stateDir(), name);
export function readState(name, fallback = null) {
  const path = stateFile(name);
  return existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : fallback;
}
export function writeState(name, value) {
  mkdirSync(stateDir(), { recursive: true, mode: 0o700 });
  const temp = stateFile(`.${name}-${randomUUID()}.tmp`);
  try {
    writeFileSync(temp, `${JSON.stringify(value, null, 2)}\n`, { flag: "wx", mode: 0o600 });
    renameSync(temp, stateFile(name));
  } finally { rmSync(temp, { force: true }); }
}

export function daemonURL() {
  return websocketURL(process.env.OPENWEB_WS_URL || `ws://127.0.0.1:${process.env.OPENWEB_PORT || "10086"}/ws`);
}
