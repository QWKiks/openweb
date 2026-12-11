// Local secrets shared by the daemon and its controllers. Node only.
import { readFileSync, writeFileSync, mkdirSync, linkSync, rmSync } from "node:fs";
import { randomBytes, randomUUID } from "node:crypto";
import { join } from "node:path";
import { stateDir } from "./paths.js";

export { stateDir } from "./paths.js";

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
  mkdirSync(stateDir(), { recursive: true, mode: 0o700 });
  const temp = join(stateDir(), `.token-${randomUUID()}`);
  try {
    writeFileSync(temp, token, { flag: "wx", mode: 0o600 });
    try { linkSync(temp, join(stateDir(), "token")); }
    catch (error) { if (error.code !== "EEXIST") throw error; }
    const saved = readToken();
    if (!saved) throw new Error("OpenWeb token file is empty. Remove it and run setup again.");
    return saved;
  } finally { rmSync(temp, { force: true }); }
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
