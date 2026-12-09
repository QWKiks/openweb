import { attach, sendCommand } from "../lib/cdp.js";
import { getActiveTab } from "../lib/tab-manager.js";
import { resolveRef, isRef } from "../lib/snapshot-refs.js";
import { isSemanticSelector, resolveSelector } from "../lib/semantic-selector.js";
import { invalidateSnapshotCache } from "./snapshot.js";

export class FillTool {
  name = "fill";

  async execute(args) {
    const selector = args.selector;
    const value = args.value;
    if (!selector) throw new Error("fill: selector is required (CSS selector or @e ref)");
    if (value == null) throw new Error("fill: value is required");

    invalidateSnapshotCache();

    const tab = await getActiveTab();
    await attach(tab.id);

    return isRef(selector) ? this.fillByRef(selector, value) : this.fillBySelector(selector, value);
  }

  async fillByRef(ref, value) {
    const nodeInfo = resolveRef(ref);
    if (!nodeInfo) throw new Error(`fill: unknown ref "${ref}". Run snapshot first to get refs.`);

    const { object } = await sendCommand("DOM.resolveNode", {
      backendNodeId: nodeInfo.backendDOMNodeId,
    });
    if (!object?.objectId) throw new Error(`fill: could not resolve ref "${ref}" to DOM element`);

    const result = await sendCommand("Runtime.callFunctionOn", {
      objectId: object.objectId,
      functionDeclaration: `function() { ${generateFillCode("this", value)} }`,
      returnByValue: true,
    });

    if (result.exceptionDetails) throw new Error(`fill: ${result.exceptionDetails.text}`);
    if (result.result.value?.error) throw new Error(result.result.value.error);
    return result.result.value || { success: true };
  }

  async fillBySelector(selector, value) {
    

    if (isSemanticSelector(selector)) {
      const candidates = resolveSelector(selector);
      for (const css of candidates) {
        const result = await sendCommand("Runtime.evaluate", {
          expression: `(() => {
            const el = document.querySelector(${JSON.stringify(css)});
            if (!el) return null;
            ${generateFillCode("el", value)}
          })()`,
          returnByValue: true,
          awaitPromise: false,
        });
        const val = result.result?.value;
        if (val && !val.error) return { ...val, resolvedWith: css };
      }
      throw new Error(`fill: semantic selector "${selector}" — no matching element found`);
    }

    const result = await sendCommand("Runtime.evaluate", {
      expression: `(() => {
        const el = document.querySelector(${JSON.stringify(selector)});
        if (!el) return { error: ${JSON.stringify("element not found: " + selector)} };
        ${generateFillCode("el", value)}
      })()`,
      returnByValue: true,
      awaitPromise: false,
    });

    if (result.exceptionDetails) throw new Error(`fill: ${result.exceptionDetails.text}`);
    const val = result.result.value;
    if (val?.error) throw new Error(val.error);
    return val || { success: true };
  }
}

   
                                                   
                                                            
                                                                    
                                        
                                    
   
function generateFillCode(targetExpr, value) {
  const jsonValue = JSON.stringify(String(value));
  return `
    const field = ${targetExpr};
    const tag = field.tagName;
    const type = (field.type || '').toLowerCase();
    if (tag === 'SELECT') return { error: 'fill: this is a <select>, use select(selector, value)' };
    if (tag === 'INPUT' && type === 'file') return { error: 'fill: this is a file input, use upload(selector, files)' };
    if (tag === 'INPUT' && ['checkbox', 'radio', 'button', 'submit', 'reset', 'image'].includes(type)) {
      return { error: 'fill: <input type=' + type + '> takes no text, use click(selector)' };
    }
    if (!field.isContentEditable && tag !== 'INPUT' && tag !== 'TEXTAREA') {
      return { error: 'fill: <' + tag.toLowerCase() + '> is not a text field' };
    }
    field.focus();
    const combobox = field.getAttribute('role') === 'combobox' || field.hasAttribute('aria-autocomplete') || !!field.closest('[role="combobox"]');

    if (field.isContentEditable) {
      const range = document.createRange();
      range.selectNodeContents(field);
      getSelection().removeAllRanges();
      getSelection().addRange(range);
      if (!document.execCommand('insertText', false, ${jsonValue})) {
        field.textContent = ${jsonValue};
        field.dispatchEvent(new InputEvent('input', { inputType: 'insertText', data: ${jsonValue}, bubbles: true }));
      }
      return { success: true, actualValue: field.textContent, comboboxDetected: combobox };
    }

    // the native setter keeps React and similar libraries aware of the change
    const proto = tag === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(field, ${jsonValue});
    field.dispatchEvent(new Event('input', { bubbles: true }));
    field.dispatchEvent(new Event('change', { bubbles: true }));
    return { success: true, actualValue: field.value, comboboxDetected: combobox };
  `;
}
