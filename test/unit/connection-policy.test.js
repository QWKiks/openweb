import { it } from "node:test";
import assert from "node:assert/strict";
import { websocketURL } from "../../lib/endpoint.js";
import { assertMockHeader, mergeMockHeaders } from "../../lib/response-headers.js";
import { daemonURL } from "../../src/paths.js";
import { connectController } from "../../src/controller-client.js";

it("allows loopback WebSockets and TLS endpoints", () => {
  for (const host of ["127.0.0.1", "127.1.2.3", "[::1]", "localhost"]) {
    const url = `ws://${host}:10086/ws`;
    assert.equal(websocketURL(url), url);
  }
  assert.equal(websocketURL("WSS://Example.org:443/ws"), "wss://example.org/ws");
});

it("rejects insecure, misleading and malformed endpoints before a controller opens a socket", async () => {
  for (const url of [
    "ws://localhost.example.org/ws", "ws://127.0.0.1@example.org", "ws://127.0.0.1.example.org/",
    "ws://[::ffff:192.168.1.1]/", "ws://0.0.0.0", "ws://192.168.1.1", "ws://example.org",
    "ws://user:pass@localhost", "wss://user@example.org", "ws://localhost/#", "http://localhost",
    "ws://localhost:65536", "ws://local\nhost", "ws:////localhost", null,
  ]) assert.throws(() => websocketURL(url), /loopback/);
  const old = process.env.OPENWEB_WS_URL;
  try {
    process.env.OPENWEB_WS_URL = "ws://example.org";
    assert.throws(daemonURL, /loopback/);
    await assert.rejects(connectController({ url: "ws://example.org", token: "test" }), /loopback/);
  } finally {
    if (old === undefined) delete process.env.OPENWEB_WS_URL;
    else process.env.OPENWEB_WS_URL = old;
  }
});

it("rejects unsafe connections on test, save, hot reload and session or persistent reconnect", async () => {
  const event = { addListener() {} };
  const writes = [];
  let session = {};
  const unsafe = "ws://remote.test/ws";
  const storage = {
    session: { get: async () => session, set: async (value) => writes.push(value) },
    local: { get: async () => ({ local_url: unsafe }), set: async (value) => writes.push(value) },
  };
  globalThis.chrome = {
    tabs: { onRemoved: event, onUpdated: event }, debugger: { onDetach: event, onEvent: event }, storage,
  };
  const previous = globalThis.WebSocket;
  const attempts = [];
  globalThis.WebSocket = class {
    constructor(url) { attempts.push(url); throw new Error("unexpected socket"); }
  };
  try {
    const { wsClient } = await import("../../lib/ws-client.js");
    assert.equal((await wsClient.testConnection(unsafe)).ok, false);
    await assert.rejects(wsClient.connect(unsafe), /loopback/);
    await assert.rejects(wsClient.hotReload(unsafe), /loopback/);
    await wsClient.reconnectIfNeeded();
    session = { ws_url: unsafe, ws_should_reconnect: true };
    await wsClient.reconnectIfNeeded();
    assert.equal(wsClient.shouldReconnect, false);
    assert.deepEqual(attempts, []);
    assert.deepEqual(writes, []);
  } finally {
    delete globalThis.chrome;
    globalThis.WebSocket = previous;
  }
});

it("keeps all original policies and permits ordinary response metadata", () => {
  const policies = [
    { name: "Content-Security-Policy", value: "default-src 'self'" },
    { name: "content-security-policy", value: "object-src 'none'" },
    { name: "X-Frame-Options", value: "DENY" },
  ];
  const change = { name: "X-Example", value: "new" };
  assert.deepEqual(mergeMockHeaders([...policies, { name: "x-example", value: "old" }], [change]), [...policies, change]);
  for (const name of [
    "Content-Security-Policy", "CONTENT-SECURITY-POLICY-report-only", "Permissions-Policy",
    "X-Frame-Options", "Strict-Transport-Security", "Referrer-Policy", "X-Content-Type-Options",
    "Cross-Origin-Opener-Policy", "Access-Control-Allow-Origin", "Set-Cookie", "X-Frame-Options ",
  ]) {
    assert.throws(() => assertMockHeader(name, ""));
    assert.throws(() => mergeMockHeaders(policies, [{ name, value: "" }]));
  }
  assert.throws(() => assertMockHeader("X-Example", "value\r\nX-Other: example"));
  assert.throws(() => assertMockHeader("X-Example", ["array"]));
});
