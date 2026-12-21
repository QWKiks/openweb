import { mergeHeaders, mergeMockHeaders } from "./response-headers.js";
// Firefox has no chrome.debugger. This provides the subset of it that the tools use, built on
// ordinary WebExtension APIs, so the same tool code runs in both browsers.
// Must be imported before any module that touches chrome.*.

const isFirefox = typeof globalThis.browser?.runtime?.getBrowserInfo === "function";

if (isFirefox) {
  // the tools expect promises; in Firefox that is the "browser" namespace
  globalThis.chrome = globalThis.browser;
}

const firefoxDebugger = isFirefox ? createDebugger() : null;

export function getDebugger() {
  return firefoxDebugger ?? chrome.debugger;
}

// Chrome evaluates directly in the page. Firefox normally isolates automation.
export function pageWorldOptions() {
  return getDebugger().isEmulated ? { pageWorld: true } : {};
}

function createEvent() {
  const listeners = new Set();
  return {
    addListener: (fn) => listeners.add(fn),
    removeListener: (fn) => listeners.delete(fn),
    emit: (...args) => { for (const fn of [...listeners]) fn(...args); },
  };
}

function createDebugger() {
  const api = globalThis.browser;
  const onEvent = createEvent();
  const onDetach = createEvent();
  const emit = (tabId, method, params) => onEvent.emit({ tabId }, method, params);
  const unsupported = (what) => { throw new Error(`${what} is not available in Firefox. Use Chrome or Edge for this.`); };

  const consoleTabs = new Set();
  const capturing = new Set();
  const bodies = new Map();     // requestId -> response text
  const blocked = new Map();    // tabId -> [RegExp]
  const intercepted = new Set();
  const decisions = new Map();  // requestId -> what the interception rule decided
  const dialogAnswers = new Map(); // tabId -> auto answer, applied again after each load

  /* ---------- running code in the page ---------- */

  async function inPage(tabId, method, params, attempt = 0) {
    // JSON in a string literal is valid JavaScript apart from two line separators
    const argument = JSON.stringify(JSON.stringify(params ?? {})).replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
    const code = `globalThis.__openweb ? globalThis.__openweb.call(${JSON.stringify(method)}, JSON.parse(${argument})) : null`;
    let reply;
    try {
      [reply] = await api.tabs.executeScript(tabId, { code, runAt: "document_end", matchAboutBlank: true });
      if (reply === null) {
        await api.tabs.executeScript(tabId, { file: "/lib/firefox-agent.js", runAt: "document_end", matchAboutBlank: true });
        [reply] = await api.tabs.executeScript(tabId, { code, runAt: "document_end", matchAboutBlank: true });
      }
    } catch (err) {
      // a navigation in progress destroys the script context; wait for the new page
      if (attempt < 4 && /context|unloaded|moved|destroyed/i.test(err.message)) {
        await new Promise((r) => setTimeout(r, 250));
        return inPage(tabId, method, params, attempt + 1);
      }
      throw err;
    }
    if (!reply) throw new Error(`${method}: the page did not answer`);
    if (reply.error) throw new Error(reply.error);
    return reply.ok;
  }

  api.runtime.onMessage.addListener((message, sender) => {
    if (message?.openweb !== "console" || !consoleTabs.has(sender.tab?.id)) return;
    const timestamp = Date.now();
    if (message.level === "exception") {
      emit(sender.tab.id, "Runtime.exceptionThrown", { timestamp, exceptionDetails: { text: "Uncaught", exception: { description: message.text } } });
    } else {
      emit(sender.tab.id, "Runtime.consoleAPICalled", { timestamp, type: message.level, args: [{ value: message.text }] });
    }
  });

  /* ---------- page lifecycle ---------- */

  api.webNavigation.onDOMContentLoaded.addListener(({ tabId, frameId }) => {
    if (frameId !== 0) return;
    emit(tabId, "Page.domContentEventFired", {});
    if (consoleTabs.has(tabId)) inPage(tabId, "Runtime.enable", {}).catch(() => {});
    if (dialogAnswers.has(tabId)) inPage(tabId, "OpenWeb.autoDialog", dialogAnswers.get(tabId)).catch(() => {});
  });
  api.webNavigation.onCompleted.addListener(({ tabId, frameId }) => {
    if (frameId === 0) emit(tabId, "Page.loadEventFired", {});
  });
  // a failed load must end the wait too
  api.webNavigation.onErrorOccurred.addListener(({ tabId, frameId }) => {
    if (frameId !== 0) return;
    emit(tabId, "Page.domContentEventFired", {});
    emit(tabId, "Page.loadEventFired", {});
  });
  api.tabs.onRemoved.addListener((tabId) => {
    consoleTabs.delete(tabId);
    capturing.delete(tabId);
    intercepted.delete(tabId);
    blocked.delete(tabId);
  });

  /* ---------- network, on webRequest ---------- */

  const urls = { urls: ["<all_urls>"] };
  const seconds = (ms) => ms / 1000;

  api.webRequest.onBeforeRequest.addListener((details) => {
    const { tabId, requestId, url, method } = details;
    if (blocked.get(tabId)?.some((pattern) => pattern.test(url))) return { cancel: true };

    if (capturing.has(tabId)) {
      emit(tabId, "Network.requestWillBeSent", { requestId, timestamp: seconds(details.timeStamp), request: { url, method } });
      keepBody(requestId);
    }

    if (!intercepted.has(tabId)) return {};
    // the rule engine answers synchronously with one of the Fetch.* commands.
    // A redirected request keeps its id: the earlier answer must not apply to it again.
    decisions.delete(requestId);
    emit(tabId, "Fetch.requestPaused", { requestId, request: { url, method, headers: {} } });
    const decision = decisions.get(requestId);
    if (!decision) return {};
    if (decision.cancel) return { cancel: true };
    if (decision.redirectUrl) return { redirectUrl: new URL(decision.redirectUrl, details.documentUrl || url).href };
    if (decision.body !== undefined) replaceBody(requestId, decision.body);
    return {};
  }, urls, ["blocking"]);

  function keepBody(requestId) {
    const filter = api.webRequest.filterResponseData(requestId);
    const decoder = new TextDecoder();
    let text = "";
    filter.ondata = (event) => {
      if (text.length < 1_000_000) text += decoder.decode(event.data, { stream: true });
      filter.write(event.data);
    };
    filter.onstop = () => {
      bodies.set(requestId, text);
      if (bodies.size > 200) bodies.delete(bodies.keys().next().value);
      filter.close();
    };
  }

  function replaceBody(requestId, body) {
    const filter = api.webRequest.filterResponseData(requestId);
    filter.onstart = () => {
      filter.write(new TextEncoder().encode(body));
      filter.close();
    };
  }

  api.webRequest.onBeforeSendHeaders.addListener((details) => {
    const headers = decisions.get(details.requestId)?.headers;
    return headers?.length ? { requestHeaders: mergeHeaders(details.requestHeaders, headers) } : {};
  }, urls, ["blocking", "requestHeaders"]);

  api.webRequest.onHeadersReceived.addListener((details) => {
    const headers = decisions.get(details.requestId)?.responseHeaders;
    return headers ? { responseHeaders: mergeMockHeaders(details.responseHeaders, headers) } : {};
  }, urls, ["blocking", "responseHeaders"]);

  api.webRequest.onBeforeRedirect.addListener((details) => {
    if (!capturing.has(details.tabId)) return;
    emit(details.tabId, "Network.requestWillBeSent", {
      requestId: details.requestId,
      timestamp: seconds(details.timeStamp),
      request: { url: details.redirectUrl, method: details.method },
      redirectResponse: { url: details.url, status: details.statusCode },
    });
  }, urls);

  api.webRequest.onCompleted.addListener((details) => {
    decisions.delete(details.requestId);
    if (!capturing.has(details.tabId)) return;
    const type = details.responseHeaders?.find((h) => h.name.toLowerCase() === "content-type")?.value;
    emit(details.tabId, "Network.responseReceived", {
      requestId: details.requestId,
      response: { url: details.url, status: details.statusCode, mimeType: type?.split(";")[0] || "" },
    });
    emit(details.tabId, "Network.loadingFinished", { requestId: details.requestId });
  }, urls, ["responseHeaders"]);

  /* ---------- cookies ---------- */

  const SAME_SITE = { no_restriction: "None", lax: "Lax", strict: "Strict" };

  async function getCookies(tabId, { urls: wanted } = {}) {
    const tab = await api.tabs.get(tabId);
    const found = [];
    for (const url of wanted || [tab.url]) {
      found.push(...await api.cookies.getAll({ url, storeId: tab.cookieStoreId, firstPartyDomain: null }));
    }
    return {
      cookies: found.map((c) => ({
        name: c.name, value: c.value, domain: c.domain, path: c.path, secure: c.secure, httpOnly: c.httpOnly,
        sameSite: SAME_SITE[c.sameSite], expires: c.expirationDate ?? -1,
      })),
    };
  }

  async function setCookie(tabId, p) {
    const tab = await api.tabs.get(tabId);
    const url = p.url || `http${p.secure ? "s" : ""}://${p.domain?.replace(/^\./, "")}${p.path || "/"}`;
    await api.cookies.set({
      url, name: p.name, value: p.value, storeId: tab.cookieStoreId,
      // only domain cookies (leading dot) take a domain; host-only ones are defined by the url
      ...(p.domain?.startsWith(".") ? { domain: p.domain } : {}),
      ...(p.path ? { path: p.path } : {}),
      ...(p.secure != null ? { secure: p.secure } : {}),
      ...(p.httpOnly != null ? { httpOnly: p.httpOnly } : {}),
      ...(p.sameSite ? { sameSite: p.sameSite === "None" ? "no_restriction" : p.sameSite.toLowerCase() } : {}),
      ...(p.expires > 0 ? { expirationDate: p.expires } : {}),
    });
    return { success: true };
  }

  /* ---------- the protocol subset ---------- */

  async function historyStep(tabId, direction) {
    const before = (await api.tabs.get(tabId)).url;
    await (direction < 0 ? api.tabs.goBack(tabId) : api.tabs.goForward(tabId));
    for (let i = 0; i < 10; i++) {
      await new Promise((r) => setTimeout(r, 100));
      if ((await api.tabs.get(tabId)).url !== before) return {};
    }
    throw new Error(`history: there is no page to go ${direction < 0 ? "back" : "forward"} to`);
  }

  async function screenshot(tabId, { format = "png", quality, clip }) {
    const options = { format, ...(format === "jpeg" && quality ? { quality } : {}) };
    if (clip) {
      const { devicePixelRatio } = await inPage(tabId, "Page.getLayoutMetrics");
      options.rect = { x: clip.x, y: clip.y, width: clip.width, height: clip.height };
      options.scale = (clip.scale ?? 1) * devicePixelRatio;
    }
    const dataUrl = await api.tabs.captureTab(tabId, options);
    return { data: dataUrl.slice(dataUrl.indexOf(",") + 1) };
  }

  const handlers = {
    "Page.enable": () => ({}),
    "Page.navigate": async (tabId, { url }) => { await api.tabs.update(tabId, { url }); return { frameId: "0" }; },
    "Page.reload": async (tabId, { ignoreCache } = {}) => { await api.tabs.reload(tabId, { bypassCache: !!ignoreCache }); return {}; },
    "Page.getFrameTree": async (tabId) => {
      // extensions cannot script Firefox's error page, which is how a failed load shows.
      // The same error appears for a moment during any navigation, hence the retries.
      for (let attempt = 0; ; attempt++) {
        const { url, status } = await api.tabs.get(tabId);
        try {
          await inPage(tabId, "historyLength");
          return { frameTree: { frame: { url } } };
        } catch {
          if (attempt >= 5 && status === "complete") {
            return { frameTree: { frame: { url, unreachableUrl: /^https?:/.test(url) ? url : undefined } } };
          }
          if (attempt >= 20) return { frameTree: { frame: { url } } };
          await new Promise((r) => setTimeout(r, 200));
        }
      }
    },
    "Page.getNavigationHistory": async (tabId) => {
      const { length } = await inPage(tabId, "historyLength");
      // Firefox does not expose the entries: only whether there is anything to go to
      const entries = [{ id: -1, url: "" }, { id: 0, url: "" }, { id: 1, url: "" }];
      return length > 1 ? { currentIndex: 1, entries } : { currentIndex: 0, entries: [entries[1]] };
    },
    "Page.navigateToHistoryEntry": (tabId, { entryId }) => historyStep(tabId, entryId),
    "Page.captureScreenshot": screenshot,
    "Page.printToPDF": () => unsupported("Saving as PDF"),
    "Page.handleJavaScriptDialog": () => unsupported('Answering an open dialog (set dialog(cmd: "auto") before the action instead)'),

    "OpenWeb.autoDialog": (tabId, params) => {
      if (params.enabled) dialogAnswers.set(tabId, params);
      else dialogAnswers.delete(tabId);
      return inPage(tabId, "OpenWeb.autoDialog", params);
    },

    "Runtime.enable": async (tabId) => { consoleTabs.add(tabId); return inPage(tabId, "Runtime.enable"); },
    "Runtime.disable": async (tabId) => { consoleTabs.delete(tabId); return inPage(tabId, "Runtime.disable"); },

    "DOM.setFileInputFiles": (tabId, params) => {
      // the extension cannot read local files; the MCP server resends the call with their content
      if (!params.fileData) throw new Error("NEEDS_FILE_DATA");
      return inPage(tabId, "DOM.setFileInputFiles", params);
    },

    "Network.enable": (tabId) => { capturing.add(tabId); return {}; },
    "Network.disable": (tabId) => { capturing.delete(tabId); return {}; },
    "Network.getResponseBody": (_tabId, { requestId }) => {
      if (!bodies.has(requestId)) throw new Error("No data found for resource with given identifier");
      return { body: bodies.get(requestId), base64Encoded: false };
    },
    "Network.getCookies": getCookies,
    "Network.setCookie": setCookie,
    "Network.deleteCookies": async (tabId, { name, url }) => {
      const tab = await api.tabs.get(tabId);
      await api.cookies.remove({ name, url: url || tab.url, storeId: tab.cookieStoreId });
      return {};
    },
    "Network.setBlockedURLs": (tabId, { urls: patterns }) => {
      const toRegExp = (p) => new RegExp(p.split("*").map((s) => s.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join(".*"));
      blocked.set(tabId, patterns.map(toRegExp));
      return {};
    },

    "Fetch.enable": (tabId) => { intercepted.add(tabId); return {}; },
    "Fetch.disable": (tabId) => { intercepted.delete(tabId); return {}; },
    "Fetch.continueRequest": (_tabId, { requestId, headers, url }) => {
      if (headers || url) decisions.set(requestId, { headers, redirectUrl: url });
      return {};
    },
    "Fetch.failRequest": (_tabId, { requestId }) => { decisions.set(requestId, { cancel: true }); return {}; },
    "Fetch.fulfillRequest": (_tabId, { requestId, responseCode, responseHeaders = [], body = "" }) => {
      const location = responseHeaders.find((h) => h.name.toLowerCase() === "location")?.value;
      if (responseCode >= 300 && responseCode < 400 && location) decisions.set(requestId, { redirectUrl: location });
      // webRequest can replace the body and headers of a real response, not its status code
      else decisions.set(requestId, { body: decodeURIComponent(escape(atob(body))), responseHeaders });
      return {};
    },

    "Emulation.setDeviceMetricsOverride": () => unsupported("Device emulation"),
    "Emulation.setGeolocationOverride": () => unsupported("Location emulation"),
    "Emulation.setUserAgentOverride": () => unsupported("User agent emulation"),
    "Emulation.clearDeviceMetricsOverride": () => unsupported("Device emulation"),
  };

  return {
    isEmulated: true,
    onEvent,
    onDetach,
    attach: async () => {},
    detach: async () => {},
    getTargets: async () => [],
    // not "async": Fetch.* decisions must be recorded before this call returns
    sendCommand({ tabId }, method, params) {
      try {
        const handler = handlers[method];
        return Promise.resolve(handler ? handler(tabId, params || {}) : inPage(tabId, method, params));
      } catch (err) {
        return Promise.reject(err);
      }
    },
  };
}
