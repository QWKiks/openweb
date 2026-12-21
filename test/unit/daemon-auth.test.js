import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import WebSocket from "ws";

const PORT = 18000 + (process.pid % 3000) * 2;
// never touch the real ~/.config/openweb
const HOME = mkdtempSync(join(tmpdir(), "openweb-test-"));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

describe("Daemon — roles and auth", () => {
  let daemon;
  let logs = "";
  const sockets = [];

  async function connect(options) {
    const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws`, options);
    ws.inbox = [];
    ws.on("message", (m) => ws.inbox.push(JSON.parse(m)));
    await new Promise((resolve, reject) => ws.once("open", resolve).once("error", reject));
    sockets.push(ws);
    return ws;
  }
  const send = async (ws, msg) => { ws.send(JSON.stringify(msg)); await sleep(100); };
  const got = (ws, type) => ws.inbox.filter((m) => m.type === type);
  const call = (id) => ({ type: "tool_call", requestId: id, payload: { name: "cookie", args: {} } });

  before(async () => {
    const script = fileURLToPath(new URL("../../src/daemon.js", import.meta.url));
    daemon = spawn(process.execPath, [script], {
      env: { ...process.env, OPENWEB_PORT: String(PORT), OPENWEB_TOKEN: "secret", OPENWEB_HOME: HOME, OPENWEB_EXTENSION_IDS: "", RECORDING: "1", RECORD_DIR: HOME },
      stdio: ["ignore", "pipe", "pipe"],
    });
    for (const stream of [daemon.stdout, daemon.stderr]) stream.on("data", chunk => { logs += chunk; });
    const until = Date.now() + 8000;
    while (true) {
      try {
        const response = await fetch(`http://127.0.0.1:${PORT + 1}/health`, { signal: AbortSignal.timeout(200) });
        if (response.ok) break;
      } catch {}
      if (daemon.exitCode !== null || Date.now() >= until) throw new Error("Test daemon did not start");
      await sleep(50);
    }
  });
  after(() => { sockets.forEach((s) => s.close()); daemon.kill(); rmSync(HOME, { recursive: true, force: true }); });

  it("enforces roles, token and origin", async () => {
    const ext = await connect({ origin: "chrome-extension://abc" });
    await send(ext, { type: "hello", payload: {} });

    const anonymous = await connect();
    await send(anonymous, call("1"));
    assert.equal(got(ext, "tool_call").length, 0);

    const sandboxed = await connect({ origin: "null" });
    await send(sandboxed, { type: "register", token: "secret" });
    assert.equal(got(sandboxed, "register_ack").length, 0);

    for (const options of [undefined, { origin: "chrome-extension://other" }]) {
      const impostor = await connect(options);
      await send(impostor, { type: "hello", payload: {} });
      assert.equal(got(impostor, "hello_ack").length, 0);
    }

    const wrongToken = await connect();
    await send(wrongToken, { type: "register", token: "guess" });
    assert.equal(got(wrongToken, "register_ack").length, 0);

    const controller = await connect();
    await send(controller, { type: "register", token: "secret" });
    assert.equal(got(controller, "register_ack").length, 1);
    await send(controller, call("2"));
    assert.equal(got(ext, "tool_call").length, 1);

    const other = await connect();
    await send(other, { type: "register", token: "secret" });
    await send(other, call("2"));
    assert.match(got(other, "tool_result")[0].payload.error, /already in progress/);
    assert.equal(got(ext, "tool_call").length, 1);

    await send(anonymous, { type: "tool_result", responseToRequestId: "2", payload: { data: "forged" } });
    assert.equal(got(controller, "tool_result").length, 0);
    await send(ext, { type: "tool_result", responseToRequestId: "2", payload: { data: "real" } });
    assert.equal(got(controller, "tool_result")[0].payload.data, "real");
    assert.equal(got(other, "tool_result").length, 1);
  });

  it("only relays normal tab invalidations and keeps private data out of logs and recordings", async () => {
    const controller = await connect();
    await send(controller, { type: "register", token: "secret" });
    const marker = "https://private-marker.test/";
    for (const [id, allowRecording] of [["legacy", undefined], ["private", false], ["normal", true]]) {
      const ext = await connect({ origin: "moz-extension://privacy-test" });
      await send(ext, { type: "hello", payload: { browserId: id, allowRecording } });
      assert.equal(got(ext, "hello_ack").length, 1);
      if (id === "legacy") {
        await send(ext, { type: "page_changed", url: marker, title: marker });
        await send(ext, { type: "invalid", url: marker });
        ext.send("invalid JSON " + marker);
        await send(controller, { type: "page_changed" });
        assert.deepEqual(got(controller, "page_changed"), []);
        await send(ext, { type: "page_changed" });
        assert.deepEqual(got(controller, "page_changed"), [{ type: "page_changed" }]);
      }
      const value = allowRecording ? "ordinary-marker" : marker;
      const args = { _browserId: id, url: value };
      await send(controller, { type: "tool_call", requestId: id, payload: { name: "navigate", args } });
      assert.equal(got(ext, "tool_call").length, 1);
      const payload = id === "legacy" ? { error: value } : { data: { url: value } };
      await send(ext, { type: "tool_result", responseToRequestId: id, payload });
      const response = got(controller, "tool_result").at(-1);
      assert.deepEqual(response.payload, payload);
      assert.equal(response.allowRecording, allowRecording === true);
    }
    const recording = readdirSync(HOME).find(n => n.endsWith(".jsonl"));
    const text = readFileSync(join(HOME, recording), "utf8");
    assert.match(text, /ordinary-marker/);
    assert.doesNotMatch(text, /private-marker/);
    assert.doesNotMatch(logs, /private-marker/);
  });
});
