import { WebSocketServer } from "ws";
import { timingSafeEqual, randomBytes } from "crypto";
import { createServer } from "http";
import { log, debug, metrics } from "../lib/logger.js";
import { isRecording, startSession, recordToolCall, recordToolResult, stopSession } from "../lib/recorder.js";
import { ensureToken, trustExtension, stateDir } from "./auth.js";
import { isOriginAllowed } from "../lib/origin.js";
import { validateIncomingMessage } from "../lib/message-validator.js";
import { VERSION } from "./metadata.js";
import { PROTOCOL_VERSION, protocolError } from "../lib/protocol.js";

const PORT = parseInt(process.env.OPENWEB_PORT || "10086", 10) || 10086;
const PATH = "/ws";
const DBG = debug("daemon");
const DEBUG = process.env.OPENWEB_DEBUG === "1" || process.env.OPENWEB_DEBUG === "true";

const daemonDebug = DEBUG ? DBG : () => {};

const RATE_LIMIT_WINDOW_MS = 10000;  

const RATE_LIMIT_MAX_MSG = 100;       

const RATE_LIMIT_MAX_BURST = 20;      

                                                                                               
const rateLimits = new Map();

const cleanupIntervals = [];

cleanupIntervals.push(setInterval(() => {
  const now = Date.now();
  for (const [ip, rl] of rateLimits) {
    if (now > rl.reset) rateLimits.delete(ip);
  }
}, 300000));

const recentNonces = new Map();
cleanupIntervals.push(setInterval(() => {
  const now = Date.now();
  for (const [nonce, expireTime] of recentNonces) {
    if (now > expireTime) recentNonces.delete(nonce);
  }
}, 10000));

function safeSend(ws, data) {
  try { if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(data)); } catch {}
}

function checkRateLimit(ip) {
  if (ip === "127.0.0.1" || ip === "::1" || ip === "::ffff:127.0.0.1") return { allowed: true };
  const now = Date.now();
  let rl = rateLimits.get(ip);
  if (!rl) {
    rl = { count: 0, reset: now + RATE_LIMIT_WINDOW_MS, burst: 0, burstReset: now + 1000 };
    rateLimits.set(ip, rl);
  }
  if (now > rl.reset) {
    rl.count = 0; rl.reset = now + RATE_LIMIT_WINDOW_MS;
  }
  if (now > rl.burstReset) {
    rl.burst = 0; rl.burstReset = now + 1000;
  }
  rl.count++;
  rl.burst++;
  if (rl.burst > RATE_LIMIT_MAX_BURST) return { allowed: false, reason: "burst" };
  if (rl.count > RATE_LIMIT_MAX_MSG) return { allowed: false, reason: "window" };
  return { allowed: true };
}

const AUTH_TOKEN = ensureToken();

const BIND_HOST = "127.0.0.1"; 

const wss = new WebSocketServer({ port: PORT, host: BIND_HOST, path: PATH, perMessageDeflate: false, maxPayload: 5 * 1024 * 1024 });

                                               
const extensions = new Set();
                                                     
const controllers = new Set();
const extensionMetadata = new WeakMap();
// Old extensions cannot attest that private browsing is inaccessible.
const recordableExtensions = new WeakSet();
const daemonMetadata = () => ({
  version: VERSION, protocolVersion: PROTOCOL_VERSION, pid: process.pid, capabilities: { shutdown: true },
  browsers: [...extensions].map((extension) => extensionMetadata.get(extension)),
});

                                                                   
const extActiveRequests = new Map();
                                 
const extBrowserId = new Map();

                                              
const pendingResults = new Map();

const requestToName = new Map();

                                                                    
const requestToExtension = new Map();

                                                            
const requestToController = new Map();

                                                    
let current = null;

// Calls must stay in one browser: tab ids and @e refs mean nothing in another.
function pickExtension(browserId = null) {
  if (browserId) return [...extensions].find((e) => extBrowserId.get(e) === browserId) || null;
  if (!extensions.has(current)) current = [...extensions][0] || null;
  return current;
}

const extensionHeartbeats = new Map();
const STALE_THRESHOLD_MS = 45000;

