# PNut-TS - Packaging
A joint project between Chip Gracey and Stephen M Moraco.

![Project Maintenance][maintenance-shield]

[![License][license-shield]](LICENSE)

![NodeJS][node-badge]

[![Release][Release-shield]](https://github.com/ironsheep/PNut-TS/releases)

[![GitHub issues][Issues-shield]](https://github.com/ironsheep/PNut-TS/issues)

This page describes how PNut-TS is packaged and released today. It is the authority for packaging **mechanics**; `DOCs/RELEASE-PROCESS.md` is the authority for the release **checklist** (tests, docs, version bump) and links here for how the build itself works.

Packaging happens **only** in `.github/workflows/release.yml`, triggered by pushing a `v*` tag (or run manually via `workflow_dispatch`, with an optional `dry_run` input that skips the final release-publishing job). There is no local release packaging, no manual macOS-signing process, and no `npm publish` anywhere in the current process.

## Table of Contents

On this Page:

- [Distribution shape](#distribution-shape) - what ships, for which platforms, and what is embedded
- [What `.github/workflows/release.yml` does](#what-githubworkflowsreleaseyml-does) - the three jobs, step by step
- [Local testing: `npm run bld-dist`](#local-testing-npm-run-bld-dist) - the local Linux-only build
- [Version numbering](#version-numbering) - where the version lives and how it becomes a file name
- [How to Contribute](#how-to-contribute)

Additional pages:

- [Repository README](README.md) - top level page
- [PNut-TS repository notes](BUILD-RUN.md) - how to build, run tests, etc.
- [PNut-TS ChangeLog](CHANGELOG.md) - history of releases; the release body is extracted from it

## Distribution shape

PNut-TS ships as a **standalone executable** with the Node.js runtime embedded, so users do not need Node.js installed. Six platform/architecture combinations are built from the `pkg.targets` list in **package.json**:

```json
"targets": [
  "node22-win-arm64",
  "node22-win-x64",
  "node22-linux-x64",
  "node22-linux-arm64",
  "node22-macos-x64",
  "node22-macos-arm64"
]
```

The packaging tool is `@yao-pkg/pkg`, invoked as `npx @yao-pkg/pkg . --out-path pkgs` in the workflow. `pkg.assets` in **package.json** (`out/ext/*`) embeds the external `.obj` files (**Spin2_interpreter.obj**, **Spin2_debugger.obj**, **flash_loader.obj**, **clock_setter.obj**, from **src/ext/**) into every binary.

Both `pnut-ts` (primary) and `pnut_ts` (compatibility alias) names work in every package. `pnut_ts` is a symlink to `pnut-ts` on Unix and a copy of `pnut-ts.exe` on Windows (symlinks there require admin rights).

## What `.github/workflows/release.yml` does

The workflow runs with read-only repository permissions. Only the `release` job is granted write access, because it creates the release.

### Job 1: `build` (`ubuntu-latest`)

1. Reads **package.json**'s `version` and derives the packed form used in filenames (`1.55.7` → `015507`).
1. Validates the pushed tag's base version matches **package.json** (tolerating `-test`/`-rc`/`-beta`/`-alpha` suffixes as pre-releases).
1. `npm ci`, `npm run build`, `npm run esbuild`, `npm test`.
1. Builds all six standalone executables in one step: `npx @yao-pkg/pkg . --out-path pkgs`.
1. **Prepare package contents**: for each of the six platforms, creates `packages/pnut-ts-<platform>-<packed-version>/pnut_ts/`, copies in the pkg-built binary (as `pnut-ts`, plus the `pnut_ts` compatibility alias), and copies these documents from the repo root:

   `README.md` · `CHANGELOG.md` · `AUTHORS` · `CommandLine.md` · `Preprocessor.md` · `Porting.md` · `copyright` · `LICENSE.txt` (or `LICENSE`)

   **The step fails the job if any of the first seven is missing** (explicit `[ ! -f "${doc}" ]` check per file). The license file falls back from `LICENSE.txt` to `LICENSE` and only warns if neither exists. Either way it lands in the package as `LICENSE.txt`.
1. Zips the four Windows/Linux folders directly and uploads them as the `packages-zip` artifact. The two macOS folders are uploaded as separate artifacts (`macos-x64-pkg`, `macos-arm64-pkg`) for the next job, along with **package.json** itself (`version-info` artifact).

### Job 2: `macos-sign` (`macos-latest`, needs `build`)

1. Downloads the macOS package folders and **package.json**, restores executable permissions (GitHub Actions artifacts don't preserve them), and records the macOS, Xcode and signing-tool versions the runner was handed (this step never fails the job).
1. **Only if the `MACOS_CERTIFICATE` secret is set**: imports the signing certificate into a temporary keychain and checks that the import produced a usable codesigning identity (the job stops with an error if the keychain holds none, and warns if there is no `Developer ID Application` identity, since Apple will not notarize anything else). It then code-signs both `pnut-ts` binaries with the hardened runtime, a timestamp and an entitlements file the workflow writes (`allow-jit`, `allow-unsigned-executable-memory`, `disable-library-validation`), verifies each signature, and recreates the `pnut_ts` compatibility symlink (signing can disturb it). Without that secret, this step and every following signing/notarizing step in this job are skipped. The job still builds and zips DMGs, just unsigned and unnotarized.
1. Builds a branded DMG background image, then a styled DMG per architecture (`hdiutil create`/`convert`), with a Finder window layout applied via AppleScript and, if present, custom folder/volume icons from **assets/**.
1. **Only if signing was enabled**: signs each DMG, then submits it to Apple notarization (`xcrun notarytool submit ... --wait`). The workflow reads the returned status itself: anything but `Accepted` fails the job and prints Apple's log. Otherwise it staples the ticket (`xcrun stapler staple`) and validates it.
1. Zips each DMG (`pnut-ts-macos-<arch>-<packed-version>.zip`) and uploads both as the `packages-macos-zip` artifact.

**Secrets used by this job** (verified against `release.yml`):

| Secret | Used for |
|---|---|
| `MACOS_CERTIFICATE` | Base64-encoded `.p12` signing certificate; presence gates all signing/notarizing steps |
| `MACOS_CERTIFICATE_PWD` | Password for the `.p12` certificate |
| `KEYCHAIN_PWD` | Password for the temporary keychain created to hold it |
| `APPLE_TEAM_ID` | Apple Developer Team ID, used in the codesign identity string and passed to `notarytool` |
| `APPLE_DEVELOPER_NAME` | Developer name, used in the codesign identity string |
| `APPLE_ID` | Apple ID email, passed to `notarytool submit` |
| `APPLE_ID_PASSWORD` | App-specific password, passed to `notarytool submit` |

### Job 3: `release` (`ubuntu-latest`, needs both jobs above, skipped entirely when `dry_run` is true)

1. Downloads the two zip artifacts (`packages-zip`, `packages-macos-zip`) into `release/` and the `version-info` artifact (**package.json**) into the repo root. It generates `checksums.txt` (`sha256sum *`) over the six zips in `release/`.
1. Decides pre-release status by comparing the tag to **package.json**'s exact version.
1. Builds the release body by extracting this version's section out of **CHANGELOG.md**, matching either the current `## vX.Y.Z (date)` heading or the older Keep a Changelog `## [X.Y.Z] date` form. It pulls the entry's lede sentence as the release headline, falling back to the first bullet for older entries that predate the lede convention.
1. Publishes the GitHub release with `softprops/action-gh-release`, attaching every file in `release/` (the six zips plus `checksums.txt`).

## Local testing: `npm run bld-dist`

```bash
# what npm run bld-dist runs, spelled out
npm run build && npm run esbuild && npx @yao-pkg/pkg . -t node22-linux-x64 -o pkgs/p2-pnut-ts-linux-x64 && npx @yao-pkg/pkg . -t node22-linux-arm64 -o pkgs/p2-pnut-ts-linux-arm64
```

This builds only the two Linux binaries, for local sanity-testing in the container. It does not build Windows or macOS binaries, does not sign or notarize anything, and does not run `npm pack`. There is no npm package artifact in the current process, and no `npm publish` step exists anywhere in this repository or workflow. What `bld-dist` leaves in **pkgs/** is not a release artifact.

## Version numbering

The version string follows `MAJOR.PNUTVERSION.PATCH` (e.g. `1.55.7` for PNut v55, patch 7) and must agree in three places:

- **package.json** - `version`
- **package-lock.json** - both `version` fields near the top
- **src/pnut-ts.ts** - the `version` field of the CLI class

`release.yml` derives the packed form used in artifact filenames by zero-padding each part to two digits (`1.55.7` → `015507`), used in names like `pnut-ts-linux-x64-015507.zip`.

## How to Contribute

This is a project supporting our P2 Development Community. Please feel free to contribute to this project. You can contribute in the following ways:

- File **Feature Requests** or **Issues** (describing things you are seeing while using our code) at the [Project Issue Tracking Page](https://github.com/ironsheep/PNut-TS/issues)
- Fork this repo and then add your code to it. Finally, create a Pull Request to contribute your code back to this repository for inclusion with the projects code. See [Preparing a pull request](BUILD-RUN.md#preparing-a-pull-request)

---

> If you like my work and/or this has helped you in some way then feel free to help me out for a couple of :coffee:'s or :pizza: slices!
>
> [![coffee](https://www.buymeacoffee.com/assets/img/custom_images/black_img.png)](https://www.buymeacoffee.com/ironsheep) &nbsp;&nbsp; -OR- &nbsp;&nbsp; [![Patreon](./DOCs/images/patreon.png)](https://www.patreon.com/IronSheep?fan_landing=true)[Patreon.com/IronSheep](https://www.patreon.com/IronSheep?fan_landing=true)

---

## Disclaimer and Legal

Parallax, Propeller Spin, and the Parallax and Propeller Hat logos are trademarks of Parallax Inc., dba Parallax Semiconductor

---

## License

Licensed under the MIT License.

Follow these links for more information:

### [Copyright](copyright) | [License](LICENSE)

[maintenance-shield]: https://img.shields.io/badge/maintainer-stephen%40ironsheep%2ebiz-blue.svg?style=for-the-badge

[license-shield]: https://img.shields.io/badge/License-MIT-yellow.svg

[Release-shield]: https://img.shields.io/github/release/ironsheep/PNut-TS/all.svg

[Issues-shield]: https://img.shields.io/github/issues/ironsheep/PNut-TS.svg

[node-badge]: https://img.shields.io/badge/node.js-6DA55F?style=for-the-badge&logo=node.js&logoColor=white
