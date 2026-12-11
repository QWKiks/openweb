import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { archiveDirectory, includeArchivePath } from "./archive.js";
import { runNpm } from "../src/npm.js";
import { packPackage } from "./smoke-package.js";
import { syncVersions } from "./version.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "dist", "release");
const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));
const info = syncVersions(ROOT, { tag: process.env.RELEASE_TAG || undefined });
rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });

function archive(root, filename) {
  writeFileSync(join(OUT, filename), archiveDirectory(root));
}

for (const browser of ["chrome", "edge", "firefox"]) {
  execFileSync(process.execPath, [join(ROOT, "scripts", "build.js"), browser], { cwd: ROOT, stdio: "inherit" });
  archive(join(ROOT, "dist", browser), `openweb-${info.version}-${browser}.zip`);
}

const packed = await packPackage(OUT);
const hash = createHash("sha256").update(readFileSync(packed.path)).digest("hex");
const formula = `class Openweb < Formula
  desc "Local browser automation daemon and MCP server for AI agents"
  homepage "https://github.com/QWKiks/openweb"
  url "https://github.com/QWKiks/openweb/releases/download/${info.tag}/${packed.filename}"
  sha256 "${hash}"
  version "${info.version}"
  license "GPL-3.0-or-later"

  depends_on "node@22"

  def install
    libexec.install Dir["*"]
    (bin/"openweb").write <<~EOS
      #!/bin/bash
      exec "#{Formula["node@22"].opt_bin}/node" "#{libexec}/cli.js" "$@"
    EOS
  end

  service do
    run ["#{Formula["node@22"].opt_bin}/node", "#{opt_libexec}/src/daemon.js"]
    keep_alive true
    log_path var/"log/openweb.log"
    error_log_path var/"log/openweb.log"
  end

  def caveats
    <<~EOS
      Configure your AI clients and browser extension:
        openweb setup
      Check the authenticated browser connection:
        openweb doctor
      MCP starts the daemon automatically. For a login service:
        brew services start openweb
    EOS
  end

  test do
    assert_match "${info.version}", shell_output("#{bin}/openweb --version")
  end
end
`;
writeFileSync(join(OUT, "openweb.rb"), formula);
if (process.argv.includes("--write-formula")) writeFileSync(join(ROOT, "Formula", "openweb.rb"), formula);

const scratch = mkdtempSync(join(tmpdir(), "openweb-bundle-"));
try {
  await runNpm(["install", "--prefix", scratch, "--offline", "--ignore-scripts", "--omit=dev", "--no-audit", "--no-fund", packed.path], { cwd: ROOT, env: { ...process.env, npm_config_cache: join(scratch, "cache") } });
  const installed = join(scratch, "node_modules", ...pkg.name.split("/"));
  const bundle = join(scratch, "bundle");
  cpSync(installed, bundle, { recursive: true, filter: includeArchivePath });
  // npm may hoist dependencies even when the source tarball bundled them.
  const deps = join(scratch, "node_modules");
  cpSync(deps, join(bundle, "node_modules"), { recursive: true, filter: (path) => path !== installed && includeArchivePath(path) });
  cpSync(join(ROOT, "config", "mcpb.json"), join(bundle, "manifest.json"));
  archive(bundle, `openweb-${info.version}.mcpb`);
} finally {
  rmSync(scratch, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}

cpSync(join(ROOT, "server.json"), join(OUT, "server.json"));
writeFileSync(join(OUT, "release.json"), `${JSON.stringify({ ...info, npmArtifact: packed.filename }, null, 2)}\n`);
const sums = readdirSync(OUT).sort().map((name) => `${createHash("sha256").update(readFileSync(join(OUT, name))).digest("hex")}  ${name}`);
writeFileSync(join(OUT, "SHA256SUMS"), `${sums.join("\n")}\n`);
console.log(`Release artifacts ready: ${OUT}`);
