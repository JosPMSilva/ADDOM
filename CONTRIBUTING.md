# Contributing

Thank you for helping improve ADDOM. Keep implementation, tests, user-visible copy, and documentation aligned in the same change.

Report security vulnerabilities through the private process in [SECURITY.md](./SECURITY.md), not through a public issue.

## Contribution Licensing

Contributions to MPL-covered files are offered under the Mozilla Public
License 2.0, as described in [LICENSE](./LICENSE) and [NOTICE](./NOTICE).
You retain ownership of your contributions; no copyright assignment is
required. Submit only material you have the right to contribute, identify
external sources, and preserve their copyright and license notices. Separately
licensed files retain their indicated terms. Earlier MIT releases keep their
original terms.

## Prerequisites

- Node.js 24
- npm
- Git
- on Windows, Python and Visual Studio Build Tools with **Desktop development with C++**, or the [install without a compiler](./README.md#run-from-source)

## Local Development

```powershell
git clone https://github.com/JosPMSilva/ADDOM.git
cd ADDOM
npm ci
npm run dev
```

`npm ci` runs the repository's installation checks, downloads Electron, installs the local Git hooks, and validates the portable Electron-native assets. `npm run dev` starts Vite and Electron together.

## Change Workflow

1. Inspect the relevant process boundary and nearby tests before editing.
2. Add or update focused regression coverage for deterministic behavior changes.
3. Keep privileged filesystem, process, credential, and provider operations in the main process.
4. Expose renderer capabilities only through explicit preload contracts.
5. Update every supported locale when user-visible copy changes.
6. Run focused checks first, then the broader checks appropriate to the changed surface.

Avoid mixing unrelated cleanup into a contribution. Remove obsolete paths made unnecessary by the change instead of preserving duplicate implementations.

## Public Documentation Boundary

Documentation committed to this repository must directly serve users,
contributors, public API or architecture reference consumers, or required
policy disclosure. Internal design rationale, product inspiration,
investigation reports, audit evidence, implementation plans, release rehearsal
material, certification or submission runbooks, unpublished roadmaps, and
maintainer approval procedures belong in the private development repository.

Every root-level or `docs/` Markdown file must be classified in
`config/public-documents.json` with an allowed public audience and a concrete
purpose. Run `npm run check:public-docs` after adding, moving, or renaming public
documentation. The check is enforced by the pre-commit hook, CI, and the
release-freeze gate.

## Tests And Checks

Useful focused and repository-wide commands include:

```powershell
npm run check:node-syntax
npm run check:renderer-syntax
npm run check:eslint
npm run i18n:check
npm run check:docs-links
npm run check:public-docs
npm run check:max-lines
npm run test:integration
npm run build:renderer
```

Use `npm run check:syntax` to run every syntax check. Run `npm run check:renderer` for the renderer contract group, and run the relevant focused `node --test ...` command while iterating on a regression.

`npm run check:max-lines` is the 800-line source guard. It scans `src`, excludes generated assets, and prevents documented legacy hotspots from growing. In PowerShell, use `$env:STRICT_MAX_LINES='1'; npm run check:max-lines` to include all existing source hotspots, or `$env:CHECK_TESTS_AND_SCRIPTS='1'; npm run check:max-lines` to include tests and scripts in the inventory pass.

## Native Dependencies

ADDOM uses prepared native assets for Electron development, plain Node tests, and packaging. The repository scripts select and validate the required asset without rewriting the installed dependency tree. Use the documented `npm run dev`, `npm run test:integration`, and build commands instead of manually rebuilding native modules.

## Packaging

```powershell
npm run build:win
npm run build:mac
npm run build:linux
```

Build each platform target on its native host. The default configuration does not publish artifacts and does not provide signing credentials; signing and release publication must be configured by the maintainer.

Official downloads are Windows-only starting with 0.3.0-beta. macOS and Linux
build commands and cross-platform CI remain for development and community
testing. The manual Package Release Artifacts workflow defaults to Windows;
`development_platforms` adds unvalidated macOS/Linux packages labelled
`ADDOM-Development-*`. Those packages are not official releases.

Before uploading GitHub release assets, run
`node scripts/check-release-assets.mjs <asset-folder>`. The guard requires the
current Windows installer and `latest.yml`, accepts its optional blockmap, and
rejects other platforms, stale installer names and unexpected assets. It also
runs before the Windows workflow artifact upload. Microsoft Store packaging
remains a separate Windows workflow.

### Native platform testing

Community testing can help qualify future macOS and Linux releases. Test a
source build on its native host, then test its packaged build separately:

- Install, launch, restart, and uninstall; record any signing or permission warnings.
- Save files, handle external changes, recover unsaved edits, and cancel quit safely.
- Check approval prompts and refusals using harmless canaries and classification
  tests; never try a real disk erase, shutdown or protected-directory deletion.
- Open terminals, start and stop background jobs, and check quit/restart recovery.
- Test a provider connection and context compaction within your own usage budget.
- Check keyboard navigation, dialogs, readable text and narrow-window layouts.

Report the source commit, OS version, CPU architecture, source or packaged build,
steps, expected result and actual result in a GitHub issue. Remove credentials,
account details, private paths and project content from logs and screenshots.
Passing a build or one smoke test alone does not qualify a platform for release.

## Architecture Boundaries

- `src/main`: Electron main-process logic, provider adapters, tools, persistence, credentials, agents, and platform integration.
- `src/preload`: the narrow renderer bridge.
- `src/renderer`: React UI, state projection, editor, and settings flows.
- `src/common`: contracts and logic genuinely shared across processes.

Keep pull requests reviewable, explain user-visible behavior changes, and include the verification commands you ran.