cleanupIntervals.push(setInterval(() => {
  const now = Date.now();
  for (const [ws, lastBeat] of extensionHeartbeats) {
    if (now - lastBeat > STALE_THRESHOLD_MS) {
      log.warn("extension is stale (no heartbeat for 45s) — removing");
      extensions.delete(ws);
      extensionHeartbeats.delete(ws);
      

      for (const [rid, ext] of requestToExtension) {
        if (ext === ws) {
          requestToExtension.delete(rid);
          requestToController.delete(rid);
          requestToName.delete(rid);
        }
      }
      try { ws.close(4002, "Stale — no heartbeat"); } catch {}
    }
  }
}, 15000));

const MAX_CONNECTIONS = 20;

wss.on("connection", (ws, req) => {
  const ip = req.socket.remoteAddress || "unknown";
  const origin = req.headers.origin;

  if (extensions.size + controllers.size >= MAX_CONNECTIONS) {
    log.warn("connection rejected — max connections reached", { ip, current: extensions.size + controllers.size });
    ws.close(4008, "Max connections reached");
    return;
  }

  log.info("client connected", { ip, origin });

  let role = null; 

  let isRejected = false;

  ws.on("message", (raw, isBinary) => {
    if (isBinary) return; 

    

    if (role === "rejected" || isRejected) return;

    

    const rl = checkRateLimit(ip);
    if (!rl.allowed) {
      log.warn("rate limit exceeded", { ip, reason: rl.reason });
      isRejected = true;
      ws.close(4008, "Rate limit exceeded");
      return;
    }

    let msg;
    let rawText;
    try {
      rawText = raw.toString();
      msg = JSON.parse(rawText);
    } catch {
      log.warn("invalid JSON received");
      return;
    }

    if (!validateIncomingMessage(msg)) {
      log.warn("incoming message validation failed");
      return;
    }

    // A connection keeps the role it first took; only that role may send its messages.
    const requiredRole = { tool_call: "controller", shutdown: "controller", tool_result: "extension", heartbeat: "extension", page_changed: "extension" }[msg.type];
    const roleChange = (msg.type === "hello" && role === "controller") || (msg.type === "register" && role === "extension");
    if ((requiredRole && role !== requiredRole) || roleChange) {
      log.warn("message rejected — wrong role", { type: msg.type, role: role || "none" });
      return;
    }

    switch (msg.type) {
      case "hello": {
        

        if (!isOriginAllowed(origin, "extension")) {
          log.warn("extension origin rejected", { origin });
          isRejected = true;
          ws.close(4003, "Origin not allowed");
          return;
        }
        const incompatible = protocolError(msg.payload);
        if (incompatible) {
          ws.send(JSON.stringify({ type: "hello_nack", error: incompatible }));
          ws.close(4006, "Incompatible protocol");
          return;
        }
        if (!trustExtension(origin)) {
          log.warn(`unknown extension rejected — to trust it instead, delete ${stateDir()}/extensions.json`, { origin });
          isRejected = true;
          ws.close(4003, "Unknown extension");
          return;
        }
        if (role === null && msg.payload?.allowRecording === true) recordableExtensions.add(ws);
        if (msg.payload?.allowRecording !== true) recordableExtensions.delete(ws);
        role = "extension";
        extensions.add(ws);
        extBrowserId.set(ws, msg.payload?.browserId || "default");
        extensionMetadata.set(ws, { browserId: msg.payload?.browserId || "default", version: msg.payload?.extensionVersion || "legacy", protocolVersion: msg.payload?.protocolVersion ?? 1 });
        log.info("extension connected", {
          version: msg.payload?.extensionVersion ?? "?",
          browserId: msg.payload?.browserId || "default",
        });
        ws.send(JSON.stringify({ type: "hello_ack", version: VERSION, protocolVersion: PROTOCOL_VERSION }));
        break;
      }

      case "register": {
        

        if (role === "rejected" || isRejected) return;

        

        if (!isOriginAllowed(origin, "controller")) {
          log.warn("controller origin rejected", { origin });
          isRejected = true;
          role = "rejected";
          ws.send(JSON.stringify({ type: "register_nack", error: "Origin not allowed" }));
          ws.close(4003, "Origin not allowed");
          return;
        }

        if (msg.timestamp) {
          const now = Date.now();
          const ts = Number(msg.timestamp);
          if (Number.isNaN(ts) || Math.abs(now - ts) > 30000) {
            log.warn("register rejected — stale timestamp");
            isRejected = true;
            role = "rejected";
            ws.send(JSON.stringify({ type: "register_nack", error: "Timestamp too old or invalid" }));
            ws.close(4009, "Stale timestamp");
            return;
          }
        }
        if (msg.nonce) {
          const now = Date.now();
          if (recentNonces.has(msg.nonce)) {
            log.warn("register rejected — replayed nonce");
            isRejected = true;
            role = "rejected";
            ws.send(JSON.stringify({ type: "register_nack", error: "Nonce replay detected" }));
            ws.close(4009, "Replay nonce");
            return;
          }
          
          

          if (recentNonces.size >= 10000) {
            for (const [n, exp] of recentNonces) {
              if (now > exp) recentNonces.delete(n);
            }
            if (recentNonces.size >= 10000) {
              log.warn("register rejected — nonce pool exhausted (DoS protection)");
              isRejected = true;
              role = "rejected";
              ws.send(JSON.stringify({ type: "register_nack", error: "Server busy" }));
              ws.close(4008, "Server busy");
              return;
            }
          }
          
          

          recentNonces.set(msg.nonce, now + 35000);
        }

        

        const token = Buffer.from(typeof msg.token === "string" ? msg.token : "");
        const expected = Buffer.from(AUTH_TOKEN);
        if (token.length !== expected.length || !timingSafeEqual(token, expected)) {
          log.warn("register auth failed — invalid token");
          role = "rejected";
          ws.send(JSON.stringify({ type: "register_nack", error: "Invalid or missing auth token" }));
          ws.close(4001, "Unauthorized");
          return;
        }
        const incompatible = protocolError(msg);
        if (incompatible) {
          ws.send(JSON.stringify({ type: "register_nack", error: incompatible }));
          ws.close(4006, "Incompatible protocol");
          return;
        }
        role = "controller";
        controllers.add(ws);
        log.info("controller registered successfully");
        ws.send(JSON.stringify({ type: "register_ack", ...daemonMetadata() }));
        break;
      }

      case "pong":
        break;

      case "page_changed":
        // Legacy events can include a private URL/title. Only relay the
        // metadata-free invalidation emitted for normal tabs by new versions.
        if (Object.keys(msg).length === 1) {
          for (const ctrl of controllers) safeSend(ctrl, { type: "page_changed" });
        }
        break;

      case "shutdown":
        ws.send(JSON.stringify({ type: "shutdown_ack", responseToRequestId: msg.requestId }));
        setTimeout(() => gracefulShutdown("controller request"), 25);
        break;

      case "heartbeat":
        if (role === "extension") {
          extensionHeartbeats.set(ws, Date.now());
        }
        break;

      case "tool_call": {
        

        const rid = msg.requestId;
        log.info("tool call received", { name: msg.payload?.name, requestId: rid });

        

        requestToController.set(rid, ws);

        

        if (extensions.size === 0) {
          log.warn("tool call failed — no extension connected", { requestId: rid });
          const errorResult = JSON.stringify({
            type: "tool_result",
            responseToRequestId: rid,
            payload: { error: "No extension connected. Open the extension first." },
          });
          for (const ctrl of controllers) if (ctrl.readyState === ctrl.OPEN) ctrl.send(errorResult);
          requestToController.delete(rid);
          break;
        }

        

        const targetBrowserId = msg.payload?.args?._browserId || null;
        const targetExt = pickExtension(targetBrowserId);
        if (!targetExt) {
          const connected = [...extensions].map((e) => extBrowserId.get(e)).join(", ");
          ws.send(JSON.stringify({ type: "tool_result", responseToRequestId: rid, payload: { error: `Browser "${targetBrowserId}" is not connected. Connected: ${connected}` } }));
          requestToController.delete(rid);
        } else {
          requestToExtension.set(rid, targetExt);
          extActiveRequests.set(targetExt, (extActiveRequests.get(targetExt) || 0) + 1);
          

          targetExt.send(rawText);
          if (isRecording() && recordableExtensions.has(targetExt)) {
            recordToolCall(msg);
            requestToName.set(rid, msg.payload.name);
          }
          log.info("forwarding tool call to extension", { name: msg.payload?.name, requestId: rid });

          

          const LONG_TIMEOUT_TOOLS = new Set(["security_scan", "audit", "design_clone"]);
          const requested = Number(msg.payload?.args?.timeout) || 0;
          const timeoutMs = Math.max(LONG_TIMEOUT_TOOLS.has(msg.payload?.name) ? 155000 : 35000, requested + 10000);

          

          setTimeout(() => {
            if (requestToExtension.has(rid) && requestToExtension.get(rid) === targetExt) {
              requestToExtension.delete(rid);
              requestToController.delete(rid);
              requestToName.delete(rid);
              const count = (extActiveRequests.get(targetExt) || 0) - 1;
              extActiveRequests.set(targetExt, Math.max(0, count));
              if (pendingResults.has(rid)) {
                pendingResults.get(rid)({ payload: { error: `timeout (${Math.round(timeoutMs / 1000)}s)` } });
                pendingResults.delete(rid);
              }
            }
          }, timeoutMs);
        }
        break;
      }

      case "tool_result": {
        

        const rid = msg.responseToRequestId;
        const payload = msg.payload;
        if (requestToExtension.get(rid) !== ws) {
          log.warn("tool result rejected — request not assigned to this extension", { requestId: rid });
          break;
        }
        if (payload.error) log.error("tool execution error", { requestId: rid });
        else log.info("tool execution success", { requestId: rid });

        

        const ctrl = requestToController.get(rid);
        requestToController.delete(rid);

        // Never broadcast an orphaned response or a local REPL result.
        if (ctrl) safeSend(ctrl, { ...msg, allowRecording: recordableExtensions.has(ws) });

        

        const extForReq = requestToExtension.get(rid);
        requestToExtension.delete(rid);
        if (extForReq) {
          const count = (extActiveRequests.get(extForReq) || 0) - 1;
          extActiveRequests.set(extForReq, Math.max(0, count));
        }

        

        if (recordableExtensions.has(ws) && requestToName.has(rid)) {
          recordToolResult(msg, requestToName.get(rid));
        }
        requestToName.delete(rid);
        if (pendingResults.has(rid)) {
          pendingResults.get(rid)(msg);
          pendingResults.delete(rid);
        }
        break;
      }

      default:
        log.warn("unknown message type received", { type: msg.type });
    }
  });

  ws.on("close", () => {
    log.info("client disconnected", { role: role || "unknown" });
    extensions.delete(ws);
    controllers.delete(ws);
    extensionHeartbeats.delete(ws);
    extActiveRequests.delete(ws);
    extBrowserId.delete(ws);
    

    for (const [rid, ext] of requestToExtension) {
      if (ext === ws) {
        requestToExtension.delete(rid);
        requestToController.delete(rid);
        requestToName.delete(rid);
      }
    }
    

    for (const [rid, ctrl] of requestToController) {
      if (ctrl === ws) requestToController.delete(rid);
    }
    

    clearInterval(pingInterval);
  });

  ws.on("error", (err) => {
    log.error("ws error", { message: err.message });
    extensions.delete(ws);
    controllers.delete(ws);
    extensionHeartbeats.delete(ws);
    extActiveRequests.delete(ws);
    extBrowserId.delete(ws);
  });

  

  const pingInterval = setInterval(() => {
    if (ws.readyState === ws.OPEN) {
      ws.send(JSON.stringify({ type: "ping" }));
    } else {
      clearInterval(pingInterval);
    }
  }, 20000);
});

