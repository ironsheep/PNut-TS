# PNut-TS - Technical Debt
A joint project between Chip Gracey and Stephen M Moraco.

![Project Maintenance][maintenance-shield]

[![License][license-shield]](../../LICENSE)

[![Release][Release-shield]](https://github.com/ironsheep/PNut-TS/releases)

[![GitHub issues][Issues-shield]](https://github.com/ironsheep/PNut-TS/issues)

This page tracks the known technical debt in the PNut-TS compiler: what is open, what we carry on purpose to stay identical to PNut, and what has been resolved.

## Table of Contents

On this Page:

- [Open Items](#open-items) - debt we know about and have not closed
- [Resolved Items](#resolved-items) - debt that has been closed, with the release that closed it
- [Adding New Items](#adding-new-items) - what to record
- [How to Contribute](#how-to-contribute)

Additional pages:

- [Flash Loader Theory of Operations](Flash-Loader-Theory-of-Operations.md) - the `-F` checksum order, section 4
- [Object Cache Theory of Operations](Object-Cache-Theory-of-Operations.md) - the cache's known boundary and known limit
- [PNut-TS documentation index](../README.md) - the rest of the documentation

---

## Open Items

### `-F` loader checksum is taken before the zero padding

**Issue**: `P2MakeFlashFileImage()` (`src/classes/spin2Parser.ts`) stores the loader checksum over the first `$400` bytes of the image and only then pads a short image with zeros. If stale non-zero bytes sit in the object buffer past the end of the image (a rewound `DITTO` leaves them), the `.flash` file's 256 longs do not sum to `"Prop"`, and the boot ROM does not run the loaded code.
**Compatibility Impact**: None. PNut's `make_flash_file` (`REF-V52A/p2com.asm`) sums and then pads in the same order, so PNut-TS reproduces PNut's bytes on purpose.
**Disposition**: A defect PNut shares is carried, not fixed ahead of PNut. The fix belongs in PNut, and PNut-TS changes when PNut does.
**Details**: [Flash-Loader-Theory-of-Operations.md](Flash-Loader-Theory-of-Operations.md), section 4.

### Object cache: a warm build can report a different capacity error than a cold one

**Issue**: Above 24 MB of OBJ data (`OBJ_LIMIT`), a cold build stops at `OBJ data exceeds 24576k limit (m691)`, where a warm build continues to the hub-size error. A cache hit adds only its own image to `childImages`; a cold compile also adds its descendants'.
**Compatibility Impact**: None on the output. A program that cannot fit the 512 KB hub is refused either way; only which error prints differs. This is a cache feature, which PNut does not have.
**Disposition**: Not fixed. It would need a per-subtree byte bound stored in the cache entry.
**Details**: [Object-Cache-Theory-of-Operations.md](Object-Cache-Theory-of-Operations.md), "Known limit: capacity errors".

### Object cache: a file that newly wins name resolution is not detected

**Issue**: The dependency manifest records the file each logical name reached at store time and re-reads exactly that path. A file that later appears earlier in the search order, while the file the entry was built from stays unchanged, is not noticed, so the entry is served.
**Compatibility Impact**: None on a cold build. Only a cached build can serve the old file.
**Disposition**: Open. Closing it would need the manifest to record the logical name as well as the resolved path.
**Details**: [Object-Cache-Theory-of-Operations.md](Object-Cache-Theory-of-Operations.md), "Known boundary".

---

## Resolved Items

### Symbol Name Length Validation (v1.51.7)

**Issue**: Missing 30-character symbol name length limit enforcement
**Date Identified**: 2025-01-03 (as first recorded here; no source in the repository confirms it)
**Date Resolved**: December 2025 (v1.51.7)
**Priority**: High
**Compatibility Impact**: Code that compiles in PNut-TS may fail in original PNut

**Resolution**: Added 30-character limit validation in the elementizer (`symbolNameConversion()`, `src/classes/spinElementizer.ts`). Symbols exceeding 30 characters now generate `Symbol exceeds 30 characters`, matching the original PNut behavior.

**Test Coverage**: `TEST/CON-tests/symbol_length_test.spin2` and `TEST/EXCEPT-tests/symbol_length_test_30max.spin2`, which exercises the 28, 29 and 30 character boundary and the error for a longer name.

### Claude Code Local Settings Tracked in Repository (v1.51.7)

**Issue**: Local Claude Code settings were committed to the repository
**Date Identified**: December 2025
**Date Resolved**: December 2025 (v1.51.7)
**Priority**: Low
**Compatibility Impact**: None - development tooling only

**Resolution**: Added `.claude/` and `scripts/updClaude` to `.gitignore` and removed from git tracking. These files remain local but are no longer shared via the repository.

---

## Adding New Items

When identifying new technical debt, include:

1. **Issue**: Brief description
2. **Date Identified**: When discovered
3. **Priority**: High/Medium/Low
4. **Compatibility Impact**: How it affects PNut compatibility
5. **Description**: Detailed explanation
6. **Implementation Notes**: Where/how to fix
7. **Resolution Steps**: Checklist for fixing

## How to Contribute

This is a project supporting our P2 Development Community. Please feel free to contribute to this project. You can contribute in the following ways:

- File **Feature Requests** or **Issues** (describing things you are seeing while using our code) at the [Project Issue Tracking Page](https://github.com/ironsheep/PNut-TS/issues)
- Fork this repo and then add your code to it. Finally, create a Pull Request to contribute your code back to this repository for inclusion with the projects code. See [Preparing a pull request](../../BUILD-RUN.md#preparing-a-pull-request)

---

> If you like my work and/or this has helped you in some way then feel free to help me out for a couple of :coffee:'s or :pizza: slices!
>
> [![coffee](https://www.buymeacoffee.com/assets/img/custom_images/black_img.png)](https://www.buymeacoffee.com/ironsheep) &nbsp;&nbsp; -OR- &nbsp;&nbsp; [![Patreon](../images/patreon.png)](https://www.patreon.com/IronSheep?fan_landing=true)[Patreon.com/IronSheep](https://www.patreon.com/IronSheep?fan_landing=true)

---

## Disclaimer and Legal

Parallax, Propeller Spin, and the Parallax and Propeller Hat logos are trademarks of Parallax Inc., dba Parallax Semiconductor

---

## License

Licensed under the MIT License.

Follow these links for more information:

### [Copyright](../../copyright) | [License](../../LICENSE)

[maintenance-shield]: https://img.shields.io/badge/maintainer-stephen%40ironsheep%2ebiz-blue.svg?style=for-the-badge

[license-shield]: https://img.shields.io/badge/License-MIT-yellow.svg

[Release-shield]: https://img.shields.io/github/release/ironsheep/PNut-TS/all.svg

[Issues-shield]: https://img.shields.io/github/issues/ironsheep/PNut-TS.svg
