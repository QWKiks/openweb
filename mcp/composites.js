/**
 * Composite tool definitions — predefined workflows (subagents without LLM).
 *
 * Each composite = an array of steps the WorkflowEngine executes.
 * Model calls one tool → engine runs N atomic calls → returns result.
 * Zero cost, zero external APIs.
 */

const str = (description) => (description ? { type: "string", description } : { type: "string" });
const fieldMap = { type: "object", description: "{field name or label: value}" };
const tool = (name, description, properties, required) => ({ name, description, inputSchema: { type: "object", properties, required } });

export const COMPOSITE_TOOLS = [
  tool("smart_fill", "Open a URL, fill its form and submit, in one call. Already on the page? Use form_fill.",
    {
      url: str(),
      fields: fieldMap,
      submitSelector: str("CSS or @e ref; auto-detected"),
      waitForNavigation: { type: "boolean" },
      matchBy: { type: "string", enum: ["name", "role"] },
    }, ["url", "fields"]),

  tool("login_flow", "Open a login page, enter credentials and submit.",
    {
      url: str(),
      username: str(),
      password: str(),
      usernameField: str("label of the username field"),
      passwordField: str("label of the password field"),
      submitSelector: str(),
      successIndicator: str("text or URL part that proves success"),
    }, ["url", "username", "password"]),

  tool("form_wizard", "Fill a multi-page form: each step has fields and then Next or Submit.",
    {
      url: str(),
      steps: {
        type: "array",
        items: { type: "object", properties: { fields: fieldMap, nextSelector: str(), isLast: { type: "boolean" } } },
      },
      waitBetweenSteps: { type: "number", description: "ms, default 500" },
    }, ["url", "steps"]),

  tool("search_extract", "Open a site, search it and return the results page.",
    {
      url: str(),
      query: str(),
      searchFieldSelector: str(),
      searchButtonSelector: str(),
      resultSelector: str("CSS of the results area"),
      extractMode: { type: "string", enum: ["markdown", "text", "snapshot"] },
    }, ["url", "query"]),

  tool("multi_tab_extract", "Read several URLs and return the content of each.",
    {
      urls: { type: "array", items: { type: "string" } },
      extractMode: { type: "string", enum: ["markdown", "text", "snapshot"] },
      closeAfterExtract: { type: "boolean", description: "default true" },
    }, ["urls"]),
];

const USERNAME_ALIASES = ["username", "user", "login", "phone", "почта", "логин"];
const PASSWORD_ALIASES = ["пароль"];
const SUBMIT_ALIASES = ["log in", "login", "sign in", "send", "войти", "отправить"];
const SUBMIT_SELECTOR = "button[type='submit'], input[type='submit'], form button:not([type])";

const submitStep = (name, selector) => selector
  ? { name, action: "click", args: { selector } }
  : { name, action: "click_ref", field: "submit", aliases: SUBMIT_ALIASES, fallbackSelector: SUBMIT_SELECTOR, mode: "synthetic" };

const credentialSteps = (args) => [
  { name: "fill_username", action: "fill_by_ref", field: args.usernameField || "email", aliases: args.usernameField ? [] : USERNAME_ALIASES, args: { value: args.username } },
  { name: "fill_password", action: "fill_by_ref", field: args.passwordField || "password", aliases: args.passwordField ? [] : PASSWORD_ALIASES, args: { value: args.password } },
];

const settle = (name) => [
  { name: `${name}_pause`, action: "pause", ms: 500 },
  { name, action: "wait", args: { type: "network_idle", timeout: 8000 }, critical: false },
];

