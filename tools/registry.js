import { attach, setActiveTabId, getActiveTabId } from "../lib/cdp.js";
import { getDialog, watchDialogs } from "../lib/dialogs.js";

// tools whose action can open a dialog, which would block them until it is answered
const DIALOG_PRONE = new Set(["click", "send_keys", "evaluate", "fill", "select", "form_fill", "hover", "drag_drop"]);
// tools that still work while a dialog is open
const DIALOG_SAFE = new Set(["dialog", "list_tabs", "close_tab", "navigate", "find_tab"]);
const DIALOG_NOTE = 'A dialog is open and blocks the page. Answer it with dialog(cmd: "handle", accept: true|false).';

async function run(tool, args) {
  const open = getDialog(getActiveTabId());
  if (open && !DIALOG_SAFE.has(tool.name)) {
    throw new Error(`${open.type} dialog "${open.message}" is open. ${DIALOG_NOTE}`);
  }
  if (!DIALOG_PRONE.has(tool.name)) return tool.execute(args);

  let stop;
  const opened = new Promise((resolve) => {
    stop = watchDialogs((tabId, dialog) => {
      if (tabId === getActiveTabId()) resolve({ dialog, note: DIALOG_NOTE });
    });
  });
  const action = tool.execute(args);
  action.catch(() => {}); // it may fail later, after the dialog has already been reported
  try {
    return await Promise.race([action, opened]);
  } finally {
    stop();
  }
}

const toolMap = new Map();

const GLOBAL_TOOLS = new Set([
  "close_tab", "list_tabs", "close_session", "session",
]);

   
                            
                                                                             
   
export function register(tool) {
  toolMap.set(tool.name, tool);
}

   
                          
                                                            
                                                              
                       
                       
                             
   
export async function executeTool(name, args) {
  const tool = toolMap.get(name);
  if (!tool) {
    throw new Error(`Unknown tool: ${name}`);
  }

  const requestedTabId = args._tabId;
  if (requestedTabId != null && !GLOBAL_TOOLS.has(name)) {
    

    await attach(requestedTabId);
    setActiveTabId(requestedTabId);
    delete args._tabId;
    // an explicit tab means "use that tab", not "open a new one"
    if (name === "navigate" && args.newTab === undefined) args.newTab = false;

    return run(tool, args);
  }

  return run(tool, args);
}

   
                                 
                      
   
export function getToolNames() {
  return [...toolMap.keys()];
}
