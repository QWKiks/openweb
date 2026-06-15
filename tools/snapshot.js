import { attach, sendCommand } from "../lib/cdp.js";
import { getActiveTab } from "../lib/tab-manager.js";
import { clearRefs, createRef, INTERACTIVE_ROLES, saveRefs, beginSnapshot } from "../lib/snapshot-refs.js";

let lastSnapshotHash = null;
let lastSnapshotTime = 0;

export function invalidateSnapshotCache() {
  lastSnapshotHash = null;
  lastSnapshotTime = 0;
}

export class SnapshotTool {
  name = "snapshot";

  async execute(args) {
    const selector = args.selector;
    const interactiveOnly = args.interactiveOnly !== false; 

    const format = args.format || "text";
    const maxLength = args.maxLength || 50000;
    let maxDepth = args.maxDepth || 8;

    const tab = await getActiveTab();
    await attach(tab.id);

    if (args.adaptiveDepth !== false && !args.maxDepth) {
      maxDepth = this.detectAdaptiveDepth(tab.url);
    }

    beginSnapshot();

    let result = null;
    if (selector) {
      try {
        const doc = await sendCommand("DOM.getDocument", { depth: -1, pierce: true });
        let targetNodeId;
        try {
          const queryRes = await sendCommand("DOM.querySelector", { nodeId: doc.root.nodeId, selector });
          targetNodeId = queryRes.nodeId;
        } catch (err) {
          throw new Error(`snapshot: element matching selector "${selector}" was not found on the page`);
        }

        if (targetNodeId) {
          result = await sendCommand("Accessibility.getPartialAXTree", { nodeId: targetNodeId });
        }
      } catch (err) {
        

        console.warn(`[Snapshot Filter] getPartialAXTree failed: ${err.message}. Capturing full tree.`);
      }
    }

    if (!result) {
      result = await sendCommand("Accessibility.getFullAXTree");
    }
    let tree = this.buildTree(result.nodes, null, interactiveOnly);
    

    saveRefs();
    let treeStr;
    let isTruncated = false;
    let finalTree = tree;

    if (format === "text") {
      finalTree = this.formatToIndentedText(tree, 0, maxDepth);
      treeStr = finalTree;
      if (treeStr.length > maxLength) {
        treeStr = treeStr.slice(0, maxLength);
        finalTree = treeStr;
        isTruncated = true;
      }
    } else {
      treeStr = JSON.stringify(tree);
      if (treeStr.length > maxLength) {
        finalTree = treeStr.slice(0, maxLength);
        isTruncated = true;
      }
    }

    const currentHash = this.simpleHash(treeStr);

    if (currentHash === lastSnapshotHash && args.force !== true) {
      return {
        unchanged: true,
        cached: true,
        hint: "Page tree unchanged since last snapshot. Use existing @e refs.",
        url: tab.url
      };
    }

    lastSnapshotHash = currentHash;
    lastSnapshotTime = Date.now();

    return { 
      url: tab.url, 
      title: tab.title, 
      tree: finalTree,
      truncated: isTruncated,
      cached: false,
      estimatedTokens: Math.round(treeStr.length / 4),
      suggestedNextTool: "click or fill using @e refs from tree"
    };
  }

  simpleHash(str) {
    let h = 0x811c9dc5;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = (h * 0x01000193) >>> 0;
    }
    return (h >>> 0).toString(36).slice(0, 8);
  }

  detectAdaptiveDepth(url) {
    if (!url) return 8;
    const simplePatterns = [/\/login/i, /\/signin/i, /\/signup/i, /\/register/i, /\.html$/];
    const complexPatterns = [/\/dashboard/i, /\/admin/i, /\/app/i, /\.tsx?$/, /\.jsx?$/];
    if (simplePatterns.some(p => p.test(url))) return 4;
    if (complexPatterns.some(p => p.test(url))) return 10;
    return 8;
  }

  buildTree(nodes, allowedBackendIds, interactiveOnly) {
    const nodeMap = new Map();
    for (const node of nodes) nodeMap.set(node.nodeId, node);
    if (nodes.length === 0) return [];
    return this.formatChildren(nodes[0], nodeMap, allowedBackendIds, interactiveOnly);
  }

  formatChildren(root, nodeMap, allowedBackendIds, interactiveOnly) {
    const results = [];

    const format = (node) => {
      

      if (allowedBackendIds && node.backendDOMNodeId != null && !allowedBackendIds.has(node.backendDOMNodeId)) {
        return null;
      }

      const role = node.role?.value;
      if (!role || role === "none" || role === "generic") {
        if (node.childIds?.length) {
          const children = [];
          for (const childId of node.childIds) {
            const child = nodeMap.get(childId);
            if (child) {
              const formatted = format(child);
              if (formatted) {
                if (Array.isArray(formatted)) children.push(...formatted);
                else children.push(formatted);
              }
            }
          }
          return children.length === 1 ? children[0] : children.length > 0 ? children : null;
        }
        return null;
      }

      const entry = { role };

      if (node.name?.value) entry.name = node.name.value;
      if (node.value?.value) entry.value = node.value.value;
      if (node.description?.value) entry.description = node.description.value;

      let isInteractive = false;
      if (INTERACTIVE_ROLES.has(role) && node.backendDOMNodeId != null) {
        entry.ref = `@${createRef(node.backendDOMNodeId, role, node.name?.value ?? "")}`;
        isInteractive = true;
      }

      if (node.childIds?.length) {
        const children = [];
        for (const childId of node.childIds) {
          const child = nodeMap.get(childId);
          if (child) {
            const formatted = format(child);
            if (formatted) {
              if (Array.isArray(formatted)) children.push(...formatted);
              else children.push(formatted);
            }
          }
        }
        if (children.length > 0) entry.children = children;
      }

      

      if (interactiveOnly) {
        if (isInteractive || entry.children?.length > 0) {
          return entry;
        }
        return null;
      }

      return entry;
    };

    if (root.childIds) {
      for (const childId of root.childIds) {
        const child = nodeMap.get(childId);
        if (child) {
          const formatted = format(child);
          if (formatted) {
            if (Array.isArray(formatted)) results.push(...formatted);
            else results.push(formatted);
          }
        }
      }
    }

    return results;
  }

  formatToIndentedText(nodes, depth = 0, maxDepth = 8) {
    if (!nodes || nodes.length === 0) return "";
    const parts = [];
    const indent = "  ".repeat(depth);
    for (const node of nodes) {
      if (Array.isArray(node)) {
        parts.push(this.formatToIndentedText(node, depth, maxDepth));
        continue;
      }
      
      const nodeParts = [];
      nodeParts.push(`[${node.role}`);
      if (node.ref) nodeParts.push(` ${node.ref}`);
      nodeParts.push(`]`);
      
      const extra = [];
      if (node.name) extra.push(`name="${node.name}"`);
      if (node.value) extra.push(`value="${node.value}"`);
      if (node.description) extra.push(`desc="${node.description}"`);
      
      const extraStr = extra.length > 0 ? " " + extra.join(" ") : "";
      parts.push(`${indent}- ${nodeParts.join("")}${extraStr}\n`);
      
      if (node.children && node.children.length > 0 && depth < maxDepth) {
        parts.push(this.formatToIndentedText(node.children, depth + 1, maxDepth));
      }
    }
    return parts.join("");
  }
}
