# PNut-TS - Language Specification Package
A joint project between Chip Gracey and Stephen M Moraco.

![Project Maintenance][maintenance-shield]

[![License][license-shield]](../../LICENSE)

[![Release][Release-shield]](https://github.com/ironsheep/PNut-TS/releases)

[![GitHub issues][Issues-shield]](https://github.com/ironsheep/PNut-TS/issues)

This package holds JSON databases of the PASM2 instruction set and the Spin2 language, extracted from the PNut-TS compiler source in 2025, plus editor-integration files built from them. The data is a **snapshot** and nobody maintains the extraction pipeline, so check the [Status](#status) section before you build on it.

## Table of Contents

On this Page:

- [Status](#status) - what is stale, what is broken and what we checked
- [What is in the package](#what-is-in-the-package) - every folder and what it holds
- [What the databases hold](#what-the-databases-hold) - the counts, with where each number comes from
- [Using the databases](#using-the-databases) - reading the JSON
- [The extraction scripts](#the-extraction-scripts) - which ones run and which don't
- [How to Contribute](#how-to-contribute)

Additional pages:

- [IDE Integration](ide-integration/README.md) - the editor-integration files and their known gaps
- [Missing effects request](REQUESTS/PNUT-TS-MISSING-EFFECTS.md) - the effect-flag rules the compiler enforces, and the database corrections made for them
- [Extraction Roadmap](documentation/PASM2-SPIN2-Language-Specification-Extraction-Roadmap.md) - the original extraction plan, kept as history
- [PNut-TS README](../../README.md) - the compiler itself
- [PNut-TS Documentation](../README.md) - the rest of the documentation

## Status

This package is not part of the compiler build, the test suite or the release, and the extraction pipeline that produced it is broken and unmaintained. We are leaving it in the repository as a snapshot. What we checked on 2026-12-03:

- **The data predates PNut v53.** The Spin2 database was extracted on 2025-09-13 and the PASM2 and condition-code databases on 2025-12-13. Since then the compiler gained `OFFSETOF` (v53) and STRUCT bitfields (v54), and neither `OFFSETOF` nor `STRUCT` appears in **SPIN2-Language-Specification.json**. The `elementType` numbers in that file are the compiler's old enum values: `ABORT` is `63` there and `type_i_abort` is `64` in `src/classes/types.ts` today.
- **Two extraction scripts cannot run.** **extract-pasm2-database.ts** and **extract-condition-codes.ts** import `../src/classes/types`, which resolves to a folder that doesn't exist inside this package (`tsc` reports `TS2307` for both). Both also use a `DOCs/internals/` path for the instruction database, and that folder doesn't exist here. Details are under [The extraction scripts](#the-extraction-scripts).
- **Nothing runs the pipeline.** There is no `npm run` script for it in **package.json**, and neither workflow in `.github/workflows/` mentions it. The commands the old README gave use `npx tsx`, and `tsx` is not one of the repository's dependencies.
- **Two checks still pass.** The PASM2 instruction database holds 359 instruction records, and `src/classes/parseUtils.ts` registers 359 instructions. `scripts/audit-conditions.js` reports that all 16 condition-code values and their aliases match the compiler.
- **We have not loaded the editor files in an editor.** Known problems in them are listed on the [IDE Integration](ide-integration/README.md) page.

Treat anything else in the JSON, including the usage examples and descriptions, as unverified.

## What is in the package

| Folder | Purpose | Description |
|---|---|---|
| **[databases/](databases/)** | Language data | **PASM2-Instruction-Database.json** (instruction records with syntax, effects and encoding), **PASM2-Condition-Codes.json**, **SPIN2-Language-Specification.json**, and **PASM2-Instruction-Database-OLD.json**, the instruction database as first extracted on 2025-09-13 (version 1.0.0). |
| **[ide-integration/](ide-integration/README.md)** | Editor files | A TextMate grammar, a language-server definition, a completion database and a VS Code extension template. |
| **[extraction-scripts/](extraction-scripts/)** | TypeScript extractors | Five scripts that read the compiler source and write the databases and editor files. See [The extraction scripts](#the-extraction-scripts). |
| **[scripts/](scripts/)** | One-off JavaScript helpers | **audit-conditions.js** (read-only, checks the condition-code database against the compiler), and **correct-effects.js**, **update-effects.js** and **extract-encodings.js**, which rewrite **PASM2-Instruction-Database.json** in place. |
| **[REQUESTS/](REQUESTS/PNUT-TS-MISSING-EFFECTS.md)** | Effect-flag record | The effect rules per instruction family, as the compiler enforces them. |
| **[documentation/](documentation/PASM2-SPIN2-Language-Specification-Extraction-Roadmap.md)** | History | The original extraction roadmap. |
| **[DOCs/ide-integration/](DOCs/ide-integration/)** | Generated copy | The four JSON files **generate-ide-formats.ts** writes. They are identical to the ones in **ide-integration/**, which is the folder to use. |

## What the databases hold

These counts are what each database's own `metadata` block reports, except where the last column says we counted.

| Component | Count | Where the number comes from |
|---|---|---|
| PASM2 instructions | 359 | `totalInstructions`; we counted 359 `mnemonic` records and 359 registered instructions in `parseUtils.ts` |
| Condition codes | 16 | `totalConditionCodes`; **audit-conditions.js** confirms the values and aliases |
| Effect-flag records | 4 | `totalEffectFlags` (`none`, `wz`, `wc`, `wcz`) |
| Spin2 keywords | 36 | `totalKeywords`; we counted 36 keyword entries |
| Operators | 72 | `totalOperators` |
| Built-in functions | 55 | `totalBuiltinFunctions` |
| Assembly directives | 8 | `totalAssemblyDirectives` |
| Registers | 25 | `totalRegisters` |
| Debug commands | 23 | `totalDebugCommands` |
| System variables | 3 | `totalSystemVariables` |
| Special symbols | 12 | `totalSpecialSymbols` |
| Data types | 3 | `totalDataTypes` (`BYTE`, `WORD`, `LONG`) |

The Spin2 database's `totalLanguageElements` reads 234, which is not the sum of the component totals above (237), so we don't quote a grand total.

**NOTE:** *The `effects[].value` numbers in the instruction database are not consistent: `ABS` records `wc` as 1 and `wz` as 2, while `COGID`, `JMP` and `TESTP` record `wc` as 2 and `wz` as 1. The compiler's own values are `WC` = `0b10` and `WZ` = `0b01` (`src/classes/parseUtils.ts`), so read the effect by its `name` or `symbol`, not its `value`.*

## Using the databases

Both are plain JSON. The top-level keys are:

| File | Keys |
|---|---|
| **PASM2-Instruction-Database.json** | `metadata`, `instructions` (each record has `mnemonic`, `syntax`, `effects` and `encoding`) |
| **SPIN2-Language-Specification.json** | `metadata`, `keywords`, `operators`, `blockStructures`, `dataTypes`, `controlFlow`, `builtinFunctions`, `assemblyDirectives`, `registers`, `debugCommands`, `systemVariables`, `specialSymbols`, `categories` |

```typescript
import * as fs from 'fs';

const pasm2 = JSON.parse(fs.readFileSync('databases/PASM2-Instruction-Database.json', 'utf-8'));
const spin2 = JSON.parse(fs.readFileSync('databases/SPIN2-Language-Specification.json', 'utf-8'));

console.log(pasm2.instructions.length);        // 359
console.log(spin2.keywords.length);            // 36
console.log(spin2.builtinFunctions.length);    // 55
```

The editor files, and how to wire them into VS Code and other editors, are on the [IDE Integration](ide-integration/README.md) page.

## The extraction scripts

The scripts in **extraction-scripts/** are meant to be run from that folder with `tsx`. Here is what each does today, from reading the paths and running `tsc --noEmit` over all five:

| Script | Reads | Writes | State |
|---|---|---|---|
| **extract-pasm2-database.ts** | `../src/classes/parseUtils.ts` | `../DOCs/internals/PASM2-Instruction-Database.json` | Broken. Both paths resolve inside this package, where neither exists. |
| **extract-condition-codes.ts** | `../DOCs/internals/PASM2-Instruction-Database.json` | `../databases/PASM2-Condition-Codes.json` | Broken. Same two path problems. |
| **extract-spin2-language.ts** | the compiler's `types.ts` (`../../../src`) | `../databases/SPIN2-Language-Specification.json` | Compiles, with correct paths. We did not run it, because it overwrites the tracked JSON. |
| **generate-ide-formats.ts** | the two databases in `../databases/` | `../DOCs/ide-integration/` (the generated copy, not **ide-integration/**) | Compiles, with correct input paths. Not run. |
| **extract-pasm2-database-corrected.ts** | `../../../src/classes/parseUtils.ts` | `../databases/PASM2-Instruction-Database-CORRECTED.json` | Compiles, with correct paths. Not run. Its output file is not in the repository. |

A rewrite that works would read the compiler's `eAsmcode`, `eValueType` and `eElementType` tables (in `src/classes/types.ts` and `src/classes/parseUtils.ts`) directly. We haven't scheduled one.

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
