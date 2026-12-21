// Turns tool results into the shortest text a model can act on.
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const NOISE = new Set(["estimatedTokens", "suggestedNextTool", "timestamp", "frameId"]);
const SEVERITY = ["CRITICAL", "HIGH", "MEDIUM", "LOW", "INFO"];

export function compact(value) {
  if (Array.isArray(value)) return value.map(compact);
  if (!value || typeof value !== "object") return value;
  const out = {};
  for (const [key, v] of Object.entries(value)) {
    if (v === null || v === undefined || NOISE.has(key) || (key === "success" && v === true)) continue;
    out[key] = compact(v);
  }
  return out;
}

function json(value) {
  const small = compact(value);
  if (small && typeof small === "object" && !Array.isArray(small) && Object.keys(small).length === 0) return "ok";
  return JSON.stringify(small);
}

const cut = (data) => (data.truncated ? `\n[truncated: ${data.length ?? "more"} chars in total; raise maxLength or pass selector]` : "");
const content = (c) => c?.markdown ?? c?.text ?? c?.tree ?? "";

function table({ caption, headers, data }) {
  const keys = headers.length ? headers : Object.keys(data[0] || {}).filter((k) => !k.endsWith("_links"));
  const cell = (row, key) => {
    const links = row[`${key}_links`];
    const text = String(row[key] ?? "").replace(/\|/g, "\\|").replace(/\s+/g, " ");
    return links ? `${text} (${links.map((l) => l.href).join(" ")})` : text;
  };
  return [
    caption,
    `| ${keys.join(" | ")} |`,
    `|${keys.map(() => "---").join("|")}|`,
    ...data.map((row) => `| ${keys.map((k) => cell(row, k)).join(" | ")} |`),
  ].filter(Boolean).join("\n");
}

/** The full report is tens of kilobytes: summarise it and keep the rest in a file. */
function securitySummary(report, allowRecording) {
  let note = "Report kept off disk for privacy.";
  if (allowRecording === true) {
    const dir = mkdtempSync(join(tmpdir(), "openweb-scan-"));
    const file = join(dir, "report.json");
    const full = JSON.stringify(report);
    writeFileSync(file, full, { mode: 0o600 });
    note = `Full JSON report (${Math.round(full.length / 1024)} KB): ${file}`;
  }

  const seen = new Set();
  const issues = [];
  for (const issue of report.neuralReport?.issues ?? report.recommendations ?? []) {
    const title = issue.name || issue.issue || "Issue";
    if (issue.isFalsePositive || seen.has(title.toLowerCase())) continue;
    seen.add(title.toLowerCase());
    const fix = String(issue.fix || issue.recommendation || "").replace(/\s+/g, " ").slice(0, 100);
    issues.push({ severity: issue.severity, line: `${issue.severity} ${title}${fix ? ` — ${fix}` : ""}` });
  }
  issues.sort((a, b) => SEVERITY.indexOf(a.severity) - SEVERITY.indexOf(b.severity));
  const shown = issues.slice(0, 25).map((i) => i.line);
  if (issues.length > shown.length) shown.push(`…and ${issues.length - shown.length} more in the report`);

  return [
    `${report.url}`,
    `Risk ${report.risk?.level ?? "unknown"}, ${issues.length} findings (heuristics: verify before acting)`,
    ...shown,
    note,
  ].join("\n");
}

