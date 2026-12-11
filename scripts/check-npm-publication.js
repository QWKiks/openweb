// Validate the exact tarball used by every CI platform without uploading it.
import { getReleaseArtifact } from "./smoke-package.js";
import { runNpm } from "../src/npm.js";
import { PACKAGE, ROOT } from "../src/metadata.js";
import { releaseInfo } from "./version.js";

const artifact = getReleaseArtifact();
const { distTag } = releaseInfo(PACKAGE.version);
const output = await runNpm(["publish", artifact, "--dry-run", "--ignore-scripts", "--access", "public", "--tag", distTag, "--json", "--offline"], { cwd: ROOT });
const result = JSON.parse(output);
const info = Array.isArray(result) ? result[0] : result[PACKAGE.name] || result;
if (info.name !== PACKAGE.name || info.version !== PACKAGE.version) throw new Error("npm publication metadata does not match the release artifact");
console.log(`npm publish --dry-run passed for ${info.name}@${info.version} on ${process.platform}/${process.arch}; nothing was published`);