import { createInterface } from "readline";

const REPL_ENABLED = process.stdin.isTTY;
let rl;
let reqCounter = 0;

if (REPL_ENABLED) {
  rl = createInterface({
    input: process.stdin,
    output: process.stdout,
    prompt: "openweb> ",
  });
  rl.prompt();
  rl.on("line", (line) => {
  const trimmed = line.trim();
  if (!trimmed) { rl.prompt(); return; }

  if (trimmed === "help") {
    console.log(`
Commands:
  navigate <url>           Open URL in browser
  snapshot                 Get accessibility tree
  screenshot               Take screenshot
  click <selector>         Click element
  fill <selector> <value>  Fill form field
  hover <selector>         Hover over element
  select <selector> <val>  Select option in <select>
  scroll <dir>             Scroll page (down/up/top/bottom)
  get_text [selector]      Get page or element text
  history <cmd>            back, forward, refresh
  cookie <cmd> [name]      get, set, delete cookies
  console <cmd>            start, stop, list, clear
  dialog <cmd>             list, handle, auto
  viewport <cmd> [w] [h]   set, get, reset
  emulate <cmd>            device, geolocation, user_agent, reset
  session <cmd>             save, restore, clear, info
  intercept <cmd>          start, stop, add_rule, list_rules
  wait <type> [selector]   selector, navigation, network_idle
  evaluate <code>          Run JS on page
  list_tabs                List open tabs
  raw <json>               Send raw tool_call JSON
  clients                  Show connected clients
  help                     This message
  quit                     Exit daemon
`);
    rl.prompt();
    return;
  }

  if (trimmed === "quit" || trimmed === "exit") {
    console.log("Shutting down...");
    wss.close();
    process.exit(0);
  }

  if (trimmed === "clients") {
    console.log(`Extensions: ${extensions.size}  Controllers: ${controllers.size}`);
    rl.prompt();
    return;
  }

  let toolCall;

  if (trimmed.startsWith("raw ")) {
    try {
      toolCall = JSON.parse(trimmed.slice(4));
    } catch (e) {
      console.log("Invalid JSON:", e.message);
      rl.prompt();
      return;
    }
  } else {
    const parts = trimmed.split(/\s+/);
    const cmd = parts[0].toLowerCase();

    const toolMap = {
      navigate:   () => ({ name: "navigate", args: { url: parts[1], newTab: true } }),
      snapshot:   () => ({ name: "snapshot", args: {} }),
      screenshot: () => ({ name: "screenshot", args: {} }),
      click:      () => ({ name: "click", args: { selector: parts[1] } }),
      fill:       () => ({ name: "fill", args: { selector: parts[1], value: parts.slice(2).join(" ") } }),
      hover:      () => ({ name: "hover", args: { selector: parts[1] } }),
      select:     () => ({ name: "select", args: { selector: parts[1], value: parts[2] } }),
      scroll:     () => ({ name: "scroll", args: { direction: parts[1] || "down", amount: parseInt(parts[2]) || 3 } }),
      get_text:   () => ({ name: "get_text", args: parts[1] ? { selector: parts[1] } : {} }),
      history:    () => ({ name: "history", args: { cmd: parts[1] || "back" } }),
      cookie:     () => ({ name: "cookie", args: { cmd: parts[1] || "get", name: parts[2] } }),
      console:    () => ({ name: "console", args: { cmd: parts[1] || "list" } }),
      dialog:     () => ({ name: "dialog", args: { cmd: parts[1] || "list" } }),
      viewport:   () => ({ name: "viewport", args: { cmd: parts[1] || "get", width: parseInt(parts[2]) || 1280, height: parseInt(parts[3]) || 720 } }),
      emulate:    () => ({ name: "emulate", args: { cmd: parts[1] || "device", device: parts[2] } }),
      session:    () => ({ name: "session", args: { cmd: parts[1] || "info" } }),
      intercept:  () => ({ name: "intercept", args: { cmd: parts[1] || "list_rules" } }),
      wait:       () => ({ name: "wait", args: { type: parts[1] || "selector", selector: parts[2] } }),
      drag_drop:  () => ({ name: "drag_drop", args: { source: parts[1], target: parts[2] } }),
      evaluate:   () => ({ name: "evaluate", args: { code: parts.slice(1).join(" ") } }),
      list_tabs:  () => ({ name: "list_tabs", args: {} }),
      find_tab:   () => ({ name: "find_tab", args: { url: parts[1] } }),
      key_type:   () => ({ name: "key_type", args: { text: parts.slice(1).join(" ") } }),
      send_keys:  () => ({ name: "send_keys", args: { keys: parts.slice(1).join(" ") } }),
      network:    () => ({ name: "network", args: { cmd: parts[1] || "list" } }),
      close_tab:  () => ({ name: "close_tab", args: {} }),
    };

    const builder = toolMap[cmd];
    if (!builder) {
      console.log(`Unknown command: ${cmd}. Type "help" for list.`);
      rl.prompt();
      return;
    }

    const { name, args } = builder();
    const rid = String(++reqCounter);
    toolCall = {
      type: "tool_call",
      requestId: rid,
      payload: { name, args },
    };

    

    const resultPromise = new Promise((resolve) => {
      pendingResults.set(rid, resolve);
      setTimeout(() => {
        if (pendingResults.has(rid)) {
          pendingResults.delete(rid);
          resolve({ payload: { error: "timeout (30s)" } });
        }
      }, 30000);
    });

    

    if (extensions.size === 0) {
      console.log("No extension connected. Open the extension first.");
      pendingResults.delete(rid);
      rl.prompt();
      return;
    }

    const json = JSON.stringify(toolCall);
    const ext = pickExtension();
    if (ext) {
      ext.send(json);
      requestToExtension.set(rid, ext);
      const prev = extActiveRequests.get(ext) || 0;
      extActiveRequests.set(ext, prev + 1);
      console.log(`→ ${name} (req ${rid})`);
    } else {
      console.log("No extension available.");
      pendingResults.delete(rid);
      rl.prompt();
      return;
    }

    

    resultPromise.then((result) => {
      const p = result.payload;
      if (p.error) {
        console.log(`✗ ERROR: ${p.error}`);
      } else {
        const d = p.data;
        if (typeof d === "object" && d !== null) {
          const s = JSON.stringify(d, null, 2);
          console.log(`✓ OK: ${s.length > 2000 ? s.slice(0, 2000) + "\n..." : s}`);
        } else {
          console.log(`✓ OK: ${d}`);
        }
      }
      rl.prompt();
    });
    return; 
  }
});
}

