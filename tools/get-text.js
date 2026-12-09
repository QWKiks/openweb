import { attach, sendCommand } from "../lib/cdp.js";
import { getActiveTab } from "../lib/tab-manager.js";
import { resolveRef, isRef } from "../lib/snapshot-refs.js";

export class GetTextTool {
  name = "get_text";

  async execute(args) {
    const selector = args.selector || null;
    const includeHidden = args.includeHidden || false;
    const maxLength = args.maxLength || 50000;
    const format = args.format || "text";

    const tab = await getActiveTab();
    await attach(tab.id);

    

    if (format === "meta" || format === "structured") {
      return this.getPageMeta();
    }

    if (format !== "text") {
      const part = { head_only: "head", body_only: "body" }[format];
      const target = selector || part;
      const result = !target
        ? await this.getPageHtml()
        : isRef(target) ? await this.getHtmlByRef(target) : await this.getHtmlBySelector(target);
      const html = result.html || "";
      return { ...result, html: html.slice(0, maxLength), truncated: html.length > maxLength, length: html.length };
    }

    if (!selector) {
      return this.getPageText(maxLength, includeHidden);
    }

    return isRef(selector) ? this.getTextByRef(selector, maxLength) : this.getTextBySelector(selector, maxLength);
  }

  async getPageText(maxLength, includeHidden) {
    const result = await sendCommand("Runtime.evaluate", {
      expression: `(() => {
        const root = document.body;
        if (!root) return '';
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null, false);
        const textParts = [];
        const ignoreTags = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'SVG', 'TEMPLATE']);
        let node;
        while ((node = walker.nextNode())) {
          const parent = node.parentElement;
          if (!parent || ignoreTags.has(parent.tagName)) continue;
          if (!${includeHidden}) {
            const s = getComputedStyle(parent);
            if (s.display === 'none' || s.visibility === 'hidden' || s.opacity === '0') continue;
          }
          const trimmed = node.nodeValue.trim();
          if (trimmed) textParts.push(trimmed);
        }
        return textParts.join('\\n');
      })()`,
      returnByValue: true,
      awaitPromise: false,
    });

    if (result.exceptionDetails) throw new Error(`get_text: ${result.exceptionDetails.text}`);
    const text = result.result.value || "";
    const truncatedText = text.slice(0, maxLength);
    return { 
      text: truncatedText, 
      length: text.length, 
      truncated: text.length > maxLength,
      estimatedTokens: Math.round(truncatedText.length / 4)
    };
  }

  async getTextByRef(ref, maxLength) {
    const nodeInfo = resolveRef(ref);
    if (!nodeInfo) throw new Error(`get_text: unknown ref "${ref}". RECOMMENDATION: The page may have performed an SPA update or navigated away. Run 'snapshot' first to get the latest updated @e refs.`);

    let object;
    try {
      ({ object } = await sendCommand("DOM.resolveNode", {
        backendNodeId: nodeInfo.backendDOMNodeId,
      }));
    } catch (err) {
      throw new Error(
        `get_text: element "${ref}" was recreated by the page (SPA update). RECOMMENDATION: Run 'snapshot' again to get updated @e refs.`
      );
    }
    if (!object?.objectId) throw new Error(`get_text: could not resolve ref "${ref}" to DOM element. RECOMMENDATION: The element might have been removed from the DOM. Run 'snapshot' again to verify.`);

    const result = await sendCommand("Runtime.callFunctionOn", {
      objectId: object.objectId,
      functionDeclaration: `function() {
        return this.innerText || this.textContent || '';
      }`,
      returnByValue: true,
    });

    try { await sendCommand("Runtime.releaseObject", { objectId: object.objectId }); } catch {}

    if (result.exceptionDetails) throw new Error(`get_text: ${result.exceptionDetails.text}`);
    const text = result.result.value || "";
    const truncatedText = text.slice(0, maxLength);
    return { 
      text: truncatedText, 
      length: text.length, 
      truncated: text.length > maxLength, 
      ref,
      estimatedTokens: Math.round(truncatedText.length / 4)
    };
  }

