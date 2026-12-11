import assert from "node:assert/strict";
import { it } from "node:test";
import { randomUUID } from "node:crypto";

it("reattaches a persisted tab when Chrome detached after the service worker was suspended", async () => {
  const calls = { getTargets: 0, detach: 0, attach: 0 };
  globalThis.chrome = {
    storage: {
      session: {
        async get() { return { cdpAttachedTabs: [17], cdpActiveTabId: 17 }; },
        async set() {},
      },
    },
    tabs: { onRemoved: { addListener() {} } },
    debugger: {
      onDetach: { addListener() {} },
      async getTargets() { calls.getTargets++; return [{ tabId: 17, attached: false }]; },
      async detach() { calls.detach++; },
      async attach() { calls.attach++; },
      async sendCommand() {},
    },
  };

  try {
    const cdp = await import(`../../lib/cdp.js?test=${randomUUID()}`);
    await new Promise((resolve) => setImmediate(resolve));
    await cdp.attach(17);
    assert.deepEqual(calls, { getTargets: 1, detach: 1, attach: 1 });
  } finally {
    delete globalThis.chrome;
  }
});

it("retries once when a tab detaches between the debugger check and a CDP command", async () => {
  const calls = { detach: 0, attach: 0, evaluate: 0 };
  globalThis.chrome = {
    storage: {
      session: {
        async get() { return { cdpAttachedTabs: [17], cdpActiveTabId: 17 }; },
        async set() {},
      },
    },
    tabs: { onRemoved: { addListener() {} } },
    debugger: {
      onDetach: { addListener() {} },
      async getTargets() { return [{ tabId: 17, attached: true }]; },
      async detach() { calls.detach++; },
      async attach() { calls.attach++; },
      async sendCommand(_target, method) {
        if (method !== "Runtime.evaluate") return {};
        calls.evaluate++;
        if (calls.evaluate === 1) throw new Error("Debugger is not attached to the tab with id: 17.");
        return { result: { value: "ok" } };
      },
    },
  };

  try {
    const cdp = await import(`../../lib/cdp.js?test=${randomUUID()}`);
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(await cdp.sendCommand("Runtime.evaluate"), { result: { value: "ok" } });
    assert.deepEqual(calls, { detach: 1, attach: 1, evaluate: 2 });
  } finally {
    delete globalThis.chrome;
  }
});
