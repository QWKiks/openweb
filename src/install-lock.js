import { mkdirSync, readFileSync, writeFileSync, rmSync, statSync, renameSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { stateDir, stateFile, readState } from "./paths.js";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
function owner() {
  const path = stateFile("install.lock");
  try {
    const data = JSON.parse(readFileSync(join(path, "owner.json"), "utf8"));
    if (!Number.isSafeInteger(data.pid) || data.pid <= 0) throw new Error("Invalid lock owner");
    try { process.kill(data.pid, 0); } // Probe liveness only; never signal a peer-supplied PID.
    catch (error) { if (error.code === "ESRCH") throw new Error("Abandoned installation lock"); }
    return data.pid;
  } catch (error) {
    if (error.code === "ENOENT") {
      try {
        if (Date.now() - statSync(path).mtimeMs > 30000) throw new Error("Unfinished installation lock");
        return -1;
      } catch (missing) { if (missing.code === "ENOENT") return null; }
    }
    throw new Error(`Installation lock needs recovery. Check that no installer is running, then remove ${path} and retry.`);
  }
}

export async function waitForInstall(lockOwner, timeout = 30000) {
  const until = Date.now() + timeout;
  while (true) {
    const pid = owner();
    if (!pid || pid === lockOwner) return;
    if (Date.now() >= until) throw new Error("Another OpenWeb installation/update is still running. Retry after it finishes.");
    await sleep(100);
  }
}

export async function withInstallLock(action) {
  mkdirSync(stateDir(), { recursive: true, mode: 0o700 });
  const until = Date.now() + 30000;
  while (true) {
    try { mkdirSync(stateFile("install.lock")); break; }
    catch (error) {
      if (error.code !== "EEXIST") throw error;
      owner();
      if (Date.now() >= until) throw new Error("Another OpenWeb installation/update is still running. Retry after it finishes.");
      await sleep(100);
    }
  }
  const id = randomUUID();
  try {
    writeFileSync(stateFile("install.lock/owner.tmp"), JSON.stringify({ pid: process.pid, id }), { flag: "wx", mode: 0o600 });
    renameSync(stateFile("install.lock/owner.tmp"), stateFile("install.lock/owner.json"));
    return await action();
  } finally {
    try {
      if (JSON.parse(readFileSync(stateFile("install.lock/owner.json"), "utf8")).id === id) rmSync(stateFile("install.lock"), { recursive: true, force: true });
    } catch (error) { if (error.code !== "ENOENT") throw error; }
  }
}

export async function withCurrentInstall(action, expected = readCurrent()) {
  return withInstallLock(async () => {
    if (JSON.stringify(readCurrent()) !== JSON.stringify(expected)) throw new Error("OpenWeb installation changed while waiting. Rerun this command to use the current installation.");
    return action();
  });
}

const readCurrent = () => readState("install.json");