const extractAction = (mode) => (mode === "text" ? "get_text" : mode === "snapshot" ? "snapshot" : "get_markdown");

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
      submitStep("submit", args.submitSelector),
      ...(args.waitForNavigation !== false ? settle("wait_nav") : []),
    ],
    finalize: () => ({ filled: Object.keys(args.fields), submitted: true }),
  }),

  login_flow: (args) => ({
    steps: [
      { name: "navigate", action: "navigate", args: { url: args.url, newTab: true } },
      { name: "dismiss", action: "dismiss", args: {} },
      { name: "snapshot", action: "snapshot", args: { interactiveOnly: true } },
      ...credentialSteps(args),
      submitStep("submit", args.submitSelector),
      ...settle("wait_nav"),
      { name: "verify", action: "get_text", args: {}, outputKey: "pageText", critical: false },
      ...(args.successIndicator ? [{ name: "expect_success", action: "expect", text: args.successIndicator, retries: 3, delay: 1000 }] : []),
    ],
  }),

  multi_tab_extract: (args) => ({
    steps: [
      ...args.urls.flatMap((url, i) => [
        { name: `open_${i}`, action: "navigate", args: { url, newTab: true } },
        { name: `dismiss_${i}`, action: "dismiss", args: {}, critical: false },
        { name: `snapshot_${i}`, action: "snapshot", args: { interactiveOnly: false } },
        { name: `extract_${i}`, action: extractAction(args.extractMode), args: {}, outputKey: `url_${i}`, critical: false },
        ...(args.extractMode === "snapshot" ? [{ name: `tree_${i}`, action: "snapshot", args: { interactiveOnly: false }, outputKey: `url_${i}` }] : []),
        ...(args.closeAfterExtract !== false ? [{ name: `close_${i}`, action: "close_current", critical: false }] : []),
      ]),
    ],
    finalize: (data) => ({ pages: args.urls.map((url, i) => ({ url, content: data?.[`url_${i}`] ?? null })) }),
  }),

  form_wizard: (args) => ({
    steps: [
      { name: "navigate", action: "navigate", args: { url: args.url, newTab: true } },
      { name: "dismiss", action: "dismiss", args: {} },
      { name: "snapshot", action: "snapshot", args: { interactiveOnly: true } },
      ...args.steps.flatMap((step, i) => {
        const fillSteps = Object.entries(step.fields || {}).map(([field, value]) => ({
          name: `step${i + 1}_fill_${field}`,
          action: "fill_by_ref",
          field,
          matchBy: "name",
          args: { value },
        }));
        const navStep = step.nextSelector
          ? { name: `step${i + 1}_${step.isLast ? "submit" : "next"}`, action: "click", args: { selector: step.nextSelector } }
          : step.isLast
            ? submitStep(`step${i + 1}_submit`)
            : { name: `step${i + 1}_next`, action: "click_ref", field: "next", aliases: ["continue", "далее"], fallbackSelector: SUBMIT_SELECTOR, mode: "synthetic" };
        const pauseStep = { name: `step${i + 1}_pause`, action: "pause", ms: args.waitBetweenSteps ?? 500 };
        const waitStep = { name: `step${i + 1}_wait`, action: "wait", args: { type: "network_idle", timeout: 5000 }, critical: false };
        const snapshotStep = { name: `step${i + 1}_snapshot`, action: "snapshot", args: { interactiveOnly: true } };
        return [...fillSteps, navStep, pauseStep, waitStep, snapshotStep];
      }),
    ],
    finalize: () => ({ steps: args.steps.length, submitted: true }),
  }),

  search_extract: (args) => ({
    steps: [
      { name: "navigate", action: "navigate", args: { url: args.url, newTab: true } },
      { name: "dismiss", action: "dismiss", args: {} },
      { name: "snapshot", action: "snapshot", args: { interactiveOnly: true } },
      args.searchFieldSelector
        ? { name: "fill_search", action: "fill", args: { selector: args.searchFieldSelector, value: args.query } }
        : { name: "fill_search", action: "fill_by_ref", field: "search", aliases: ["query", "поиск", "найти"], args: { value: args.query } },
      args.searchButtonSelector
        ? { name: "click_search", action: "click", args: { selector: args.searchButtonSelector } }
        : { name: "click_search", action: "click_ref", field: "search", aliases: ["find", "поиск", "найти"], fallbackKeys: "Enter", mode: "synthetic" },
      ...settle("wait_results"),
      { name: "snapshot_results", action: "snapshot", args: { interactiveOnly: false } },
      { name: "extract_results", action: extractAction(args.extractMode || "markdown"), args: args.resultSelector ? { selector: args.resultSelector } : {}, outputKey: "results" },
      ...(args.extractMode === "snapshot" ? [{ name: "results_tree", action: "snapshot", args: { interactiveOnly: false }, outputKey: "results" }] : []),
    ],
  }),
};
