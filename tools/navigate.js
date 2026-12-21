import { getDebugger } from "../lib/firefox-debugger.js";
import { attach, sendCommand } from "../lib/cdp.js";
import { getActiveTab, setLastReferencedTab, addToTabGroup, rememberOpenedTab } from "../lib/tab-manager.js";
import { blockedUrlReason } from "../lib/url-guard.js";

export class NavigateTool {
  name = "navigate";

  validateUrl(url) {
    const reason = blockedUrlReason(url);
    return reason ? `navigate: ${reason}` : null;
  }

  async execute(args) {
    const url = args.url;
    if (!url) throw new Error("navigate: url is required");

    const validationError = this.validateUrl(url);
    if (validationError) throw new Error(validationError);

    const newTab = args.newTab !== false;

    const session = args._session;
    const groupTitle = args.group_title;
    const waitUntil = args.waitUntil || "DOMContentLoaded"; 

    let tab;

    if (newTab) {
      tab = await chrome.tabs.create({ url, active: true });
      setLastReferencedTab(tab.id);
      await rememberOpenedTab(tab.id);
      if (session) await addToTabGroup(tab.id, session, groupTitle);
      await attach(tab.id);
      try { await sendCommand("Page.enable"); } catch {}
      await this.waitForLoad(tab.id, waitUntil);
      await this.assertLoaded(url);
      return { success: true, url, tabId: tab.id };
    }

    tab = await getActiveTab();

    

    if (tab.url?.startsWith("chrome://") || tab.url?.startsWith("edge://")) {
      tab = await chrome.tabs.create({ url, active: true });
      setLastReferencedTab(tab.id);
      await attach(tab.id);
      try { await sendCommand("Page.enable"); } catch {}
      await this.waitForLoad(tab.id, waitUntil);
      await this.assertLoaded(url);
      return { success: true, url, tabId: tab.id };
    }

    await attach(tab.id);
    setLastReferencedTab(tab.id);
    try { await sendCommand("Page.enable"); } catch {}

    const isSameUrl = tab.url === url || tab.url === url + "/";
    // listen before navigating: until it starts, the tab still looks loaded
    const loaded = this.waitForLoad(tab.id, waitUntil, { mayBeDone: false });
    let frameId;

    if (isSameUrl) {
      await sendCommand("Page.reload", { ignoreCache: true });
    } else {
      const result = await sendCommand("Page.navigate", { url });
      frameId = result?.frameId;
    }

    await loaded;
    await this.assertLoaded(url);
    return { success: true, url, tabId: tab.id, frameId };
  }

  /** Chrome shows its own error page when a site cannot be reached. */
  async assertLoaded(url) {
    let frame;
    try {
      frame = (await sendCommand("Page.getFrameTree"))?.frameTree?.frame;
    } catch { return; }
    if (frame?.unreachableUrl) throw new Error(`navigate: could not load ${url} (site unreachable)`);
  }

  waitForLoad(tabId, waitUntil, { mayBeDone = true } = {}) {
    return new Promise((resolve) => {
      const timeout = setTimeout(() => {
        cleanup();
        resolve({ success: false, timeout: true }); 

      }, 30000);

      const cleanup = () => {
        clearTimeout(timeout);
        getDebugger().onEvent.removeListener(cdpListener);
        chrome.tabs.onUpdated.removeListener(tabsListener);
      };

      

      const tabsListener = (id, changeInfo) => {
        if (id === tabId && changeInfo.status === "complete") {
          cleanup();
          resolve();
        }
      };

      

      const cdpListener = (source, method) => {
        if (source.tabId !== tabId) return;
        
        if (waitUntil === "DOMContentLoaded" && method === "Page.domContentEventFired") {
          cleanup();
          resolve();
        } else if (waitUntil === "complete" && method === "Page.loadEventFired") {
          cleanup();
          resolve();
        }
      };

      getDebugger().onEvent.addListener(cdpListener);
      chrome.tabs.onUpdated.addListener(tabsListener);

      

      // it may have loaded before the listeners were added; a fresh Firefox tab
      // reports "complete" while it still shows about:blank
      if (!mayBeDone) return;
      chrome.tabs.get(tabId).then((tab) => {
        if (tab?.status === "complete" && tab.url !== "about:blank") {
          cleanup();
          resolve();
        }
      }, () => {});
    });
  }
}
