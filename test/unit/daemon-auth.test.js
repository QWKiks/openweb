import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import WebSocket from "ws";

const PORT = 18000 + (process.pid % 3000) * 2;
// never touch the real ~/.config/openweb
const HOME = mkdtempSync(join(tmpdir(), "openweb-test-"));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

describe("Daemon — roles and auth", () => {
  let daemon;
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
      env: { ...process.env, OPENWEB_PORT: String(PORT), OPENWEB_TOKEN: "secret", OPENWEB_HOME: HOME, OPENWEB_EXTENSION_IDS: "", RECORDING: "" },
      stdio: "ignore",
    });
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

    await send(anonymous, { type: "tool_result", responseToRequestId: "2", payload: { data: "forged" } });
    assert.equal(got(controller, "tool_result").length, 0);
    await send(ext, { type: "tool_result", responseToRequestId: "2", payload: { data: "real" } });
    assert.equal(got(controller, "tool_result")[0].payload.data, "real");
  });
});
