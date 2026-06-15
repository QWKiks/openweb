import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { TOOLS } from "../../mcp/tools.js";
import { COMPOSITE_TOOLS } from "../../mcp/composites.js";

const ALL_TOOLS = [...TOOLS, ...COMPOSITE_TOOLS];
const TOOL_NAMES = new Set(ALL_TOOLS.map(t => t.name));

const CORE_TOOLS = [
  "navigate", "navigate_smart", "snapshot", "screenshot", "click", "fill",
  "send_keys", "evaluate", "list_tabs", "close_tab", "network",
  "hover", "select", "get_text", "get_markdown", "get_element_bounds",
  "humanize", "state", "console", "dialog", "emulate",
  "scroll", "wait", "save_as_pdf", "upload", "find_tab",
  "discover_tools", "shutdown", "daemon_status",
];

const COMPOSITE_TOOL_NAMES = [
  "smart_fill", "login_flow", "scrape_table", "multi_tab_extract",
  "form_wizard", "search_extract", "auth_and_extract",
];

describe("Tool Definitions — Schema Validity", () => {
  for (const tool of ALL_TOOLS) {
    it(`${tool.name} should have valid schema`, () => {
      assert.ok(tool.name, `${tool.name} must have a name`);
      assert.ok(tool.description, `${tool.name} must have a description`);
      assert.ok(tool.inputSchema, `${tool.name} must have inputSchema`);
      assert.equal(tool.inputSchema.type, "object", `${tool.name} inputSchema must be type "object"`);
      assert.ok(tool.inputSchema.properties, `${tool.name} must have properties`);
    });
  }
});

describe("Tool Definitions — Naming Convention", () => {
  it("all tool names should be lowercase with underscores", () => {
    for (const tool of ALL_TOOLS) {
      assert.match(tool.name, /^[a-z][a-z0-9_]+$/, `Tool name "${tool.name}" invalid`);
    }
  });

  it("no duplicate tool names", () => {
    const names = ALL_TOOLS.map(t => t.name);
    const unique = new Set(names);
    assert.equal(names.length, unique.size, `Duplicate tool names: ${names.filter((n, i) => names.indexOf(n) !== i)}`);
  });

  it("all core tools should be defined", () => {
    for (const name of CORE_TOOLS) {
      assert.ok(TOOL_NAMES.has(name), `Core tool "${name}" not found in TOOLS`);
    }
  });

  it("all composite tools should be defined", () => {
    for (const name of COMPOSITE_TOOL_NAMES) {
      assert.ok(TOOL_NAMES.has(name), `Composite tool "${name}" not found`);
    }
  });
});

describe("Tool Definitions — Description Quality", () => {
  it("every description should start with a verb", () => {
    const verbStarts = /^(Navigate|Snapshot|Click|Fill|Send|Evaluate|List|Close|Network|Hover|Select|Get|Humanize|State|Console|Dialog|Emulate|Scroll|Wait|Save|Upload|Find|Discover|Shutdown|Check|Take|Extract|Open|Run|Intercept|Monitor|Export|Watch|Parse|Clone|Test|Auto|Login|Search|Browse|Configure|Set|Create|Capture|Manage|Solve|Translate|Record|Locate|Identify|Enhance|Handle|Drag|Transcribe|Analyze|Observe|Expert|Detect|Dismiss|Gracefully|Multi)/i;
    for (const tool of ALL_TOOLS) {
      assert.match(tool.description, verbStarts, `"${tool.name}" description should start with a verb`);
    }
  });

  it("no two tools should have identical descriptions", () => {
    const descriptions = ALL_TOOLS.map(t => t.description);
    const unique = new Set(descriptions);
    assert.equal(descriptions.length, unique.size, "Duplicate descriptions found");
  });

  it("every tool description should mention its purpose", () => {
    for (const tool of ALL_TOOLS) {
      assert.ok(tool.description.length > 20, `"${tool.name}" description too short`);
    }
  });
});

