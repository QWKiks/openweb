import { attach, sendCommand } from "../lib/cdp.js";
import { getActiveTab } from "../lib/tab-manager.js";
import { resolveRef, isRef } from "../lib/snapshot-refs.js";

export class ScreenshotTool {
  name = "screenshot";

  async execute(args) {
    const tab = await getActiveTab();
    await attach(tab.id);

    const format = args.format || "jpeg";
    const quality = format === "jpeg" ? (args.quality || 60) : undefined;
    const selector = typeof args.selector === "string" ? args.selector : "";
    const lowRes = args.lowRes !== false;

    const options = { format };
    if (quality !== undefined) options.quality = quality;

    const ratio = (await sendCommand("Runtime.evaluate", { expression: "devicePixelRatio", returnByValue: true })).result?.value || 1;
    // scale so that the image is at most 800 px wide, also on high-density screens
    const fit = (width) => (lowRes ? Math.min(1, 800 / (width * ratio)) : 1);

    const crop = { x: Number(args.x), y: Number(args.y), width: Number(args.width), height: Number(args.height) };
    const hasCrop = Object.values(crop).every(Number.isFinite) && crop.width > 0 && crop.height > 0;

    if (hasCrop && !selector) {
      options.clip = { ...crop, scale: 1 };
    } else if (selector) {
      const objectId = isRef(selector)
        ? await this.objectIdFromRef(selector)
        : await this.objectIdFromSelector(selector);
      const measured = await sendCommand("Runtime.callFunctionOn", {
        objectId,
        functionDeclaration: `function() {
          this.scrollIntoView({ block: 'center', inline: 'center' });
          const r = this.getBoundingClientRect();
          return { x: r.left + scrollX, y: r.top + scrollY, width: r.width, height: r.height };
        }`,
        returnByValue: true,
      });
      const box = measured.result?.value;
      if (!box || box.width <= 0 || box.height <= 0) {
        throw new Error("screenshot: element has no layout box (display:none / detached / zero-size).");
      }
      options.clip = { ...box, scale: fit(box.width) };
      options.captureBeyondViewport = true;
    } else {
      const view = (await sendCommand("Page.getLayoutMetrics")).cssVisualViewport;
      options.clip = { x: view.pageX, y: view.pageY, width: view.clientWidth, height: view.clientHeight, scale: fit(view.clientWidth) };
    }

    const result = await sendCommand("Page.captureScreenshot", options);
    return { format, dataLength: result.data.length, data: result.data };
  }

  async objectIdFromRef(ref) {
    const nodeInfo = resolveRef(ref);
    if (!nodeInfo) throw new Error(`screenshot: unknown ref "${ref}". Run snapshot first to get refs.`);

    const { object } = await sendCommand("DOM.resolveNode", {
      backendNodeId: nodeInfo.backendDOMNodeId,
    });
    if (!object?.objectId) throw new Error(`screenshot: could not resolve ref "${ref}" to DOM element`);
    return object.objectId;
  }

  async objectIdFromSelector(selector) {
    const result = await sendCommand("Runtime.evaluate", {
      expression: `document.querySelector(${JSON.stringify(selector)})`,
      returnByValue: false,
    });
    if (result.exceptionDetails) throw new Error(`screenshot: ${result.exceptionDetails.text}`);
    if (result.result.subtype === "null" || !result.result.objectId) {
      throw new Error(`screenshot: element not found: ${selector}`);
    }
    return result.result.objectId;
  }
}
