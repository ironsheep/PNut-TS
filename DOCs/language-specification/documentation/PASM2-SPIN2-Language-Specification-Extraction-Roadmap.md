# PNut-TS - Language Specification Extraction Roadmap
A joint project between Chip Gracey and Stephen M Moraco.

![Project Maintenance][maintenance-shield]

[![License][license-shield]](../../../LICENSE)

[![Release][Release-shield]](https://github.com/ironsheep/PNut-TS/releases)

[![GitHub issues][Issues-shield]](https://github.com/ironsheep/PNut-TS/issues)

This page keeps, as history, the 2025 plan for extracting formal PASM2 and Spin2 language specifications from the compiler source. It is the record of a plan, not a description of working tooling. The plan was partly carried out, the extraction pipeline it produced is broken and unmaintained, and we are not scheduling more of it. What exists today is described, with what we checked, in the [package README](../README.md#status).

## Table of Contents

On this Page:

- [What the plan proposed](#what-the-plan-proposed) - the four phases
- [Where the language lives in the source](#where-the-language-lives-in-the-source) - the tables a future extractor would read
- [What was built](#what-was-built) - each planned deliverable and its state
- [How to Contribute](#how-to-contribute)

Additional pages:

- [Language Specification Package](../README.md) - what was built and its current state
- [IDE Integration](../ide-integration/README.md) - the editor files
- [PNut-TS Documentation](../../README.md) - the rest of the documentation

## What the plan proposed

The compiler already carries a complete description of both languages in its symbol tables and parsing code. The idea was to read those tables and write formal specifications in formats that editors and language servers can use. The plan had four phases:

1. **Core grammar:** tokens and operators, block structure, and control flow, from the element-type and block-type enums.
1. **PASM2 specification:** the instruction set with opcodes and operand formats, the addressing and operand types, and the condition codes and effect flags.
1. **Spin2 specification:** data types and variable declarations, built-in functions and operators, and method declarations and the object system.
1. **Output formats:** a JSON language definition, a language-server definition, and a TextMate grammar.

## Where the language lives in the source

These are the places a language extractor reads today. We cite the names, because the numeric values behind them change from release to release.

| Source | What it holds |
|---|---|
| `src/classes/types.ts`, `eElementType` | the kind of every token: punctuation, blocks, control flow, constants, assembly instructions and effects |
| `src/classes/types.ts`, `eBlockType` | the six blocks: CON, OBJ, VAR, PUB, PRI and DAT |
| `src/classes/types.ts`, `eValueType` | directive codes, assembly condition codes (`if_always`, `if_c`, `if_z` and the rest) and the operand formats (`operand_ds`, `operand_du` and the rest) |
| `src/classes/types.ts`, `eOperationType` | the operators |
| `src/classes/types.ts`, `eByteCode` and `eFlexcode` | the interpreter bytecodes (`bc_*`) and the inline-call codes (`fc_*`) |
| `src/classes/parseUtils.ts`, `SYMBOLS` and `SYMBOLS_V43` through `SYMBOLS_V53` | the keyword, function and constant names, with the version that introduced each group |
| `src/classes/parseUtils.ts`, `asmcodeValues` | one entry per PASM2 instruction (359 today): the opcode bits, the allowed effects and the operand format |
| `src/classes/parseUtils.ts`, `eAsmcode` | the instruction identifiers the `asmcodeValues` map is keyed by |
| `src/classes/parseUtils.ts`, `automatic_symbols` | the built-in symbol table: instructions, condition-code names, and the effects `WC`, `WZ`, `WCZ`, `ANDC`, `ANDZ`, `ORC`, `ORZ`, `XORC` and `XORZ` |

Two things in the original plan's code samples no longer hold. The numeric enum values it quoted have moved (it gave `type_asm_inst` as 75, and it is 76 now). And it showed `WC` as `0b01` and `WZ` as `0b10`, where the compiler's values are `WC` = `0b10` and `WZ` = `0b01`.

## What was built

| Planned deliverable | State |
|---|---|
| A PASM2 language specification in JSON | Built as **PASM2-Instruction-Database.json** and **PASM2-Condition-Codes.json** in [databases/](../databases/) |
| A Spin2 language specification in JSON | Built as **SPIN2-Language-Specification.json** in [databases/](../databases/) |
| A TextMate grammar for Spin2 | Built as **spin2.tmGrammar.json**, with known problems listed on the [IDE Integration](../ide-integration/README.md#known-gaps) page |
| Code-completion definitions | Built as **spin2-completion.json** and as the completion list inside **spin2-language-server.json** |
| A TextMate grammar for PASM2 on its own | Not built. The Spin2 grammar carries the mnemonics. |
| A language-server implementation | Not built. **spin2-language-server.json** is a definition file, not a server. |
| A formal EBNF grammar and a human-readable language reference | Not built. No such files are in the repository. |
| A standalone lexer, parser, instruction-set module and semantic analyzer | Not built. |
| Extraction scripts that keep the specifications in step with the compiler | Written, but two of five cannot run and none is wired into the build or the release. See [The extraction scripts](../README.md#the-extraction-scripts). |

The plan also set out success metrics: complete coverage of instructions and keywords, binary-identical encodings against the compiler, syntax examples that compile, and regression tests for the specification. We have not measured any of them. The only two checks we have are the instruction count (359 databased, 359 in the compiler) and **audit-conditions.js**, which confirms the 16 condition codes. Both are described in the package README.

## How to Contribute

This is a project supporting our P2 Development Community. Please feel free to contribute to this project. You can contribute in the following ways:

- File **Feature Requests** or **Issues** (describing things you are seeing while using our code) at the [Project Issue Tracking Page](https://github.com/ironsheep/PNut-TS/issues)
- Fork this repo and then add your code to it. Finally, create a Pull Request to contribute your code back to this repository for inclusion with the projects code. See [Preparing a pull request](../../../BUILD-RUN.md#preparing-a-pull-request)

---

> If you like my work and/or this has helped you in some way then feel free to help me out for a couple of :coffee:'s or :pizza: slices!
>
> [![coffee](https://www.buymeacoffee.com/assets/img/custom_images/black_img.png)](https://www.buymeacoffee.com/ironsheep) &nbsp;&nbsp; -OR- &nbsp;&nbsp; [![Patreon](../../images/patreon.png)](https://www.patreon.com/IronSheep?fan_landing=true)[Patreon.com/IronSheep](https://www.patreon.com/IronSheep?fan_landing=true)

---

## Disclaimer and Legal

Parallax, Propeller Spin, and the Parallax and Propeller Hat logos are trademarks of Parallax Inc., dba Parallax Semiconductor

---

## License

Licensed under the MIT License.

Follow these links for more information:

### [Copyright](../../../copyright) | [License](../../../LICENSE)

[maintenance-shield]: https://img.shields.io/badge/maintainer-stephen%40ironsheep%2ebiz-blue.svg?style=for-the-badge

[license-shield]: https://img.shields.io/badge/License-MIT-yellow.svg

[Release-shield]: https://img.shields.io/github/release/ironsheep/PNut-TS/all.svg

[Issues-shield]: https://img.shields.io/github/issues/ironsheep/PNut-TS.svg
