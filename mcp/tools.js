// Tool schemas. Every word here is sent to the model, so keep it short.
// What selector, @e ref and tabId mean is explained once, in the server instructions.

const str = (description) => (description ? { type: "string", description } : { type: "string" });
const num = (description) => (description ? { type: "number", description } : { type: "number" });
const bool = (description) => (description ? { type: "boolean", description } : { type: "boolean" });
const obj = (description) => ({ type: "object", description });
const oneOf = (values, description) => ({ type: "string", enum: values, ...(description ? { description } : {}) });

const selector = str("CSS or @e ref");
const tabId = num();

const tool = (name, description, properties = {}, required) => ({
  name,
  description,
  inputSchema: { type: "object", properties, ...(required ? { required } : {}) },
});

export const TOOLS = [
  tool("navigate_smart", "Open a URL, close popups and return the page snapshot. Best first call for a new page.",
    { url: str(), dismissOverlays: bool("default true") }, ["url"]),

  tool("navigate", "Open a URL without reading it. Opens a new tab unless newTab is false or tabId is given.",
    { url: str(), newTab: bool("default true"), waitUntil: oneOf(["DOMContentLoaded", "complete"]), tabId }, ["url"]),

  tool("snapshot", "Get the page as a tree of elements with @e refs. Call before click/fill.",
    {
      selector: str("only this subtree: CSS"),
      interactiveOnly: bool("default true; false adds all text"),
      maxLength: num("default 50000 chars"),
      maxDepth: num(),
      force: bool("return the tree even if unchanged"),
      tabId,
    }),

  tool("screenshot", "Take a picture of the visible page or one element. Only for checking looks; read content with get_markdown.",
    { selector, format: oneOf(["jpeg", "png"]), quality: num("jpeg 0-100"), tabId }),

  tool("click", "Click an element. If a normal click has no effect, retry with mode 'physical'.",
    { selector, mode: oneOf(["synthetic", "physical", "humanized"], "default synthetic"), tabId }, ["selector"]),

  tool("fill", "Set the value of ONE text field, textarea or editable element. Whole form: form_fill. Dropdown: select.",
    { selector, value: str(), tabId }, ["selector", "value"]),

  tool("form_fill", "Fill several fields of a form on the current page at once, then submit it.",
    {
      fields: obj('{name or label: value}, e.g. {"Email": "a@b.co", "newsletter": true}'),
      selector: str("CSS of the form; default: best match"),
      submit: bool("default true; never submits if a field failed"),
      tabId,
    }, ["fields"]),

  tool("select", "Choose an option in a native <select> dropdown.",
    { selector, value: str("option text, value or index"), tabId }, ["selector", "value"]),

  tool("select_autocomplete", "Type into an autocomplete/combobox field and pick a suggestion.",
    { selector, text: str("typed to trigger suggestions"), selectValue: str("suggestion to pick; default first"), itemSelector: str("CSS of suggestions"), delay: num("ms per key, default 80"), tabId },
    ["selector", "text"]),

  tool("send_keys", "Press keys (Enter, Tab, Escape, Mod+A) or type text key by key. For plain field input use fill.",
    {
      keys: str("space-separated combos; Mod = Cmd on macOS, Ctrl elsewhere"),
      text: str("text to type instead of keys"),
      selector: str("focus this first (CSS or @e ref)"),
      clear: bool("replace the field content"),
      perChar: bool("real key events per character"),
      delay: num("ms between characters"),
      repeat: num("repeat keys"),
      tabId,
    }),

  tool("hover", "Move the mouse over an element, e.g. to open a menu.", { selector, tabId }, ["selector"]),

  tool("scroll", "Scroll the page or a scrollable element.",
    { direction: oneOf(["down", "up", "left", "right", "top", "bottom"], "default down"), amount: num("screens, default 3"), selector: str("CSS of a scrollable element"), tabId }),

  tool("wait", "Wait until an element appears or disappears, a navigation finishes or the network is quiet.",
    {
      type: oneOf(["selector", "stale", "navigation", "network_idle"], "default selector; stale = gone or hidden"),
      selector: str("CSS (stale also takes an @e ref)"),
      timeout: num("ms, default 10000"),
      tabId,
    }),

  tool("get_markdown", "Get page content as Markdown, or tables as data. Best way to READ a page.",
    { selector: str("CSS"), as: oneOf(["markdown", "table"]), maxLength: num("default 50000 chars"), maxRows: num("table rows, default 500"), tabId }),

  tool("get_text", "Get raw visible text, HTML, or page metadata (title, meta tags, scripts).",
    { selector, format: oneOf(["text", "html", "meta"], "default text"), maxLength: num("default 50000 chars"), includeHidden: bool(), tabId }),

  tool("find_by_text", "Find an element by its visible text or label; returns a CSS selector for it.",
    { text: str(), tag: str("limit to a tag, e.g. button"), exact: bool(), returnMultiple: bool("up to 10"), tabId }, ["text"]),

  tool("evaluate", "Run JavaScript in the page and return the result. Use when no other tool fits.",
    { code: str("expression; promises are awaited"), tabId }, ["code"]),

  tool("list_tabs", "List open tabs with their ids."),

  tool("close_tab", "Close one tab by tabId, or all tabs OpenWeb opened (the user's own tabs stay).",
    { tabId, all: bool(), force: bool("must be true") }, ["force"]),

  tool("upload", "Put local files into a file input.",
    { selector, files: { type: "array", items: str(), description: "absolute paths" }, tabId }, ["selector", "files"]),

  tool("dialog", "Handle alert/confirm/prompt boxes: see the open one, answer it, or auto-answer future ones.",
    { cmd: oneOf(["list", "handle", "auto"]), accept: bool("default true"), promptText: str(), disable: bool("turn auto off"), tabId }, ["cmd"]),

  tool("history", "Go back or forward, or reload the page.",
    { cmd: oneOf(["back", "forward", "refresh"]), ignoreCache: bool(), tabId }, ["cmd"]),

  tool("console", "Capture and read browser console messages and errors. Call start before reproducing.",
    { cmd: oneOf(["start", "list", "clear", "stop"]), filter: oneOf(["all", "errors"]), type: str("log, warn, info, debug, error"), limit: num(), offset: num(), tabId }, ["cmd"]),

  tool("network", "Capture, inspect, block or mock HTTP requests.",
    {
      cmd: oneOf(["start", "list", "detail", "stop", "history", "intercept", "block_ads", "har_export", "websocket_monitor", "redirect_chain", "api_discovery"],
        "start→list→detail captures traffic; history = past fetches without start; intercept needs action"),
      filter: str("list: URL substring"),
      requestId: str("detail: id from list"),
      action: oneOf(["start", "add_rule", "remove_rule", "list_rules", "stop", "capture", "read", "clear"], "intercept: start..stop; websocket_monitor: capture, read, clear"),
      ruleAction: oneOf(["block", "redirect", "modify", "mock"], "add_rule"),
      pattern: str("add_rule: URL substring, * allowed"),
      ruleId: str(),
      redirectUrl: str(),
      modifyUrl: str(),
      headers: obj("modify: request headers"),
      mockBody: str(),
      mockHeaders: obj("mock: response headers"),
      responseCode: num(),
      url: str("redirect_chain"),
      enable: bool("block_ads, default true"),
      maxMessages: num("websocket_monitor"),
      tabId,
    }, ["cmd"]),

  tool("get_element_bounds", "Get screen coordinates of visible clickable elements (to match a screenshot).", { tabId }),

  tool("dismiss_overlay", "Close cookie banners and popups. Never presses confirm/delete/buy buttons.", { tabId }),

  tool("drag_drop", "Drag one element onto another.", { source: selector, target: selector, tabId }, ["source", "target"]),

  tool("iframe_list", "List iframes, or read one by index.", { action: oneOf(["list", "content"]), index: num(), tabId }),

  tool("shadow_dom", "List shadow DOM hosts, or read inside one (normal tools cannot see in).",
    { action: oneOf(["list", "content"]), selector: str("CSS of the host"), tabId }),

  tool("save_as_pdf", "Save the page as a PDF file and return its path.",
    { paper_format: oneOf(["letter", "legal", "a4", "a3", "tabloid"]), landscape: bool(), scale: num("0.1-2"), print_background: bool(), file_name: str(), tabId }),

  tool("find_tab", "Find an open tab by URL or host and switch to it.", { url: str() }, ["url"]),

  tool("state", "Read and write cookies and web storage, or save and restore a login or the open tabs.",
    {
      scope: oneOf(["cookies", "local_storage", "session_storage", "all", "tabs"], "all = cookies + storage of this site"),
      cmd: oneOf(["get", "set", "delete", "clear", "save", "load", "info"], "storage: get/set/delete/clear; all and tabs: save/load/info/clear"),
      name: str("cookie name"),
      key: str("storage key"),
      value: str(),
      url: str(), domain: str(), path: str(), secure: bool(), httpOnly: bool(), sameSite: str(), expires: num(),
      includeData: bool("save: also return the saved secrets"),
      session: obj("load: normal session exported with includeData, on the same origin"),
      tabId,
    }, ["scope", "cmd"]),

  tool("emulate", "Emulate a phone or screen size, location or user agent.",
    {
      cmd: oneOf(["device", "geolocation", "user_agent", "reset"]),
      device: oneOf(["iphone_14", "iphone_14_pro_max", "pixel_7", "ipad_pro", "galaxy_s23"]),
      width: num(), height: num(), deviceScaleFactor: num(), mobile: bool(), touch: bool(),
      latitude: num(), longitude: num(), accuracy: num(), userAgent: str(), platform: str(), tabId,
    }, ["cmd"]),

  tool("audit", "Check page quality: SEO, accessibility, performance, forms or broken links. Not security.",
    { type: oneOf(["seo", "accessibility", "performance", "forms", "links"], "default seo"), maxChecks: num("links, default 50"), tabId }),

  tool("security_scan", "Check page security (headers, cookies, XSS sinks, mixed content). Returns a summary and a report file.",
    { detailed: bool("run all deep checks"), tabId }),

  tool("dom_mutations", "Watch the page for DOM changes: start, act, then read.", { action: oneOf(["start", "read", "stop"]), tabId }),

  tool("service_worker", "Check the page's service worker, caches and push subscription.", { tabId }),

  tool("swagger_parser", "Find the site's OpenAPI/Swagger spec and list its endpoints.", { tabId }),

  tool("design_clone", "Analyze the page design and write a prompt for rebuilding it.", { tabId }),

  tool("daemon_status", "Check that the OpenWeb daemon and browser are connected."),

  tool("discover_tools", "List and enable more tools. workflows: login, multi-page forms, search, many URLs. page: cookie banners and popups, drag, iframes, PDF. session: cookies, storage, phone emulation, location. audit: SEO, accessibility, links, security. dev: DOM changes, service worker, API spec, design.",
    { category: oneOf(["workflows", "page", "session", "audit", "dev"]) }),
];
