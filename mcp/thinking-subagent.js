/**
 * Thinking Subagent — uses the host LLM via MCP createMessage.
 *
 * When a composite workflow hits a complex decision point, it asks
 * the same LLM that's driving the automation. Zero extra API cost —
 * the call goes through the existing MCP connection.
 *
 * Flow:
 *   Workflow step → uncertain (which field? which button?)
 *     → thinkingSubagent.ask("Which field is the password?", snapshotTree)
 *       → MCP createMessage → same LLM → reply
 *     → workflow continues with the answer
 *
 * If createMessage is not supported (e.g. stdio client without
 * sampling capability), falls back to heuristic matching.
 */

export class ThinkingSubagent {
  constructor(server) {
    this.server = server;
    this.supported = server && typeof server.createMessage === "function";
  }

  async ask(prompt, context = {}) {
    if (!this.supported) {
      return { answer: null, method: "fallback", reason: "createMessage not supported" };
    }

    try {
      const systemPrompt = this.buildPrompt(context);
      const timeoutMs = 15000;
      const response = await Promise.race([
        this.server.createMessage({
          messages: [
            { role: "user", content: { type: "text", text: `${systemPrompt}\n\n${prompt}` } }
          ],
        }),
        new Promise((_, reject) => setTimeout(() => reject(new Error("createMessage timeout")), timeoutMs)),
      ]);

      const text = response?.content?.text || "";
      return { answer: this.parseAnswer(text), raw: text, method: "llm" };
    } catch (err) {
      return { answer: null, method: "fallback", reason: err.message };
    }
  }

  async identifyFields(snapshotTree, fields) {
    const fieldNames = Object.keys(fields).join(", ");
    const prompt = `Given this accessibility tree:

${snapshotTree}

Which @e refs correspond to these form fields: ${fieldNames}?

Reply ONLY as JSON: {"email": "@e3", "password": "@e5"}`;
    return this.ask(prompt, { snapshotTree });
  }

  async identifySubmitButton(snapshotTree) {
    const prompt = `Given this accessibility tree:

${snapshotTree}

Which @e ref is the submit/login/next button? Look for buttons with text like "Submit", "Login", "Sign in", "Next", "Continue", "Send", "Save".

Reply ONLY as JSON: {"ref": "@e8", "text": "Login"}`;
    return this.ask(prompt, { snapshotTree });
  }

  async decideNextStep(context) {
    const prompt = `You are helping automate a browser task.

Current state:
- URL: ${context.url || "unknown"}
- Previous steps: ${JSON.stringify(context.steps || [])}
- Snapshot tree: ${context.snapshotTree || "not captured"}

What should the next step be? Choose from: fill, click, scroll, wait, extract, done.

Reply ONLY as JSON: {"action": "fill", "field": "email", "value": "test@example.com"}`;
    return this.ask(prompt, context);
  }

  async analyzeError(error, context) {
    const prompt = `A browser automation step failed.

Error: ${error}
URL: ${context.url || "unknown"}
Step: ${context.stepName || "unknown"}

What went wrong and how to fix it? Reply with a brief explanation and suggested fix.

Reply ONLY as JSON: {"explanation": "...", "fix": "..."}`;
    return this.ask(prompt, context);
  }

  async extractData(markdown, schema) {
    const prompt = `Extract structured data from this page content:

${markdown.slice(0, 5000)}

Return the data as JSON matching this schema: ${JSON.stringify(schema)}`;
    return this.ask(prompt, { markdown });
  }

  buildPrompt(context) {
    return [
      "You are a browser automation assistant helping identify elements on a page.",
      "You receive accessibility tree snapshots and must answer questions about them.",
      "Always reply with SHORT JSON responses. No explanations, no markdown, just JSON.",
    ].join("\n");
  }

  parseAnswer(text) {
    try {
      const jsonMatch = text.match(/\{[^{}]*(?:\{[^{}]*\}[^{}]*)*\}/);
      if (jsonMatch) return JSON.parse(jsonMatch[0]);
      return text.trim();
    } catch {
      return text.trim();
    }
  }
}