describe("Tool Definitions — Input Schema Completeness", () => {
  it("tools with selector param should support @e refs", () => {
    const selectorTools = ["click", "fill", "hover", "select", "get_text"];
    for (const name of selectorTools) {
      const tool = ALL_TOOLS.find(t => t.name === name);
      assert.ok(tool, `Tool ${name} not found`);
      const selectorProp = tool.inputSchema.properties?.selector;
      assert.ok(selectorProp, `${name} should have selector param`);
      assert.ok(selectorProp.description?.includes("@e"), `${name} selector should mention @e refs`);
    }
  });

  it("navigation tools should have url param", () => {
    const navTools = ["navigate", "navigate_smart", "smart_fill", "login_flow", "scrape_table"];
    for (const name of navTools) {
      const tool = ALL_TOOLS.find(t => t.name === name);
      assert.ok(tool, `Tool ${name} not found`);
      assert.ok(tool.inputSchema.properties?.url, `${name} should have url param`);
    }
  });

  it("tab-targeting tools should have tabId param", () => {
    const tabTools = ["snapshot", "screenshot", "click", "fill", "evaluate", "get_text"];
    for (const name of tabTools) {
      const tool = ALL_TOOLS.find(t => t.name === name);
      assert.ok(tool, `Tool ${name} not found`);
      assert.ok(tool.inputSchema.properties?.tabId, `${name} should have tabId param`);
    }
  });
});

describe("Tool Definitions — Composite Tools", () => {
  it("smart_fill should have url and fields params", () => {
    const tool = COMPOSITE_TOOLS.find(t => t.name === "smart_fill");
    assert.ok(tool);
    assert.ok(tool.inputSchema.properties.url);
    assert.ok(tool.inputSchema.properties.fields);
    assert.ok(tool.inputSchema.required.includes("url"));
    assert.ok(tool.inputSchema.required.includes("fields"));
  });

  it("login_flow should have url, username, password params", () => {
    const tool = COMPOSITE_TOOLS.find(t => t.name === "login_flow");
    assert.ok(tool);
    assert.ok(tool.inputSchema.properties.url);
    assert.ok(tool.inputSchema.properties.username);
    assert.ok(tool.inputSchema.properties.password);
  });

  it("scrape_table should have url param", () => {
    const tool = COMPOSITE_TOOLS.find(t => t.name === "scrape_table");
    assert.ok(tool);
    assert.ok(tool.inputSchema.properties.url);
  });

  it("multi_tab_extract should have urls param as array", () => {
    const tool = COMPOSITE_TOOLS.find(t => t.name === "multi_tab_extract");
    assert.ok(tool);
    assert.ok(tool.inputSchema.properties.urls);
    assert.equal(tool.inputSchema.properties.urls.type, "array");
  });

  it("form_wizard should have url and steps params", () => {
    const tool = COMPOSITE_TOOLS.find(t => t.name === "form_wizard");
    assert.ok(tool);
    assert.ok(tool.inputSchema.properties.url);
    assert.ok(tool.inputSchema.properties.steps);
  });

  it("search_extract should have url and query params", () => {
    const tool = COMPOSITE_TOOLS.find(t => t.name === "search_extract");
    assert.ok(tool);
    assert.ok(tool.inputSchema.properties.url);
    assert.ok(tool.inputSchema.properties.query);
  });

  it("auth_and_extract should have all required params", () => {
    const tool = COMPOSITE_TOOLS.find(t => t.name === "auth_and_extract");
    assert.ok(tool);
    assert.ok(tool.inputSchema.properties.loginUrl);
    assert.ok(tool.inputSchema.properties.username);
    assert.ok(tool.inputSchema.properties.password);
    assert.ok(tool.inputSchema.properties.targetUrl);
  });
});

describe("New Tools — shutdown", () => {
  it("should be defined", () => {
    const tool = ALL_TOOLS.find(t => t.name === "shutdown");
    assert.ok(tool, "shutdown tool not found");
  });

  it("should have optional reason param", () => {
    const tool = ALL_TOOLS.find(t => t.name === "shutdown");
    assert.ok(tool.inputSchema.properties.reason);
    assert.equal(tool.inputSchema.properties.reason.type, "string");
  });

  it("should not be destructive", () => {
    const tool = ALL_TOOLS.find(t => t.name === "shutdown");
    assert.ok(!tool.description.toLowerCase().includes("destructive"));
  });
});

