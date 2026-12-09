/**
 * Workflow Engine — subagent executor.
 *
 * Two modes:
 *   1. Deterministic (no LLM) — step sequence with retry/fallback
 *   2. Thinking (with LLM) — asks the host model for help on uncertain steps
 *
 * Zero extra API cost: the "thinking" mode uses MCP createMessage,
 * which routes back to the same LLM that called the composite tool.
 *
 * Architecture:
 *   Model → composite_tool("smart_fill", {url, fields})
 *     → WorkflowEngine.run(workflow)
 *       → step 1: navigate
 *       → step 2: snapshot → if refs unclear → thinkingSubagent.ask()
 *       → step 3: fill field 1 (ref match or LLM-identified)
 *       → step 4: fill field 2
 *       → step 5: click submit (LLM-identified if needed)
 *     → {success, fields_filled: 2, url: "..."}
 */

const FILL_ROLES = new Set(["textbox", "searchbox", "combobox", "spinbutton"]);
const CLICK_ROLES = new Set(["button", "menuitem"]);

export class WorkflowEngine {
  constructor(sendToolCall, thinkingSubagent = null) {
    this.sendToolCall = sendToolCall;
    this.thinking = thinkingSubagent;
  }

  async run(workflow, vars = {}) {
    const timeoutMs = vars._timeout || 120000;
    const context = { ...vars, refs: {}, steps: [], startTime: Date.now() };
    const deadline = context.startTime + timeoutMs;

    for (let i = 0; i < workflow.steps.length; i++) {
      if (Date.now() > deadline) {
        return {
          success: false,
          error: `Workflow timed out after ${Math.round(timeoutMs / 1000)}s at step ${i} (${workflow.steps[i]?.name})`,
          steps: context.steps,
          durationMs: Date.now() - context.startTime,
        };
      }
      const step = workflow.steps[i];
      context.currentStep = i;

      if (step.condition && !this.evalCondition(step.condition, context)) {
        context.steps.push({ step: i, name: step.name, skipped: true });
        continue;
      }

      const result = await this.execStep(step, context);
      context.steps.push({ step: i, name: step.name, ...result });
      if (step.action === "navigate" && result.data?.tabId) context.tabId = result.data.tabId;

      if (step.action === "navigate" && result.success && step.args?.url) {
        context.currentUrl = step.args.url;
      }

      if (!result.success && step.critical !== false) {
        return {
          success: false,
          error: `Step ${i} (${step.name}) failed: ${result.error}`,
          steps: context.steps,
          durationMs: Date.now() - context.startTime,
        };
      }
    }

    let data = context.result;
    try {
      if (workflow.finalize) data = workflow.finalize(data);
    } catch (err) {
      return { success: false, error: err.message, steps: context.steps, durationMs: Date.now() - context.startTime };
    }

    return {
      success: true,
      data,
      steps: context.steps,
      durationMs: Date.now() - context.startTime,
    };
  }

