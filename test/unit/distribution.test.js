import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { getUpdate, compareVersions } from "../../src/updates.js";
import { resolveStateDir } from "../../src/paths.js";
import { protocolError } from "../../lib/protocol.js";

describe("distribution versions", () => {
  it("orders numeric prerelease identifiers and ignores build metadata", () => {
    assert.equal(compareVersions("1.8.0-beta.10", "1.8.0-beta.2"), 1);
    assert.equal(compareVersions("1.8.0", "1.8.0-rc.1"), 1);
    assert.equal(compareVersions("1.8.0+build.2", "1.8.0+build.1"), 0);
  });
  it("resolves distinct stable/preview tags and refuses a prerelease tagged latest", async () => {
    const fetchImpl = async () => ({ ok: true, json: async () => ({ "dist-tags": { latest: "1.8.0", next: "1.9.0-beta.10" } }) });
    assert.equal((await getUpdate({ current: "1.7.2", channel: "stable", fetchImpl, cache: false })).latest, "1.8.0");
    assert.equal((await getUpdate({ current: "1.9.0-beta.2", channel: "preview", fetchImpl, cache: false })).available, true);
    const invalid = await getUpdate({ fetchImpl: async () => ({ ok: true, json: async () => ({ "dist-tags": { latest: "1.9.0-beta.1" } }) }), cache: false });
    assert.match(invalid.error, /stable|prerelease/i);
  });
  it("does not report an offline/invalid registry as up to date", async () => {
    for (const fetchImpl of [async () => { throw new Error("offline"); }, async () => ({ ok: true, json: async () => ({ "dist-tags": { latest: "$(whoami)" } }) })]) {
      const result = await getUpdate({ fetchImpl, cache: false });
      assert.equal(result.available, null);
      assert.ok(result.error);
    }
  });
  it("rejects unknown channels and non-semver requested versions before fetching", async () => {
    const fetchImpl = () => { assert.fail("must not fetch"); };
    await assert.rejects(() => getUpdate({ channel: "nightly", fetchImpl }), /channel/i);
    await assert.rejects(() => getUpdate({ version: "--ignore-scripts", fetchImpl }), /version/i);
  });
});

describe("runtime state and compatibility", () => {
  it("uses native OS locations and honors an existing legacy installation", () => {
    const home = mkdtempSync(join(tmpdir(), "openweb-paths-"));
    try {
      assert.equal(resolveStateDir({ home, platform: "win32", env: { APPDATA: join(home, "roaming") } }), join(home, "roaming", "OpenWeb"));
      assert.equal(resolveStateDir({ home, platform: "darwin", env: {} }), join(home, "Library", "Application Support", "OpenWeb"));
      assert.equal(resolveStateDir({ home, platform: "linux", env: { XDG_CONFIG_HOME: join(home, "xdg") } }), join(home, "xdg", "openweb"));
      const legacy = join(home, ".config", "openweb");
      mkdirSync(legacy, { recursive: true });
      writeFileSync(join(legacy, "token"), "existing");
      assert.equal(resolveStateDir({ home, platform: "darwin", env: {} }), legacy);
      assert.equal(resolveStateDir({ home, platform: "darwin", env: { OPENWEB_HOME: join(home, "custom") } }), join(home, "custom"));
    } finally { rmSync(home, { recursive: true, force: true }); }
  });
  it("accepts legacy protocol 1 and compatible application versions", () => {
    assert.equal(protocolError({ version: "1.6.2" }), null);
    assert.equal(protocolError({ version: "1.9.0-beta.1", protocolVersion: 1 }), null);
    assert.match(protocolError({ version: "2.0.0", protocolVersion: 2 }), /incompatible/i);
    assert.match(protocolError({ protocolVersion: "1" }), /incompatible/i);
  });
});
