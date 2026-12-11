import { describe, it, after, before } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, readFileSync, mkdirSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { PACKAGE, ROOT } from "../../src/metadata.js";
import { installPackage, activateInstall, rollbackInstall, launcherPath } from "../../src/install.js";
import { readState } from "../../src/paths.js";
import { getUpdate } from "../../src/updates.js";

describe("persistent installation", () => {
  const home = mkdtempSync(join(tmpdir(), "openweb-install-test-"));
  const saved = process.env.OPENWEB_HOME;
  before(() => { process.env.OPENWEB_HOME = home; });
  after(() => { if (saved === undefined) delete process.env.OPENWEB_HOME; else process.env.OPENWEB_HOME = saved; rmSync(home, { recursive: true, force: true }); });
  const install = (version, name = PACKAGE.name, source = "fixture.tgz", onArgs = () => {}) => installPackage(source, { expectedVersion: version, run: async (args, { cwd }) => {
    onArgs(args);
    const root = join(cwd, "node_modules", ...PACKAGE.name.split("/"));
    for (const dir of ["mcp", "src", "scripts"]) mkdirSync(join(root, dir), { recursive: true });
    writeFileSync(join(root, "package.json"), JSON.stringify({ name, version, type: "module" }));
    writeFileSync(join(root, "cli.js"), `console.log('OpenWeb ${version}');`);
    for (const file of ["mcp/server.js", "src/daemon.js", "scripts/setup-mcp.js"]) writeFileSync(join(root, file), "");
  } });

  it("keeps a stable launcher through upgrades and rolls back without source files", async () => {
    const first = await install("1.8.0");
    activateInstall(first.root, "stable");
    const launcher = launcherPath();
    const second = await install("1.9.0-beta.2");
    activateInstall(second.root, "preview", { pinned: second.version });
    assert.equal(launcherPath(), launcher);
    assert.equal(readState("install.json").previous.root, first.root);
    assert.equal(execFileSync(process.execPath, [launcher, "--version"], { encoding: "utf8" }).trim(), "OpenWeb 1.9.0-beta.2");
    assert.equal(rollbackInstall().version, "1.8.0");
    assert.equal(execFileSync(process.execPath, [launcher, "--version"], { encoding: "utf8" }).trim(), "OpenWeb 1.8.0");
  });
  it("does not replace the active installation on install failure or wrong package identity", async () => {
    const settings = readState("install.json");
    await assert.rejects(() => installPackage("bad.tgz", { run: async () => { throw new Error("offline"); } }), /offline/);
    await assert.rejects(() => install("1.8.0", "someone-else"), /identity/);
    assert.deepEqual(readState("install.json"), settings);
    assert.ok(existsSync(settings.root));
  });
  it("installs a local release archive without contacting the registry", async () => {
    const tarball = join(home, "openweb-local.tgz");
    writeFileSync(tarball, "fixture");
    let args;
    await install("1.8.0", PACKAGE.name, tarball, (installArgs) => { args = installArgs; });
    assert.ok(args.includes("--offline"));
  });
  it("caches registry checks separately for stable and preview", async () => {
    let requests = 0;
    const fetchImpl = async () => { requests++; return { ok: true, json: async () => ({ "dist-tags": { latest: "1.8.0", next: "1.9.0-beta.1" } }) }; };
    await getUpdate({ fetchImpl });
    assert.equal((await getUpdate({ fetchImpl })).cached, true);
    assert.equal(requests, 1);
    assert.equal((await getUpdate({ channel: "preview", fetchImpl })).latest, "1.9.0-beta.1");
    assert.equal(requests, 2);
  });
});

describe("CLI validation", () => {
  it("reports the version offline and rejects invalid commands/options", () => {
    const run = (...args) => spawnSync(process.execPath, [join(ROOT, "cli.js"), ...args], { encoding: "utf8", env: { ...process.env, OPENWEB_NO_UPDATE_CHECK: "1" }, timeout: 5000 });
    const version = run("--version");
    assert.equal(version.status, 0, version.stderr);
    assert.equal(version.stdout.trim(), `OpenWeb ${PACKAGE.version}`);
    for (const args of [["unknown"], ["doctor", "--unknown"], ["setup", "--wait", "NaN"], ["setup", "--agents", "unknown"], ["update", "--channel", "nightly"], ["update", "--rollback", "--version", "1.8.0"]]) {
      assert.equal(run(...args).status, 1, args.join(" "));
    }
  });
});
