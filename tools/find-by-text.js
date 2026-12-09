import { attach, sendCommand } from "../lib/cdp.js";
import { getActiveTab } from "../lib/tab-manager.js";

export class FindByTextTool {
  name = "find_by_text";

  async execute(args) {
    const { text, tag = null, exact = false, returnMultiple = false } = args;
    if (!text) throw new Error("find_by_text: text is required");

    const tab = await getActiveTab();
    await attach(tab.id);

    const result = await sendCommand("Runtime.evaluate", {
      expression: `(${search})(${JSON.stringify(text)}, ${JSON.stringify(tag)}, ${!!exact}, ${returnMultiple ? 10 : 1})`,
      returnByValue: true,
    });
    if (result.exceptionDetails) throw new Error(`find_by_text: ${result.exceptionDetails.text}`);
    const results = result.result.value;
    return { found: results.length > 0, count: results.length, results, text };
  }
}

// runs in the page
function search(text, tag, exact, limit) {
  const INTERACTIVE = "a,button,input,select,textarea,label,summary,[role=button],[role=link],[role=tab],[role=menuitem],[role=option],[onclick]";
  const norm = (s) => (s || "").replace(/\s+/g, " ").trim();
  const wanted = norm(text).toLowerCase();

  const labelsOf = (el) => [
    el.getAttribute("aria-label"),
    el.getAttribute("placeholder"),
    el.getAttribute("title"),
    el.getAttribute("alt"),
    el.tagName === "INPUT" && /^(button|submit|reset)$/.test(el.type) ? el.value : null,
    el.textContent && el.textContent.length <= 300 ? el.textContent : null,
  ].map(norm).filter(Boolean);

  const unique = (el) => {
    const parts = [];
    for (let node = el; node && node.nodeType === 1; node = node.parentElement) {
      if (node.id && document.querySelectorAll("#" + CSS.escape(node.id)).length === 1) {
        parts.unshift("#" + CSS.escape(node.id));
        break;
      }
      const name = node.tagName.toLowerCase();
      const twins = node.parentElement ? [...node.parentElement.children].filter((c) => c.tagName === node.tagName) : [];
      parts.unshift(twins.length > 1 ? `${name}:nth-of-type(${twins.indexOf(node) + 1})` : name);
      if (document.querySelectorAll(parts.join(" > ")).length === 1) break;
    }
    return parts.join(" > ");
  };

  const matches = [];
  for (const el of document.querySelectorAll(tag || "body *")) {
    if (/^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE|OPTION)$/.test(el.tagName)) continue;
    if (!el.getClientRects().length || getComputedStyle(el).visibility === "hidden") continue;
    const label = labelsOf(el).find((l) => (exact ? l.toLowerCase() === wanted : l.toLowerCase().includes(wanted)));
    if (label) matches.push({ el, label, exact: label.toLowerCase() === wanted, interactive: el.matches(INTERACTIVE) });
  }

  // keep the most specific element: drop containers whose child matched, and text nodes inside a matched control
  const kept = matches.filter((m) =>
    !matches.some((o) => o !== m && m.el.contains(o.el) && !m.interactive) &&
    !matches.some((o) => o !== m && o.interactive && o.el.contains(m.el)));

  kept.sort((a, b) => b.exact - a.exact || b.interactive - a.interactive || a.label.length - b.label.length);
  return kept.slice(0, limit).map((m) => ({ selector: unique(m.el), tag: m.el.tagName.toLowerCase(), text: m.label.slice(0, 80) }));
}
