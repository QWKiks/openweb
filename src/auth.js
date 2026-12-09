// Local secrets shared by the daemon and its controllers. Node only.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { homedir } from "node:os";
import { join } from "node:path";

export const stateDir = () => process.env.OPENWEB_HOME || join(homedir(), ".config", "openweb");

function read(file) {
  try { return readFileSync(join(stateDir(), file), "utf8").trim(); } catch { return ""; }
}

function write(file, content) {
  mkdirSync(stateDir(), { recursive: true, mode: 0o700 });
  writeFileSync(join(stateDir(), file), content, { mode: 0o600 });
}

export function readToken() {
  return process.env.OPENWEB_TOKEN || read("token");
}

/** Returns the configured token, creating a random one on first run. */
export function ensureToken() {
  const existing = readToken();
  if (existing) return existing;
  const token = randomBytes(32).toString("hex");
  write("token", token);
  return token;
}

/**
 * Trust on first use: the first extension of each browser family to connect is remembered,
 * any other one is rejected. OPENWEB_EXTENSION_IDS (comma separated) overrides this.
 */
export function trustExtension(origin) {
  const { protocol, hostname } = new URL(origin);
  const allowed = process.env.OPENWEB_EXTENSION_IDS;
  if (allowed) return allowed.split(",").map((id) => id.trim()).includes(hostname);

  let pinned = {};
  try { pinned = JSON.parse(read("extensions.json")); } catch {}
  if (pinned[protocol]) return pinned[protocol] === hostname;
  write("extensions.json", JSON.stringify({ ...pinned, [protocol]: hostname }, null, 2));
  return true;
}
