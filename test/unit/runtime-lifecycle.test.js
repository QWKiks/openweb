import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import WebSocket from "ws";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { ROOT } from "../../src/metadata.js";
import { ensureDaemon, daemonStatus, stopDaemon } from "../../src/runtime.js";
import { connectController } from "../../src/controller-client.js";
import { diagnose } from "../../src/doctor.js";

describe("authenticated daemon lifecycle", () => {
  const home = mkdtempSync(join(tmpdir(), "openweb-lifecycle-"));
  const port = 27000 + (process.pid % 10000) * 2;
  const saved = { ...process.env };
  let browser;
  let browserResult = { success: true, tabs: [{ id: 1, title: "Fixture", url: "https://example.com" }] };
  let pid;
  before(async () => {
    Object.assign(process.env, { OPENWEB_HOME: home, OPENWEB_PORT: String(port), OPENWEB_TOKEN: "runtime-test-token", OPENWEB_NO_UPDATE_CHECK: "1", OPENWEB_EXTENSION_IDS: "test-extension" });
    delete process.env.OPENWEB_WS_URL;
    const statuses = await Promise.all(Array.from({ length: 4 }, () => ensureDaemon()));
    pid = statuses[0].pid;
    assert.ok(statuses.every((status) => status.pid === pid));
  });
  after(async () => {
    browser?.terminate();
    try { await stopDaemon(); } finally {
      for (const key of Object.keys(process.env)) if (!(key in saved)) delete process.env[key];
      Object.assign(process.env, saved);
      rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    }
  });
  it("rejects wrong auth and refuses to replace an authenticated daemon", async () => {
    await assert.rejects(() => connectController({ token: "wrong" }), /token/i);
    process.env.OPENWEB_TOKEN = "wrong";
    try { await assert.rejects(() => ensureDaemon(), /token/i); }
    finally { process.env.OPENWEB_TOKEN = "runtime-test-token"; }
    assert.equal((await daemonStatus()).pid, pid);
  });
  it("reports no browser as not ready", async () => {
    const report = await diagnose();
    assert.equal(report.ok, false);
    assert.equal(report.checks.find((check) => check.name === "Extension").ok, false);
    assert.equal(report.checks.find((check) => check.name === "Browser request").ok, false);
  });
  it("refuses an incompatible extension before allowing tool routing", async () => {
    const incompatible = new WebSocket(`ws://127.0.0.1:${port}/ws`, { origin: "chrome-extension://test-extension" });
    incompatible.on("error", () => {});
    await new Promise((resolve) => incompatible.once("open", resolve));
    const response = new Promise((resolve) => incompatible.once("message", (data) => resolve(JSON.parse(data))));
    incompatible.send(JSON.stringify({ type: "hello", payload: { protocolVersion: 2 } }));
    assert.equal((await response).type, "hello_nack");
    incompatible.terminate();
    assert.equal((await daemonStatus()).browsers.length, 0);
  });
  it("completes an authenticated browser roundtrip and MCP call without stdout noise", async () => {
    browser = new WebSocket(`ws://127.0.0.1:${port}/ws`, { origin: "chrome-extension://test-extension" });
    browser.on("error", () => {});
    await new Promise((resolve) => browser.once("open", resolve));
    const ready = new Promise((resolve) => browser.once("message", resolve));
    browser.send(JSON.stringify({ type: "hello", payload: { extensionVersion: "1.8.0-beta.1", protocolVersion: 1, browserId: "chrome" } }));
    await ready;
    browser.on("message", (raw) => {
      const message = JSON.parse(raw);
      if (message.type === "tool_call") browser.send(JSON.stringify({ type: "tool_result", responseToRequestId: message.requestId, payload: { data: browserResult } }));
      if (message.type === "ping") browser.send(JSON.stringify({ type: "pong" }));
    });
    const client = await connectController();
    try { assert.equal((await client.call("list_tabs")).tabs[0].title, "Fixture"); }
    finally { client.close(); }
    // Test only browser checks here: this temporary state has no user client configs.
    const report = await diagnose();
    assert.ok(report.checks.filter((check) => ["Daemon", "Extension", "Browser request"].includes(check.name)).every((check) => check.ok));
    const transport = new StdioClientTransport({ command: process.execPath, args: [join(ROOT, "cli.js"), "mcp"], env: { ...process.env, OPENWEB_AUTOSTART: "1" }, stderr: "pipe" });
    const mcp = new Client({ name: "runtime-test", version: "1" });
    try {
      await mcp.connect(transport);
      const result = await mcp.callTool({ name: "list_tabs", arguments: {} });
      assert.equal(result.isError, undefined);
      assert.match(JSON.stringify(result), /Fixture/);
    } finally { await mcp.close(); }
  });
  it("rejects malformed browser results", async () => {
    browserResult = null;
    try {
      const report = await diagnose();
      assert.equal(report.checks.find((check) => check.name === "Browser request").ok, false);
    } finally { browserResult = { success: true, tabs: [] }; }
  });
  it("keeps the daemon stopped while an idle MCP reconnects, and starts it only on a new tool call", async () => {
    const transport = new StdioClientTransport({ command: process.execPath, args: [join(ROOT, "cli.js"), "mcp"], env: { ...process.env, OPENWEB_AUTOSTART: "1" }, stderr: "pipe" });
    const mcp = new Client({ name: "stop-test", version: "1" });
    try {
      await mcp.connect(transport);
      await mcp.callTool({ name: "list_tabs", arguments: {} });
      await stopDaemon();
      await new Promise((resolve) => setTimeout(resolve, 1500));
      await assert.rejects(() => daemonStatus(), { code: "ECONNREFUSED" });
      // Browser is disconnected after stopping; a new request starts a daemon but
      // reports the missing browser instead of claiming successful execution.
      const result = await mcp.callTool({ name: "list_tabs", arguments: {} });
      assert.equal(result.isError, true);
      assert.ok((await daemonStatus()).pid);
    } finally { await mcp.close(); }
  });
});
