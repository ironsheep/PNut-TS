# PNut-TS - Release Process
A joint project between Chip Gracey and Stephen M Moraco.

![Project Maintenance][maintenance-shield]

[![License][license-shield]](../LICENSE)

![NodeJS][node-badge]

[![Release][Release-shield]](https://github.com/ironsheep/PNut-TS/releases)

[![GitHub issues][Issues-shield]](https://github.com/ironsheep/PNut-TS/issues)

This page is the release checklist and the quality gates for PNut-TS releases. The build itself runs in `.github/workflows/release.yml`; how that works is in [PACKAGING.md](../PACKAGING.md).

## Table of Contents

On this Page:

- [Pre-Release Checklist](#pre-release-checklist) - the five steps to finish before packaging
- [Release Build](#release-build) - where the build happens
- [Post-Release](#post-release) - tag, push and verify
- [Shipped documentation](#shipped-documentation) - the documents copied into every package
- [Error Code Convention](#error-code-convention) - the `(mNNN)` codes and the audit that checks them
- [Release History](#release-history) - one row per release
- [How to Contribute](#how-to-contribute)

Additional pages:

- [PNut-TS Packaging](../PACKAGING.md) - what the release workflow does, job by job
- [PNut-TS ChangeLog](../CHANGELOG.md) - history of releases; the release body is extracted from it
- [PNut-TS Command-line](../CommandLine.md) - command line reference
- [PNut-TS Technical Debt](internals/TECHNICAL-DEBT.md) - open debt, reviewed before each release
- [PNut-TS Documentation](README.md) - the rest of the documentation

## Pre-Release Checklist

Complete all items before packaging a release.

### 1. Build and Regression Tests

- [ ] Run `npm run build` - must complete without errors
- [ ] Run `npm test` - all regression tests must pass

```bash
npm run build && npm test
```

`npm test` runs `npm run build` and `npm run lint` first (the `pretest` script), then the whole gated suite in one process (`jest --runInBand -c smm.jestconfig.js`). Its roots include everything `npm run test-full` runs (the `FULL/`, `SHORT/` and `V52A-tests/` suites), so `test-full` is not a separate gate.

### 2. Code Coverage (maintainer step, not a release gate)

Coverage is a maintainer tool. It is **not a release blocker**, and no release is held for it (Stephen, 2026-09-17).

Run it:
- at each PNut-parity release, and
- when you are looking for thin spots in the regression suite, so you can extend it.

- [ ] At a PNut-parity release, run `npm run coverage`, then `npm run coverage -- --check`.

```bash
npm run coverage              # builds, then measures the gated suite (about 25 minutes)
npm run coverage -- --check   # exit 0 when every unexecuted line is on the review list
```

Read the `--check` exit code as follows:

| Exit | Meaning |
|---|---|
| 0 | Clean. Every unexecuted compiler line is on the local review list. |
| 1 | At least one unexecuted line is not on the review list. Review it, or add a test that executes it. |
| 2 | Not evaluable. The local review list is absent. Expected on a checkout without it, and not a failure. |
| 3 | Hard error: a failing test, a changed build, or an unreadable dump. Fix the cause and measure again. |

The measurement is written to `PROCESS/coverage/Regression-Coverage-Baseline.md`. That report is the record, and `PROCESS/` is a local folder that is not tracked in git, so a fresh clone has neither the report nor the review list. This document carries no coverage percentages.

### 3. Error Code Audit

All compiler error messages that appear more than once must have unique error codes (see [Error Code Convention](#error-code-convention)).

- [ ] Run the error code audit script: `npm run audit-errors`
- [ ] Fix any reported issues:
  - Duplicate messages missing unique codes
  - Same error code used for different messages
- [ ] Re-run the audit to verify all issues are resolved

```bash
npm run audit-errors
```

**Manual spot-check** (the script at `scripts/audit-error-codes.ts` is the authoritative pass; these are for eyeballing a single file):
```bash
# Find all error codes
grep -oE '\(m[0-9]+\)' src/classes/spinResolver.ts | sort | uniq -c | sort -rn

# Look for repeated codes across files (a hit is a lead, not proof of a problem)
grep -oE '\(m[0-9]+\)' src/classes/*.ts | cut -d: -f2 | sort | uniq -d
```

The second command also counts codes mentioned in comments (for example `(m150)` in a `debugData.ts` comment), and the audit script allows one code to repeat when the message is the same. Read a hit as a place to look, and let `npm run audit-errors` decide.

### 4. Documentation Updates

- [ ] Update `CHANGELOG.md` with all changes since last release

  **NOTE:** *This entry is the release notes.* On tag push the release workflow extracts this version's section verbatim and publishes it as the GitHub release body, and nobody edits it in between. Write it for P2 developers using the compiler, and follow the maintainers' central changelog guide (`changelog-voicing`, kept outside this repository). PNut-TS is **class 2, developer tool**, in **Released** mode.

- [ ] Confirm the version heading is `## vX.Y.Z (YYYY-MM-DD)` and that the line immediately under it is a **one-sentence theme line**. The workflow publishes that sentence as the release headline.
- [ ] Run the documentation currency check:

  ```bash
  npm run docs-check
  ```

  **NOTE:** *Ordering gotcha.* `docs-check` dates each `verified` stamp against the git tag for that version, not the commit date. Run here, before the version bump lands, it can only fall back to "using doc's last commit" for the version you are about to ship, because the tag doesn't exist yet. Treat this run as advisory, **run it again after creating the local annotated tag in Post-Release, before pushing it**, so the comparison is dated by the version tag. If that second run finds something the first run missed, fix it and re-tag before pushing.

  This is the **backstop**, not the primary net: the sprint-plan documentation gate is what catches docs describing behavior the sprint set out to change. `docs-check` catches the residue, which is drift in claims that were true once and docs made stale by defects discovered *during* execution that no plan could have named.

  - **UNCLASSIFIED must be zero.** A document missing from `DOCs/doc-coverage.json` is a document nobody is accountable for. Add it with a class before releasing. (The check counts untracked, not-ignored `.md` files too, so a new document is caught before it is committed.)
  - **STALE - shipped must be zero.** These are copied into the release package, so don't ship a package whose own documentation contradicts the binary beside it.
  - **STALE - governed** is informational here. It draws down through the sprint-plan gate at the manifest's per-sprint rate, not at release time.
  - When a document is brought current, set its `verified` field in the manifest to this release's version.

- [ ] Review and update [TECHNICAL-DEBT.md](internals/TECHNICAL-DEBT.md) if items were addressed
- [ ] Review and update the local punch list, `PROCESS/Test-Suite-Punch-List.md`, if items were addressed (the `PROCESS/` folder is not tracked)
- [ ] Ensure any new features have appropriate documentation, including the user-facing docs that ship in the package (see [Shipped documentation](#shipped-documentation) below)

### 5. Version Update

The version string lives in **three** places and all three must agree:

- [ ] `package.json` - `version`
- [ ] `package-lock.json` - both `version` fields near the top
- [ ] `src/pnut-ts.ts` - the `version` field of the CLI class

- [ ] Verify the version follows the project convention `MAJOR.PNUTVERSION.PATCH` (for example 1.55.x for PNut v55). When the PNut version bumps, the patch resets to 0. Within a PNut version only the patch digit is ours to advance.

#### Copyright year - only on the first release of a new calendar year

The notice is a **range**, `2024-<current year>`. 2024 is the year of first publication and never changes. Only the end of the range advances, and only when a release falls in a year the range does not yet cover. Do **not** replace 2024 with the current year: that discards the first-publication year, which is the half with legal weight.

Four places must agree, and one of them prints on every compiler run:

- [ ] `LICENSE` - the `Copyright (c)` line
- [ ] `copyright` - the `Copyright ©` line
- [ ] `src/pnut-ts.ts` - `signOnCompiler`, the banner
- [ ] `CommandLine.md` - the banner is reproduced in its transcript. Regenerate it from the built compiler rather than hand-editing (`node dist/pnut-ts.js --help`).

They drifted before this was written down: `LICENSE` and `copyright` said 2024 while the banner said 2025, and nothing detects it. The `packaging` area of `DOCs/doc-coverage.json` lists only `release.yml` and `package.json`, so `docs-check` cannot see drift in these four files.

## Release Build

The release build happens **only** in `.github/workflows/release.yml`, triggered by pushing a `v*` tag. There is no local six-binary build, no manual macOS-signing step, and no `npm publish` anywhere in the current process. The container's `npm run bld-dist` builds two Linux binaries for local testing only.

**See [PACKAGING.md](../PACKAGING.md) for the mechanics:** what each of the workflow's three jobs does, the platform target list, the macOS signing and notarization secrets, the shipped-docs copy and its missing-doc check, and version numbering. This page covers the release *checklist*; PACKAGING.md covers how the build itself works, so the two are not duplicated here.

## Post-Release

- [ ] Tag the release in git with an **annotated** tag: `git tag -a v1.XX.Y -m "v1.XX.Y"`
- [ ] Re-run `npm run docs-check` now that the tag exists (see the ordering gotcha under Documentation Updates above). Fix anything the tag-dated comparison newly reveals, then re-tag (`git tag -f -a v1.XX.Y -m ...`) before pushing.
- [ ] Push the tag: `git push origin v1.XX.Y`

  Pushing a `v*` tag triggers `.github/workflows/release.yml`, which builds every platform binary, **creates the GitHub release automatically**, and fills the release body from this version's `CHANGELOG.md` section. There is no manual release-body step, which is why the changelog entry has to be right *before* the tag is pushed.

- [ ] Verify the published release page: the headline sentence reads correctly, the "What's New" body matches the changelog entry, and all six platform archives and `checksums.txt` are attached

  If `secrets.MACOS_CERTIFICATE` is not configured on the repo, the macOS archives will contain unsigned, unnotarized binaries. Check for that rather than assuming signing happened.

- [ ] Add a row to the [Release History](#release-history) table below

**NOTE:** *There is no npm-publish step.* Nothing in this repository or workflow runs `npm publish`, and no install instructions anywhere point users at the npm registry. Distribution is the six platform archives, full stop. `package.json`'s `name` (`p2-pnut-ts`) exists for `npx @yao-pkg/pkg` and local `npm pack`/`bld-dist` testing, not for publishing.

## Shipped documentation

The set of documents copied into every release package, and the workflow step that copies them (and fails the release if one is missing), are described in [PACKAGING.md](../PACKAGING.md) under "What `.github/workflows/release.yml` does". The package contents as a user sees them are on the [distribution page](DEV/README-dist.md).

- [ ] When adding a document to the shipped set, update the workflow's `for doc in ...` list in the "Prepare package contents" step (`.github/workflows/release.yml`), and PACKAGING.md's copy of that list

**NOTE:** *`copyright` was reconciled 2026-08-09.* The root file now carries the public `github.com/ironsheep/PNut_TS` URL and credits Iron Sheep Productions, LLC **and** Parallax Inc. It's worth keeping here because it was a real drift incident, not packaging mechanics.

## Error Code Convention

An error message that appears more than once in the compiler carries a code so the occurrences can be told apart. The code is written `(mNNN)` at the end of the message, for example `Expected a method name (m180)`.

The three digits are a group and an instance: the first two digits identify the group, and the last numbers the occurrence within it. The instance digit is zero-based in most groups. The three `Expected a method name` messages in `spinResolver.ts` are `(m180)`, `(m181)` and `(m182)`, and the five `DEBUG data is too long` messages are `(m150)` through `(m154)`. Group 14 shows that a group is not always a single message: `(m140)` is `Expected SEND data` and `(m141)` through `(m145)` are `Divide by zero`.

`npm run audit-errors` (`scripts/audit-error-codes.ts`) enforces two rules over the compiler's `throw new Error(...)` statements in nine source files (`spinResolver.ts`, `spinElementizer.ts`, `spin2Parser.ts`, `compiler.ts`, `spinDocument.ts`, `spinFiles.ts`, `objectImage.ts`, `objectStructures.ts` and `debugData.ts`):

1. No code is used for two different messages.
1. Every message that appears more than once has a code on each occurrence, and the codes differ (one code may repeat only when the message is identical).

A message that appears once needs no code, though a few carry one anyway (`(m011)`, `(m081)`).

**When adding new error codes:**
1. Run `npm run audit-errors` to find duplicate messages without codes.
1. Pick an unused group for each new duplicate message, and an unused code in the same group for each further occurrence.
1. Run the audit again, and keep every code unique across the nine files.

## Release History

| Version | Date | Notes |
|---------|------|-------|
| 1.55.12 | 2026-11-12 | Speed - large programs compile up to three times faster; output unchanged |
| 1.55.11 | 2026-11-06 | Test hardening - errors use PNut's wording and lines; PNut's limits apply both ways; `-F` writes the flash loader for PASM-only programs; deep nesting compiles in moments; two source files are refused |
| 1.55.10 | 2026-11-04 | DAT `FVARS` - zero and positive values were refused with `FVAR/FVARS data is too big`; now accepted and encoded byte for byte as PNut v55 does |
| 1.55.9 | 2026-10-31 | Preprocessor - `{`/`}` in a comment or string on a line starting with a column-1 `{…}` comment dropped source lines; unclosed `{` now gives PNut's `Expected "}"` |
| 1.55.8 | 2026-09-17 | `.map` rewritten around images and instances; float and non-ASCII string literals match PNut bit for bit; unknown options, `-D SYM=value` and `#if`/`#elseif` are errors |
| 1.55.7 | 2026-09-13 | Preprocessor - `#include` in the compiled file built the included file instead (an error if it had no `PUB`, silently otherwise) |
| 1.55.6 | 2026-09-13 | PASM - explicit `AUGS #`/`AUGD #` with bit 31 of the operand set assembled as an unconditional `AUGD` |
| 1.55.5 | 2026-08-30 | Object cache - a cached object could lose a nested object's DEBUG data or aim a nested `debug()` at the wrong record; cache format 9, so the first build after upgrading recompiles |
| 1.55.4 | 2026-08-24 | Object cache - transitive dependency manifest, resolution-root keying, `--cache-verify`; `.map` instance model |
| 1.55.3 | 2026-08-09 | Preprocessor symbol-table corrections (`#undef`, rest-of-line values, `__VERSION__`) |
| 1.55.2 | 2026-08-08 | Preprocessor diagnostics, single plain-text errors, delete-artifacts-on-failure |
| 1.55.1 | 2026-07-12 | DEBUG_PIN_RX clobbered the TX pin |
| 1.55.0 | 2026-05-13 | PNut v55 support; interpreter ABI break |
| 1.54.7 | 2026-05-09 | Object cache - actual SD FAT32 root cause |
| 1.54.6 | 2026-05-09 | Object cache - subtree exportdef replay |
| 1.54.5 | 2026-05-08 | Object cache - exportdef symbols in the key |
| 1.54.4 | 2026-05-08 | Object cache - debug reference remapping |
| 1.54.3 | 2026-05-08 | Object cache - debug records saved in entries |
| 1.54.2 | 2026-05-06 | Object cache - debug/non-debug keying, map fidelity |
| 1.54.1 | 2026-05-05 | `--cache-clear` without a source file |
| 1.54.0 | 2026-04-23 | PNut v54 support; STRUCT bitfields |
| 1.53.4 | 2026-04-03 | `--cache-dir` |
| 1.53.3 | 2026-04-03 | Persistent object cache; DEBUG capacity in listings |
| 1.53.2 | 2026-03-20 | Non-zero exit on all error paths |
| 1.53.1 | 2026-03-19 | `-I` with absolute paths |
| 1.53.0 | 2026-03-11 | PNut v53 support; `OFFSETOF` |
| 1.52.2 | 2026-02-26 | 62.7% compile-speed improvement |
| 1.52.1 | 2026-02-14 | Language version v52 support |
| 1.51.7 | 2025-12-26 | `--map`; 30-char symbol limit; `$` in DAT declarations |
| 1.51.6 | 2025-09-30 | Line number fix, early deduplication |
| 1.51.5 | 2025-07-11 | send() fix, encoding fixes |
| 1.51.4 | 2025-05-30 | OBJ limit fix |
| 1.51.3 | 2025-05-27 | Include directories, OBJ limit |
| 1.51.2 | 2025-05-19 | Preprocessor fixes |
| 1.51.1 | 2025-05-05 | Post increment/decrement fix |
| 1.51.0 | 2025-05-01 | Language version v51 support |

## How to Contribute

This is a project supporting our P2 Development Community. Please feel free to contribute to this project. You can contribute in the following ways:

- File **Feature Requests** or **Issues** (describing things you are seeing while using our code) at the [Project Issue Tracking Page](https://github.com/ironsheep/PNut-TS/issues)
- Fork this repo and then add your code to it. Finally, create a Pull Request to contribute your code back to this repository for inclusion with the projects code. See [Preparing a pull request](../BUILD-RUN.md#preparing-a-pull-request)

---

> If you like my work and/or this has helped you in some way then feel free to help me out for a couple of :coffee:'s or :pizza: slices!
>
> [![coffee](https://www.buymeacoffee.com/assets/img/custom_images/black_img.png)](https://www.buymeacoffee.com/ironsheep) &nbsp;&nbsp; -OR- &nbsp;&nbsp; [![Patreon](images/patreon.png)](https://www.patreon.com/IronSheep?fan_landing=true)[Patreon.com/IronSheep](https://www.patreon.com/IronSheep?fan_landing=true)

---

## Disclaimer and Legal

Parallax, Propeller Spin, and the Parallax and Propeller Hat logos are trademarks of Parallax Inc., dba Parallax Semiconductor

---

## License

Licensed under the MIT License.

Follow these links for more information:

### [Copyright](../copyright) | [License](../LICENSE)

[maintenance-shield]: https://img.shields.io/badge/maintainer-stephen%40ironsheep%2ebiz-blue.svg?style=for-the-badge

[license-shield]: https://img.shields.io/badge/License-MIT-yellow.svg

[Release-shield]: https://img.shields.io/github/release/ironsheep/PNut-TS/all.svg

[Issues-shield]: https://img.shields.io/github/issues/ironsheep/PNut-TS.svg

[node-badge]: https://img.shields.io/badge/node.js-6DA55F?style=for-the-badge&logo=node.js&logoColor=white