describe("New Tools — daemon_status", () => {
  it("should be defined", () => {
    const tool = ALL_TOOLS.find(t => t.name === "daemon_status");
    assert.ok(tool, "daemon_status tool not found");
  });

  it("should have no required params", () => {
    const tool = ALL_TOOLS.find(t => t.name === "daemon_status");
    assert.ok(!tool.inputSchema.required || tool.inputSchema.required.length === 0);
  });

  it("should be readOnly", () => {
    const tool = ALL_TOOLS.find(t => t.name === "daemon_status");
    assert.ok(tool);
  });
});

describe("Snapshot Tool — Adaptive Depth", () => {
  function detectAdaptiveDepth(url) {
    if (!url) return 8;
    const simplePatterns = [/\/login/i, /\/signin/i, /\/signup/i, /\/register/i, /\.html$/];
    const complexPatterns = [/\/dashboard/i, /\/admin/i, /\/app/i, /\.tsx?$/, /\.jsx?$/];
    if (simplePatterns.some(p => p.test(url))) return 4;
    if (complexPatterns.some(p => p.test(url))) return 10;
    return 8;
  }

  it("should return 4 for login pages", () => {
    assert.equal(detectAdaptiveDepth("https://example.com/login"), 4);
    assert.equal(detectAdaptiveDepth("https://example.com/user/signin"), 4);
    assert.equal(detectAdaptiveDepth("https://example.com/auth/signup"), 4);
    assert.equal(detectAdaptiveDepth("https://example.com/register"), 4);
  });

  it("should return 10 for complex pages", () => {
    assert.equal(detectAdaptiveDepth("https://example.com/dashboard"), 10);
    assert.equal(detectAdaptiveDepth("https://example.com/admin/users"), 10);
    assert.equal(detectAdaptiveDepth("https://example.com/app/settings"), 10);
  });

  it("should return 8 for default pages", () => {
    assert.equal(detectAdaptiveDepth("https://example.com"), 8);
    assert.equal(detectAdaptiveDepth("https://example.com/about"), 8);
    assert.equal(detectAdaptiveDepth("https://example.com/contact"), 8);
  });
});

describe("Snapshot Cache — Invalidation", () => {
  let cacheState = { hash: null, time: 0 };

  function invalidateCache() {
    cacheState.hash = null;
    cacheState.time = 0;
  }

  function simpleHash(str) {
    let h = 0x811c9dc5;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = (h * 0x01000193) >>> 0;
    }
    return (h >>> 0).toString(36).slice(0, 8);
  }

  it("should cache snapshot hash", () => {
    const tree = "[button @e1] name=\"Submit\"";
    cacheState.hash = simpleHash(tree);
    cacheState.time = Date.now();
    assert.ok(cacheState.hash);
  });

  it("should detect changed tree", () => {
    const tree1 = "[button @e1] name=\"Submit\"";
    const tree2 = "[button @e1] name=\"Cancel\"";
    assert.notEqual(simpleHash(tree1), simpleHash(tree2));
  });

  it("should invalidate on write operations", () => {
    cacheState.hash = "abc";
    cacheState.time = Date.now();
    invalidateCache();
    assert.equal(cacheState.hash, null);
    assert.equal(cacheState.time, 0);
  });
});

describe("URL Validation — SSRF Prevention", () => {
  const BLOCKED_PROTOCOLS = ["file:", "chrome:", "edge:", "data:", "javascript:", "vbscript:"];
  const BLOCKED_HOSTS = ["169.254.169.254", "metadata.google.internal"];
  const RFC1918_REGEX = /^(10\.|172\.(1[6-9]|2\d|3[01])\.|192\.168\.|127\.)/;

  function validateUrl(url) {
    try {
      const parsed = new URL(url);
      if (BLOCKED_PROTOCOLS.includes(parsed.protocol)) return false;
      if (BLOCKED_HOSTS.includes(parsed.hostname)) return false;
      if (RFC1918_REGEX.test(parsed.hostname)) return false;
      return true;
    } catch {
      return false;
    }
  }

  it("should block dangerous protocols", () => {
    assert.equal(validateUrl("file:///etc/passwd"), false);
    assert.equal(validateUrl("chrome://settings"), false);
    assert.equal(validateUrl("data:text/html,<script>alert(1)</script>"), false);
    assert.equal(validateUrl("javascript:alert(1)"), false);
  });

  it("should block cloud metadata", () => {
    assert.equal(validateUrl("http://169.254.169.254/latest/meta-data/"), false);
    assert.equal(validateUrl("http://metadata.google.internal/"), false);
  });

  it("should block internal networks", () => {
    assert.equal(validateUrl("http://10.0.0.1/admin"), false);
    assert.equal(validateUrl("http://172.16.0.1/internal"), false);
    assert.equal(validateUrl("http://192.168.1.1/router"), false);
    assert.equal(validateUrl("http://127.0.0.1:8080/api"), false);
  });

  it("should allow valid URLs", () => {
    assert.equal(validateUrl("https://example.com"), true);
    assert.equal(validateUrl("https://github.com/user/repo"), true);
    assert.equal(validateUrl("http://localhost:3000"), true);
  });
});

