#!/usr/bin/env node
// Compatibility entry point for a source checkout after npm ci.
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const cli = fileURLToPath(new URL("../cli.js", import.meta.url));
const child = spawn(process.execPath, [cli, "setup", ...process.argv.slice(2)], { stdio: "inherit", windowsHide: true });
child.on("error", (error) => { console.error(`OpenWeb installer: ${error.message}`); process.exitCode = 1; });
child.on("close", (code, signal) => { process.exitCode = code ?? (signal === "SIGINT" ? 130 : 1); });
