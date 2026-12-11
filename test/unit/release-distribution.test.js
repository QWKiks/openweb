import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { unzipSync } from "fflate";
import { extensionVersion, releaseInfo } from "../../scripts/version.js";
import { assertPackageFiles, getReleaseArtifact } from "../../scripts/smoke-package.js";
import { archiveDirectory } from "../../scripts/archive.js";

describe("release versions", () => {
  it("orders preview builds before stable browser extensions", () => {
    assert.equal(extensionVersion("1.8.0-alpha.1"), "1.8.0.1");
    assert.equal(extensionVersion("1.8.0-beta.10"), "1.8.0.10010");
    assert.equal(extensionVersion("1.8.0-rc.2"), "1.8.0.20002");
    assert.equal(extensionVersion("1.8.0"), "1.8.0.65535");
  });
  it("rejects versions Chrome cannot represent", () => {
    for (const version of ["bad", "1.2.65536", "1.2.3-beta", "1.2.3-beta.10000", "1.2.3-dev.1", "0.0.0-alpha.0"]) {
      assert.throws(() => extensionVersion(version));
    }
  });
  it("validates release tags and isolates npm channels", () => {
    assert.deepEqual(releaseInfo("1.8.0", "v1.8.0"), { version: "1.8.0", tag: "v1.8.0", channel: "stable", distTag: "latest", prerelease: false });
    assert.equal(releaseInfo("1.8.0-beta.1").distTag, "next");
    assert.throws(() => releaseInfo("1.8.0", "v1.8.1"), /does not match/);
  });
  it("rejects private and development package files without rejecting dependency builds", () => {
    for (const path of [".env", ".env.local", ".codex/config.json", "test/unit/test.js", "dist/report.json", "node_modules/.package-lock.json"]) {
      assert.throws(() => assertPackageFiles([{ path }]), /Private or development file/);
    }
    assert.doesNotThrow(() => assertPackageFiles([{ path: "mcp/server.js" }, { path: "node_modules/@modelcontextprotocol/sdk/dist/esm/server.js" }]));
  });
});

describe("release archive metadata", () => {
  it("selects the exact shared tarball and rejects corrupt bytes or unsafe metadata", () => {
    const root = mkdtempSync(join(tmpdir(), "openweb-release-artifact-"));
    try {
      const pkg = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8"));
      const filename = `${pkg.name.replace(/^@/, "").replaceAll("/", "-")}-${pkg.version}.tgz`;
      const artifact = join(root, filename);
      const bytes = Buffer.from("verified release tarball fixture");
      const info = { ...releaseInfo(pkg.version), npmArtifact: filename };
      writeFileSync(artifact, bytes);
      writeFileSync(join(root, "SHA256SUMS"), `${createHash("sha256").update(bytes).digest("hex")}  ${filename}\n`);
      writeFileSync(join(root, "release.json"), JSON.stringify(info));
      assert.equal(getReleaseArtifact(root), artifact);
      writeFileSync(artifact, "corrupted bytes");
      assert.throws(() => getReleaseArtifact(root), /checksum/);
      writeFileSync(artifact, bytes);
      writeFileSync(join(root, "release.json"), JSON.stringify({ ...info, npmArtifact: `../${filename}` }));
      assert.throws(() => getReleaseArtifact(root), /metadata/);
      writeFileSync(join(root, "release.json"), JSON.stringify({ ...info, distTag: "wrong-channel" }));
      assert.throws(() => getReleaseArtifact(root), /metadata/);
    } finally { rmSync(root, { recursive: true, force: true }); }
  });
  it("excludes installation lockfiles recursively and is identical across time zones", () => {
    const root = mkdtempSync(join(tmpdir(), "openweb-archive-"));
    try {
      mkdirSync(join(root, "node_modules", "nested"), { recursive: true });
      writeFileSync(join(root, "node_modules", ".package-lock.json"), JSON.stringify({ resolved: root }));
      writeFileSync(join(root, "node_modules", "nested", ".package-lock.json"), JSON.stringify({ resolved: root }));
      writeFileSync(join(root, "node_modules", "nested", "index.js"), "export const value = 1;\n");
      const local = Buffer.from(archiveDirectory(root));
      assert.deepEqual(Object.keys(unzipSync(local)), ["node_modules/nested/index.js"]);
      const run = (TZ) => execFileSync(process.execPath, ["--input-type=module", "-e", `import { archiveDirectory } from ${JSON.stringify(new URL("../../scripts/archive.js", import.meta.url).href)}; process.stdout.write(Buffer.from(archiveDirectory(process.argv[1])));`, root], { env: { ...process.env, TZ } });
      assert.deepEqual(run("Pacific/Honolulu"), run("Europe/Moscow"));
    } finally { rmSync(root, { recursive: true, force: true }); }
  });
});
