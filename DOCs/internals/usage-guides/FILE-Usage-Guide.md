# PNut-TS - FILE Directive Usage Guide
A joint project between Chip Gracey and Stephen M Moraco.

![Project Maintenance][maintenance-shield]

[![License][license-shield]](../../../LICENSE)

[![Release][Release-shield]](https://github.com/ironsheep/PNut-TS/releases)

[![GitHub issues][Issues-shield]](https://github.com/ironsheep/PNut-TS/issues)

On this page you'll learn how to embed the raw bytes of an external file in a `DAT` block with `FILE`, where the compiler looks for that file, and which limits and error messages apply. Every claim here was checked against the compiler source (`src/classes/spinResolver.ts`, `src/classes/spinFiles.ts`, `src/classes/compiler.ts`, `src/utils/files.ts`) and, where it can be run, compiled.

## Table of Contents

On this Page:

- [Overview](#overview) - what `FILE` does and what it is used for
- [Syntax](#syntax) - the directive and its parts
- [Examples](#examples) - labelled, unlabelled, and reading the data back
- [Where the Compiler Looks for the File](#where-the-compiler-looks-for-the-file) - the search order
- [Filename Rules](#filename-rules) - characters, length, case
- [Limits](#limits) - file count, size, cog and hub space
- [How Each Object Gets its Own FILE Data](#how-each-object-gets-its-own-file-data) - child objects and the parent image
- [Files that are Empty, Odd or Unreadable](#files-that-are-empty-odd-or-unreadable) - what is placed and what is reported
- [Alignment and ORG](#alignment-and-org) - where the bytes land
- [Using FILE Data with DEBUG](#using-file-data-with-debug) - sending a blob to a bitmap window
- [Error Messages](#error-messages) - the exact text
- [Comparison with OBJ](#comparison-with-obj) - the two ways a `.spin2` build pulls in another file
- [How to Contribute](#how-to-contribute)

Additional pages:

- [Addressing Usage Guide](Addressing-Usage-Guide.md) - what `@` returns for DAT labels
- [ORG Directives Usage Guide](ORG-Directives-Usage-Guide.md) - `ORG`, `ORGH` and the cog and hub limits
- [Data Packing and Alignment Guide](Data-Packing-Alignment-Guide.md) - `ALIGNW` and `ALIGNL`
- [Porting Guide](../../../Porting.md) - what PNut-TS accepts that PNut does not
- [PNut-TS documentation index](../../README.md) - the rest of the documentation

## Overview

`FILE` appears in a `DAT` block and copies the bytes of an external file into the object image, unchanged, at the point where the directive sits. Typical uses:

- font data
- firmware blobs
- image data
- lookup tables
- anything else you want in hub memory without typing it in as `BYTE` lines

The bytes are copied at compile time, so the file has to be present when you compile and is not needed when the program runs.

## Syntax

```spin2
DAT
  label  FILE  "filename"
```

| Part | Required | Description |
|------|----------|-------------|
| `label` | No | A symbol for the address of the first byte. The label is a byte-sized DAT symbol, so `@label` gives the hub address of the data |
| `FILE` | Yes | The keyword (case-insensitive) |
| `"filename"` | Yes | The file name in double quotes. Several strings or character codes separated by commas are joined into one name, so `FILE "da","ta.bin"` names `data.bin` |

`FILE` takes no size prefix. It always places bytes, so you do not write `BYTE` in front of it.

## Examples

### Labelled

```spin2
DAT
font        file    "p2font16"           ' font data with a label
image1      file    "bird_lut1.bmp"      ' bitmap with a label
firmware    file    "device_fw.dat"      ' firmware blob
```

### Unlabelled

```spin2
DAT
    FILE  "vl53l5cx_mm1_1_fw.dat"        ' bytes only, no way to point at them
```

### Reading the Data Back

An end label placed right after the `FILE` line gives you the size of the file. Hub addresses are not constants, so take the difference in a method. A `CON` line such as `DATA_SIZE = @myDataEnd - @myData` stops with `Undefined symbol`:

```spin2
DAT
myData      file    "lookup_table.bin"
myDataEnd

PUB GetDataPtr() : p
  p := @myData                           ' pointer to the file data

PUB GetDataSize() : n
  n := @myDataEnd - @myData              ' size of the file data, worked out when the method runs
```

Here are a few typical uses. Each one is a complete block, and each needs its data file next to the source when you compile.

```spin2
DAT
font        file    "p2font16"            ' 16-pixel font data

PUB DrawChar(ch) : pGlyph
  pGlyph := @font + (ch * 16)             ' address of the character's rows
```

```spin2
DAT
defaultConfig   file    "defaults.bin"
defaultConfigEnd

PUB LoadDefaults(pDest)
  BYTEMOVE(pDest, @defaultConfig, @defaultConfigEnd - @defaultConfig)
```

```spin2
DAT
sinTable    file    "sine_table.bin"      ' pre-computed sine values, one long each

PUB GetSine(angle) : v
  v := LONG[@sinTable][angle & $FF]
```

## Where the Compiler Looks for the File

The compiler tries three places, in this order, and stops at the first file it finds:

1. **The folder of the top-level file** - the file you named on the command line.
2. **The library folder** - `./lib`, which is relative to the folder you ran `pnut-ts` from (not to the compiler's own folder, and not to the source file).
3. **The `-I` folders** - in the order you gave them on the command line.

**NOTE:** *The folder you ran the compiler from is not searched. It only matters through `./lib` and through relative `-I` names.*

A `FILE` inside a child object is searched for the same way: step 1 is still the folder of the top-level file, not the folder the child lives in. This is useful for a library object shared by several applications. The same `FILE "blob.dat"` in the shared object picks up each application's own `blob.dat`, because each application is a different top-level file. The object cache (`-C`) puts the top-level folder in its key and records the contents of every `FILE` blob, so a cached object is not served to an application whose blob differs.

A relative `-I` name is resolved against the folder you ran `pnut-ts` from, and an `-I` folder that does not exist is dropped without a message. The `OBJ` search for child `.spin2` files follows the same three steps.

Given this layout:

```text
project/
  src/
    main.spin2
    local.bin
    data/
      font.bin
  lib/
    shared_data.bin
```

and this build, run from `project/`:

```bash
# run from project/: ./lib is project/lib, and -I src/data is project/src/data
pnut-ts -I src/data src/main.spin2
```

these lines in `main.spin2` all resolve:

```spin2
DAT
  font1   file  "font.bin"          ' found through -I src/data
  shared  file  "shared_data.bin"   ' found in ./lib
  local   file  "local.bin"         ' found next to main.spin2
```

## Filename Rules

- Allowed characters are the printable ASCII range `$20` to `$7E`, except `/ : * ? " < > |`. Because `/` is not allowed, a `FILE` name cannot carry a folder path. Put the folder on the search path instead.
- The name may be at most **253** characters. A longer name stops with `Filename too long`.
- Duplicate detection ignores case, so `"Data.bin"` and `"data.bin"` in one object count as the same file. Finding the file on disk does not ignore case. It follows the file system of the machine you compile on, so `FILE "mixed.bin"` does not find `Mixed.bin` on Linux.

## Limits

### Number of Files

One object may name up to **255** different files in its `DAT` blocks. The count is per object, it is separate from the `OBJ` file count, and a file named twice in one object counts once.

PNut stops at the 256th file with `Limit of 32 unique DAT files exceeded` (the message says 32, the limit is 255). PNut-TS does not enforce this limit, so a source that names more than 255 files builds here and fails under PNut. This is listed in the [Porting Guide](../../../Porting.md).

### Size and Space

The data lands in the object image, so the space around it decides how much fits:

| Where the `FILE` sits | Limit | Error |
|-----------------------|-------|-------|
| Hub mode (the default in `DAT`, and after `ORGH`) | The `ORGH` limit, which defaults to `$100000` (1 MB, the compiler's object ceiling) | `Hub address exceeds limit (m371)` |
| Cog or LUT mode (after `ORG`) | The `ORG` limit: `$1F8` longs for a bare `ORG`, `$200` for `ORG` below `$200`, `$400` from `$200` up, or the limit you gave after the comma | `Cog address exceeds limit (m112)` |

The P2 itself has 512 KB of hub RAM, so a file that passes the compiler's 1 MB ceiling can still be too big to run. The compiler does not check the 512 KB figure here.

## How Each Object Gets its Own FILE Data

Each object is compiled against its own list of `FILE` data. The compiler empties the shared `FILE` data table before it compiles each object (`datFileData.clear()` in `compiler.ts`, release 1.55.13). A child object's `FILE` data stays in that child's image. It no longer leaks into the `FILE` data its parent is compiled against.

You can check this with a child that names `c.bin` and a parent that names `p.bin`: the parent's image carries `p.bin` once and the child's bytes once, inside the child's own image.

```spin2
{ child.spin2 }
DAT
cd      file    "c.bin"

PUB get() : r
  r := @cd
```

```spin2
{ parent.spin2 }
OBJ
  ch : "child"

DAT
pd      file    "p.bin"

PUB main()
  ch.get()
```

## Files that are Empty, Odd or Unreadable

- **An empty file** is placed as zero bytes. The label still exists and an end label right after it gives a size of 0.
- **A file whose content begins with the characters `XY$$ZZY`** is placed like any other. Before 1.55.13 the loader used that text as its own failure marker, so such a file was taken as missing and left out of the image with no error. The loader now returns the bytes, or nothing when the read failed, and every byte sequence it returns is file content (`loadFileAsUint8Array` in `src/utils/files.ts`).
- **A file that is found but cannot be read** (a folder with that name is one case) stops the compile with `Unable to read DAT file [name]`. The line number in that message is not the line of the `FILE` directive.
- **A file that is not found** stops the compile with `DAT file not found [name] (preload)`, at the `FILE` line.

## Alignment and ORG

`FILE` data is byte data. Nothing is padded before it, so the first byte lands at the current offset in the `DAT` block. If the data will be read as words or longs, align first:

```spin2
DAT
            ALIGNL                        ' align to a long boundary
fontData    file    "p2font16"

            ALIGNW                        ' align to a word boundary
tableData   file    "lookup.bin"
```

`FILE` follows the current addressing mode. Under `ORG` the bytes count against the cog limit above. Under `ORGH` they count against the hub limit:

```spin2
DAT
            ORG     0                     ' cog address space
            nop

            ORGH                          ' back to hub space
tableData   file    "table.bin"           ' placed in hub RAM
```

## Using FILE Data with DEBUG

A `FILE` label is an ordinary hub address, so you can hand the bytes to a debug window. This sends a 64-byte raw 8 x 8 image to a bitmap window (compile it with `-d`). Debug strings use single quotes:

```spin2
DAT
sprite      file    "sprite.bin"          ' 64 bytes, one byte per pixel

PUB ShowSprite()
  debug(`bitmap a title 'Sprite' size 8 8 lut8)
  debug(`a `UDEC_BYTE_ARRAY(@sprite, 64))
```

## Error Messages

| Error | Cause |
|-------|-------|
| `Invalid filename, use "FilenameInQuotes"` | The name is not in quotes |
| `Invalid filename character` | The name has a character outside `$20` to `$7E`, or one of `/ : * ? " < > \|` |
| `Filename too long` | The name is longer than 253 characters |
| `DAT file not found [name] (preload)` | The file is not in any of the three places |
| `Unable to read DAT file [name]` | The file was found but could not be read |
| `Hub address exceeds limit (m371)` | The data does not fit under the hub limit |
| `Cog address exceeds limit (m112)` | The data does not fit under the cog limit |

## Comparison with OBJ

| Feature | `FILE` | `OBJ` |
|---------|--------|-------|
| Purpose | Include raw bytes | Include another compiled `.spin2` object |
| Block | `DAT` only | `OBJ` block |
| Folders searched | Top-level folder, `./lib`, `-I` folders | The same three, in the same order |
| Label | Hub address of the data | Object reference |
| Limit on unique files | 255 per object, not enforced by PNut-TS | 255; the 256th stops with `Limit of 32 unique DAT files exceeded` (the message says 32) |

## How to Contribute

This is a project supporting our P2 Development Community. Please feel free to contribute to this project. You can contribute in the following ways:

- File **Feature Requests** or **Issues** (describing things you are seeing while using our code) at the [Project Issue Tracking Page](https://github.com/ironsheep/PNut-TS/issues)
- Fork this repo and then add your code to it. Finally, create a Pull Request to contribute your code back to this repository for inclusion with the projects code. See [Preparing a pull request](../../../BUILD-RUN.md#preparing-a-pull-request)

---

> If you find this kind of written explanation useful, helpful I would be honored by your helping me out for a couple of :coffee:'s or :pizza: slices -or- you can support my efforts by contributing at my Patreon site!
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
