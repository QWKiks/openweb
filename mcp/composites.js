/**
 * Composite tool definitions — predefined workflows (subagents without LLM).
 *
 * Each composite = an array of steps the WorkflowEngine executes.
 * Model calls one tool → engine runs N atomic calls → returns result.
 * Zero cost, zero external APIs.
 */

export const COMPOSITE_TOOLS = [
  {
    name: "smart_fill",
    description: "Fill a form automatically: navigate → snapshot → match fields by name → fill all → submit. One call instead of 8-15 atomic calls.",
    inputSchema: {
      type: "object",
      properties: {
        url: { type: "string", description: "URL of the page with the form" },
        fields: {
          type: "object",
          description: 'Field values to fill. Keys = field identifiers (matched against snapshot ref names). Example: {"email": "test@example.com", "password": "123456"}',
          additionalProperties: { type: "string" },
        },
        submitSelector: { type: "string", description: "CSS selector or @e ref of submit button (optional — auto-detects if omitted)" },
        waitForNavigation: { type: "boolean", description: "Wait for navigation after submit (default: true)", default: true },
        matchBy: { type: "string", enum: ["name", "role", "label", "placeholder"], description: "How to match field keys to snapshot refs (default: name)", default: "name" },
      },
      required: ["url", "fields"],
    },
  },
  {
    name: "login_flow",
    description: "Navigate to login page → fill credentials → submit → wait for redirect → verify success. Handles common auth flows in one call.",
    inputSchema: {
      type: "object",
      properties: {
        url: { type: "string", description: "Login page URL" },
        username: { type: "string", description: "Username or email" },
        password: { type: "string", description: "Password" },
        usernameField: { type: "string", description: "Override: how to identify username field (default: auto-detect by name/email/login)", default: "email" },
        passwordField: { type: "string", description: "Override: how to identify password field (default: auto-detect by name/password)", default: "password" },
        submitSelector: { type: "string", description: "CSS selector of submit button (optional)" },
        successIndicator: { type: "string", description: "Text or URL fragment that confirms successful login (optional)" },
      },
      required: ["url", "username", "password"],
    },
  },
  {
    name: "scrape_table",
    description: "Navigate to page → snapshot → find table structure → extract all rows as structured data. Returns JSON array of row objects.",
    inputSchema: {
      type: "object",
      properties: {
        url: { type: "string", description: "Page URL containing a table" },
        selector: { type: "string", description: "CSS selector of specific table (optional — finds first table if omitted)" },
        maxRows: { type: "number", description: "Maximum rows to extract (default: 100)", default: 100 },
        format: { type: "string", enum: ["json", "csv", "markdown"], description: "Output format (default: json)", default: "json" },
      },
      required: ["url"],
    },
  },
  {
    name: "multi_tab_extract",
    description: "Open multiple URLs in tabs → extract content from each → return combined results. Parallel research in one call.",
    inputSchema: {
      type: "object",
      properties: {
        urls: {
          type: "array",
          items: { type: "string" },
          description: "List of URLs to open and extract from",
        },
        extractMode: { type: "string", enum: ["text", "markdown", "snapshot"], description: "Content extraction method (default: markdown)", default: "markdown" },
        closeAfterExtract: { type: "boolean", description: "Close tabs after extraction (default: true)", default: true },
      },
      required: ["urls"],
    },
  },
  {
    name: "form_wizard",
    description: "Multi-step form wizard: fill step 1 → click next → fill step 2 → ... → submit final step. Handles wizard-style forms with pagination.",
    inputSchema: {
      type: "object",
      properties: {
        url: { type: "string", description: "Starting URL of the wizard" },
        steps: {
          type: "array",
          description: "Each step = fields to fill + optional next/submit button",
          items: {
            type: "object",
            properties: {
              fields: { type: "object", additionalProperties: { type: "string" } },
              nextSelector: { type: "string", description: "CSS selector for 'Next' button" },
              isLast: { type: "boolean", description: "True for the final step (submits instead of next)" },
            },
          },
        },
        waitBetweenSteps: { type: "number", description: "Delay between steps in ms (default: 500)", default: 500 },
      },
      required: ["url", "steps"],
    },
  },
  {
    name: "search_extract",
    description: "Navigate to search page → fill search query → submit → extract results. Works with Google, Bing, or any site search.",
    inputSchema: {
      type: "object",
      properties: {
        url: { type: "string", description: "URL of search page" },
        query: { type: "string", description: "Search query" },
        searchFieldSelector: { type: "string", description: "CSS selector of search input (optional)" },
        searchButtonSelector: { type: "string", description: "CSS selector of search button (optional)" },
        resultSelector: { type: "string", description: "CSS selector for result items (optional)" },
        extractMode: { type: "string", enum: ["snapshot", "markdown", "text"], default: "snapshot" },
        maxResults: { type: "number", default: 20 },
      },
      required: ["url", "query"],
    },
  },
  {
    name: "auth_and_extract",
    description: "Login to a site → navigate to protected page → extract content. Handles cookie-based sessions automatically.",
    inputSchema: {
      type: "object",
      properties: {
        loginUrl: { type: "string", description: "Login page URL" },
        username: { type: "string" },
        password: { type: "string" },
        usernameField: { type: "string", description: "Override: how to identify username field (default: auto-detect by name/email/login)", default: "email" },
        passwordField: { type: "string", description: "Override: how to identify password field (default: auto-detect by name/password)", default: "password" },
        targetUrl: { type: "string", description: "Protected page to extract after login" },
        extractMode: { type: "string", enum: ["text", "markdown"], default: "markdown" },
      },
      required: ["loginUrl", "username", "password", "targetUrl"],
    },
  },
];

