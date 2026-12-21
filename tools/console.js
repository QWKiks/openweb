import { getDebugger } from "../lib/firefox-debugger.js";
import { attach, sendCommand, getActiveTabId } from "../lib/cdp.js";
import { getActiveTab } from "../lib/tab-manager.js";

const capturingTabs = new Set();
const consoleStore = new Map(); 

const MAX_ENTRIES = 500;
let listenerAdded = false;

function describe(arg) {
  if (arg.value !== undefined) return typeof arg.value === "object" ? JSON.stringify(arg.value) : String(arg.value);
  if (arg.preview?.properties) {
    const props = arg.preview.properties.map((p) => `${p.name}: ${p.value}`).join(", ");
    return arg.subtype === "array" ? `[${arg.preview.properties.map((p) => p.value).join(", ")}]` : `{${props}}`;
  }
  return arg.description ?? arg.type;
}

function ensureListener() {
  if (listenerAdded) return;
  listenerAdded = true;

  getDebugger().onEvent.addListener((source, method, params) => {
    const tabId = source.tabId;
    if (!tabId || !capturingTabs.has(tabId)) return;

    const store = consoleStore.get(tabId) || [];

    if (method === "Runtime.consoleAPICalled") {
      const type = params.type; 

      const text = params.args.map(describe).join(" ");
      store.push({ type, text, timestamp: params.timestamp });
      if (store.length > MAX_ENTRIES) store.splice(0, store.length - MAX_ENTRIES);
      consoleStore.set(tabId, store);
    }

    if (method === "Runtime.exceptionThrown") {
      const detail = params.exceptionDetails;
      // detail.text is only "Uncaught"; the message is in the exception itself
      const text = detail.exception?.description?.split("\n")[0] || detail.text || "Uncaught exception";
      store.push({ type: "error", text, timestamp: params.timestamp });
      if (store.length > MAX_ENTRIES) store.splice(0, store.length - MAX_ENTRIES);
      consoleStore.set(tabId, store);
    }
  });
}

export class ConsoleTool {
  name = "console";

  async execute(args) {
    const cmd = args.cmd || "list";
    const tab = await getActiveTab();
    await attach(tab.id);

    switch (cmd) {
      case "start": return this.start(tab.id);
      case "stop": return this.stop();
      case "list": return this.list(args);
      case "clear": return this.clear();
      default: throw new Error(`console: unknown cmd "${cmd}". Use: start, stop, list, clear`);
    }
  }

  async start(tabId) {
    capturingTabs.add(tabId);
    consoleStore.set(tabId, []);
    ensureListener();

    await sendCommand("Runtime.enable");

    return { success: true, message: "console capture started" };
  }

  async stop() {
    const tabId = getActiveTabId();
    if (tabId !== null) {
      capturingTabs.delete(tabId);
      try { await sendCommand("Runtime.disable"); } catch {}
    }
    return { success: true, message: "console capture stopped" };
  }

  list(args) {
    const tabId = getActiveTabId();
    let entries = consoleStore.get(tabId) || [];

    const filter = args.filter || "all";
    if (args.type === "warn") args.type = "warning";
    if (!capturingTabs.has(tabId) && entries.length === 0) {
      return { total: 0, entries: [], note: 'Capture is off. Call console(cmd: "start") first.' };
    }
    if (filter === "errors" || args.type === "error") {
      entries = entries.filter((e) => e.type === "error");
    } else if (args.type) {
      entries = entries.filter((e) => e.type === args.type);
    }

    const limit = args.limit || 100;
    const offset = args.offset || 0;
    const sliced = entries.slice(offset, offset + limit);

    return { total: entries.length, filter, count: sliced.length, entries: sliced };
  }

  clear() {
    const tabId = getActiveTabId();
    consoleStore.set(tabId, []);
    return { success: true, message: "console cleared" };
  }
}
