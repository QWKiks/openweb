// Content script for Firefox: performs, inside the page, what chrome.debugger does in Chrome.
// Loaded on demand with tabs.executeScript; the background part is firefox-debugger.js.
/* global exportFunction */
var __openweb = globalThis.__openweb || (() => {
  const byId = new Map();
  const ids = new WeakMap();
  let nextId = 1;
  const idOf = (object) => {
    if (!ids.has(object)) {
      ids.set(object, nextId);
      byId.set(nextId, object);
      nextId++;
    }
    return ids.get(object);
  };
  const lookup = (id) => {
    const object = byId.get(Number(id));
    if (!object || (object.nodeType && !object.isConnected)) throw new Error("No node with given id found");
    return object;
  };

  // results cross to the background as JSON, like returnByValue in the protocol
  const plain = (value) => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)));
  const describe = (value) => {
    if (value === null) return { type: "object", subtype: "null", value: null };
    if (value?.nodeType) return { type: "object", subtype: "node", objectId: String(idOf(value)) };
    if (typeof value === "object" || typeof value === "function") return { type: typeof value, objectId: String(idOf(value)) };
    return { type: typeof value, value };
  };

  async function evaluate({ expression, returnByValue, pageWorld }) {
    if (pageWorld) {
      // the page's own globals; subject to the page's CSP
      const page = window.wrappedJSObject;
      let value = page.eval(expression);
      if (value && typeof value.then === "function") value = await value;
      const json = page.JSON.stringify(value);
      return { result: { type: typeof value, value: json === undefined ? undefined : JSON.parse(json) } };
    }
    let value = (0, eval)(expression);
    if (value && typeof value.then === "function") value = await value;
    return { result: returnByValue ? { type: typeof value, value: plain(value) } : describe(value) };
  }

  async function callFunctionOn({ objectId, functionDeclaration, arguments: args = [], returnByValue }) {
    const fn = (0, eval)(`(${functionDeclaration})`);
    let value = fn.apply(lookup(objectId), args.map((a) => (a.objectId ? lookup(a.objectId) : a.value)));
    if (value && typeof value.then === "function") value = await value;
    return { result: returnByValue ? { type: typeof value, value: plain(value) } : describe(value) };
  }

  /* ---------- accessibility tree ---------- */

  const SKIP = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "TEMPLATE", "HEAD", "META", "LINK"]);
  const TAG_ROLES = {
    BUTTON: "button", SUMMARY: "button", TEXTAREA: "textbox", OPTION: "option", IMG: "image",
    H1: "heading", H2: "heading", H3: "heading", H4: "heading", H5: "heading", H6: "heading",
    UL: "list", OL: "list", LI: "listitem", TABLE: "table", TR: "row", TD: "cell", TH: "columnheader",
    NAV: "navigation", MAIN: "main", FORM: "form", P: "paragraph", LABEL: "LabelText", IFRAME: "Iframe",
  };
  const INPUT_ROLES = {
    button: "button", submit: "button", reset: "button", image: "button", file: "button",
    checkbox: "checkbox", radio: "radio", range: "slider", number: "spinbutton", search: "searchbox",
  };
  const NAMED_BY_TEXT = new Set(["button", "link", "heading", "option", "tab", "menuitem", "checkbox", "radio", "switch", "treeitem", "cell", "columnheader"]);
  const clean = (text) => (text || "").replace(/\s+/g, " ").trim();

  function roleOf(el) {
    const explicit = el.getAttribute("role");
    if (explicit) return explicit.split(" ")[0];
    if (el.tagName === "A") return el.hasAttribute("href") ? "link" : "generic";
    if (el.tagName === "INPUT") return el.list ? "combobox" : INPUT_ROLES[el.type] || "textbox";
    if (el.tagName === "SELECT") return el.multiple || el.size > 1 ? "listbox" : "combobox";
    if (el.isContentEditable && !el.parentElement?.isContentEditable) return "textbox";
    return TAG_ROLES[el.tagName] || "generic";
  }

  function nameOf(el, role) {
    const labelledBy = el.getAttribute("aria-labelledby");
    const referenced = labelledBy && labelledBy.split(" ").map((id) => el.ownerDocument.getElementById(id)?.textContent).join(" ");
    const labels = el.labels && [...el.labels].map((l) => l.textContent).join(" ");
    return clean(
      el.getAttribute("aria-label") || referenced || labels ||
      (el.tagName === "INPUT" && INPUT_ROLES[el.type] === "button" ? el.value || el.type : "") ||
      el.getAttribute("alt") || el.getAttribute("placeholder") || el.getAttribute("title") ||
      (NAMED_BY_TEXT.has(role) ? el.innerText || el.textContent : ""),
    ).slice(0, 200);
  }

  function valueOf(el) {
    if (el.tagName === "SELECT") return clean(el.selectedOptions[0]?.textContent);
    if (el.tagName === "TEXTAREA" || (el.tagName === "INPUT" && !INPUT_ROLES[el.type])) {
      return el.type === "password" ? "•".repeat(el.value.length) : el.value;
    }
    return "";
  }

  const hidden = (el) => {
    if (SKIP.has(el.tagName) || el.getAttribute("aria-hidden") === "true") return true;
    // options of a closed <select> have no box of their own but are real choices
    if (el.tagName === "OPTION" || el.tagName === "OPTGROUP") return false;
    const style = getComputedStyle(el);
    return style.display === "none" || style.visibility === "hidden";
  };

  function axTree(top) {
    const nodes = [{ nodeId: "root", role: { value: "RootWebArea" }, childIds: [] }];
    const visit = (node, parent) => {
      if (node.nodeType === 3) {
        const text = clean(node.nodeValue);
        if (!text) return;
        const id = `t${nodes.length}`;
        nodes.push({ nodeId: id, role: { value: "StaticText" }, name: { value: text } });
        parent.childIds.push(id);
        return;
      }
      if (node.nodeType !== 1 || hidden(node)) return;
      const role = roleOf(node);
      const entry = { nodeId: `n${nodes.length}`, role: { value: role }, childIds: [], backendDOMNodeId: idOf(node) };
      if (role !== "generic") {
        const name = nameOf(node, role);
        const value = valueOf(node);
        if (name) entry.name = { value: name };
        if (value) entry.value = { value };
      }
      nodes.push(entry);
      parent.childIds.push(entry.nodeId);
      const children = node.shadowRoot ? node.shadowRoot.childNodes : node.childNodes;
      for (const child of children) visit(child, entry);
    };
    visit(top, nodes[0]);
    return { nodes };
  }

  /* ---------- input ---------- */

  let hovered = null;
  let pressed = null;

  const at = (x, y) => {
    let el = document.elementFromPoint(x, y);
    while (el?.shadowRoot) {
      const inner = el.shadowRoot.elementFromPoint(x, y);
      if (!inner || inner === el) break;
      el = inner;
    }
    return el;
  };

  const focused = () => {
    let el = document.activeElement;
    while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
    return el || document.body;
  };

  const fire = (el, Type, type, init) => el.dispatchEvent(new Type(type, { bubbles: true, cancelable: true, composed: true, view: window, ...init }));

  function mouse({ type, x, y, button }) {
    const el = at(x, y);
    if (!el) return {};
    const init = { clientX: x, clientY: y, button: button === "right" ? 2 : 0, buttons: type === "mouseReleased" ? 0 : button === "left" ? 1 : 0 };
    const both = (name) => {
      fire(el, PointerEvent, `pointer${name}`, init);
      return fire(el, MouseEvent, `mouse${name}`, init);
    };
    if (type === "mouseMoved") {
      if (el !== hovered) {
        if (hovered?.isConnected) fire(hovered, MouseEvent, "mouseout", init);
        fire(el, PointerEvent, "pointerover", init);
        fire(el, MouseEvent, "mouseover", init);
        // mouseenter is delivered to every element the pointer has newly entered
        const entered = [];
        for (let node = el; node && !node.contains(hovered); node = node.parentElement) entered.unshift(node);
        for (const node of entered) fire(node, MouseEvent, "mouseenter", { ...init, bubbles: false });
        hovered = el;
      }
      both("move");
    } else if (type === "mousePressed") {
      pressed = el;
      if (both("down")) el.closest("input,textarea,select,button,a[href],[tabindex],[contenteditable]")?.focus();
    } else if (type === "mouseReleased") {
      both("up");
      if (pressed && (pressed === el || pressed.contains(el) || el.contains(pressed))) {
        if (typeof el.click === "function") el.click();
        else fire(el, MouseEvent, "click", init);
      }
      pressed = null;
    }
    return {};
  }

  function insert(text) {
    const el = focused();
    if (document.execCommand("insertText", false, text)) return;
    if (typeof el.value === "string") {
      const start = el.selectionStart ?? el.value.length;
      const end = el.selectionEnd ?? start;
      el.value = el.value.slice(0, start) + text + el.value.slice(end);
      fire(el, InputEvent, "input", { inputType: "insertText", data: text });
    }
  }

  function enter(el) {
    if (el.tagName === "TEXTAREA" || el.isContentEditable) return insert("\n");
    if (el.tagName === "INPUT" && el.form) {
      const submit = el.form.querySelector('input[type="submit"], input[type="image"], button[type="submit"], button:not([type])');
      return submit ? submit.click() : el.form.requestSubmit();
    }
    if (el.matches("button, a[href], summary, [role=button]")) el.click();
    return undefined;
  }

  function tab(el, backwards) {
    const all = [...document.querySelectorAll('a[href], button, input:not([type="hidden"]), select, textarea, [tabindex], [contenteditable]')]
      .filter((e) => !e.disabled && e.tabIndex >= 0 && e.getClientRects().length);
    const next = all[(all.indexOf(el) + (backwards ? -1 : 1) + all.length) % all.length];
    next?.focus();
  }

  function key({ type, key: name, code = "", text, modifiers = 0, windowsVirtualKeyCode, commands = [] }) {
    const el = focused();
    const init = {
      key: name, code, keyCode: windowsVirtualKeyCode || 0, which: windowsVirtualKeyCode || 0,
      altKey: !!(modifiers & 1), ctrlKey: !!(modifiers & 2), metaKey: !!(modifiers & 4), shiftKey: !!(modifiers & 8),
    };
    if (type === "keyUp") {
      fire(el, KeyboardEvent, "keyup", init);
      return {};
    }
    if (!fire(el, KeyboardEvent, "keydown", init)) return {};
    // synthetic key events have no default action, so the common ones are done here
    const shortcut = init.ctrlKey || init.metaKey;
    if (commands.includes("selectAll") || (shortcut && name.toLowerCase() === "a")) {
      if (el.select) el.select();
      else document.execCommand("selectAll");
    } else if (shortcut) {
      return {};
    } else if (name === "Enter") enter(el);
    else if (name === "Tab") tab(el, init.shiftKey);
    else if (name === "Backspace") document.execCommand("delete");
    else if (name === "Delete") document.execCommand("forwardDelete");
    else if (text) insert(text);
    return {};
  }

  /* ---------- files ---------- */

  function setFiles({ nodeId, backendNodeId, fileData }) {
    const input = lookup(backendNodeId ?? nodeId);
    if (input.type !== "file") throw new Error("Node is not a file input element");
    const transfer = new DataTransfer();
    for (const file of fileData) {
      const bytes = Uint8Array.from(atob(file.base64), (c) => c.charCodeAt(0));
      transfer.items.add(new File([bytes], file.name, { type: file.type }));
    }
    input.files = transfer.files;
    fire(input, Event, "input", {});
    fire(input, Event, "change", {});
    return {};
  }

  /* ---------- console ---------- */

  let capturing = false;
  let hooked = false;

  function consoleEnable() {
    capturing = true;
    if (hooked) return {};
    hooked = true;
    const page = window.wrappedJSObject;
    const send = (event) => capturing && browser.runtime.sendMessage({ openweb: "console", ...event });
    const show = (value) => {
      if (typeof value !== "object" || value === null) return String(value);
      try { return page.JSON.stringify(value); } catch { return String(value); }
    };
    for (const method of ["log", "info", "warn", "error", "debug"]) {
      const original = page.console[method];
      exportFunction(function (...args) {
        send({ level: method === "warn" ? "warning" : method, text: args.map(show).join(" ") });
        const own = new page.Array();
        for (const value of args) own.push(value);
        return original.apply(page.console, own);
      }, page.console, { defineAs: method });
    }
    page.addEventListener("error", exportFunction((e) => send({ level: "exception", text: String(e.error || e.message) }), window));
    return {};
  }

  const native = {};

  function autoDialog({ enabled, accept, promptText }) {
    const page = window.wrappedJSObject;
    for (const name of ["alert", "confirm", "prompt"]) {
      native[name] ||= page[name];
      if (!enabled) {
        page[name] = native[name];
        continue;
      }
      exportFunction((message, fallback) => {
        if (name === "confirm") return accept;
        if (name === "prompt") return accept ? promptText || fallback || "" : null;
        return undefined;
      }, page, { defineAs: name });
    }
    return {};
  }

  /* ---------- dispatch ---------- */

  const methods = {
    "Runtime.evaluate": evaluate,
    "Runtime.callFunctionOn": callFunctionOn,
    "Runtime.releaseObject": () => ({}),
    "Runtime.enable": consoleEnable,
    "Runtime.disable": () => { capturing = false; return {}; },
    "DOM.getDocument": () => ({ root: { nodeId: idOf(document.documentElement) } }),
    "DOM.querySelector": ({ nodeId, selector }) => {
      const found = lookup(nodeId).querySelector(selector) || (lookup(nodeId).matches(selector) ? lookup(nodeId) : null);
      return { nodeId: found ? idOf(found) : 0 };
    },
    "DOM.resolveNode": ({ backendNodeId, nodeId }) => {
      lookup(backendNodeId ?? nodeId);
      return { object: { objectId: String(backendNodeId ?? nodeId) } };
    },
    "DOM.getBoxModel": ({ objectId, backendNodeId }) => {
      const el = lookup(objectId ?? backendNodeId);
      if (!el.getClientRects().length) throw new Error("Could not compute box model");
      const r = el.getBoundingClientRect();
      const quad = [r.left, r.top, r.right, r.top, r.right, r.bottom, r.left, r.bottom];
      return { model: { content: quad, border: quad, width: r.width, height: r.height } };
    },
    "DOM.setFileInputFiles": setFiles,
    "Accessibility.getFullAXTree": () => axTree(document.body || document.documentElement),
    "Accessibility.getPartialAXTree": ({ nodeId }) => axTree(lookup(nodeId)),
    "Input.dispatchMouseEvent": mouse,
    "Input.dispatchKeyEvent": key,
    "Input.insertText": ({ text }) => { insert(text); return {}; },
    "Page.getLayoutMetrics": () => ({
      cssVisualViewport: { pageX: scrollX, pageY: scrollY, clientWidth: document.documentElement.clientWidth, clientHeight: document.documentElement.clientHeight },
      devicePixelRatio,
    }),
    historyLength: () => ({ length: history.length }),
    "OpenWeb.autoDialog": autoDialog,
  };

  return {
    async call(method, params) {
      try {
        return { ok: await methods[method](params || {}) };
      } catch (err) {
        const message = String(err?.message || err);
        // evaluation errors are part of the result in the protocol, not transport failures
        if (method === "Runtime.evaluate" || method === "Runtime.callFunctionOn") {
          return { ok: { result: { type: "object", subtype: "error" }, exceptionDetails: { text: "Uncaught", exception: { description: `${err?.name || "Error"}: ${message}` } } } };
        }
        return { error: message };
      }
    },
  };
})();
globalThis.__openweb = __openweb;
undefined;
