import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { activateInstall } from "../../src/install.js";
import { transitionInstall } from "../../src/install-transition.js";
import { withInstallLock, withCurrentInstall, waitForInstall } from "../../src/install-lock.js";
import { readState, writeState } from "../../src/paths.js";

describe("installation transitions", () => {
  const home = mkdtempSync(join(tmpdir(), "openweb-transition-"));
  const saved = process.env.OPENWEB_HOME;
  let oldRoot, newRoot;
  const extension = join(home, "extension-marker");
  before(() => {
    process.env.OPENWEB_HOME = home;
    for (const [name, version] of [["old", "1.8.0"], ["new", "1.9.0-beta.1"]]) {
      const root = join(home, name);
      mkdirSync(root);
      writeFileSync(join(root, "package.json"), JSON.stringify({ version }));
      writeFileSync(join(root, "cli.js"), "");
      if (name === "old") oldRoot = root; else newRoot = root;
    }
  });
  after(() => { if (saved === undefined) delete process.env.OPENWEB_HOME; else process.env.OPENWEB_HOME = saved; rmSync(home, { recursive: true, force: true }); });
  const reset = () => { activateInstall(oldRoot, "stable", { pinned: "1.8.0" }); writeFileSync(extension, "old"); return readState("install.json"); };
  const stage = () => ({ commit: () => writeFileSync(extension, "new"), rollback: () => writeFileSync(extension, "old"), finish() {} });

  it("keeps active runtime and extension untouched on authentication/stop failures", async () => {
    for (const failure of ["status", "stop"]) {
      const previous = reset();
      await assert.rejects(() => transitionInstall(newRoot, "preview", {
        stage,
        status: async () => { if (failure === "status") throw new Error("Wrong token"); return { version: "1.8.0" }; },
        stop: async () => { throw new Error("Legacy daemon cannot stop"); },
        ensure: async () => assert.fail("must not start"),
      }), /token|cannot stop/);
      assert.deepEqual(readState("install.json"), previous);
      assert.equal(readFileSync(extension, "utf8"), "old");
    }
  });
  it("restores the prior root, pin and extension if the new daemon cannot start", async () => {
    const previous = reset();
    const restarts = [];
    await assert.rejects(() => transitionInstall(newRoot, "preview", {
      stage, status: async () => ({ version: "1.8.0" }), stop: async () => {},
      ensure: async ({ root }) => { restarts.push(root); if (root === newRoot) throw new Error("New daemon failed"); },
    }), /New daemon failed/);
    assert.deepEqual(readState("install.json"), previous);
    assert.equal(readFileSync(extension, "utf8"), "old");
    assert.deepEqual(restarts, [newRoot, previous.root]);
  });
  it("serializes concurrent setup/update operations and permits the lock owner to start", async () => {
    const events = [];
    await Promise.all([1, 2].map((number) => withInstallLock(async () => {
      events.push(`start${number}`);
      await waitForInstall(process.pid, 50);
      await new Promise((resolve) => setTimeout(resolve, 20));
      events.push(`end${number}`);
    })));
    assert.deepEqual(events, ["start1", "end1", "start2", "end2"]);
  });
  it("refuses a stale queued operation after another updater selects a different root", async () => {
    const previous = reset();
    let release, entered;
    const gate = new Promise((resolve) => { release = resolve; });
    const locked = new Promise((resolve) => { entered = resolve; });
    const first = withInstallLock(async () => { entered(); await gate; writeState("install.json", { ...previous, root: newRoot }); });
    await locked;
    let executed = false;
    const queued = withCurrentInstall(() => { executed = true; });
    release();
    await first;
    await assert.rejects(() => queued, /installation changed/i);
    assert.equal(executed, false);
    assert.equal(readState("install.json").root, newRoot);
  });
  it("does not remove an abandoned lock or a lock whose ownership changed", async () => {
    const lock = join(home, "install.lock");
    mkdirSync(lock);
    writeFileSync(join(lock, "owner.json"), JSON.stringify({ pid: 2147483647, id: "abandoned" }));
    await assert.rejects(() => waitForInstall(undefined, 20), /lock needs recovery/);
    assert.ok(existsSync(lock));
    rmSync(lock, { recursive: true });
    await withInstallLock(async () => writeFileSync(join(lock, "owner.json"), JSON.stringify({ pid: process.pid, id: "replacement" })));
    assert.ok(existsSync(lock));
    rmSync(lock, { recursive: true });
  });
  it("preserves a stopped daemon on update and reuses a compatible legacy daemon during setup", async () => {
    reset();
    await transitionInstall(newRoot, "preview", { stage, status: async () => { throw Object.assign(new Error("absent"), { code: "ECONNREFUSED" }); }, stop: async () => assert.fail("was stopped"), ensure: async () => assert.fail("must stay stopped") });
    reset();
    await transitionInstall(newRoot, "preview", { mode: "ensure", stage, status: async () => ({ version: "legacy" }), stop: async () => assert.fail("legacy daemon must be reused"), ensure: async () => assert.fail("already ready") });
  });
});
