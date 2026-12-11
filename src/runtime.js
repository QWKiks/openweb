import { spawn } from "node:child_process";
import { mkdirSync, openSync, closeSync } from "node:fs";
import { join } from "node:path";
import { ROOT } from "./metadata.js";
import { stateDir, stateFile, daemonURL, readState } from "./paths.js";
import { waitForInstall } from "./install-lock.js";
import { ensureToken } from "./auth.js";
import { connectController } from "./controller-client.js";

export async function daemonStatus(options) {
  const client = await connectController(options);
  try { return client.status; } finally { client.close(); }
}

export async function ensureDaemon({ url = daemonURL(), start = true, timeout = 5000, root, lockOwner } = {}) {
  await waitForInstall(lockOwner);
  root ||= readState("install.json")?.root || ROOT;
  ensureToken();
  try { return await daemonStatus({ url }); }
  catch (error) {
    // A reachable daemon with the wrong identity/token must never be replaced.
    if (error.code !== "ECONNREFUSED" || !start) throw error;
  }
  const endpoint = new URL(url);
  if (endpoint.protocol !== "ws:" || endpoint.hostname !== "127.0.0.1" || endpoint.pathname !== "/ws") throw new Error("Automatic startup is only available for ws://127.0.0.1:<port>/ws. Start your custom daemon separately.");
  mkdirSync(stateDir(), { recursive: true, mode: 0o700 });
  const log = openSync(stateFile("daemon.log"), "a", 0o600);
  let child;
  let spawnError;
  try {
    child = spawn(process.execPath, [join(root, "src", "daemon.js")], {
      cwd: root, env: { ...process.env, OPENWEB_HOME: stateDir(), OPENWEB_PORT: endpoint.port || "10086" },
      detached: true, windowsHide: true, stdio: ["ignore", log, log],
    });
    child.on("error", (error) => { spawnError = error; });
    child.unref();
  } finally { closeSync(log); }
  const until = Date.now() + timeout;
  do {
    if (spawnError) throw spawnError;
    await new Promise((resolve) => setTimeout(resolve, 100));
    try { return await daemonStatus({ url, timeout: 500 }); }
    catch (error) { if (!["ECONNREFUSED", "TIMEOUT"].includes(error.code)) throw error; }
  } while (Date.now() < until);
  throw new Error(`Daemon did not become ready. See ${stateFile("daemon.log")}`);
}

export async function stopDaemon({ url = daemonURL() } = {}) {
  if (new URL(url).hostname !== "127.0.0.1") throw new Error("Stop a remote/custom daemon on its host");
  let client;
  try { client = await connectController({ url }); }
  catch (error) { if (error.code === "ECONNREFUSED") return false; throw error; }
  try { await client.shutdown(); } finally { client.close(); }
  for (let i = 0; i < 50; i++) {
    await new Promise((resolve) => setTimeout(resolve, 100));
    try { await daemonStatus({ url, timeout: 300 }); }
    catch (error) { if (error.code === "ECONNREFUSED") return true; }
  }
  throw new Error("Daemon did not stop in time");
}
