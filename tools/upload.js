import { attach, sendCommand } from "../lib/cdp.js";
import { getActiveTab } from "../lib/tab-manager.js";
import { resolveRef, isRef } from "../lib/snapshot-refs.js";

export class UploadTool {
  name = "upload";

  async execute(args) {
    const selector = args.selector;
    const files = args.files;

    if (!selector) throw new Error("upload: selector is required (CSS selector or @e ref for file input)");
    if (!files || !Array.isArray(files) || files.length === 0) {
      throw new Error("upload: files is required (array of local file paths)");
    }

    const tab = await getActiveTab();
    await attach(tab.id);

    let nodeId;
    let backendNodeId;

    if (isRef(selector)) {
      

      const nodeInfo = resolveRef(selector);
      if (!nodeInfo) throw new Error(`upload: unknown ref "${selector}". Run snapshot first.`);
      backendNodeId = nodeInfo.backendDOMNodeId;
    } else {
      

      const document = await sendCommand("DOM.getDocument");
      const result = await sendCommand("DOM.querySelector", {
        nodeId: document.root.nodeId,
        selector,
      });
      nodeId = result.nodeId;
      if (!nodeId) throw new Error(`upload: element not found: ${selector}`);
    }

    

    // fileData is only needed where the browser cannot open local paths itself (Firefox)
    const params = { files, ...(args.fileData ? { fileData: args.fileData } : {}) };
    if (backendNodeId != null) {
      params.backendNodeId = backendNodeId;
    } else {
      params.nodeId = nodeId;
    }

    // this also fires the native input and change events
    await sendCommand("DOM.setFileInputFiles", params);

    return { success: true, selector, fileCount: files.length, files };
  }
}
