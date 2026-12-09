import { getOpenedTabs } from "../lib/tab-manager.js";

export class CloseTabTool {
  name = "close_tab";

  async execute(args) {
    if (args.all === true) {
      let closed = 0;
      for (const id of await getOpenedTabs()) {
        try {
          await chrome.tabs.remove(id);
          closed++;
        } catch { /* already closed */ }
      }
      return { success: true, closed };
    }

    const tabId = args._tabId;
    if (tabId == null) throw new Error("close_tab: pass tabId, or all: true to close the tabs opened by OpenWeb");

    try {
      await chrome.tabs.remove(tabId);
      return { success: true, closed: true };
    } catch {
      return { success: true, closed: false, reason: "tab already closed" };
    }
  }
}
