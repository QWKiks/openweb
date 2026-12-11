import semver from "semver";
import { PACKAGE, VERSION } from "./metadata.js";
import { readState, writeState } from "./paths.js";

export const compareVersions = (a, b) => semver.compare(a.replace(/^v/, ""), b.replace(/^v/, ""));
export const validateVersion = (version) => typeof version === "string" && semver.valid(version) === version;
const DAY = 24 * 60 * 60 * 1000;

export async function getUpdate({ current = VERSION, channel = "stable", version, force = false, cache = true, fetchImpl = fetch } = {}) {
  if (!["stable", "preview"].includes(channel)) throw new Error(`Unknown channel: ${channel}. Use stable or preview.`);
  if (version !== undefined && !validateVersion(version)) throw new Error("Invalid version: use an exact semantic version.");
  const result = { current, channel, latest: null, available: null };
  const key = `${PACKAGE.name}:${version || channel}`;
  let saved;
  try { saved = cache && readState("update-cache.json"); } catch {}
  if (!force && saved?.key === key && Date.now() - saved.checkedAt >= 0 && Date.now() - saved.checkedAt < DAY && validateVersion(saved.latest)) {
    return { ...result, latest: saved.latest, available: semver.gt(saved.latest, current), cached: true };
  }
  try {
    const response = await fetchImpl(`https://registry.npmjs.org/${encodeURIComponent(PACKAGE.name)}${version ? `/${encodeURIComponent(version)}` : ""}`, {
      signal: AbortSignal.timeout(3000), headers: { Accept: "application/json", "User-Agent": `openweb/${VERSION}` },
    });
    if (!response.ok) throw new Error(`npm registry returned HTTP ${response.status}`);
    const body = await response.json();
    const latest = version ? body.version : body["dist-tags"]?.[channel === "preview" ? "next" : "latest"];
    if (!validateVersion(latest)) throw new Error(`No valid ${version || channel} version published for ${PACKAGE.name}`);
    if (version && latest !== version) throw new Error("npm registry returned a different version");
    if (!version && channel === "stable" && semver.prerelease(latest)) throw new Error("The stable tag points to a prerelease; refusing it");
    if (cache) { try { writeState("update-cache.json", { key, latest, checkedAt: Date.now() }); } catch {} }
    return { ...result, latest, available: semver.gt(latest, current), cached: false };
  } catch (error) {
    return { ...result, error: `Could not check updates: ${error.message}` };
  }
}

export function updateChannel() {
  return readState("install.json")?.channel || (semver.prerelease(VERSION) ? "preview" : "stable");
}

export function notifyUpdate() {
  if (process.env.OPENWEB_NO_UPDATE_CHECK === "1") return;
  getUpdate({ channel: updateChannel() }).then((result) => {
    if (result.available) console.error(`[openweb] v${result.latest} available (${result.channel}). Run openweb update.`);
  }).catch(() => {});
}
