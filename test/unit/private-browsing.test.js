import { beforeEach, it } from "node:test";
import assert from "node:assert/strict";
import { formatResult } from "../../mcp/format.js";

const normal = { id: 8, active: true, incognito: false, title: "Normal", url: "https://normal.test/" };
const hidden = { id: 9, active: true, incognito: true, title: "Private", url: "https://private.test/" };
const unknown = { id: 10, active: true, url: "https://unknown.test/" };
const event = { addListener() {} };
let tabs, local, created, commands;
globalThis.chrome = {
  tabs: {
    onUpdated: event, onRemoved: event,
    query: async () => tabs,
    get: async id => tabs.find(t => t.id === id),
    create: async options => { created.push(options); return { ...options, id: 33 }; },
    update: async () => {},
  },
  storage: {
    local: {
      get: async key => ({ [key]: local[key] }),
      set: async obj => Object.assign(local, structuredClone(obj)),
      remove: async key => { delete local[key]; },
    },
    session: { get: async () => ({}), set: async () => {} },
  },
  debugger: {
    onDetach: event,
    getTargets: async () => tabs.map(t => ({ tabId: t.id, attached: true })),
    async sendCommand({ tabId }, method) {
      commands.push({ tabId, method });
      if (method === "Network.getCookies") {
        // Another MCP call switches the global target while state.save is suspended.
        setActiveTabId(hidden.id);
        return { cookies: [{ name: "test", value: String(tabId) }] };
      }
      if (method === "Runtime.evaluate") return { result: { value: { localStorage: { id: tabId } } } };
      return {};
    },
  },
};

const { setActiveTabId } = await import("../../lib/cdp.js");
const { StateTool, SessionManagerTool, SessionTool } = await import("../../tools/state.js");
const state = new StateTool();

beforeEach(() => {
  tabs = [hidden, unknown, normal];
  local = {};
  created = [];
  commands = [];
  setActiveTabId(normal.id);
});

it("only saves normal tabs and picks a normal active tab, even through the session alias", async () => {
  const result = await new SessionTool().execute({ cmd: "save" });
  assert.equal(result.tabCount, 1);
  assert.equal(result.activeTabId, normal.id);
  assert.doesNotMatch(JSON.stringify(local), /private|unknown/i);
  assert.equal((await state.restoreTabs()).restoredCount, 1);
  assert.deepEqual(created.map(t => t.url), [normal.url]);
});

it("leaves an existing session intact when every tab is private or of unknown privacy", async () => {
  await state.saveTabs();
  const original = structuredClone(local);
  tabs = [hidden, unknown];
  await assert.rejects(state.saveTabs(), /No normal tabs/);
  assert.deepEqual(local, original);
});

it("never restores mixed or unmarked snapshots from disk, even partially", async () => {
  for (const unsafe of [unknown, hidden]) {
    local.openweb_session = { tabs: [normal, unsafe] };
    local.openweb_auth_session = { incognito: unsafe.incognito, localStorage: { key: "secret" } };
    await assert.rejects(state.restoreTabs(), /unmarked/);
    await assert.rejects(state.loadAll({}, normal), /unmarked/);
  }
  assert.deepEqual(created, []);
  assert.deepEqual(commands, []);
  await state.clearTabs();
  await state.execute({ scope: "all", cmd: "clear" });
  assert.deepEqual(local, {});
});

it("refuses private site saves before reading data, including aliases, cached flags and includeData", async () => {
  await state.saveAll(normal);
  const original = structuredClone(local);
  commands.length = 0;
  for (const unsafe of [unknown, hidden]) {
    await assert.rejects(state.saveAll({ ...unsafe, incognito: false }, { includeData: true }), /private tab/);
    setActiveTabId(unsafe.id);
    await assert.rejects(new SessionManagerTool().execute({ cmd: "save" }), /private tab/);
  }
  assert.deepEqual(commands, []);
  assert.deepEqual(local, original);
});

it("pins normal site reads and restore commands to the verified tab", async () => {
  await state.saveAll(normal);
  assert.equal(local.openweb_auth_session.incognito, false);
  assert.equal(local.openweb_auth_session.localStorage.id, normal.id);
  await state.loadAll({}, normal);
  assert.ok(commands.some(c => c.method === "Network.setCookie"));
  assert.ok(commands.every(c => c.tabId === normal.id));
});

it("does not export an automatic report without explicit permission to record", () => {
  for (const allow of [false, undefined]) {
    assert.match(formatResult("security_scan", { url: normal.url }, allow), /off disk/);
  }
});

it("validates imported sessions as strictly as disk snapshots, including the session_manager alias", async () => {
  const { session } = await state.saveAll(normal, { includeData: true });
  assert.equal(session.incognito, false);
  assert.equal(session.origin, "https://normal.test");
  commands.length = 0;
  for (const incognito of [true, undefined]) {
    const imported = { ...session, incognito };
    await assert.rejects(state.loadAll({ session: imported }, normal), /unmarked/);
    await assert.rejects(new SessionManagerTool().execute({ cmd: "load", session: imported }), /unmarked/);
  }
  await assert.rejects(state.loadAll({ session: { ...session, origin: "https://other.test" } }, normal), /original site/);
  await assert.rejects(state.loadAll({ session }, hidden), /normal tab/);
  assert.deepEqual(commands, []);
  await state.loadAll({ session }, normal);
  assert.ok(commands.some(c => c.method === "Network.setCookie"));
});
