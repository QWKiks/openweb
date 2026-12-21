import { getDebugger } from "./firefox-debugger.js";
// Tracks JavaScript dialogs on attached tabs. A dialog blocks the page, so tools must
// report it instead of waiting until they time out.
const pending = new Map(); // tabId -> { type, message, defaultPrompt }
const auto = new Map();    // tabId -> { accept, promptText }
const watchers = new Set();

getDebugger().onEvent.addListener((source, method, params) => {
  const tabId = source.tabId;
  if (method === "Page.javascriptDialogClosed") pending.delete(tabId);
  if (method !== "Page.javascriptDialogOpening") return;

  const handler = auto.get(tabId);
  if (handler) {
    getDebugger().sendCommand({ tabId }, "Page.handleJavaScriptDialog", {
      accept: handler.accept,
      promptText: handler.promptText || params.defaultPrompt || "",
    }).catch(() => {});
    return;
  }
  const dialog = { type: params.type, message: params.message, defaultPrompt: params.defaultPrompt || "" };
  pending.set(tabId, dialog);
  for (const watcher of watchers) watcher(tabId, dialog);
});

export const getDialog = (tabId) => pending.get(tabId);
export const clearDialog = (tabId) => pending.delete(tabId);
export const setAutoDialog = (tabId, handler) => (handler ? auto.set(tabId, handler) : auto.delete(tabId));

export function watchDialogs(watcher) {
  watchers.add(watcher);
  return () => watchers.delete(watcher);
}
