import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { WorkflowEngine } from "../../mcp/workflow-engine.js";
import { blockedUrlReason } from "../../lib/url-guard.js";
import { redactSecrets } from "../../lib/redact.js";

describe("workflow refs", () => {
  const engine = new WorkflowEngine(async () => ({}));
  const refs = engine.extractRefs('link "Email help" @ea1\n textbox "Email" =\"a@b.co\" @e1t3sjj');

  it("reads the hashed refs that snapshot produces", () => {
    assert.equal(engine.matchRef(refs, "email", "name", new Set(["textbox"])).ref, "@e1t3sjj");
  });
});

describe("url guard", () => {
  it("blocks internal addresses in any spelling", () => {
    for (const url of ["http://127.0.0.1/", "http://2130706433/", "http://[::1]/", "http://[::ffff:169.254.169.254]/",
      "http://metadata.google.internal./", "http://192.168.0.1/", "file:///etc/passwd"]) {
      assert.ok(blockedUrlReason(url), url);
    }
  });

  it("allows public sites and localhost by name", () => {
    assert.equal(blockedUrlReason("https://example.com/"), null);
    assert.equal(blockedUrlReason("http://localhost:3000/"), null);
  });
});

describe("redaction", () => {
  it("removes secrets and their truncated previews", () => {
    const secret = "abcdefghijklmnopqrstuvwxyz";
    const report = { a: [`token=${secret}`, `${secret.slice(0, 20)}...`], b: { c: "harmless" } };
    redactSecrets(report, [secret, "1"]);
    assert.doesNotMatch(JSON.stringify(report), /abcdefghijklmnop/);
    assert.equal(report.b.c, "harmless");
  });
});

describe("removed tools", () => {
  it("are neither advertised nor registered in the extension", async () => {
    const removed = ["coverage", "stealth", "solve_captcha", "bookmark", "extension", "translate", "speech_to_text",
      "extract_page", "click_and_verify", "scrape_table", "auth_and_extract", "wait_stale", "humanize", "color_palette", "shutdown"];
    const { TOOLS } = await import("../../mcp/tools.js");
    const { COMPOSITE_TOOLS } = await import("../../mcp/composites.js");
    const names = [...TOOLS, ...COMPOSITE_TOOLS].map((t) => t.name);
    assert.deepEqual(names.filter((n) => removed.includes(n)), []);

    const manifest = JSON.parse(readFileSync(new URL("../../manifest.json", import.meta.url), "utf8"));
    assert.ok(!manifest.permissions.includes("bookmarks") && !manifest.permissions.includes("management"));
  });
});
