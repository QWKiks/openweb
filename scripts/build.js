#!/usr/bin/env node

import { existsSync, mkdirSync, cpSync, rmSync, readFileSync, writeFileSync } from "fs";
import { join, dirname } from "path";
import { fileURLToPath } from "url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "..");

const TARGET = process.argv[2] || "chrome";
const VALID_TARGETS = ["chrome", "edge", "firefox"];

if (!VALID_TARGETS.includes(TARGET)) {
  console.error(`Unknown target: ${TARGET}. Use: chrome | edge | firefox`);
  process.exit(1);
}

try {
  writeFileSync(join(ROOT, "manifest.json"), readFileSync(join(ROOT, "manifest.chrome.json"), "utf-8"));
  console.log("  ✓ Synchronized root manifest.json with manifest.chrome.json");
} catch (e) {
  console.warn(`  ⚠ Warning: failed to synchronize root manifest.json: ${e.message}`);
}

const SRC = ROOT;
const OUT = join(ROOT, "dist", TARGET);

console.log(`\n  Building OpenWeb for ${TARGET}...\n`);

if (existsSync(OUT)) rmSync(OUT, { recursive: true });
mkdirSync(OUT, { recursive: true });

cpSync(SRC, OUT, { recursive: true, filter: (src) => {
  const base = src.split("/").pop();
  if (base.startsWith("manifest.")) return false;
  if (base === "build.js") return false;
  if (base === "node_modules") return false;
  if (base === "dist") return false;
  if (base === ".git") return false;
  if (base === ".venv") return false;
  if (base === ".vscode") return false;
  if (base === ".windsurf") return false;
  if (base === ".env" || base.startsWith(".env.")) return false;
  if (base === ".DS_Store") return false;
  if (base === "scripts") return false;
  return true;
}});

const manifestSrc = TARGET === "firefox"
  ? join(ROOT, "config", "manifest.firefox.json")
  : join(ROOT, "config", "manifest.chrome.json");

const pkgVersion = JSON.parse(readFileSync(join(ROOT, 'package.json'))).version;
const manifestVersion = JSON.parse(readFileSync(manifestSrc)).version;
if (pkgVersion !== manifestVersion) {
  console.warn(`  ⚠ Warning: Version mismatch! package.json=${pkgVersion}, ${manifestSrc}=${manifestVersion}`);
}

const manifestOut = join(OUT, "manifest.json");
writeFileSync(manifestOut, readFileSync(manifestSrc, "utf-8"));

console.log(`  ✓ Output: ${OUT}/`);
console.log(`  ✓ Manifest: ${manifestSrc}`);
console.log(`\n  Load the extension:`);
console.log(`    ${TARGET === "firefox" ? "about:debugging -> This Firefox -> Load Temporary Add-on" : "chrome://extensions -> Developer mode -> Load unpacked"}`);
console.log(`    Select: ${OUT}/\n`);
