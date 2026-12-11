import { spawn } from "node:child_process";
import { existsSync, realpathSync } from "node:fs";
import { delimiter, dirname, join, basename } from "node:path";

export function npmCLI() {
  const candidates = [
    process.env.npm_execpath,
    join(dirname(process.execPath), "node_modules", "npm", "bin", "npm-cli.js"),
    join(dirname(process.execPath), "..", "lib", "node_modules", "npm", "bin", "npm-cli.js"),
  ];
  for (const dir of (process.env.PATH || "").split(delimiter)) {
    const executable = join(dir, process.platform === "win32" ? "npm.cmd" : "npm");
    if (!existsSync(executable)) continue;
    const resolved = realpathSync(executable);
    candidates.push(resolved, join(dirname(resolved), "node_modules", "npm", "bin", "npm-cli.js"));
  }
  const path = candidates.find((candidate) => candidate && basename(candidate) === "npm-cli.js" && existsSync(candidate));
  if (!path) throw new Error("npm was not found. Install Node.js LTS with npm, then run setup again.");
  return path;
}

export function runNpm(args, { cwd, env = process.env, inherit = false } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [npmCLI(), ...args], { cwd, env, windowsHide: true, stdio: inherit ? "inherit" : ["ignore", "pipe", "pipe"] });
    let stdout = "", stderr = "";
    child.stdout?.on("data", (data) => { stdout += data; });
    child.stderr?.on("data", (data) => { stderr = (stderr + data).slice(-16000); });
    child.on("error", reject);
    child.on("close", (code, signal) => code === 0 ? resolve(stdout) : reject(new Error(`npm ${args[0]} failed (${signal || code})${stderr ? `: ${stderr.trim()}` : ""}`)));
  });
}
