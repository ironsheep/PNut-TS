# PNut-TS - Spin2/PASM2 IDE Integration
A joint project between Chip Gracey and Stephen M Moraco.

![Project Maintenance][maintenance-shield]

[![License][license-shield]](../../../LICENSE)

[![Release][Release-shield]](https://github.com/ironsheep/PNut-TS/releases)

[![GitHub issues][Issues-shield]](https://github.com/ironsheep/PNut-TS/issues)

This folder holds four JSON files for Spin2 and PASM2 editor tooling, generated from the language databases in 2025. They are a snapshot, we have not loaded them in an editor, and the list of problems we found by reading them is under [Known gaps](#known-gaps). Read the package's [Status](../README.md#status) section first.

## Table of Contents

On this Page:

- [Package Contents](#package-contents) - the four files and what each holds
- [Known gaps](#known-gaps) - what we found wrong by reading the files
- [Using the files in VS Code](#using-the-files-in-vs-code) - the template and the grammar
- [Using the completion data](#using-the-completion-data) - the language-server file
- [Regenerating the files](#regenerating-the-files) - why you can't, today
- [How to Contribute](#how-to-contribute)

Additional pages:

- [Language Specification Package](../README.md) - the databases these files come from, and their status
- [Missing effects request](../REQUESTS/PNUT-TS-MISSING-EFFECTS.md) - the effect-flag rules the compiler enforces
- [PNut-TS Documentation](../../README.md) - the rest of the documentation

## Package Contents

The databases these files were generated from live one directory up, in [databases/](../databases/). This folder holds only the editor files:

| Filename | Purpose | Description |
|---|---|---|
| **spin2.tmGrammar.json** | Syntax highlighting | A TextMate grammar (scope name `source.spin2`, 173 lines) with rules for comments, strings, numbers, blocks, keywords, assembly and operators. |
| **spin2-language-server.json** | Language-server definition | The `languageId`, file extension, a `configuration` block (comments, brackets, auto-closing and surrounding pairs) and a flat `completionItems` list of 522 items (3779 lines). |
| **spin2-completion.json** | Completion database | Completion records with `label`, `detail`, `category`, `insertText` and `examples`: 526 items in 5685 lines, grouped as `spin2.keywords`, `spin2.operators`, `spin2.functions`, `pasm2.instructions`, `pasm2.conditionCodes` and `pasm2.effectFlags`. |
| **vscode-extension-package.json** | VS Code template | A `package.json` template that registers the `spin2` language for `.spin2` files and points at `./syntaxes/spin2.tmGrammar.json`. |

The generator wrote a second, identical copy of the four files into [../DOCs/ide-integration/](../DOCs/ide-integration/). This folder is the one to use.

## Known gaps

We found these by reading the files and the databases. We did not run the grammar in an editor, so the first three are what the text says, not what an editor was seen to do.

- **The grammar's regular expressions are over-escaped.** The JSON stores them with doubled backslashes: the line-comment rule is `"(\\\\'.*$)"`, which decodes to the regular expression `(\\'.*$)`, a literal backslash followed by an apostrophe. The block, string, number and keyword rules (`\\\\b(CON|DAT|...)\\\\b`) have the same doubling. Expect them not to match what they were written to match.
- **The condition-code rule is empty.** The assembly condition rule (`keyword.control.conditional.assembly.spin2`) has the pattern `\\\\b()\\\\b`, with nothing between the parentheses.
- **No rule is case-insensitive.** The keyword, block and mnemonic names are uppercase only, and the grammar contains no `(?i)` flag. The compiler upper-cases a symbol before it looks it up (`spinElementizer.ts`), so source written in lowercase is valid.
- **There are no condition codes in the completion database.** `pasm2.conditionCodes` in **spin2-completion.json** is an empty array.
- **Directives, registers and debug commands have no completion groups.** The databases hold 8 directives, 25 registers and 23 debug commands, but **spin2-completion.json** has no group for them.
- **The language-server file is not a language server.** It is a configuration block and a list of completion items. It has no hover text, symbol data or scope information.
- **The VS Code template is incomplete.** It names `./language-configuration.json`, which is not in this folder. The `configuration` block in **spin2-language-server.json** holds the same kind of data and can be copied out into that file.

## Using the files in VS Code

1. Create a new extension with `yo code`, choosing "New Language Support".
1. Copy **spin2.tmGrammar.json** into the extension's `syntaxes/` folder.
1. Use **vscode-extension-package.json** as the template for the extension's `package.json`.
1. Create the `language-configuration.json` the template names. The `configuration` block in **spin2-language-server.json** has the comment, bracket and auto-closing settings:

```json
{
  "comments": {
    "lineComment": "'",
    "blockComment": ["{", "}"]
  },
  "brackets": [["(", ")"], ["[", "]"], ["{", "}"]],
  "autoClosingPairs": [
    {"open": "(", "close": ")"},
    {"open": "[", "close": "]"},
    {"open": "{", "close": "}"},
    {"open": "\"", "close": "\""}
  ]
}
```

Any other editor that reads TextMate grammars can load **spin2.tmGrammar.json** the same way. We haven't tried any, so we don't list them.

## Using the completion data

**spin2-language-server.json** has a top-level `completionItems` array. Each item carries a `label`, a `kind`, a `detail`, a `documentation` string and an `insertText`:

```typescript
import * as fs from 'fs';

const lsp = JSON.parse(fs.readFileSync('spin2-language-server.json', 'utf-8'));

function provideCompletions(prefix: string) {
  return lsp.completionItems.filter((item: { label: string }) =>
    item.label.toLowerCase().startsWith(prefix.toLowerCase())
  );
}
```

**spin2-completion.json** carries the same kind of data plus `examples`, grouped as listed under [Package Contents](#package-contents). Its `metadata.generatedAt` is 2025-09-13.

## Regenerating the files

**generate-ide-formats.ts** writes these files from the two databases, but it writes them to `../DOCs/ide-integration/` (relative to the script), not to this folder. The databases are themselves a 2025 snapshot, and two of the extractors that feed them cannot run. [The extraction scripts](../README.md#the-extraction-scripts) section of the package README has the details.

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