  async execStep(step, context) {
    const args = this.resolveArgs(step.args, context);
    const maxRetries = step.retries || 1;
    const delayMs = step.delay || 0;
    let lastError = null;

    for (let attempt = 0; attempt < maxRetries; attempt++) {
      if (attempt > 0 && delayMs > 0) {
        await sleep(delayMs);
      }

      try {
        if (step.action === "snapshot") {
          // force: the engine always needs the tree, never the "unchanged" shortcut
          const res = await this.sendToolCall("snapshot", { ...args, force: true });
          if (res.error) { lastError = res.error; continue; }

          const tree = res.data?.tree || res.tree || "";
          const refs = this.extractRefs(tree);
          context.refs = refs;
          context.lastSnapshot = tree;
          context.lastRefs = refs;
          if (step.outputKey) context.result = { ...context.result, [step.outputKey]: { tree } };
          return { success: true, refCount: Object.keys(refs).length };
        }

        if (step.action === "fill_by_ref") {
          let matched = this.matchStep(context.refs, step, FILL_ROLES);

          if (!matched && this.thinking?.supported && context.lastSnapshot) {
            const fields = {};
            fields[step.field] = args.value || "";
            const ai = await this.thinking.identifyFields(context.lastSnapshot, fields);
            if (ai.answer?.[step.field]) {
              matched = { ref: ai.answer[step.field], name: step.field, method: "llm" };
            }
          }

          if (!matched) {
            if (step.optional) return { success: true, skipped: true, reason: "ref not found, optional" };
            lastError = `No ref found for field "${step.field}"`;
            continue;
          }

          const fillArgs = { selector: matched.ref, value: matched.value || args.value };
          const res = await this.sendToolCall("fill", fillArgs);
          context.lastFilled = matched.ref;

          if (res.data?.comboboxDetected) {
            const autoRes = await this.sendToolCall("select_autocomplete", {
              selector: matched.ref,
              text: matched.value || args.value,
              delay: 150,
            });
            if (autoRes.error) { lastError = autoRes.error; continue; }
            return { success: true, filled: step.field, method: "autocomplete" };
          }

          if (res.error) { lastError = res.error; continue; }
          return { success: true, filled: step.field, method: matched.method === "llm" ? "fill+llm" : "fill" };
        }

        if (step.action === "click_ref") {
          let matched = this.matchStep(context.refs, step, CLICK_ROLES);

          if (!matched && this.thinking?.supported && context.lastSnapshot) {
            const ai = await this.thinking.identifySubmitButton(context.lastSnapshot);
            if (ai.answer?.ref) {
              matched = { ref: ai.answer.ref, name: ai.answer.text || step.field, method: "llm" };
            }
          }

          if (!matched) {
            if (step.fallbackSelector) {
              const res = await this.sendToolCall("click", { selector: step.fallbackSelector });
              if (!res.error) return { success: true, clicked: step.field, method: "fallback" };
              lastError = res.error;
              if (!step.fallbackKeys) continue;
            }
            if (step.fallbackKeys) {
              // the key must reach the field that was just filled
              if (context.lastFilled) await this.sendToolCall("click", { selector: context.lastFilled });
              const res = await this.sendToolCall("send_keys", { keys: step.fallbackKeys });
              if (res.error) { lastError = res.error; continue; }
              return { success: true, clicked: step.field, method: "keys" };
            }
            lastError = `No ref found for "${step.field}"`;
            continue;
          }

          const clickArgs = { selector: matched.ref };
          if (step.mode) clickArgs.mode = step.mode;
          const res = await this.sendToolCall("click", clickArgs);
          if (res.error) { lastError = res.error; continue; }
          return { success: true, clicked: step.field, method: matched.method === "llm" ? "click+llm" : "ref" };
        }

        if (step.action === "pause") {
          await sleep(step.ms);
          return { success: true };
        }

        if (step.action === "close_current") {
          const res = await this.sendToolCall("close_tab", { tabId: context.tabId });
          if (res.error) { lastError = res.error; continue; }
          return { success: true };
        }

        if (step.action === "expect") {
          const needle = JSON.stringify(step.text);
          const res = await this.sendToolCall("evaluate", {
            code: `location.href.includes(${needle}) || document.body.innerText.includes(${needle})`,
          });
          if (res.error) { lastError = res.error; continue; }
          if (res.data?.value !== true) { lastError = `"${step.text}" not found in page URL or text`; continue; }
          return { success: true };
        }

        if (step.action === "wait") {
          const waitArgs = { type: args.type || "selector" };
          if (args.selector) waitArgs.selector = args.selector;
          if (args.timeout) waitArgs.timeout = args.timeout;
          const res = await this.sendToolCall("wait", waitArgs);
          if (res.error) { lastError = res.error; continue; }
          return { success: true };
        }

        if (step.action === "dismiss") {
          const res = await this.sendToolCall("dismiss_overlay", args);
          return { success: true, dismissed: !res.error };
        }

        if (step.action === "get_text") {
          const res = await this.sendToolCall("get_text", args);
          if (res.error) { lastError = res.error; continue; }
          context.result = { ...context.result, [step.outputKey || "text"]: res.data };
          return { success: true };
        }

        if (step.action === "get_markdown") {
          const res = await this.sendToolCall("get_markdown", args);
          if (res.error) { lastError = res.error; continue; }
          context.result = { ...context.result, [step.outputKey || "markdown"]: res.data };
          return { success: true };
        }

        const res = await this.sendToolCall(step.action, args);
        if (res.error) { lastError = res.error; continue; }
        if (step.action === "fill") context.lastFilled = args.selector;
        if (step.outputKey) context.result = { ...context.result, [step.outputKey]: res.data };
        return { success: true, data: res.data };
      } catch (err) {
        lastError = err.message;
        if (attempt === maxRetries - 1) {
          return { success: false, error: err.message };
        }
      }
    }

    return { success: false, error: lastError || "max retries exceeded" };
  }

  extractRefs(tree) {
    return parseRefs(tree);
  }

  /** Tries the step's field name, then its aliases, among elements of a suitable role. */
  matchStep(refs, step, roles) {
    for (const name of [step.field, ...(step.aliases || [])]) {
      const matched = this.matchRef(refs, name, step.matchBy, roles);
      if (matched) return matched;
    }
    return null;
  }

  matchRef(refs, fieldName, matchBy = "name", roles = null) {
    const needle = fieldName.toLowerCase();
    const candidates = Object.values(refs).filter((info) => !roles || roles.has(info.role));
    const value = (info) => (matchBy === "role" ? info.role : info.name || "").toLowerCase();
    // an exact match wins over a partial one ("Email" before "Email me news")
    const found = candidates.find((info) => value(info) === needle)
      || candidates.find((info) => value(info).includes(needle));
    return found ? { ...found } : null;
  }

  resolveArgs(argsDef, context) {
    if (!argsDef) return {};
    const result = {};
    for (const [key, val] of Object.entries(argsDef)) {
      if (typeof val === "string" && val.startsWith("{{") && val.endsWith("}}")) {
        const varName = val.slice(2, -2).trim();
        result[key] = this.getVar(varName, context);
      } else {
        result[key] = val;
      }
    }
    return result;
  }

  getVar(name, context) {
    if (name.startsWith("ref:")) {
      const field = name.slice(4);
      const matched = this.matchRef(context.refs, field);
      return matched?.ref || null;
    }
    if (name === "lastRefs") return context.lastRefs;
    if (name === "lastSnapshot") return context.lastSnapshot;
    return context[name];
  }

  evalCondition(cond, context) {
    if (cond.type === "ref_exists") {
      return this.matchRef(context.refs, cond.field) !== null;
    }
    if (cond.type === "url_contains") {
      return context.currentUrl?.includes(cond.value) || false;
    }
    return true;
  }
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

export function createRefExtractor() {
  return parseRefs;
}

/** Reads snapshot lines of the form: role "name" =value @ref */
function parseRefs(tree) {
  const refs = {};
  const regex = /^\s*(\S+)(?: ("(?:[^"\\]|\\.)*"))?[^\n]* @(e[a-z0-9]+)$/gm;
  let match;
  while ((match = regex.exec(tree)) !== null) {
    const [, role, name, ref] = match;
    refs[ref] = { role, name: name ? JSON.parse(name) : "", ref: `@${ref}` };
  }
  return refs;
}
