# Publishing OpenWeb

This repository prepares release files and publishing workflows. It does not establish that the package name is owned, npm trusted publishing is configured, the CI matrix has run, or browser-store listings exist. Keep those claims separate from local build results.

## First-publication setup

1. Confirm ownership of the npm package name in `package.json`. The current name is `openweb`; do not publish under an unrelated account or direct users to a same-named package without verifying its identity. If a scope is chosen instead, update `package.json`, the lockfile, installer examples and all README commands. Run `npm run version:sync` to update package names in release metadata.
2. The package must exist before its npm settings can be configured for trusted publishing. If it does not exist, perform the first publication from a reviewed, tested tarball using an authorized npm account, with the appropriate `latest` or `next` tag. Do not overwrite or reuse an already-published version.
3. Configure an npm trusted publisher for GitHub Actions: repository owner `QWKiks`, repository `openweb`, workflow `release.yml`, environment `npm`. The values must match the actual repository and `.github/workflows/release.yml`. Create the GitHub environment `npm` and set any required environment protection rules. The workflow requests `id-token: write` and uses npm 11 for OIDC; no long-lived npm token is stored in this repository.
4. Ensure GitHub Actions is allowed to create releases with its repository token. Store publishing accounts, signing credentials and MCP Registry ownership verification are separate from npm OIDC.

First npm publication, only after the remaining checks below have passed and ownership has been verified:

```bash
npm publish ./dist/release/<npm-artifact>.tgz --ignore-scripts --access public --tag latest
```

Use `--tag next` for a prerelease. This command is an account operation; it is not part of local verification.

## Prepare a version

Use a new semantic version. Preview versions use `alpha.N`, `beta.N` or `rc.N`, with `N` between 0 and 9999. Other prerelease shapes are rejected by the browser-version generator. Components must fit Chrome's integer limit of 65535; an all-zero browser version is invalid.

```bash
npm ci --ignore-scripts
npm version 1.8.0-beta.3 --no-git-tag-version
npm run version:sync
npm run version:check
npm test
npm run test:package
npm run release:artifacts -- --write-formula
node scripts/publish-release.js --verify-only
```

`version:sync` updates the root Chrome manifest, Chrome/Firefox templates, MCP metadata, `server.json` and the MCPB manifest. It keeps application semver separate from the numeric browser version:

| Application | Browser `version` | Display `version_name` |
|---|---|---|
| `1.8.0-alpha.1` | `1.8.0.1` | `1.8.0-alpha.1` |
| `1.8.0-beta.1` | `1.8.0.10001` | `1.8.0-beta.1` |
| `1.8.0-rc.1` | `1.8.0.20001` | `1.8.0-rc.1` |
| `1.8.0` | `1.8.0.65535` | `1.8.0` |

This ordering permits preview-to-stable extension upgrades. A GitHub release tag must exactly match `v` plus the package version. Stable releases publish to npm `latest`. Prerelease tags create GitHub prereleases and upload their artifacts without publishing to npm by default. After verifying npm package ownership and trusted publishing, set the repository Actions variable `NPM_PUBLISH_PRERELEASE=true` to also publish prereleases to npm `next`.

## Setup and installation state

An ordinary repeated setup reconfigures clients using the active managed runtime and preserves an exact-version pin. To install a changed source checkout, run `npm ci` followed by `node cli.js setup --reinstall`; this explicitly repacks the invoked code. An explicit `setup --channel stable|preview` also uses the invoked package, so preview setup should be invoked from `npx -y openweb@next setup --channel preview` after that package is published. Setup reuses a healthy compatible existing daemon, including a supported legacy or remote daemon. Updates and rollback preserve whether the daemon was running.

Installation operations use an exclusive lock. If an installer crashes and leaves an abandoned or incomplete lock, subsequent operations stop with recovery guidance instead of deleting it automatically. Confirm that no installer is still running, then remove the `install.lock` directory identified by the error and retry.

## Validate and inspect artifacts

`npm run test:package` packs the explicit npm file list with production dependencies bundled, installs the tarball offline into a temporary directory, and exercises the installed CLI and MCP handshake. Its home, configuration and runtime directories are isolated from the real user's settings. A package smoke test is separate from testing a real browser extension.

`npm run release:artifacts` writes these files into `dist/release`:

- Chrome, Edge and Firefox ZIPs for unpacked/temporary loading or publisher upload preparation.
- The npm `.tgz`, with production dependencies included.
- An MCPB archive with runtime dependencies, for compatible desktop hosts.
- `server.json` for MCP Registry submission.
- `openweb.rb`, with the exact npm tarball's SHA-256 and its future GitHub release-asset URL.
- `release.json` and `SHA256SUMS`.