export const COMPOSITE_WORKFLOWS = {
  smart_fill: (args) => ({
    steps: [
      { name: "navigate", action: "navigate", args: { url: args.url, newTab: true } },
      { name: "dismiss_overlays", action: "dismiss", args: {}, critical: false },
      { name: "snapshot", action: "snapshot", args: { interactiveOnly: true } },
      ...Object.entries(args.fields).map(([field, value]) => ({
        name: `fill_${field}`,
        action: "fill_by_ref",
        field,
        matchBy: args.matchBy || "name",
        args: { value },
        optional: false,
      })),
      args.submitSelector
        ? { name: "submit", action: "click", args: { selector: args.submitSelector } }
        : { name: "submit", action: "click_ref", field: "submit", matchBy: "name", fallbackSelector: "button[type='submit'], input[type='submit']", mode: "synthetic", critical: false },
      ...(args.waitForNavigation !== false ? [{ name: "wait_nav", action: "wait", args: { type: "navigation" }, critical: false }] : []),
    ],
  }),

  login_flow: (args) => ({
    steps: [
      { name: "navigate", action: "navigate", args: { url: args.url, newTab: true } },
      { name: "dismiss", action: "dismiss", args: {} },
      { name: "snapshot", action: "snapshot", args: { interactiveOnly: true } },
      { name: "fill_username", action: "fill_by_ref", field: args.usernameField || "email", matchBy: "name", args: { value: args.username } },
      { name: "fill_password", action: "fill_by_ref", field: args.passwordField || "password", matchBy: "name", args: { value: args.password } },
      args.submitSelector
        ? { name: "submit", action: "click", args: { selector: args.submitSelector } }
        : { name: "submit", action: "click_ref", field: "submit", matchBy: "name", fallbackSelector: "button[type='submit']", mode: "synthetic", critical: false },
      { name: "wait_nav", action: "wait", args: { type: "navigation" }, critical: false },
      { name: "verify", action: "get_text", args: {}, outputKey: "pageText", critical: false },
    ],
  }),

  scrape_table: (args) => ({
    steps: [
      { name: "navigate", action: "navigate", args: { url: args.url, newTab: true } },
      { name: "dismiss", action: "dismiss", args: {} },
      { name: "snapshot", action: "snapshot", args: { interactiveOnly: false } },
      { name: "extract", action: "evaluate", args: {
        code: `(function() {
          const selector = arguments[0];
          const maxRows = arguments[1];
          const table = selector ? document.querySelector(selector) : document.querySelector("table");
          if (!table) return { error: "No table found" };
          const rows = Array.from(table.querySelectorAll("tr")).slice(0, maxRows);
          const headers = Array.from(rows[0]?.querySelectorAll("th, td") || []).map(c => c.textContent.trim());
          const data = rows.slice(1).map(row => {
            const cells = Array.from(row.querySelectorAll("td")).map(c => c.textContent.trim());
            const obj = {};
            headers.forEach((h, i) => obj[h] = cells[i] || "");
            return obj;
          });
          return { headers, rows: data, count: data.length };
        })(${JSON.stringify(args.selector || null)}, ${args.maxRows || 100})`,
      }, outputKey: "table" },
    ],
  }),

  multi_tab_extract: (args) => ({
    steps: [
      ...args.urls.flatMap((url, i) => [
        { name: `open_${i}`, action: "navigate", args: { url, newTab: true } },
        { name: `dismiss_${i}`, action: "dismiss", args: {}, critical: false },
        { name: `snapshot_${i}`, action: "snapshot", args: { interactiveOnly: false } },
        { name: `extract_${i}`, action: args.extractMode === "text" ? "get_text" : "get_markdown", args: {}, outputKey: `url_${i}`, critical: false },
      ]),
    ],
  }),

  form_wizard: (args) => ({
    steps: [
      { name: "navigate", action: "navigate", args: { url: args.url, newTab: true } },
      { name: "dismiss", action: "dismiss", args: {} },
      ...args.steps.flatMap((step, i) => {
        const fillSteps = Object.entries(step.fields || {}).map(([field, value]) => ({
          name: `step${i + 1}_fill_${field}`,
          action: "fill_by_ref",
          field,
          matchBy: "name",
          args: { value },
        }));
        const navStep = step.isLast
          ? { name: `step${i + 1}_submit`, action: "click_ref", field: "submit", matchBy: "name", fallbackSelector: step.nextSelector || "button[type='submit']", mode: "synthetic", critical: false }
          : { name: `step${i + 1}_next`, action: "click_ref", field: "next", matchBy: "name", fallbackSelector: step.nextSelector || "button[type='submit']", mode: "synthetic", critical: false };
        const waitStep = { name: `step${i + 1}_wait`, action: "wait", args: { type: "navigation" }, critical: false };
        const snapshotStep = { name: `step${i + 1}_snapshot`, action: "snapshot", args: { interactiveOnly: true } };
        return [...fillSteps, navStep, waitStep, snapshotStep];
      }),
    ],
  }),

  search_extract: (args) => ({
    steps: [
      { name: "navigate", action: "navigate", args: { url: args.url, newTab: true } },
      { name: "dismiss", action: "dismiss", args: {} },
      { name: "snapshot", action: "snapshot", args: { interactiveOnly: true } },
      args.searchFieldSelector
        ? { name: "fill_search", action: "fill", args: { selector: args.searchFieldSelector, value: args.query } }
        : { name: "fill_search", action: "fill_by_ref", field: "search", matchBy: "name", args: { value: args.query } },
      args.searchButtonSelector
        ? { name: "click_search", action: "click", args: { selector: args.searchButtonSelector } }
        : { name: "click_search", action: "click_ref", field: "search", matchBy: "name", fallbackSelector: "button[type='submit']", mode: "synthetic", critical: false },
      { name: "wait_results", action: "wait", args: { type: "navigation" }, critical: false },
      { name: "snapshot_results", action: "snapshot", args: { interactiveOnly: false } },
      args.resultSelector
        ? { name: "extract_results", action: "get_markdown", args: { selector: args.resultSelector }, outputKey: "results" }
        : { name: "extract_results", action: "get_markdown", args: {}, outputKey: "results" },
    ],
  }),

  auth_and_extract: (args) => ({
    steps: [
      { name: "navigate_login", action: "navigate", args: { url: args.loginUrl, newTab: true } },
      { name: "dismiss", action: "dismiss", args: {} },
      { name: "snapshot_login", action: "snapshot", args: { interactiveOnly: true } },
      { name: "fill_email", action: "fill_by_ref", field: args.usernameField || "email", matchBy: "name", args: { value: args.username } },
      { name: "fill_pass", action: "fill_by_ref", field: args.passwordField || "password", matchBy: "name", args: { value: args.password } },
      { name: "click_login", action: "click_ref", field: "submit", matchBy: "name", fallbackSelector: "button[type='submit']", mode: "synthetic", critical: false },
      { name: "wait_login", action: "wait", args: { type: "navigation" }, critical: false },
      { name: "navigate_target", action: "navigate", args: { url: args.targetUrl, newTab: false } },
      { name: "wait_target", action: "wait", args: { type: "navigation" }, critical: false },
      { name: "extract", action: args.extractMode === "text" ? "get_text" : "get_markdown", args: {}, outputKey: "content" },
    ],
  }),
};
