import { attach, sendCommand } from "../lib/cdp.js";
import { getActiveTab } from "../lib/tab-manager.js";
import { resolveRef, isRef } from "../lib/snapshot-refs.js";

export class DragDropTool {
  name = "drag_drop";

  async execute(args) {
    const { source, target } = args;
    if (!source) throw new Error("drag_drop: source is required (CSS selector or @e ref)");
    if (!target) throw new Error("drag_drop: target is required (CSS selector or @e ref)");

    const tab = await getActiveTab();
    await attach(tab.id);

    const from = await this.resolve(source);
    const to = await this.resolve(target);

    // scroll first, measure afterwards: scrolling to one element moves the other
    const result = await sendCommand("Runtime.callFunctionOn", {
      objectId: from,
      functionDeclaration: `${dragInPage}`,
      arguments: [{ objectId: to }],
      returnByValue: true,
    });
    if (result.exceptionDetails) throw new Error(`drag_drop: ${result.exceptionDetails.text}`);
    const plan = result.result.value;
    if (plan.error) throw new Error(`drag_drop: ${plan.error}`);
    if (plan.html5) return { success: plan.accepted, mode: "html5", ...(plan.accepted ? {} : { reason: "target does not accept drops" }) };

    await this.mouseDrag(plan.from, plan.to);
    return { success: true, from: plan.from, to: plan.to };
  }

  async resolve(selector) {
    if (isRef(selector)) {
      const node = resolveRef(selector);
      if (!node) throw new Error(`drag_drop: unknown ref "${selector}". Run snapshot first.`);
      const { object } = await sendCommand("DOM.resolveNode", { backendNodeId: node.backendDOMNodeId });
      if (!object?.objectId) throw new Error(`drag_drop: could not resolve ref "${selector}"`);
      return object.objectId;
    }
    const found = await sendCommand("Runtime.evaluate", { expression: `document.querySelector(${JSON.stringify(selector)})` });
    if (!found.result?.objectId) throw new Error(`drag_drop: element not found: ${selector}`);
    return found.result.objectId;
  }

  async mouseDrag(from, to) {
    await sendCommand("Input.dispatchMouseEvent", { type: "mouseMoved", x: from.x, y: from.y });
    await sendCommand("Input.dispatchMouseEvent", { type: "mousePressed", x: from.x, y: from.y, button: "left", buttons: 1, clickCount: 1 });
    const steps = 8;
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      await sendCommand("Input.dispatchMouseEvent", {
        type: "mouseMoved", x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t, button: "left", buttons: 1,
      });
      await new Promise((r) => setTimeout(r, 20));
    }
    await sendCommand("Input.dispatchMouseEvent", { type: "mouseReleased", x: to.x, y: to.y, button: "left", buttons: 0, clickCount: 1 });
  }
}

// runs in the page, "this" is the source element
function dragInPage(target) {
  target.scrollIntoView({ block: "nearest", inline: "nearest" });
  this.scrollIntoView({ block: "nearest", inline: "nearest" });

  // HTML5 drag and drop ignores debugger mouse input, so its events are fired directly
  const draggable = this.closest('[draggable="true"]');
  if (draggable) {
    const dataTransfer = new DataTransfer();
    const fire = (el, type) => el.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer }));
    fire(draggable, "dragstart");
    fire(target, "dragenter");
    const accepted = !fire(target, "dragover");
    if (accepted) fire(target, "drop");
    fire(draggable, "dragend");
    return { html5: true, accepted };
  }

  const centre = (el) => {
    const r = el.getBoundingClientRect();
    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
  };
  const from = centre(this);
  const to = centre(target);
  const inside = (p) => p.x >= 0 && p.y >= 0 && p.x < innerWidth && p.y < innerHeight;
  if (!inside(from) || !inside(to)) return { error: "source and target do not fit on one screen; scroll or enlarge the viewport" };
  return { from, to };
}
