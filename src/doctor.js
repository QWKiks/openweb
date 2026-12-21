import { VERSION } from "./metadata.js";
import { connectController } from "./controller-client.js";
import { daemonURL } from "./paths.js";
import { getUpdate, updateChannel } from "./updates.js";
import { checkTargets } from "../scripts/setup-mcp.js";
import semver from "semver";

export async function diagnose({ smoke = true, updates = false } = {}) {
  const checks = [];
  const add = (name, ok, detail, fix) => checks.push({ name, ok, detail, ...(fix ? { fix } : {}) });
  add("Node.js", semver.gte(process.versions.node, "22.13.0"), process.versions.node, "Install Node.js LTS >=22.13");
  const configs = checkTargets();
  const registered = configs.filter((target) => target.files.some((file) => file.state === "ok"));
  add("MCP config", registered.length > 0, registered.map((target) => target.name).join(", ") || "No valid registration found", "openweb setup --agents <client>");
  let client;
  try {
    client = await connectController();
    add("Daemon", true, `Authenticated at ${new URL(daemonURL()).origin}; version ${client.status.version || "legacy"}, protocol ${client.status.protocolVersion ?? 1}`);
    const browsers = client.status.browsers;
    // Old daemons have no browser metadata; the tool roundtrip still proves readiness.
    if (browsers) add("Extension", browsers.length > 0, browsers.length ? browsers.map((browser) => typeof browser === "string" ? browser : `${browser.browserId} (${browser.version})`).join(", ") : "No browser connected", "Load the OpenWeb extension and keep the browser open; it connects automatically");
    if (smoke) {
      try {
        const result = await client.call("list_tabs", process.env.OPENWEB_BROWSER ? { _browserId: process.env.OPENWEB_BROWSER.toLowerCase() } : {});
        if (!result || !Array.isArray(result.tabs) || result.success === false) throw new Error("Browser returned an invalid list_tabs response");
        add("Browser request", true, `list_tabs completed (${result.tabs.length} tabs)`);
      } catch (error) { add("Browser request", false, error.message, "Connect the extension in the selected browser and rerun doctor"); }
    }
  } catch (error) {
    add("Daemon", false, error.message, error.code === "ECONNREFUSED" ? "openweb daemon start" : "Check OPENWEB_HOME/OPENWEB_TOKEN and update incompatible OpenWeb components");
  } finally { client?.close(); }
  if (updates) {
    const update = await getUpdate({ channel: updateChannel(), force: true });
    add("Updates", !update.error, update.error || (update.available ? `v${update.latest} available` : `v${VERSION}; latest ${update.latest}`), update.available ? "openweb update" : undefined);
  }
  return { ok: checks.every((check) => check.ok), version: VERSION, checks };
}
