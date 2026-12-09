import { attach, sendCommand, getActiveTabId } from "../lib/cdp.js";
import { getActiveTab } from "../lib/tab-manager.js";

export class HistoryTool {
  name = "history";

  async execute(args) {
    const cmd = args.cmd;
    if (!cmd) throw new Error("history: cmd is required (back, forward, refresh)");

    const tab = await getActiveTab();
    await attach(tab.id);

    switch (cmd) {
      case "back": return this.goBack();
      case "forward": return this.goForward();
      case "refresh": return this.refresh(args);
      default: throw new Error(`history: unknown cmd "${cmd}". Use: back, forward, refresh`);
    }
  }

  async goBack() {
    return this.step(-1, "back");
  }

  async goForward() {
    return this.step(1, "forward");
  }

  async step(offset, action) {
    const { currentIndex, entries } = await sendCommand("Page.getNavigationHistory");
    const entry = entries[currentIndex + offset];
    if (!entry) throw new Error(`history: there is no page to go ${action} to`);
    await sendCommand("Page.navigateToHistoryEntry", { entryId: entry.id });
    await new Promise((r) => setTimeout(r, 500));
    return { success: true, url: (await chrome.tabs.get(getActiveTabId()))?.url || entry.url };
  }

  async refresh(args) {
    const ignoreCache = args.ignoreCache || false;
    await sendCommand("Page.reload", { ignoreCache });
    return { success: true, action: "refresh", ignoreCache };
  }
}
