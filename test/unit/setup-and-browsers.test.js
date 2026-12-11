import { describe, it, after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { usesEntrypoint } from "../../scripts/setup-mcp.js";
import { extensionVersion } from "../../scripts/version.js";

const root = (path) => fileURLToPath(new URL(`../../${path}`, import.meta.url));
const manifest = (path) => JSON.parse(readFileSync(root(path), "utf8"));

it("recognizes Windows Codex paths without double escaping or matching unrelated config fields", () => {
  const launcher = String.raw`C:\Users\Test User\AppData\Roaming\OpenWeb\launcher.mjs`;
  const toml = `mcp_servers.openweb]\ncommand = "node"\nargs = ${JSON.stringify([launcher, "mcp"])}\n`;
  assert.equal(usesEntrypoint(toml, launcher), true);
  assert.equal(usesEntrypoint({ args: [launcher, "mcp"] }, launcher), true);
  assert.equal(usesEntrypoint({ args: ["wrong.js"], env: { NOTE: launcher } }, launcher), false);
});

describe("setup-mcp writes each agent's own format", { skip: process.platform === "win32" }, () => {
  const home = mkdtempSync(join(tmpdir(), "openweb-setup-"));
  after(() => rmSync(home, { recursive: true, force: true }));
  const read = (path) => readFileSync(join(home, path), "utf8");
  const json = (path) => JSON.parse(read(path));
  const run = (...args) => execFileSync(process.execPath, [root("scripts/setup-mcp.js"), ...args], {
    env: { HOME: home, PATH: process.env.PATH }, encoding: "utf8",
  });

  it("keeps what is already there and replaces only its own entries", () => {
    mkdirSync(join(home, ".codex"), { recursive: true });
    writeFileSync(join(home, ".codex/config.toml"), 'model = "x"\n\n[mcp_servers.openweb]\ncommand = "old"\n\n[mcp_servers.openweb.env]\nOLD = "1"\n\n[profiles.p]\nmodel = "y"\n');
    run("codex", "agy", "opencode", "vscode", "zed", "gemini");

    const toml = read(".codex/config.toml");
    assert.match(toml, /model = "x"/);
    assert.match(toml, /\[profiles\.p\]/);
    assert.doesNotMatch(toml, /"old"|OLD/);
    assert.equal(toml.match(/\[mcp_servers\.openweb\]/g).length, 1);
    assert.ok(json(".gemini/config/mcp_config.json").mcpServers.openweb.args[0].endsWith("server.js"));
    assert.ok(json(".gemini/settings.json").mcpServers.openweb);
    assert.equal(json(".config/opencode/opencode.json").mcp.openweb.type, "local");
  });

  it("registers only the agent named, also when written as a flag", () => {
    const output = run("--claude");
    assert.match(output, /with 1 agents/);
    assert.equal(json(".claude.json").mcpServers.openweb.type, "stdio");
  });

  it("never rewrites a config it cannot parse", () => {
    writeFileSync(join(home, ".claude.json"), "{ // mine\n}");
    assert.throws(() => run("claude"));
    assert.equal(read(".claude.json"), "{ // mine\n}");
  });
});

describe("extension manifests", () => {
  it("Chrome build uses the same manifest as the unpacked folder", () => {
    assert.deepEqual(manifest("config/manifest.chrome.json"), manifest("manifest.json"));
    assert.equal(manifest("manifest.json").version, extensionVersion(manifest("package.json").version));
  });

  it("Firefox loads the background as a module and asks for no Chrome-only permissions", () => {
    const firefox = manifest("config/manifest.firefox.json");
    assert.equal(firefox.background.page, "background.html");
    assert.match(readFileSync(root("background.html"), "utf8"), /type="module" src="background\.js"/);
    for (const permission of ["debugger", "offscreen", "tabGroups"]) assert.ok(!firefox.permissions.includes(permission), permission);
    assert.equal(firefox.version, manifest("manifest.json").version);
  });

  it("imports the Firefox adapter before anything else in the background", () => {
    const first = readFileSync(root("background.js"), "utf8").match(/^import .*$/m)[0];
    assert.match(first, /firefox-debugger/);
  });

  it("has no inline script in extension pages", () => {
    for (const page of ["offscreen.html", "background.html", "popup/popup.html"]) {
      assert.doesNotMatch(readFileSync(root(page), "utf8"), /<script(?![^>]*\ssrc=)[^>]*>/, page);
    }
  });
});
