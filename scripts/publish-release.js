import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { runNpm } from "../src/npm.js";
import { getReleaseArtifact, smokePackage } from "./smoke-package.js";
import { releaseInfo } from "./version.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "dist", "release");
const info = JSON.parse(readFileSync(join(OUT, "release.json"), "utf8"));
const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));
const expected = releaseInfo(pkg.version, info.tag);
if (Object.entries(expected).some(([key, value]) => info[key] !== value)) throw new Error("Release metadata does not match package version");
if (info.npmArtifact !== `${pkg.name.replace(/^@/, "").replaceAll("/", "-")}-${pkg.version}.tgz`) throw new Error("Unexpected npm artifact name");
const artifact = getReleaseArtifact(OUT);
await smokePackage(artifact);
if (process.argv.includes("--verify-only")) process.exit(0);
if (process.env.GITHUB_ACTIONS !== "true" || process.env.GITHUB_REF !== `refs/tags/${info.tag}`) throw new Error("Publication requires the matching GitHub tag workflow");

const gh = (args) => execFileSync("gh", args, { cwd: ROOT, env: process.env, stdio: "inherit" });
gh(["release", "create", info.tag, "--verify-tag", "--draft", "--title", info.tag, "--generate-notes", ...(info.prerelease ? ["--prerelease"] : [])]);
gh(["release", "upload", info.tag, ...readdirSync(OUT).sort().map((name) => join(OUT, name))]);
await runNpm(["publish", artifact, "--ignore-scripts", "--access", "public", "--provenance", "--tag", info.distTag], { cwd: ROOT, inherit: true });
gh(["release", "edit", info.tag, "--draft=false", `--latest=${!info.prerelease}`]);
