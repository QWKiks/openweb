import { describe, it } from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";

// Callable object that answers any property access, standing in for the DOM.
function fake() {
  const target = function () {};
  return new Proxy(target, {
    get: (_, key) => {
      if (key === Symbol.toPrimitive) return () => "";
      if (key === Symbol.iterator) return function* () {};
      if (key === "length") return 0;
      if (["indexOf", "search"].includes(key)) return () => -1;
      return fake();
    },
    apply: () => fake(),
    construct: () => fake(),
  });
}

describe("security_scan — in-page expressions", () => {
  it("do not reference variables that only exist in the extension", async () => {
    const expressions = [];
    globalThis.chrome = {
      storage: { local: { set: async () => {}, get: async () => ({}) }, session: { set: async () => {}, get: async () => ({}) } },
      tabs: { onRemoved: { addListener() {} }, onUpdated: { addListener() {} } },
      debugger: {
        onDetach: { addListener() {} },
        onEvent: { addListener() {} },
        sendCommand: async (_t, _m, params) => {
          if (params?.expression) expressions.push(params.expression);
          return { result: {} };
        },
      },
    };
    const { SecurityScanTool } = await import("../../tools/security-scan.js");
    const { setActiveTabId } = await import("../../lib/cdp.js");
    setActiveTabId(1);

    const tool = new SecurityScanTool();
    const runners = Object.getOwnPropertyNames(SecurityScanTool.prototype)
      .filter((n) => n.startsWith("run") && n !== "runSecurityScan");
    for (const name of runners) await tool[name]().catch(() => {});

    assert.ok(expressions.length > 20);
    const leaked = [];
    for (const code of expressions) {
      const context = vm.createContext({ window: fake(), document: fake(), navigator: fake(), location: fake() });
      try {
        vm.runInContext(code, context);
      } catch (e) {
        if (/^report is not defined/.test(e.message)) leaked.push(code.slice(0, 120));
      }
    }
    assert.deepEqual(leaked, []);
  });
});
