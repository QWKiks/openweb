import { rmSync } from "node:fs";
import { readState, writeState, stateFile, daemonURL } from "./paths.js";
import { activateInstall, stageExtensions, launcherPath } from "./install.js";
import { daemonStatus, ensureDaemon, stopDaemon } from "./runtime.js";
import { ROOT } from "./metadata.js";

// Caller holds install.lock. Stage all files before touching a running installation.
export async function transitionInstall(root, channel, { pinned = null, mode = "preserve", status = daemonStatus, stop = stopDaemon, ensure = ensureDaemon, stage = stageExtensions } = {}) {
  const previous = readState("install.json");
  const staged = stage(root);
  let running = null;
  let stopped = false;
  let activated = false;
  let success = false;
  let shouldStart = false;
  try {
    if (mode !== "skip") {
      try { running = await status(); }
      catch (error) { if (error.code !== "ECONNREFUSED") throw error; }
      const local = new URL(daemonURL()).hostname === "127.0.0.1";
      const sameRuntime = previous?.root === root;
      const reuse = running && (sameRuntime || !local || (mode === "ensure" && !running.capabilities?.shutdown));
      if (running && !reuse) { await stop(); stopped = true; }
      shouldStart = stopped || (!running && mode === "ensure");
    }
    activateInstall(root, channel, { pinned });
    activated = true;
    staged.commit();
    if (shouldStart) await ensure({ root, lockOwner: process.pid });
    success = true;
  } catch (error) {
    if (activated) {
      // Stop only via this daemon's authenticated control channel; never trust a returned PID.
      if (shouldStart) { try { await stop(); } catch {} }
      if (previous) writeState("install.json", previous);
      else { rmSync(stateFile("install.json"), { force: true }); rmSync(launcherPath(), { force: true }); }
      staged.rollback();
    }
    if (stopped) {
      try { await ensure({ root: previous?.root || ROOT, lockOwner: process.pid }); }
      catch (restore) { error.message += `; previous daemon could not restart: ${restore.message}`; }
    }
    throw error;
  } finally { staged.finish({ success }); }
}
