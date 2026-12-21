import { getDebugger } from "./firefox-debugger.js";
const attachedTabs = new Set();
let activeTabId = null;

let lastSavedState = null;

async function restoreCdpState() {
  try {
    const data = await chrome.storage.session.get(["cdpAttachedTabs", "cdpActiveTabId"]);
    if (data.cdpAttachedTabs) {
      for (const tabId of data.cdpAttachedTabs) attachedTabs.add(tabId);
    }
    if (data.cdpActiveTabId) activeTabId = data.cdpActiveTabId;
    lastSavedState = {
      attached: [...attachedTabs],
      active: activeTabId
    };
  } catch {}
}
restoreCdpState();

async function saveCdpState() {
  const newState = {
    attached: [...attachedTabs],
    active: activeTabId
  };
  if (lastSavedState &&
      lastSavedState.active === newState.active &&
      lastSavedState.attached.length === newState.attached.length &&
      lastSavedState.attached.every((v, i) => v === newState.attached[i])) {
    return;
  }
  lastSavedState = newState;
  try {
    await chrome.storage.session.set({
      cdpAttachedTabs: newState.attached,
      cdpActiveTabId: newState.active,
    });
  } catch {}
}

chrome.tabs.onRemoved.addListener((tabId) => {
  attachedTabs.delete(tabId);
  if (activeTabId === tabId) activeTabId = null;
  saveCdpState();
});

getDebugger().onDetach.addListener((source) => {
  if (source.tabId) {
    attachedTabs.delete(source.tabId);
    if (activeTabId === source.tabId) activeTabId = null;
    saveCdpState();
  }
});

   
                                    
                                               
                        
   
export async function attach(tabId, { force = false } = {}) {
  // MV3 workers can suspend while a tab remains open. The persisted Set is
  // only a hint; re-check Chrome's debugger state before trusting it.
  let alreadyAttached = false;
  if (!force) {
    try {
      const targets = await getDebugger().getTargets();
      alreadyAttached = targets.some((target) => target.tabId === tabId && target.attached);
    } catch {}
  }
  if (force || !alreadyAttached) {
    attachedTabs.delete(tabId);
    try { await getDebugger().detach({ tabId }); } catch {}
    await getDebugger().attach({ tabId }, "1.3");
  }
  attachedTabs.add(tabId);
  activeTabId = tabId;
  // needed to receive dialog events; not awaited, an already open dialog would block it
  getDebugger().sendCommand({ tabId }, "Page.enable")?.catch?.(() => {});
  await saveCdpState();
}

   
                                                 
                                           
                                                    
                                        
   
export async function sendCommand(method, params) {
  if (activeTabId === null) {
    throw new Error("No tab attached. Call attach(tabId) first.");
  }
  return sendTabCommand(activeTabId, method, params);
}

// Keep multi-step operations bound to the tab whose privacy was checked,
// even if a concurrent tool changes the active debugger target.
export async function sendTabCommand(tabId, method, params) {
  try {
    return await getDebugger().sendCommand({ tabId }, method, params);
  } catch (error) {
    if (!/Debugger is not attached to the tab/.test(error?.message || "")) throw error;
    await attach(tabId, { force: true });
    return await getDebugger().sendCommand({ tabId }, method, params);
  }
}

   
                                            
                         
   
export function getActiveTabId() {
  return activeTabId;
}

   
                                                             
                        
   
export function setActiveTabId(tabId) {
  activeTabId = tabId;
  saveCdpState();
}
