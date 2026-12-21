import { getDebugger } from "../lib/firefox-debugger.js";
import { attach, sendCommand } from "../lib/cdp.js";
import { getActiveTab } from "../lib/tab-manager.js";
import { invalidateSnapshotCache } from "./snapshot.js";

export class EvaluateTool {
  name = "evaluate";

  async execute(args) {
    const code = args.code;
    if (!code) throw new Error("evaluate: code is required. RECOMMENDATION: Provide a JavaScript expression or function to execute on the page, e.g., 'document.title'.");

    invalidateSnapshotCache();

    const tab = await getActiveTab();
    await attach(tab.id);

    const result = await sendCommand("Runtime.evaluate", {
      expression: code,
      returnByValue: true,
      awaitPromise: true,
      // Firefox runs the other tools\u2019 code apart from the page; the user\u2019s code needs the page globals
      ...(getDebugger().isEmulated ? { pageWorld: true } : {}),
    });

    if (result.exceptionDetails) {
      const description = result.exceptionDetails.exception?.description ||
        result.exceptionDetails.text;
      throw new Error(`evaluate: ${description}`);
    }

    return { type: result.result.type, value: result.result.value };
  }
}
