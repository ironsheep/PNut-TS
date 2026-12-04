# PNut-TS - Porting Guide
A joint project between Chip Gracey and Stephen M Moraco.

![Project Maintenance][maintenance-shield]

[![License][license-shield]](LICENSE)

![NodeJS][node-badge]

[![Release][Release-shield]](https://github.com/ironsheep/PNut-TS/releases)

[![GitHub issues][Issues-shield]](https://github.com/ironsheep/PNut-TS/issues)

PNut-TS compiles everything PNut compiles and produces the same output. It also accepts some source that PNut rejects. On this page you'll learn every such case we know of, so you can keep your code buildable under both compilers if you need to.

**A source that builds under PNut-TS is not guaranteed to build under PNut.** If you share code with PNut users, check it against this page, or build it with PNut as well.

## Table of Contents

On this Page:

- [Limits PNut has and PNut-TS does not](#limits-pnut-has-and-pnut-ts-does-not) - source past these limits compiles here
- [Language differences](#language-differences) - what PNut-TS accepts that PNut does not
- [Source file encodings](#source-file-encodings) - byte-order marks and UTF-16
- [Limits that are the same in both](#limits-that-are-the-same-in-both) - no special care needed
- [Diagnostics](#diagnostics) - errors PNut reports without a message
- [How to Contribute](#how-to-contribute)

Additional pages:

- [PNut-TS README](README.md) - what PNut-TS is and how to install it
- [PNut-TS Command Line](CommandLine.md) - every option the compiler takes
- [PNut-TS Preprocessor](Preprocessor.md) - the directives and substitution rules
- [PNut-TS ChangeLog](CHANGELOG.md) - history of releases

## Limits PNut has and PNut-TS does not

Source past one of these limits compiles under PNut-TS. PNut stops with the message shown.

| What | PNut's limit | PNut's message |
| --- | --- | --- |
| Nested blocks (`IF`, `CASE`, `CASE_FAST`, `REPEAT`, `LOOKUP`, `LOOKDOWN`; the method body is not counted) | 16 levels | `Limit of 16 nested blocks exceeded` |
| Block stack (each `IF` uses 272 entries, so this stops most `IF` nesting before the limit above) | 4,096 entries | `Blocknest stack overflow` |
| Pending values in a constant expression | 16 | `Expression is too complex` |
| Unique files named by `FILE` in `DAT` | 255 | `Limit of 32 unique DAT files exceeded` (the message says 32; the limit is 255) |
| Symbols in the main symbol table | about 15,400 short names; long names use it up sooner | `Symbol table is full` |
| Preprocessor conditional nesting | 8 levels | `Limit of 8 nested #IFDEF/#IFNDEFs exceeded` |

### How far PNut-TS goes

PNut-TS sets no number for these, but extremely deep source can still run out of the compiler's own call stack. It then stops with `Maximum call stack size exceeded`, on the line it reached. Expect that at a few hundred nested parentheses in an expression, and at a thousand or more nested blocks. Very deep block nesting also compiles slowly: 500 levels took under 30 seconds in our tests, and 700 took over a minute.

## Language differences

| What | PNut | PNut-TS |
| --- | --- | --- |
| A `.spin2` extension in an `OBJ` file name, such as `"child.spin2"` | Always adds `.spin2`, so it looks for `child.spin2.spin2` and fails | Accepts it |
| Preprocessor directives | `#define`, `#undef`, `#ifdef`, `#ifndef`, `#elseifdef`, `#elseifndef`, `#else`, `#endif` | Those, plus `#error`, `#warn`, `#include` and `#pragma`. See [Preprocessor](Preprocessor.md) |
| A value after the name in `#define`, such as `#define SPEED 5` | `#define` takes the symbol alone, so anything after it stops with `Expected end of line` | Takes the value and substitutes it into your text, whole words in any case, inside strings too. See [How Substitution Works](Preprocessor.md#how-substitution-works) |

To keep a source buildable under both compilers, write `OBJ` names without the extension, and use only the directives PNut has, each with its symbol alone.

## Source file encodings

PNut reads your source as plain bytes. It has no byte-order-mark or UTF-16 handling. PNut-TS decides the encoding from the start of the file:

| What | PNut | PNut-TS |
| --- | --- | --- |
| A UTF-8 byte-order mark (`EF BB BF`) at the start of a file | Stops with `Unrecognized character` at line 1 | Drops the mark and reads the rest |
| A UTF-16 file starting with a byte-order mark (`FF FE` for little-endian, `FE FF` for big-endian) | Reads the bytes as they are, so the text in the file is not what it compiles | Decodes the file as UTF-16 |
| A little-endian UTF-16 file with no mark | Reads the bytes as they are | Recognizes it when the first 512 bytes look like ASCII text in UTF-16, and decodes it |

Any other file is read one byte per character, in both compilers, so a byte above `$7F` inside a string is stored as that same byte. A NUL byte in a file that is not UTF-16 stops PNut-TS with `File contains NUL bytes at line N`, naming the line of the first one.

To keep a source buildable under both compilers, save it as plain 8-bit text with no byte-order mark.

## Limits that are the same in both

PNut-TS stops at the same point as PNut for these, so they need no special care when porting:

| What | Limit |
| --- | --- |
| `PUB` and `PRI` methods in one object | 1,024 |
| Object nesting, counting the top file | 16 levels |
| `OBJ` file name | 32 characters are used, in both compilers; anything longer is ignored, so `"a_very_long_name…"` looks for the file named by its first 32 characters |
| `DEBUG` data, after the compiler packs it | 10,752 bytes |
| `OBJ` instances | 1,024 |
| Unique files named in `OBJ` | 255. Both compilers report `Limit of 32 unique objects exceeded` at the 256th file: that is PNut's text, kept for parity, and its 32 is not the limit |
| `PUB` and `CON` names exported by one object | 64 KB of list space; a source with many `CON` symbols reaches this first, so the symbol table limit above applies mainly to other symbols |
| `STRUCT` definitions | 4,096, and 128 KB of definition data |
| `DAT` symbols | 10,000 |
| Symbol name | 30 characters |

## Diagnostics

For a few errors raised outside its compile pass, PNut's command-line tool writes no message text: the build fails, but it doesn't say why. PNut-TS reports a message and a line for the same failures, including `Object nesting exceeds 16 levels - illegal circular reference may exist` and `Cannot find <name>.spin2`.

## How to Contribute

This is a project supporting our P2 Development Community. Please feel free to contribute to this project. You can contribute in the following ways:

- File **Feature Requests** or **Issues** (describing things you are seeing while using our code) at the [Project Issue Tracking Page](https://github.com/ironsheep/PNut-TS/issues)
- Fork this repo and then add your code to it. Finally, create a Pull Request to contribute your code back to this repository for inclusion with the projects code. See the repository on [GitHub](https://github.com/ironsheep/PNut-TS)

---

> If you like my work and/or this has helped you in some way then feel free to help me out for a couple of :coffee:'s or :pizza: slices!
>
> [![coffee](https://www.buymeacoffee.com/assets/img/custom_images/black_img.png)](https://www.buymeacoffee.com/ironsheep) &nbsp;&nbsp; -OR- &nbsp;&nbsp; [Patreon.com/IronSheep](https://www.patreon.com/IronSheep?fan_landing=true)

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
