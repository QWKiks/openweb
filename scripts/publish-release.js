import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { runNpm } from "../src/npm.js";
import { getReleaseArtifact, smokePackage } from "./smoke-package.js";
import { releaseInfo } from "./version.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "dist", "release");
const info = JSON.parse(readFileSync(join(OUT, "release.json"), "utf8"));
const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));
const args = process.argv.slice(2);
const verifyOnly = args.includes("--verify-only");
const githubOnly = args.includes("--github-only");
if (args.some((arg) => !["--verify-only", "--github-only"].includes(arg)) || (verifyOnly && githubOnly)) {
  throw new Error("Use publish-release.js [--verify-only|--github-only]");
}
const expected = releaseInfo(pkg.version, info.tag);
if (Object.entries(expected).some(([key, value]) => info[key] !== value)) throw new Error("Release metadata does not match package version");
if (info.npmArtifact !== `${pkg.name.replace(/^@/, "").replaceAll("/", "-")}-${pkg.version}.tgz`) throw new Error("Unexpected npm artifact name");
if (githubOnly && !info.prerelease) throw new Error("--github-only is allowed only for a prerelease");
const artifact = getReleaseArtifact(OUT);
await smokePackage(artifact);
if (verifyOnly) process.exit(0);
if (process.env.GITHUB_ACTIONS !== "true" || process.env.GITHUB_REF !== `refs/tags/${info.tag}`) throw new Error("Publication requires the matching GitHub tag workflow");

const gh = (args) => execFileSync("gh", args, { cwd: ROOT, env: process.env, stdio: "inherit" });
gh(["release", "create", info.tag, "--verify-tag", "--draft", "--title", info.tag, "--generate-notes", ...(info.prerelease ? ["--prerelease"] : [])]);
// Keep the unsigned Firefox input in the CI artifact for Mozilla review.
// Only the signed XPI should be attached to a public release.
const unsignedFirefox = `openweb-${info.version}-firefox.zip`;
const assets = readdirSync(OUT).filter(name => name !== unsignedFirefox).sort();
const checksumPath = join(OUT, "SHA256SUMS");
const sums = readFileSync(checksumPath, "utf8").split("\n").filter(line => !line.endsWith(`  ${unsignedFirefox}`));
writeFileSync(checksumPath, sums.join("\n"));
gh(["release", "upload", info.tag, ...assets.map((name) => join(OUT, name))]);
if (!githubOnly) {
  await runNpm(["publish", artifact, "--ignore-scripts", "--access", "public", "--provenance", "--tag", info.distTag], { cwd: ROOT, inherit: true });
} else {
  console.log("GitHub prerelease only; npm was not published");
}
gh(["release", "edit", info.tag, "--draft=false", `--latest=${!info.prerelease}`]);