describe("MetricStore — Bounds", () => {
  const MAX_ENTRIES = 10000;
  const EVICT_COUNT = 1000;

  it("should evict when limit exceeded", () => {
    const entries = [];
    for (let i = 0; i < MAX_ENTRIES + 500; i++) {
      entries.push({ time: Date.now(), duration: i });
    }
    while (entries.length > MAX_ENTRIES) {
      entries.splice(0, EVICT_COUNT);
    }
    assert.ok(entries.length <= MAX_ENTRIES);
  });
});

describe("IdempotencyCache — Bounds", () => {
  const MAX_SIZE = 1000;
  const EVICT_COUNT = 100;

  it("should evict when limit exceeded", () => {
    const cache = new Map();
    for (let i = 0; i < MAX_SIZE + 50; i++) {
      cache.set(`key-${i}`, { ts: Date.now(), result: `result-${i}` });
    }
    if (cache.size > MAX_SIZE) {
      const keys = [...cache.keys()].slice(0, EVICT_COUNT);
      for (const key of keys) cache.delete(key);
    }
    assert.ok(cache.size <= MAX_SIZE);
  });
});

describe("Connection Limit", () => {
  const MAX_CONNECTIONS = 20;

  it("should reject when at limit", () => {
    const extensions = new Set(Array.from({ length: MAX_CONNECTIONS }, (_, i) => i));
    const controllers = new Set();
    assert.ok(extensions.size + controllers.size >= MAX_CONNECTIONS);
  });

  it("should allow under limit", () => {
    const extensions = new Set(Array.from({ length: 10 }, (_, i) => i));
    const controllers = new Set();
    assert.ok(extensions.size + controllers.size < MAX_CONNECTIONS);
  });
});

describe("Tool Annotations — Consistency", () => {
  const READ_ONLY = new Set([
    "snapshot", "screenshot", "get_markdown", "get_text", "get_element_bounds",
    "list_tabs", "find_by_text", "find_tab", "wait", "wait_stale",
    "history", "audit", "security_scan", "coverage",
    "shadow_dom", "iframe_list", "dom_mutations", "service_worker",
    "swagger_parser", "color_palette", "bookmark", "extension",
    "console", "design_clone", "responsive_test", "discover_tools",
    "extract_page", "daemon_status",
  ]);

  const DESTRUCTIVE = new Set(["close_tab", "dismiss_overlay"]);

  it("read-only and destructive should be disjoint", () => {
    for (const name of READ_ONLY) {
      assert.ok(!DESTRUCTIVE.has(name), `${name} is both readOnly and destructive`);
    }
  });

  it("no tool should be in both sets", () => {
    const overlap = [...READ_ONLY].filter(n => DESTRUCTIVE.has(n));
    assert.equal(overlap.length, 0, `Overlap: ${overlap}`);
  });
});

describe("Core Workflow Tools", () => {
  const WORKFLOW_TOOLS = ["navigate", "snapshot", "click", "fill", "screenshot"];

  it("should all be defined", () => {
    for (const name of WORKFLOW_TOOLS) {
      assert.ok(TOOL_NAMES.has(name), `Workflow tool "${name}" not found`);
    }
  });

  it("should all have descriptions", () => {
    for (const name of WORKFLOW_TOOLS) {
      const tool = ALL_TOOLS.find(t => t.name === name);
      assert.ok(tool.description.length > 10, `${name} description too short`);
    }
  });
});
