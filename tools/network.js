import { getDebugger } from "../lib/firefox-debugger.js";
import { assertMockHeader } from "../lib/response-headers.js";
import { attach, sendCommand, getActiveTabId } from "../lib/cdp.js";
import { getActiveTab } from "../lib/tab-manager.js";

const capturingTabs = new Set();
const requestStore = new Map(); 

const MAX_REQUESTS_PER_TAB = 500;

const interceptingTabs = new Set();
const interceptRules = new Map(); 

let ruleCounter = 0;

function getRequestMap(tabId) {
  let map = requestStore.get(tabId);
  if (!map) {
    map = new Map();
    requestStore.set(tabId, map);
  }
  return map;
}

chrome.tabs.onRemoved.addListener((tabId) => {
  if (interceptingTabs.has(tabId)) {
    interceptingTabs.delete(tabId);
    interceptRules.delete(tabId);
  }
  if (capturingTabs.has(tabId)) {
    capturingTabs.delete(tabId);
    requestStore.delete(tabId);
  }
});

let listenerAdded = false;

function matchesPattern(url, pattern) {
  const source = pattern.split("*").map((part) => part.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join(".*");
  return new RegExp(source).test(url);
}

function ensureListener() {
  if (listenerAdded) return;
  listenerAdded = true;

  getDebugger().onEvent.addListener((source, method, params) => {
    const tabId = source.tabId;
    if (!tabId) return;

    

    if (capturingTabs.has(tabId)) {
      const store = getRequestMap(tabId);
      if (method === "Network.requestWillBeSent") {
        if (store.size >= MAX_REQUESTS_PER_TAB) {
          const oldestKey = store.keys().next().value;
          store.delete(oldestKey);
        }
        store.set(params.requestId, {
          requestId: params.requestId,
          url: params.request.url,
          method: params.request.method,
          timestamp: params.timestamp,
        });
      }
      if (method === "Network.responseReceived") {
        const entry = store.get(params.requestId);
        if (entry) {
          entry.status = params.response.status;
          entry.mimeType = params.response.mimeType;
        }
      }
      if (method === "Network.loadingFinished") {
        const entry = store.get(params.requestId);
        if (entry) entry.completed = true;
      }
    }

    

    if (interceptingTabs.has(tabId) && method === "Fetch.requestPaused") {
      const rules = interceptRules.get(tabId) || [];
      const url = params.request.url;
      let matchedRule = null;

      for (const rule of rules) {
        if (matchesPattern(url, rule.pattern)) {
          matchedRule = rule;
          break;
        }
      }

      if (!matchedRule) {
        sendCommand("Fetch.continueRequest", { requestId: params.requestId }).catch(() => {});
        return;
      }

      switch (matchedRule.action) {
        case "block":
          sendCommand("Fetch.failRequest", {
            requestId: params.requestId,
            errorReason: "BlockedByClient",
          }).catch(() => {});
          break;

        case "redirect":
          if (matchedRule.redirectUrl) {
            sendCommand("Fetch.fulfillRequest", {
              requestId: params.requestId,
              responseCode: matchedRule.responseCode || 302,
              responseHeaders: [
                { name: "Location", value: matchedRule.redirectUrl },
              ],
              body: "",
            }).catch(() => {});
          } else {
            sendCommand("Fetch.continueRequest", { requestId: params.requestId }).catch(() => {});
          }
          break;

        case "modify":
          const modifiedHeaders = params.request.headers
            ? Object.entries(params.request.headers).map(([name, value]) => ({ name, value }))
            : [];
          if (matchedRule.headers) {
            for (const [name, value] of Object.entries(matchedRule.headers)) {
              const idx = modifiedHeaders.findIndex((h) => h.name.toLowerCase() === name.toLowerCase());
              if (idx >= 0) {
                modifiedHeaders[idx].value = value;
              } else {
                modifiedHeaders.push({ name, value });
              }
            }
          }
          sendCommand("Fetch.continueRequest", {
            requestId: params.requestId,
            headers: modifiedHeaders,
            url: matchedRule.modifyUrl || undefined,
          }).catch(() => {});
          break;

        case "mock":
          const body = matchedRule.mockBody
            ? btoa(unescape(encodeURIComponent(matchedRule.mockBody)))
            : "";
          sendCommand("Fetch.fulfillRequest", {
            requestId: params.requestId,
            responseCode: matchedRule.responseCode || 200,
            responseHeaders: matchedRule.mockHeaders
              ? Object.entries(matchedRule.mockHeaders).map(([name, value]) => ({ name, value }))
              : [{ name: "Content-Type", value: "application/json" }],
            body,
          }).catch(() => {});
          break;

        default:
          sendCommand("Fetch.continueRequest", { requestId: params.requestId }).catch(() => {});
      }
    }
  });
}

export class NetworkTool {
  name = "network";

  async execute(args) {
    const cmd = args.cmd;
    if (!cmd) throw new Error("network: cmd is required (start/stop/list/detail/block_ads/intercept/har_export/websocket_monitor/redirect_chain/api_discovery)");

    switch (cmd) {
      

      case "start":
      case "capture": return this.start();
      case "stop": return this.stop();
      case "list": return this.list(args.filter);
      case "detail":
      case "inspect": return this.detail(args.requestId);
      case "block_ads": return this.blockAds(args.enable !== false);

      

      case "intercept": return this.intercept(args);

      

      case "har_export": return this.harExport();

      

      case "websocket_monitor": return this.websocketMonitor(args);

      

      case "redirect_chain": return this.redirectChain(args);

      

      case "api_discovery": return this.apiDiscovery();

      case "history": return this.history();

      default: throw new Error(`network: unknown cmd "${cmd}"`);
    }
  }

  

  async start() {
    const tab = await getActiveTab();
    await attach(tab.id);
    const tabId = tab.id;

    requestStore.set(tabId, new Map());
    capturingTabs.add(tabId);
    await sendCommand("Network.enable");

    ensureListener();

    return { success: true, message: "network capture started" };
  }

  async stop() {
    const tabId = getActiveTabId();
    if (tabId !== null) {
      capturingTabs.delete(tabId);
      try { await sendCommand("Network.disable"); } catch {}
    }
    return { success: true, message: "network capture stopped" };
  }

  list(filter) {
    const tabId = getActiveTabId();
    let entries = [...(tabId === null ? new Map() : getRequestMap(tabId)).values()];

    if (filter) {
      entries = entries.filter((e) => e.url.includes(filter));
    }

    return {
      count: entries.length,
      requests: entries.map((e) => ({
        requestId: e.requestId,
        url: e.url,
        method: e.method,
        status: e.status,
        mimeType: e.mimeType,
        completed: e.completed ?? false,
      })),
    };
  }

  async detail(requestId) {
    if (!requestId) throw new Error("network: requestId is required for detail");

    const tabId = getActiveTabId();
    const entry = (tabId === null ? new Map() : getRequestMap(tabId)).get(requestId);
    if (!entry) throw new Error(`network: request "${requestId}" not found`);

    const response = await sendCommand("Network.getResponseBody", { requestId });
    let body = response.body;
    if (!response.base64Encoded) {
      try { body = JSON.parse(response.body); } catch {}
    }

    return {
      requestId: entry.requestId,
      url: entry.url,
      method: entry.method,
      status: entry.status,
      mimeType: entry.mimeType,
      base64Encoded: response.base64Encoded,
      body,
    };
  }

  async blockAds(enable = true) {
    const tab = await getActiveTab();
    await attach(tab.id);
    await sendCommand("Network.enable");
    
    if (!enable) {
      await sendCommand("Network.setBlockedURLs", { urls: [] });
      return { success: true, enabled: false, message: "Ad and tracker blocker disabled." };
    }
    
    const blockedUrls = [
      "*analytics*", "*doubleclick*", "*metrika*", "*google-analytics*",
      "*adsystem*", "*adsense*", "*adservice*", "*facebook.net*", "*facebook.com/tr*"
    ];
    
    await sendCommand("Network.setBlockedURLs", { urls: blockedUrls });
    return { success: true, enabled: true, blockedCount: blockedUrls.length, message: "Ad and tracker blocker enabled successfully." };
  }

  

  async intercept(args) {
    const action = args.action;
    if (!action) throw new Error("network(cmd: 'intercept'): action is required (start, stop, add_rule, remove_rule, list_rules)");

    switch (action) {
      case "start": {
        const tab = await getActiveTab();
        await attach(tab.id);
        interceptingTabs.add(tab.id);
        interceptRules.set(tab.id, []);
        ensureListener();
        await sendCommand("Fetch.enable", {
          handleAuthRequests: false,
          patterns: [{ urlPattern: "*" }],
        });
        return { success: true, message: "request interception started" };
      }
      case "stop": {
        const tabId = getActiveTabId();
        if (tabId !== null) {
          interceptingTabs.delete(tabId);
          interceptRules.delete(tabId);
          try { await sendCommand("Fetch.disable"); } catch {}
        }
        return { success: true, message: "request interception stopped" };
      }
      case "add_rule": {
        if (!args.pattern) throw new Error("network(cmd: 'intercept', action: 'add_rule'): pattern is required");
        

        const ruleAction = args.ruleAction || args.action; 
        if (!ruleAction || ruleAction === "add_rule") throw new Error("network(cmd: 'intercept', action: 'add_rule'): ruleAction is required (block, redirect, modify, mock)");

        const tabId = getActiveTabId();
        if (tabId === null || !interceptingTabs.has(tabId)) {
          throw new Error("network(cmd: 'intercept'): not started. Run intercept start first.");
        }

        const rules = interceptRules.get(tabId) || [];
        for (const [name, value] of Object.entries(args.mockHeaders ?? {})) {
          assertMockHeader(name, value);
        }
        const id = `rule_${++ruleCounter}`;
        const rule = {
          id,
          pattern: args.pattern,
          action: ruleAction,
          redirectUrl: args.redirectUrl || null,
          modifyUrl: args.modifyUrl || null,
          headers: args.headers || null,
          mockBody: args.mockBody || null,
          mockHeaders: args.mockHeaders || null,
          responseCode: args.responseCode || null,
        };

        rules.push(rule);
        interceptRules.set(tabId, rules);
        return { success: true, ruleId: id, pattern: args.pattern, action: ruleAction };
      }
      case "remove_rule": {
        if (!args.ruleId) throw new Error("network(cmd: 'intercept', action: 'remove_rule'): ruleId is required");
        const tabId = getActiveTabId();
        const rules = interceptRules.get(tabId) || [];
        const idx = rules.findIndex((r) => r.id === args.ruleId);
        if (idx === -1) throw new Error(`network(cmd: 'intercept'): rule "${args.ruleId}" not found`);

        rules.splice(idx, 1);
        return { success: true, removed: args.ruleId };
      }
      case "list_rules": {
        const tabId = getActiveTabId();
        const rules = (interceptRules.get(tabId) || []).map((r) => ({
          id: r.id,
          pattern: r.pattern,
          action: r.action,
        }));
        return { count: rules.length, rules };
      }
      default:
        throw new Error(`network(cmd: 'intercept'): unknown action "${action}"`);
    }
  }

  

  async harExport() {
    const tab = await getActiveTab();
    await attach(tab.id);

    const result = await sendCommand("Runtime.evaluate", {
      expression: `(() => {
        const entries = performance.getEntriesByType('resource');
        const nav = performance.getEntriesByType('navigation')[0];
        
        const harEntries = entries.map(r => {
          const url = new URL(r.name);
          return {
            startedDateTime: new Date(performance.timeOrigin + r.startTime).toISOString(),
            time: Math.round(r.duration),
            request: {
              method: 'GET',
              url: r.name,
              httpVersion: 'HTTP/1.1',
              headers: [],
              queryString: [...url.searchParams].map(([name, value]) => ({ name, value })),
              cookies: [],
              headersSize: -1,
              bodySize: 0,
            },
            response: {
              status: 200,
              statusText: 'OK',
              httpVersion: 'HTTP/1.1',
              headers: [],
              cookies: [],
              content: {
                size: r.transferSize,
                mimeType: 'application/octet-stream',
              },
              redirectURL: '',
              headersSize: -1,
              bodySize: r.encodedBodySize || 0,
            },
            cache: {},
            timings: {
              blocked: -1,
              dns: Math.round(r.domainLookupEnd - r.domainLookupStart) || -1,
              connect: Math.round(r.connectEnd - r.connectStart) || -1,
              ssl: r.secureConnectionStart > 0 ? Math.round(r.connectEnd - r.secureConnectionStart) : -1,
              send: 0,
              wait: Math.round(r.responseStart - r.requestStart) || 0,
              receive: Math.round(r.responseEnd - r.responseStart) || 0,
            },
          };
        });

        return {
          log: {
            version: '1.2',
            creator: { name: 'OpenWeb', version: '1.6.1' },
            browser: { name: navigator.userAgent.split('/')[0] || 'Chrome', version: navigator.userAgent },
            pages: [{
              startedDateTime: new Date().toISOString(),
              id: 'page_1',
              title: document.title,
              pageTimings: {
                onContentLoad: Math.round(nav?.domContentLoadedEventEnd || 0),
                onLoad: Math.round(nav?.loadEventEnd || 0),
              },
            }],
            entries: harEntries,
            entryCount: harEntries.length,
          },
        };
      })()`,
      returnByValue: true,
      awaitPromise: false,
    });

    if (result.exceptionDetails) {
      throw new Error(`network(cmd: 'har_export'): ${result.exceptionDetails.text}`);
    }

    const data = result.result?.value || {};
    data.url = tab.url;
    data.exportedAt = new Date().toISOString();
    return data;
  }

  

  async websocketMonitor(args) {
    const action = args.action || "capture";
    const maxMessages = args.maxMessages || 100;

    const tab = await getActiveTab();
    await attach(tab.id);

    if (action === "capture") {
      const result = await sendCommand("Runtime.evaluate", {
        expression: `(() => {
          window.__wsMessages = window.__wsMessages || [];
          
          if (!window.__wsIntercepted) {
            const OriginalWebSocket = window.WebSocket;
            window.WebSocket = function(url, protocols) {
              const ws = new OriginalWebSocket(url, protocols);
              ws.__url = url;
              
              const originalSend = ws.send.bind(ws);
              ws.send = function(data) {
                window.__wsMessages.push({
                  type: "send",
                  url: ws.__url,
                  data: typeof data === "string" ? data : "[Binary/Blob]",
                  timestamp: Date.now(),
                });
                if (window.__wsMessages.length > ${maxMessages}) window.__wsMessages.shift();
                return originalSend(data);
              };
              
              const originalOnMessage = ws.onmessage;
              ws.onmessage = function(event) {
                window.__wsMessages.push({
                  type: "receive",
                  url: ws.__url,
                  data: typeof event.data === "string" ? event.data : "[Binary/Blob]",
                  timestamp: Date.now(),
                });
                if (window.__wsMessages.length > ${maxMessages}) window.__wsMessages.shift();
                if (originalOnMessage) originalOnMessage.call(this, event);
              };
              
              ws.addEventListener("message", (event) => {
                window.__wsMessages.push({
                  type: "receive",
                  url: ws.__url,
                  data: typeof event.data === "string" ? event.data : "[Binary/Blob]",
                  timestamp: Date.now(),
                });
                if (window.__wsMessages.length > ${maxMessages}) window.__wsMessages.shift();
              });
              
              return ws;
            };
            window.WebSocket.prototype = OriginalWebSocket.prototype;
            window.__wsIntercepted = true;
          }
          
          return {
            status: "interceptors_installed",
            messageCount: window.__wsMessages.length,
          };
        })()`,
        returnByValue: true,
        ...(getDebugger().isEmulated ? { pageWorld: true } : {}),
        awaitPromise: false,
      });

      if (result.exceptionDetails) throw new Error(`network(cmd: 'websocket_monitor'): ${result.exceptionDetails.text}`);
      return result.result?.value || {};
    }

    if (action === "read") {
      const result = await sendCommand("Runtime.evaluate", {
        expression: `(() => {
          const msgs = window.__wsMessages || [];
          return {
            messageCount: msgs.length,
            messages: msgs.slice(-${maxMessages}),
          };
        })()`,
        returnByValue: true,
        ...(getDebugger().isEmulated ? { pageWorld: true } : {}),
        awaitPromise: false,
      });

      if (result.exceptionDetails) throw new Error(`network(cmd: 'websocket_monitor'): ${result.exceptionDetails.text}`);
      return result.result?.value || {};
    }

    if (action === "clear") {
      const result = await sendCommand("Runtime.evaluate", {
        expression: `(() => { window.__wsMessages = []; return { status: "cleared" }; })()`,
        returnByValue: true,
        ...(getDebugger().isEmulated ? { pageWorld: true } : {}),
        awaitPromise: false,
      });

      if (result.exceptionDetails) throw new Error(`network(cmd: 'websocket_monitor'): ${result.exceptionDetails.text}`);
      return result.result?.value || {};
    }

    throw new Error(`network(cmd: 'websocket_monitor'): unknown action "${action}". Use: capture, read, clear`);
  }

  

  async redirectChain(args) {
    if (!args.url) throw new Error("network(cmd: 'redirect_chain'): url is required");
    const tab = await getActiveTab();
    await attach(tab.id);
    await sendCommand("Network.enable");

    // page scripts cannot see redirects, the protocol events can
    const target = new URL(args.url, tab.url).href;
    const chain = [];
    let requestId = null;
    const listener = (source, method, params) => {
      if (source.tabId !== tab.id) return;
      if (method === "Network.requestWillBeSent") {
        if (!requestId && params.request.url === target) requestId = params.requestId;
        if (params.requestId === requestId && params.redirectResponse) {
          chain.push({ url: params.redirectResponse.url, status: params.redirectResponse.status });
        }
      }
      if (method === "Network.responseReceived" && params.requestId === requestId) {
        chain.push({ url: params.response.url, status: params.response.status });
      }
    };
    getDebugger().onEvent.addListener(listener);
    try {
      await sendCommand("Runtime.evaluate", {
        expression: `fetch(${JSON.stringify(target)}, { mode: 'no-cors', cache: 'no-store' }).then(() => 1, () => 0)`,
        awaitPromise: true,
        // in Firefox only the page's own requests are attributed to the tab
        ...(getDebugger().isEmulated ? { pageWorld: true } : {}),
      });
      await new Promise((r) => setTimeout(r, 200));
    } finally {
      getDebugger().onEvent.removeListener(listener);
    }
    if (!chain.length) throw new Error(`network(cmd: 'redirect_chain'): ${target} could not be requested`);
    return { redirects: chain.length - 1, chain };
  }

  async history() {
    const tab = await getActiveTab();
    await attach(tab.id);

    const result = await sendCommand("Runtime.evaluate", {
      expression: `(() => {
        const entries = performance.getEntriesByType('resource');
        const xhrAndFetch = entries.filter(r =>
          r.initiatorType === 'fetch' || r.initiatorType === 'xmlhttprequest'
        );
        return {
          count: xhrAndFetch.length,
          requests: xhrAndFetch.map(r => ({
            url: r.name,
            initiatorType: r.initiatorType,
            duration: Math.round(r.duration),
            transferSize: r.transferSize,
            startTime: Math.round(r.startTime),
          })),
        };
      })()`,
      returnByValue: true,
      awaitPromise: false,
    });

    if (result.exceptionDetails) {
      throw new Error("network(cmd: 'history'): " + result.exceptionDetails.text);
    }
    const data = result.result?.value || { count: 0, requests: [] };
    data.note = "History is read-only from Performance API. Use cmd: 'start' before navigation to capture full request/response details.";
    return data;
  }

  async apiDiscovery() {
    const tab = await getActiveTab();
    await attach(tab.id);

    const expr = "(() => {\n" +
      "  const endpoints = new Set();\n" +
      "  const scripts = [...document.querySelectorAll('script')].map(s => s.textContent || '').join('\\n');\n" +
      "  const patterns = [\n" +
      "    /fetch\\(['\"/]([^'\"/]+)['\"/]/g,\n" +
      "    /axios\\.(get|post|put|delete|patch)\\(['\"/]([^'\"/]+)['\"/]/g,\n" +
      "    /\\$\\.(get|post|put|delete|ajax)\\(\\{[^}]*url:\\s*['\"/]([^'\"/]+)['\"/]/g,\n" +
      "    /['\"/](https?:\\/\\/[^'\"/]+\\/api\\/[^'\"]*)['\"/]/g,\n" +
      "    /['\"/](https?:\\/\\/[^'\"/]+\\/graphql[^'\"]*)['\"/]/g,\n" +
      "    /['\"/](\\/api\\/[^'\"]*)['\"/]/g,\n" +
      "    /['\"/](\\/v\\d+\\/[^'\"]*)['\"/]/g,\n" +
      "    /['\"/](\\/rest\\/[^'\"]*)['\"/]/g,\n" +
      "    /['\"/]([^'\"]*\\/(?:graphql|swagger|openapi)[^'\"]*)['\"]/g,\n" +
      "  ];\n" +
      "  for (const pattern of patterns) {\n" +
      "    let match;\n" +
      "    while ((match = pattern.exec(scripts)) !== null) {\n" +
      "      const url = match[1] || match[2];\n" +
      "      if (url && url.length > 3 && !url.includes('\\\\${')) endpoints.add(url);\n" +
      "    }\n" +
      "  }\n" +
      "  const fetchUrls = performance.getEntriesByType('resource')\n" +
      "    .filter(r => r.initiatorType === 'fetch' || r.initiatorType === 'xmlhttprequest')\n" +
      "    .map(r => r.name);\n" +
      "  for (const url of fetchUrls) {\n" +
      "    try {\n" +
      "      const u = new URL(url);\n" +
      "      if (u.pathname.includes('/api/') || u.pathname.includes('/graphql') || u.pathname.match(/\\/v\\d+\\//)) {\n" +
      "        endpoints.add(url);\n" +
      "      }\n" +
      "    } catch {}\n" +
      "  }\n" +
      "  const uniqueEndpoints = [...endpoints].filter(e => e.length > 3).slice(0, 50);\n" +
      "  return {\n" +
      "    totalFound: uniqueEndpoints.length,\n" +
      "    endpoints: uniqueEndpoints,\n" +
      "    fromPerformanceAPI: fetchUrls.filter(u => {\n" +
      "      try { return new URL(u).pathname.includes('/api/') || new URL(u).pathname.includes('/graphql'); }\n" +
      "      catch { return false; }\n" +
      "    }).length,\n" +
      "  };\n" +
      "})()";

    const result = await sendCommand("Runtime.evaluate", {
      expression: expr,
      returnByValue: true,
      awaitPromise: false,
    });

    if (result.exceptionDetails) throw new Error("network(cmd: 'api_discovery'): " + result.exceptionDetails.text);
    const data = result.result?.value || {};
    data.url = tab.url;
    return data;
  }
}
