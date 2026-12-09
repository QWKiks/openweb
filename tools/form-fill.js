import { attach, sendCommand } from "../lib/cdp.js";
import { getActiveTab } from "../lib/tab-manager.js";

export class FormFillTool {
  name = "form_fill";

  async execute(args) {
    const fields = args.fields || {};
    const tab = await getActiveTab();
    await attach(tab.id);

    const result = await sendCommand("Runtime.evaluate", {
      expression: `(${fillForm})(${JSON.stringify(args.selector || null)}, ${JSON.stringify(fields)}, ${args.submit !== false})`,
      returnByValue: true,
    });
    if (result.exceptionDetails) throw new Error(`form_fill: ${result.exceptionDetails.text}`);
    const value = result.result.value;
    if (value.error) throw new Error(`form_fill: ${value.error}`);
    return value;
  }
}

// runs in the page
function fillForm(selector, fields, submit) {
  const norm = (s) => (s || "").replace(/\s+/g, " ").replace(/[*:]\s*$/, "").trim().toLowerCase();
  const controls = (root) => [...root.querySelectorAll("input, select, textarea")].filter((c) => !["hidden", "submit", "button", "reset", "image"].includes(c.type));

  // exact name/id/label first, then a label that merely starts with the wanted text
  const find = (root, name) => {
    const wanted = norm(name);
    const all = controls(root);
    const labels = (c) => [...(c.labels || [])].map((l) => norm(l.textContent));
    return all.find((c) => c.name === name || c.id === name)
      || all.find((c) => [c.getAttribute("aria-label"), c.getAttribute("placeholder"), c.name, c.id].some((v) => norm(v) === wanted))
      || all.find((c) => labels(c).includes(wanted))
      || all.find((c) => labels(c).some((l) => l.startsWith(wanted)));
  };

  let form;
  if (selector) {
    form = document.querySelector(selector);
    if (!form) return { error: "form not found: " + selector };
  } else {
    // the form that knows most of the fields; the whole page if there is no <form>
    const score = (f) => Object.keys(fields).filter((n) => find(f, n)).length;
    form = [...document.forms].sort((a, b) => score(b) - score(a))[0] || document.body;
  }

  const filled = [];
  const failed = [];
  const emit = (el) => ["input", "change"].forEach((t) => el.dispatchEvent(new Event(t, { bubbles: true })));

  for (const [name, value] of Object.entries(fields)) {
    const el = find(form, name);
    if (!el) { failed.push({ field: name, error: "field not found" }); continue; }
    const wanted = String(value);
    if (el.tagName === "SELECT") {
      const option = [...el.options].find((o) => o.value === wanted || norm(o.textContent) === norm(wanted));
      if (!option) { failed.push({ field: name, error: "no such option" }); continue; }
      el.value = option.value;
      emit(el);
    } else if (el.type === "checkbox") {
      const on = !["false", "0", "no", "off", ""].includes(wanted.toLowerCase());
      if (el.checked !== on) el.click();
    } else if (el.type === "radio") {
      const radio = [...form.querySelectorAll('input[type="radio"]')].find((r) =>
        r.name === el.name && (r.value === wanted || [...(r.labels || [])].some((l) => norm(l.textContent) === norm(wanted))));
      if (!radio) { failed.push({ field: name, error: "no such radio option" }); continue; }
      radio.click();
    } else if (el.type === "file") {
      failed.push({ field: name, error: "file input: use upload()" });
      continue;
    } else {
      const proto = el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto, "value").set.call(el, wanted);
      emit(el);
      if (wanted && !el.value) { failed.push({ field: name, error: "value rejected by the field" }); continue; }
    }
    filled.push(name);
  }

  // a partly filled form is never submitted
  let submitted = false;
  if (submit && !failed.length) {
    const button = form.querySelector('input[type="submit"], button[type="submit"], button:not([type])');
    if (button) { setTimeout(() => button.click(), 0); submitted = true; }
  }
  return { filled, failed, submitted };
}
