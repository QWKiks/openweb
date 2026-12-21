import { websocketURL } from "../lib/endpoint.js";
import WebSocket from "ws";
import { randomBytes, randomUUID } from "node:crypto";
import { readToken } from "./auth.js";
import { daemonURL } from "./paths.js";
import { VERSION } from "./metadata.js";
import { PROTOCOL_VERSION, protocolError } from "../lib/protocol.js";

export function connectController({ url = daemonURL(), timeout = 3000, token = readToken() } = {}) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(websocketURL(url), { handshakeTimeout: timeout });
    const pending = new Map();
    let registered = false;
    const fail = (error) => {
      clearTimeout(timer);
      if (!registered) reject(error);
      for (const { reject, timer } of pending.values()) { clearTimeout(timer); reject(error); }
      pending.clear();
    };
    const timer = setTimeout(() => { fail(Object.assign(new Error("Daemon registration timed out"), { code: "TIMEOUT" })); ws.terminate(); }, timeout);
    ws.on("error", fail);
    ws.on("close", () => fail(new Error("Daemon connection closed")));
    ws.on("open", () => ws.send(JSON.stringify({ type: "register", token, timestamp: Date.now(), nonce: randomBytes(16).toString("hex"), version: VERSION, protocolVersion: PROTOCOL_VERSION })));
    ws.on("message", (data, binary) => {
      if (binary) return;
      let msg;
      try { msg = JSON.parse(String(data)); } catch { return; }
      if (msg.type === "ping") { ws.send(JSON.stringify({ type: "pong" })); return; }
      if (msg.type === "register_nack") {
        fail(Object.assign(new Error(msg.error || "Daemon authentication failed"), { code: "AUTH" }));
        ws.close();
      }
      if (msg.type === "register_ack") {
        const error = protocolError(msg);
        if (error) { fail(Object.assign(new Error(error), { code: "PROTOCOL" })); ws.close(); return; }
        clearTimeout(timer);
        registered = true;
        resolve({
          status: msg,
          close: () => ws.close(),
          shutdown() {
            return new Promise((resolve, reject) => {
              if (!msg.capabilities?.shutdown) { reject(new Error("This legacy daemon cannot be stopped automatically. Stop it in its terminal or service manager.")); return; }
              const requestId = randomUUID();
              const timer = setTimeout(() => { pending.delete(requestId); reject(new Error("Daemon shutdown timed out")); }, timeout);
              pending.set(requestId, { resolve, reject, timer });
              ws.send(JSON.stringify({ type: "shutdown", requestId }));
            });
          },
          call(name, args = {}) {
            return new Promise((resolve, reject) => {
              if (ws.readyState !== WebSocket.OPEN) { reject(new Error("Daemon disconnected")); return; }
              const requestId = randomUUID();
              const timer = setTimeout(() => { pending.delete(requestId); reject(new Error(`${name} timed out`)); }, timeout);
              pending.set(requestId, { resolve, reject, timer });
              ws.send(JSON.stringify({ type: "tool_call", requestId, payload: { name, args } }));
            });
          },
        });
      }
      if (msg.type === "tool_result" || msg.type === "shutdown_ack") {
        const request = pending.get(msg.responseToRequestId);
        if (!request) return;
        pending.delete(msg.responseToRequestId);
        clearTimeout(request.timer);
        if (msg.payload?.error) request.reject(new Error(msg.payload.error));
        else request.resolve(msg.payload?.data);
      }
    });
  });
}