  async getTextBySelector(selector, maxLength) {
    const result = await sendCommand("Runtime.evaluate", {
      expression: `(() => {
        const el = document.querySelector(${JSON.stringify(selector)});
        if (!el) return { error: ${JSON.stringify("element not found: " + selector)} };
        const text = el.innerText || el.textContent || '';
        return { text, tag: el.tagName };
      })()`,
      returnByValue: true,
      awaitPromise: false,
    });

    if (result.exceptionDetails) throw new Error(`get_text: ${result.exceptionDetails.text}`);
    const val = result.result.value;
    if (val?.error) throw new Error(`get_text: ${val.error}. RECOMMENDATION: If using a snapshot ref, ensure it is written as "@e12" (with an '@'). If using CSS, check if selector matches a valid element on the page.`);

    const text = val.text || "";
    const truncatedText = text.slice(0, maxLength);
    return {
      text: truncatedText,
      length: text.length,
      truncated: text.length > maxLength,
      selector,
      tag: val.tag,
      estimatedTokens: Math.round(truncatedText.length / 4)
    };
  }

  async getPageHtml() {
    const result = await sendCommand("Runtime.evaluate", {
      expression: `(() => ({
        html: document.documentElement.outerHTML,
        title: document.title,
        url: location.href
      }))()`,
      returnByValue: true,
      awaitPromise: false,
    });

    if (result.exceptionDetails) throw new Error(`get_text (html): ${result.exceptionDetails.text}`);
    const val = result.result.value || {};
    return { 
      html: val.html || "", 
      title: val.title || "", 
      url: val.url || "",
      estimatedTokens: Math.round((val.html || "").length / 4)
    };
  }

  async getHtmlByRef(ref) {
    const nodeInfo = resolveRef(ref);
    if (!nodeInfo) throw new Error(`get_text (html): unknown ref "${ref}". RECOMMENDATION: The page may have performed an SPA update or navigated away. Run 'snapshot' first to get the latest updated @e refs.`);

    let object;
    try {
      ({ object } = await sendCommand("DOM.resolveNode", {
        backendNodeId: nodeInfo.backendDOMNodeId,
      }));
    } catch (err) {
      throw new Error(
        `get_text (html): element "${ref}" was recreated by the page (SPA update). RECOMMENDATION: Run 'snapshot' again to get updated @e refs.`
      );
    }
    if (!object?.objectId) throw new Error(`get_text (html): could not resolve ref "${ref}" to DOM element. RECOMMENDATION: The element might have been removed from the DOM. Run 'snapshot' again to verify.`);

    const result = await sendCommand("Runtime.callFunctionOn", {
      objectId: object.objectId,
      functionDeclaration: `function() {
        return { html: this.outerHTML || this.innerHTML || '', tag: this.tagName };
      }`,
      returnByValue: true,
    });
    try { await sendCommand("Runtime.releaseObject", { objectId: object.objectId }); } catch {}

    if (result.exceptionDetails) throw new Error(`get_text (html): ${result.exceptionDetails.text}`);
    const val = result.result.value || {};
    if (val.html) {
      val.estimatedTokens = Math.round(val.html.length / 4);
    }
    return val;
  }

  async getHtmlBySelector(selector) {
    const result = await sendCommand("Runtime.evaluate", {
      expression: `(() => {
        const el = document.querySelector(${JSON.stringify(selector)});
        if (!el) return { error: ${JSON.stringify("element not found: " + selector)} };
        return { html: el.outerHTML || el.innerHTML || '', tag: el.tagName };
      })()`,
      returnByValue: true,
      awaitPromise: false,
    });

    if (result.exceptionDetails) throw new Error(`get_text (html): ${result.exceptionDetails.text}`);
    const val = result.result.value || {};
    if (val.error) throw new Error(`get_text (html): ${val.error}. RECOMMENDATION: If using a snapshot ref, ensure it is written as "@e12" (with an '@'). If using CSS, check if selector matches a valid element on the page.`);
    if (val.html) {
      val.estimatedTokens = Math.round(val.html.length / 4);
    }
    return val;
  }

  async getPageMeta() {
    const result = await sendCommand("Runtime.evaluate", {
      expression: `(() => {
        const meta = {};
        document.querySelectorAll('meta[name], meta[property]').forEach((m) => {
          meta[m.getAttribute('name') || m.getAttribute('property')] = m.getAttribute('content') || '';
        });
        const list = (selector, attr) => [...document.querySelectorAll(selector)].map((e) => e[attr]).filter(Boolean).slice(0, 40);
        return {
          title: document.title,
          url: location.href,
          lang: document.documentElement.lang || undefined,
          meta,
          scripts: list('script[src]', 'src'),
          stylesheets: list('link[rel="stylesheet"]', 'href'),
        };
      })()`,
      returnByValue: true,
    });
    if (result.exceptionDetails) throw new Error(`get_text (meta): ${result.exceptionDetails.text}`);
    return result.result.value;
  }
}

