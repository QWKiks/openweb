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
