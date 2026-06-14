import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { WorkflowEngine } from '../../mcp/workflow-engine.js';

describe('WorkflowEngine', () => {
  it('should run a simple two-step workflow', async () => {
    const calls = [];
    const sendToolCall = async (name, args) => {
      calls.push({ name, args });
      if (name === 'navigate') return { data: { success: true } };
      if (name === 'snapshot') return { data: { tree: '- [textbox @e1] name="email"\n- [textbox @e2] name="password"' } };
      if (name === 'fill') return { data: { success: true } };
      return { data: {} };
    };

    const engine = new WorkflowEngine(sendToolCall);
    const result = await engine.run({
      steps: [
        { name: "navigate", action: "navigate", args: { url: "https://example.com" } },
        { name: "snapshot", action: "snapshot", args: { interactiveOnly: true } },
      ],
    });

    assert.equal(result.success, true);
    assert.equal(calls.length, 2);
    assert.equal(calls[0].name, 'navigate');
    assert.equal(calls[1].name, 'snapshot');
  });

  it('should extract refs from snapshot tree', async () => {
    const sendToolCall = async (name) => {
      if (name === 'snapshot') return { data: { tree: '- [textbox @e1] name="email"\n- [textbox @e2] name="password"' } };
      return { data: {} };
    };

    const engine = new WorkflowEngine(sendToolCall);
    const result = await engine.run({
      steps: [
        { name: "snapshot", action: "snapshot", args: {} },
      ],
    });

    assert.equal(result.success, true);
    assert.ok(Object.keys(engine.extractRefs('- [textbox @e1] name="email"')).length > 0);
  });

  it('should match refs by name', async () => {
    const sendToolCall = async () => ({ data: {} });
    const engine = new WorkflowEngine(sendToolCall);

    const refs = {
      e1: { role: "textbox", name: "email", ref: "@e1" },
      e2: { role: "textbox", name: "password", ref: "@e2" },
    };

    const match = engine.matchRef(refs, "email");
    assert.equal(match.ref, "@e1");

    const noMatch = engine.matchRef(refs, "phone");
    assert.equal(noMatch, null);
  });

  it('should handle step failure with critical=true', async () => {
    const sendToolCall = async (name) => {
      if (name === 'navigate') return { error: "navigation failed" };
      return { data: {} };
    };

    const engine = new WorkflowEngine(sendToolCall);
    const result = await engine.run({
      steps: [
        { name: "navigate", action: "navigate", args: { url: "https://bad.url" }, critical: true },
      ],
    });

    assert.equal(result.success, false);
    assert.ok(result.error.includes("navigate"));
  });

  it('should skip non-critical failed steps', async () => {
    const calls = [];
    const sendToolCall = async (name) => {
      calls.push(name);
      if (name === 'dismiss_overlay') return { error: "no overlay" };
      if (name === 'snapshot') return { data: { tree: '- [textbox @e1] name="q"' } };
      return { data: { success: true } };
    };

    const engine = new WorkflowEngine(sendToolCall);
    const result = await engine.run({
      steps: [
        { name: "dismiss", action: "dismiss", args: {}, critical: false },
        { name: "snapshot", action: "snapshot", args: {} },
      ],
    });

    assert.equal(result.success, true);
    assert.equal(calls.length, 2);
  });

  it('should retry steps on failure', async () => {
    let attempt = 0;
    const sendToolCall = async (name) => {
      attempt++;
      if (name === 'fill' && attempt < 3) return { error: "element not ready" };
      return { data: { success: true } };
    };

    const engine = new WorkflowEngine(sendToolCall);
    const result = await engine.run({
      steps: [
        { name: "fill", action: "fill", args: { selector: "@e1", value: "test" }, retries: 3, delay: 10 },
      ],
    });

    assert.equal(result.success, true);
    assert.equal(attempt, 3);
  });

  it('should resolve template variables', async () => {
    const sendToolCall = async (name, args) => {
      return { data: { url: args.url } };
    };

    const engine = new WorkflowEngine(sendToolCall);
    const result = await engine.run({
      steps: [
        { name: "navigate", action: "navigate", args: { url: "{{targetUrl}}" } },
      ],
    }, { targetUrl: "https://example.com" });

    assert.equal(result.success, true);
  });
});
