import { readFileSync, writeFileSync, realpathSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import semver from "semver";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (root, path) => JSON.parse(readFileSync(join(root, path), "utf8"));

// Chrome requires four integers at most. Reserve the last component for the
// release stage so a store can upgrade beta -> rc -> stable without a downgrade.
export function extensionVersion(version) {
  const parsed = semver.parse(version);
  if (!parsed || [parsed.major, parsed.minor, parsed.patch].some((n) => n > 65535)) {
    throw new Error(`Unsupported extension version: ${version}`);
  }
  let build = 65535;
  if (parsed.prerelease.length) {
    const [stage, sequence] = parsed.prerelease;
    const offsets = { alpha: 0, beta: 10000, rc: 20000 };
    if (parsed.prerelease.length !== 2 || !Object.hasOwn(offsets, stage) || !Number.isInteger(sequence) || sequence < 0 || sequence > 9999) {
      throw new Error(`Use alpha.N, beta.N or rc.N (N=0..9999): ${version}`);
    }
    build = offsets[stage] + sequence;
  }
  if (parsed.major === 0 && parsed.minor === 0 && parsed.patch === 0 && build === 0) throw new Error("Chrome does not allow an all-zero version");
  return `${parsed.major}.${parsed.minor}.${parsed.patch}.${build}`;
}

export function releaseInfo(version, tag = `v${version}`) {
  extensionVersion(version);
  if (tag !== `v${version}`) throw new Error(`Release tag ${tag} does not match package version ${version}`);
  const prerelease = Boolean(semver.prerelease(version));
  return { version, tag, channel: prerelease ? "preview" : "stable", distTag: prerelease ? "next" : "latest", prerelease };
}

export function syncVersions(root = ROOT, { write = false, tag } = {}) {
  const pkg = read(root, "package.json");
  const info = releaseInfo(pkg.version, tag);
  const numeric = extensionVersion(pkg.version);
  const updates = [];
  for (const file of ["manifest.json", "config/manifest.chrome.json", "config/manifest.firefox.json"]) {
    const manifest = read(root, file);
    if (manifest.version !== numeric || manifest.version_name !== pkg.version) {
      updates.push([file, { ...manifest, version: numeric, version_name: pkg.version }]);
    }
  }
  const mcp = read(root, "mcp/package.json");
  if (mcp.version !== pkg.version || mcp.name !== pkg.name) updates.push(["mcp/package.json", { ...mcp, name: pkg.name, version: pkg.version }]);
  const registry = read(root, "server.json");
  const packages = [{ registryType: "npm", identifier: pkg.name, version: pkg.version, transport: { type: "stdio" }, packageArguments: [{ type: "positional", value: "mcp" }] }];
  if (registry.version !== pkg.version || JSON.stringify(registry.packages) !== JSON.stringify(packages)) updates.push(["server.json", { ...registry, version: pkg.version, packages }]);
  const bundle = read(root, "config/mcpb.json");
  if (bundle.version !== pkg.version) updates.push(["config/mcpb.json", { ...bundle, version: pkg.version }]);
  if (!write && updates.length) throw new Error(`Version metadata is out of sync: ${updates.map(([file]) => file).join(", ")}. Run npm run version:sync.`);
  for (const [file, value] of updates) writeFileSync(join(root, file), `${JSON.stringify(value, null, 2)}\n`);
  return info;
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(resolve(process.argv[1]))).href) {
  try {
    const argv = process.argv.slice(2);
    const tagIndex = argv.indexOf("--tag");
    const info = syncVersions(ROOT, { write: argv.includes("--write"), tag: tagIndex < 0 ? undefined : argv[tagIndex + 1] });
    if (argv.includes("--json")) console.log(JSON.stringify(info));
    else console.log(`Versions synchronized: ${info.version} (${info.channel}, npm ${info.distTag})`);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