const healthServer = createServer((req, res) => {
  if (req.url === "/health") {
    const body = JSON.stringify({
      status: "ok",
      version: VERSION,
      protocolVersion: PROTOCOL_VERSION,
      uptime: process.uptime(),
      browsers: [...extensions].map((e) => extBrowserId.get(e)),
    });
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(body);
  } else if (req.url === "/metrics") {
    const body = JSON.stringify({
      extensions: extensions.size,
      controllers: controllers.size,
      pendingRequests: requestToExtension.size,
      metrics: metrics.summary(),
    });
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(body);
  } else if (req.url === "/tools") {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ note: "Tools are handled by MCP server and registry." }));
  } else {
    res.writeHead(404);
    res.end("Not found");
  }
});
healthServer.listen(PORT + 1, BIND_HOST || "127.0.0.1", () => {
  log.info("health endpoint listening", { url: `http://127.0.0.1:${PORT + 1}/health` });
});

function gracefulShutdown(signal) {
  log.info("shutting down gracefully", { signal });

  for (const id of cleanupIntervals) clearInterval(id);

  stopSession();

  

  for (const [rid, resolve] of pendingResults) {
    resolve({ payload: { error: `Daemon shutting down (${signal})` } });
  }
  pendingResults.clear();

  

  wss.clients.forEach(ws => ws.close(1001, "Server shutting down"));

  

  wss.close(() => {
    healthServer.close(() => {
      if (rl) rl.close();
      process.exit(0);
    });
  });

  

  setTimeout(() => {
    console.error("[!] forced exit after timeout");
    process.exit(1);
  }, 5000);
}

process.on("SIGTERM", () => gracefulShutdown("SIGTERM"));
process.on("SIGINT", () => gracefulShutdown("SIGINT"));
if (process.platform === "win32") {
  process.on("SIGBREAK", () => gracefulShutdown("SIGBREAK"));
}

console.log(`
╔══════════════════════════════════════════╗
║   OpenWeb — Daemon                       ║
║   Listening on ws://127.0.0.1:${PORT}${PATH}    ║
╚══════════════════════════════════════════╝

Type "help" for commands.
`);

startSession();