const formatters = {
  snapshot: (d) => (d.unchanged
    ? "Unchanged since the last snapshot; the @e refs still work. Pass force: true to print it again."
    : `${d.url}\n${d.tree}${d.truncated ? "\n[truncated: raise maxLength or pass selector]" : ""}`),

  navigate: (d) => `Loaded ${d.url} (tabId ${d.tabId})`,

  get_text: (d) => {
    if (typeof d.text === "string") return d.text + cut(d);
    if (typeof d.html === "string") return d.html + cut(d);
    return json(d);
  },

  get_markdown: (d) => {
    if (d.tables) return d.tables.map(table).join("\n\n");
    return d.markdown + cut(d);
  },

  evaluate: (d) => (d.value === undefined ? d.type : JSON.stringify(d.value)),

  list_tabs: (d) => d.tabs.map((t) => `${t.tabId}${t.active ? " *active" : ""} ${t.url} ${JSON.stringify(t.title)}`).join("\n") || "no tabs",

  find_by_text: (d) => (d.results.length
    ? d.results.map((r) => `${r.selector}  ${r.tag}  ${JSON.stringify(r.text)}`).join("\n")
    : `No element with text ${JSON.stringify(d.text)}`),

  get_element_bounds: (d) => [
    `viewport ${d.viewportWidth}x${d.viewportHeight}; centre x,y then size`,
    ...d.elements.map((e) => `${e.x},${e.y} ${e.width}x${e.height} ${e.tag} ${JSON.stringify(e.name)} ${e.selector}`),
  ].join("\n"),

  console: (d) => {
    if (!d.entries) return json(d);
    const lines = d.entries.map((e) => `[${e.type}] ${e.text}`);
    if (d.note) lines.push(d.note);
    if (d.total > d.entries.length) lines.push(`[${d.entries.length} of ${d.total}; use offset]`);
    return lines.join("\n") || "no messages";
  },

  network: (d) => {
    if (!d.requests) return json(d);
    const lines = d.requests.map((r) => (r.requestId
      ? `${r.requestId} ${r.status ?? "pending"} ${r.method} ${r.url}`
      : `${r.url} (${r.initiatorType}, ${r.duration}ms)`));
    return lines.join("\n") || `no requests${d.note ? `. ${d.note}` : ""}`;
  },

  state: (d) => {
    if (!Array.isArray(d.cookies)) return json(d);
    return d.cookies.map((c) => `${c.name}=${c.value}  ${c.domain}${c.path}${c.httpOnly ? " httpOnly" : ""}${c.secure ? " secure" : ""}${c.sameSite ? ` ${c.sameSite}` : ""}`).join("\n") || "no cookies";
  },

  swagger_parser: (d) => [
    `${d.title} ${d.version} (${d.totalEndpoints} endpoints) ${d.url}`,
    ...d.endpoints.map((e) => `${e.method} ${e.path}${e.parameters.length ? ` (${e.parameters.map((p) => p.name).join(", ")})` : ""}${e.summary ? ` — ${e.summary}` : ""}`),
  ].join("\n"),

  design_clone: (d) => d.prompt ?? json(d),
  security_scan: securitySummary,

  login_flow: (d) => `Submitted. Page now shows:\n${content(d?.pageText).slice(0, 1500)}`,
  search_extract: (d) => content(d?.results),
  multi_tab_extract: (d) => d.pages.map((p) => `## ${p.url}\n${content(p.content) || "(could not read)"}`).join("\n\n"),
};

export function formatResult(name, data, allowRecording) {
  if (data?.dialog) return `${data.dialog.type} dialog opened: ${JSON.stringify(data.dialog.message)}. ${data.note}`;
  if (typeof data === "string") return data;
  if (data === null || data === undefined) return "ok";
  return formatters[name]?.(data, allowRecording) ?? json(data);
}

const ACTS = /^(click|fill|form_fill|send_keys|select|select_autocomplete|drag_drop|upload|evaluate|smart_fill|login_flow|form_wizard)$/;

export function formatError(name, message) {
  const text = String(message).replace(/\s*RECOMMENDATION:[\s\S]*$/, "").trim();
  let hint = "";
  if (/timed out/i.test(text) && ACTS.test(name)) hint = " The action may still have happened: check the page before retrying.";
  else if (/unknown ref|element not found|recreated|resolve ref/i.test(text) && !/snapshot/i.test(text)) hint = " Take a new snapshot for current refs.";
  return `Error: ${text.replace(/^Error:\s*/, "")}${hint}`;
}
