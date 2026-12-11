# OpenWeb Installation and Releases Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** Install OpenWeb without Git, configure agents through a stable launcher, diagnose the authenticated browser connection, and distribute stable/preview packages on macOS, Windows and Linux.

**Architecture:** Keep browser-safe protocol metadata separate from Node runtime code. A persistent per-user installation holds versioned npm packages and a stable launcher; setup and update activate a validated package, while MCP starts a missing local daemon on demand. npm tags select stable/preview versions, and GitHub Actions verifies the packed artifact before release.

**Tech Stack:** Node.js ES modules, npm, semver, existing MCP SDK and WebSocket transport, node:test, GitHub Actions.

**Spec:** The accepted proposal in this conversation: installation, setup, stable/preview, updates, release CI and compatible browser extensions. External store/npm publication requires the corresponding account configuration; prepare artifacts and exact instructions without claiming publication.

## Global Constraints

- Preserve pre-existing working changes, including version 1.7.2; do not commit or publish them implicitly.
- Support Node.js 22.13+ and test Node 22/24 on Windows/macOS/Linux.
- No shell interpolation of package names, paths, versions or user input.
- Stable maps to npm `latest`; preview maps to npm `next`; exact versions remain pinned.
- `--version` is offline; diagnostics have bounded timeouts and machine-readable JSON.
- Never write diagnostics or update messages to MCP stdout.
- Preserve existing authentication and extension pinning, and keep legacy state usable.

## Review Focus

- An npx cache directory disappears after setup: configured clients still start the persistent installation.
- Failed downloads, invalid packages and permission errors do not replace the active installation.
- A reachable but unauthenticated/incompatible daemon must fail diagnostics and must not be replaced automatically.
- Multiple MCP clients start together: one local daemon wins, with one shared token.
- Browser-store updates lag behind npm updates: compatibility follows protocol versions rather than exact application versions.

---

### Task 1: Version channels and runtime boundaries

**Files:** `src/metadata.js`, `src/updates.js`, `src/paths.js`, `src/auth.js`, `lib/protocol.js`, `test/unit/distribution.test.js`.

**Interfaces:** `getUpdate({channel, version, force, fetchImpl})`, `stateDir()`, `protocolError(peer)`; metadata exports `PACKAGE`, `ROOT`, `VERSION`.

- [x] Add failing tests for numeric prerelease ordering, invalid registry versions, stable/preview isolation, timeout/offline results and state path migration.
- [x] Implement validated semver resolution, cached registry checks and atomic private state writes.
- [x] Run targeted tests; validate that legacy auth tests still pass.

### Task 2: Persistent install, setup and update

**Files:** `cli.js`, `src/install.js`, `src/npm.js`, `scripts/setup-mcp.js`, `scripts/install.js`, `scripts/install.sh`, `scripts/install.ps1`.

**Interfaces:** `installPackage(source)`, `activateInstall(root, channel)`, `runNpm(args, options)`; a stable `launcher.mjs` reads the selected installation at every start.

- [x] Add tests for argument forwarding, stable launcher paths, failed activation, package identity and unknown CLI options.
- [x] Replace Git-cloning installers with one CLI setup, retain explicit client selection and persist custom runtime settings.
- [x] Implement update check, channel switching, exact-version installation, method-specific Homebrew/npm/source guidance and explicit rollback.
- [x] Install a packed tarball in a temporary state directory and verify setup writes no references to the original source/npx directory.

### Task 3: Authenticated readiness and daemon lifecycle

**Files:** `src/controller-client.js`, `src/runtime.js`, `src/doctor.js`, `src/daemon.js`, `mcp/server.js`, `lib/ws-client.js`, `lib/message-validator.js`, lifecycle integration tests.

**Interfaces:** `connectController({url, timeout})`, `ensureDaemon()`, `diagnose({smoke, updates})`; hello/register acknowledgments include protocol metadata.

- [x] Test absent daemon, wrong token, incompatible protocol, no browser, successful list_tabs, and concurrent automatic startup.
- [x] Implement on-demand local startup and authenticated diagnostics; keep custom remote endpoints read-only and preserve MCP stdout.
- [x] Verify real daemon/MCP handshakes and a simulated browser tool roundtrip; distinguish this from a live browser check.

### Task 4: Reproducible distribution and release automation

**Files:** `package.json`, `package-lock.json`, version/build/release scripts, `.github/workflows/ci.yml`, `.github/workflows/release.yml`, `Formula/openweb.rb`, `server.json`, MCPB manifest and documentation.

**Interfaces:** `npm run version:check`, `npm run release:artifacts`, `npm run test:package`; release publishing runs only after the packed package passes the OS matrix.

- [x] Test version conversion for stable and prerelease extension builds and release-tag mismatches.
- [x] Package only runtime files, build Chrome/Edge/Firefox archives, checksums and MCPB; prepare registry metadata and a formula from the actual artifact hash.
- [x] Add CI Node 22/24 × macOS/Windows/Linux with packed-package smoke tests and tag-driven stable/preview publication.
- [x] Document quick start, upgrades, rollback, OS/browser support and external publication prerequisites in all three READMEs.

### Task 5: Final verification and independent review

- [x] Run the complete unit suite, build each extension, validate versions and install/test the npm tarball.
- [x] Request a fresh review of the final diff and address correctness/security findings.
- [x] Report actual local verification separately from CI execution, store review and external publishing.

## Verification record

- `version:check` passed for 1.7.2. Release artifacts were generated for Chrome, Edge, Firefox, npm, MCPB, registry metadata, checksums and Homebrew; the Homebrew SHA matches the npm tarball.
- Final GitHub Actions run 48864900187 passed release-artifact build, production audit and all six Node 22/24 × Windows/macOS/Linux jobs. Every matrix job passed unit tests, browser archive builds, the same npm tarball smoke and `npm publish --dry-run --offline`; no package was published.
- The production audit passed at the moderate threshold after updating Express to 4.22.3 and qs to 6.16.2.
- The fresh-profile Chrome smoke passed on Windows and Linux with Node 24. It installed the exact release tarball, ran persistent setup, loaded the actual unpacked extension, verified its automatic daemon connection, then exercised authenticated `list_tabs`, MCP navigation/text extraction and `doctor`.
- Local reruns in this restricted sandbox cancel seven loopback-dependent tests with `EPERM`; GitHub Actions completed the full test suite on all six OS/Node combinations.
- Chrome's manual “Load unpacked” step is documented but not clicked in CI. A fresh device can install from the stable folder printed by `openweb setup`; Chrome Web Store publication and one-click installation are not available yet. MCPB host install, signed Firefox XPI, store review, npm/Registry publication and OIDC account setup remain external release steps documented in docs/releasing.md.
