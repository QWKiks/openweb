import { readFileSync } from "fs";
import { join, dirname } from "path";
import { fileURLToPath } from "url";

const __dirname = dirname(fileURLToPath(import.meta.url));

export const RESOURCES = [
  {
    uri: "openweb://docs/automation-guide",
    name: "OpenWeb Automation Guide & Cheat Sheet",
    mimeType: "text/markdown",
    description: "A comprehensive, AI-native guide detailing browser automation decision-making, visual priorities, and coordinate self-healing recovery strategies."
  },
  {
    uri: "openweb://status",
    name: "Current Daemon Status",
    mimeType: "application/json",
    description: "Live connection status, metrics, and error log from the daemon."
  },
  {
    uri: "openweb://tools/list",
    name: "All Available Tools",
    mimeType: "text/markdown",
    description: "Full list of every tool with description and input schema."
  },
];

export const RESOURCE_TEMPLATES = [
  {
    uriTemplate: "openweb://session/{sessionId}",
    name: "Session Data",
    description: "Serialized browser session data (cookies, localStorage) saved via session_manager",
    mimeType: "application/json",
  },
  {
    uriTemplate: "openweb://logs/{toolName}/{timestamp}",
    name: "Tool Call Log",
    description: "Detailed log of a specific tool call including request/response",
    mimeType: "text/plain",
  },
];

export function readAutomationGuide() {
  try {
    return readFileSync(join(__dirname, ".cursorrules"), "utf-8");
  } catch {
    return `# OpenWeb Automation Guide\n\nRun 'snapshot' first to get element refs (@e1, @e2). Then call click/fill on those refs!`;
  }
}

export function readResource(uri, { ws, pendingCalls, TOOLS, DAEMON_URL }) {
  if (uri === "openweb://docs/automation-guide") {
    return {
      contents: [{
        uri: "openweb://docs/automation-guide",
        mimeType: "text/markdown",
        text: readAutomationGuide(),
      }]
    };
  }

  if (uri === "openweb://status") {
    const status = ws?.readyState === 1 ? "connected" : "disconnected";
    return {
      contents: [{
        uri: "openweb://status",
        mimeType: "application/json",
        text: JSON.stringify({
          status,
          daemonUrl: DAEMON_URL,
          pendingCalls: pendingCalls.size,
          toolCount: TOOLS.length,
        }, null, 2),
      }]
    };
  }

  if (uri === "openweb://tools/list") {
    const toolList = TOOLS.map(t => `- **${t.name}**: ${t.description.split('\n')[0]}`).join('\n');
    return {
      contents: [{
        uri: "openweb://tools/list",
        mimeType: "text/markdown",
        text: `# All OpenWeb Tools (${TOOLS.length})\n\n${toolList}`,
      }]
    };
  }

  throw new Error(`Resource not found: ${uri}`);
}
