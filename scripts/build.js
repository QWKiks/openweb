import { existsSync, mkdirSync, cpSync, rmSync, readFileSync, writeFileSync } from "fs";
import { join, dirname, basename } from "path";
import { fileURLToPath } from "url";
import { extensionVersion } from "./version.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

const TARGET = process.argv[2] || "chrome";
if (!["chrome", "edge", "firefox"].includes(TARGET)) {
  console.error(`Unknown target: ${TARGET}. Use: chrome | edge | firefox`);
  process.exit(1);
}

const FILES = [
  "background.js", ...(TARGET === "firefox" ? ["background.html"] : ["offscreen.html", "offscreen.js"]),
  "lib", "tools", "popup", "devtools", "icon", "_locales", "LICENSE",
];

// Server modules and the unused compatibility bundle are not extension code.
const EXCLUDE = new Set([".DS_Store", "browser-polyfill.min.js", "recorder.js", "logger.js", "origin.js", "match-pattern.js"]);
const OUT = join(ROOT, "dist", TARGET);
rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });

for (const file of FILES) {
  const source = join(ROOT, file);
  if (!existsSync(source)) throw new Error(`build: ${file} is missing`);
  cpSync(source, join(OUT, file), { recursive: true, filter: (src) => !EXCLUDE.has(basename(src)) });
}

const manifest = join(ROOT, "config", TARGET === "firefox" ? "manifest.firefox.json" : "manifest.chrome.json");
const { version } = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));
const builtManifest = { ...JSON.parse(readFileSync(manifest, "utf8")), version: extensionVersion(version), version_name: version };
writeFileSync(join(OUT, "manifest.json"), `${JSON.stringify(builtManifest, null, 2)}\n`);

console.log(`  ✓ Built ${TARGET}: ${OUT}`);
console.log(`  Load it: ${TARGET === "firefox"
  ? "about:debugging → This Firefox → Load Temporary Add-on → manifest.json"
  : `${TARGET}://extensions → Developer mode → Load unpacked`}`);