`--write-formula` also updates `Formula/openweb.rb`. Rebuild it after the last change to any packaged file. The formula installs the bundled runtime directly; it does not run npm dependency-install scripts. The URL becomes usable only after the matching release asset is published. Commit the generated formula with the version change; the release workflow uploads a generated formula as an asset but does not commit back to the repository.

Review the changed metadata and checksums, and update the changelog. Do not infer publication or store approval from archive creation. The MCPB archive is not tested by a successful Node handshake alone: install it in the target desktop host and verify that the host's bundled Node runtime meets the required version, then connect a browser extension and run a browser request.

## Fresh-profile Chrome check

Install Chrome for Testing for the development-only Puppeteer dependency, then run the test against `dist/release`:

```bash
npx --no-install puppeteer browsers install chrome
npm run test:chrome
```

`smoke-chrome.js` verifies the shared tarball's checksum, installs it offline and runs setup in temporary home/state directories. It refuses to run if local ports 10086 or 10087 are already occupied. It starts only its own daemon and Chrome for Testing with a fresh temporary profile, loads the real unpacked extension, and waits for automatic connection to `ws://127.0.0.1:10086/ws`. It checks authenticated `list_tabs`, navigates to a local fixture and reads its text through MCP, then requires `doctor --json` to report readiness. All browser/profile/daemon resources belong to the test and are cleaned up afterward.

This exercises the actual extension and npm installation on the runner. It does not click Chrome's manual “Load unpacked” interface, establish browser-store availability, or verify a user's existing browser profile. A successful CI run is evidence for its listed runner OS and Chrome for Testing version; report the actual job results separately from manual installation checks.

## Tag-driven publication

After the reviewed version and formula are committed, create and push its matching tag, for example `v1.8.0-beta.3`. `.github/workflows/release.yml` first calls the full CI workflow. Its Node 24 build job creates and uploads one `release-artifacts` artifact containing all release files. Every Node 22/24 job on Ubuntu/macOS/Windows downloads that same artifact and runs `node scripts/smoke-package.js --release` against its npm tarball. Bootstrap checks on all three operating systems install the latest public GitHub prerelease through the new scripts with no system Node and with outdated Node 20; Node 24 matrix jobs also check reuse of a compatible system runtime. During a new release run these bootstrap checks exercise the previous published prerelease. The smoke command validates the package/version metadata and SHA-256 before installation. Source unit tests, extension builds and a production-dependency audit also run; publication waits for all jobs.

The publishing job downloads the verified `release-artifacts` artifact without rebuilding or repacking it. It verifies the same tarball again, creates a draft GitHub release and uploads the downloaded assets. Stable tags publish the exact tarball bytes to npm through OIDC using the computed `latest` tag, then make the GitHub release public. Prerelease tags skip npm and publish only the GitHub prerelease and its assets by default. Set the repository Actions variable `NPM_PUBLISH_PRERELEASE=true` only after confirming package ownership and npm trusted publishing to also publish prereleases to npm with the `next` tag. Preview releases do not become GitHub's latest stable release. The generated Homebrew formula remains bound to that tarball's hash.

If publication stops partway through, inspect both npm and the GitHub draft before retrying. An already-published npm version cannot be republished. If npm succeeded and only finalizing the GitHub release failed, finalize the existing draft instead of publishing the same package again. If npm never published, resolve the account/configuration error and remove or reuse the draft through an authorized maintainer action before rerunning; the workflow deliberately does not overwrite existing releases.

## Publish directory metadata and browser extensions

MCP Registry hosts metadata, not the npm artifact. Publish the npm package first, then use the official `mcp-publisher` tool from the repository root:

```bash
mcp-publisher login github
mcp-publisher publish
```

Verify ownership of the `io.github.QWKiks/openweb` namespace and keep `mcpName` in `package.json` consistent with `server.json`. Registry publication is not performed automatically by the release workflow.

For Chrome Web Store and Microsoft Edge Add-ons, upload the corresponding browser ZIP using the publisher account, complete the listing/privacy information and permission explanations, and submit for review. Record the approved listing URL and extension ID before adding installation buttons to the READMEs. Stable and preview listings, if maintained separately, have different IDs and must be trusted appropriately by the daemon.

For Firefox, the unsigned ZIP stays in the CI artifact for temporary loading through `about:debugging` and submission to Mozilla. The GitHub publisher excludes this ZIP from public assets and checksums. Attach the signed Firefox XPI after verifying its contents and installation, then refresh SHA256SUMS from the published assets. Obtain Mozilla signing for permanent distribution, either through AMO or the supported unlisted signing process, then distribute the resulting signed XPI. A ZIP built here is not a signed XPI.

Browser-store publication and rollout are independent of npm publication. Verify extension/daemon/MCP protocol compatibility while a store update is pending, and test the selected browser on each supported OS. Safari needs a separate implementation and is not included in this release flow.
