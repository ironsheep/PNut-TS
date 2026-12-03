# PNut-TS - Data Packing and Alignment Guide
A joint project between Chip Gracey and Stephen M Moraco.

![Project Maintenance][maintenance-shield]

[![License][license-shield]](../../../LICENSE)

[![Release][Release-shield]](https://github.com/ironsheep/PNut-TS/releases)

[![GitHub issues][Issues-shield]](https://github.com/ironsheep/PNut-TS/issues)

On this page you'll learn how PNut-TS packs the data you declare in `VAR` blocks, `DAT` blocks and method local variables for the Parallax Propeller 2 (P2), where it adds padding on its own, and how `ALIGNW` and `ALIGNL` let you control the rest. The offsets below were checked with the compiler's `-m` map and against `src/classes/spinResolver.ts` (`compile_var_blocks()`, `compile_dat_blocks()`, `compilePubPriBlocks()`).

## Table of Contents

On this Page:

- [Overview](#overview) - sequential packing, and the two automatic exceptions
- [Basic Usage](#basic-usage) - a `VAR` example you can check with `-m`
- [VAR Blocks](#var-blocks) - packing, STRUCT members, several blocks, and the end padding
- [DAT Blocks](#dat-blocks) - data, and instructions under `ORG` and `ORGH`
- [Local Variables](#local-variables) - packing and the whole-long frame
- [ALIGNW and ALIGNL](#alignw-and-alignl) - what they do and where they work
- [Patterns](#patterns) - layouts that need an explicit alignment
- [Anti-patterns](#anti-patterns) - three ways the arithmetic goes wrong
- [Summary Tables](#summary-tables)
- [How to Contribute](#how-to-contribute)

Additional pages:

- [ORG Directives Usage Guide](ORG-Directives-Usage-Guide.md) - `ORG`, `ORGH`, `ORGF` and the cog, LUT and hub addressing they select
- [RES, FIT and END Usage Guide](RES-FIT-END-Usage-Guide.md) - the other PASM2 directives that interact with cog addressing
- [STRUCT Usage Guide](STRUCT-Usage-Guide.md) - declaring STRUCT types and their own field layout
- [BYTE, WORD, LONG Usage Guide](BYTE-WORD-LONG-Usage-Guide.md) - the size specifiers, including the comma-list rules
- [Addressing Usage Guide](Addressing-Usage-Guide.md) - what `@` and `@@` return for `VAR`, `DAT` and local symbols
- [PNut-TS documentation index](../../README.md) - the rest of the documentation

## Overview

Spin2 and PASM2 pack `BYTE`, `WORD` and `LONG` data **sequentially, with no automatic alignment to natural boundaries**. Unlike C, a `WORD` or `LONG` declaration does not make the compiler insert padding before it. It lands at whatever offset follows the previous item.

There are exactly two automatic exceptions, and you cannot turn either off:

- **`VAR` block end padding.** After the last `VAR` block of an object, the compiler advances to the next long boundary (`alignVar(0b11)` at the end of `compile_var_blocks()`). That is what makes every object instance's `VAR` data start on a long boundary.
- **PASM2 instructions in cog or LUT (`ORG`) code.** Every instruction is preceded by padding up to the next long boundary of the **cog address** (`advanceToNextCogLong()`). Under `ORGH` (hub) code, instructions pack exactly like data.

Everywhere else, packing is sequential: `BYTE`/`WORD`/`LONG` data in `VAR`, data in `DAT` (including `ORGH` data and instructions), and method local variables. Use `ALIGNW` (to the next even offset) or `ALIGNL` (to the next multiple of 4) where you need control.

| Declaration context | Auto-alignment | `ALIGNW`/`ALIGNL` available |
|---|---|---|
| `VAR` block, each item | No | Yes |
| `VAR` block, end of the last block | Yes, to a long | Not applicable |
| `DAT` data (`BYTE`/`WORD`/`LONG`) | No | Yes |
| `DAT` instructions under `ORG` (cog or LUT) | Yes, to a long, before each instruction | Yes |
| `DAT` instructions under `ORGH` (hub) | No | Yes |
| Method local variables | No (the frame is rounded up to whole longs at the end) | Yes |

## Basic Usage

```spin2
VAR
  BYTE  v1        ' offset $04 (VAR space starts at 4, after the object pointer slot)
  BYTE  v2        ' offset $05, right after v1
  WORD  w1        ' offset $06, the next even offset by coincidence
  LONG  l1        ' offset $08, long-aligned here only by coincidence

PUB main()
  v1 := 0
```

Compile it with `-m` and the map's VAR section lists exactly those four offsets (`+$00004`, `+$00005`, `+$00006`, `+$00008`). Nothing moves a later item to a rounder address. A `BYTE` followed by a `LONG` puts the `LONG` at `$05`, one byte after the first item, not at `$08`.

## VAR Blocks

`VAR` space starts at offset `$04`. The first long (`$00` to `$03`) is reserved. The compiler's own comment says it is "to accommodate long pointer to object".

```spin2
VAR
  BYTE  status
  WORD  sensorValue
  LONG  timestamp
  BYTE  flags
```

`status` is at `$04`, `sensorValue` at `$05`, `timestamp` at `$07` and `flags` at `$0B`. Each item lands right after the declared size of the one before.

`STRUCT` members pack the same way. A `STRUCT`'s fields are laid out by the structure's own declaration, but the structure as a whole starts wherever the previous `VAR` item ended. A `BYTE` followed by a six-byte structure puts the structure at `$05` (`{Spin2_v45}` is needed for `STRUCT` itself):

```spin2
{Spin2_v45}
CON
  STRUCT pair(WORD lo, LONG hi)

VAR
  BYTE  b           ' $04
  pair  p           ' $05, six bytes: nothing pushes it to a boundary
  BYTE  c           ' $0B

PUB main()
  b := 0
```

Several `VAR` blocks in one file behave as one: the first item of a later block follows the last item of the block before it, with no boundary between them.

### End Padding

After the last `VAR` block, the compiler pads to the next long boundary, so the next object instance starts aligned:

```spin2
VAR
  BYTE  b1        ' offset $04
  BYTE  b2        ' offset $05
                  ' the compiler pads $06 and $07 to reach $08

PUB main()
  b1 := 0
```

The total `VAR` size is 8 bytes, and that count includes the reserved first long. This padding is the only implicit alignment inside `VAR`, and it happens once, after every item of every `VAR` block.

## DAT Blocks

### Data

```spin2
DAT
myByte    BYTE    $AA           ' offset 0 in the DAT block
myWord    WORD    $BBCC         ' offset 1, not word-aligned
myLong    LONG    $DDEEFF00     ' offset 3, not long-aligned
```

`DAT` data packs like `VAR` data: sequential, no automatic alignment, in both the `ORG` and the `ORGH` parts of the block.

### Instructions under ORG and ORGH

Under `ORG` (cog or LUT code) every instruction is preceded by padding to the next long boundary, whether you asked or not. The boundary is counted from the **cog address** the `ORG` set up:

```spin2
DAT
            ORG     0                   ' cog (or LUT) code
dataByte    BYTE    $FF                 ' offset 0
            ' the compiler pads 3 bytes here, unasked
entry       MOV     PA, #1              ' offset 4, long-aligned
```

In the compiled image `$FF` sits at offset 0 of the code, the three padding bytes follow at offsets 1 to 3, and the `MOV` starts at offset 4.

With `ORGH` the same source shows no padding. The instruction starts at offset 1, right after the byte:

```spin2
DAT
            ORGH                        ' hub code
dataByte    BYTE    $FF                 ' offset 0
entry       MOV     PA, #1              ' offset 1: ORGH never pads
```

If a hub-executed routine needs its entry (or any instruction) on a long boundary, put `ALIGNL` in front of it.

## Local Variables

Locals in a `PUB` or `PRI` method pack sequentially as well. The first local is at offset 0 of the locals (parameters and results take their own long slots ahead of it), and an item lands where the previous one ended:

```spin2
PUB Example() | BYTE a, BYTE b, WORD c, LONG d
  ' a at offset 0
  ' b at offset 1
  ' c at offset 2, which is even only because 1 + 1 = 2
  ' d at offset 4, long-aligned because 2 + 2 = 4
```

The compiler rounds the frame up to whole longs when it allocates it (`(localSize + 3) >> 2` longs in `compilePubPriBlocks()`), so there is padding at the end of the frame. You never see it as an offset, because it follows the last local.

## ALIGNW and ALIGNL

`ALIGNW` pads with zero bytes until the offset is even (`offset & 1 == 0`). `ALIGNL` pads until it is a multiple of 4 (`offset & 3 == 0`). Both work in `VAR` blocks, in `DAT` blocks (under `ORG` or `ORGH`) and in method local-variable lists:

```spin2
VAR
  ALIGNW              ' pad to the next even offset
  ALIGNL              ' pad to the next multiple of 4

DAT
  ALIGNW
  ALIGNL

PUB Method() | ALIGNW WORD x, ALIGNL LONG y
  ' ALIGNW pads before x, ALIGNL pads before y
  x := 1
  y := 2
```

Here is the padding at each step:

```spin2
VAR
  BYTE  v1        ' offset $04
  ALIGNW          ' $05 is odd, so 1 byte of padding
  BYTE  v2        ' offset $06
  ALIGNL          ' $07 is not a multiple of 4, so 1 byte of padding
  BYTE  v3        ' offset $08

PUB main()
  v1 := 0
```

In `DAT` the directives count in the offset of the object image, which is the cog address under `ORG` only when the `ORG` started on a long. After `BYTE $FF`, `ORG 0` and `ALIGNL`, the next instruction still needs one more padding byte to reach its cog long.

`ALIGNW` and `ALIGNL` are not allowed inside inline PASM (`ORG` ... `END` within a method). The compiler stops with `ALIGNW/ALIGNL not allowed within inline assembly code`.

## Patterns

### A VAR Layout You Control

Group same-size fields and align explicitly where a boundary matters:

```spin2
VAR
  ' header fields, tightly packed bytes
  BYTE  type
  BYTE  flags
  BYTE  reserved1
  BYTE  reserved2
  ' offset $08 now, long-aligned only because four bytes were used

  ' main data, explicitly aligned
  ALIGNL
  LONG  timestamp
  LONG  sequence
  WORD  length
  ALIGNL
  LONG  checksum

PUB main()
  type := 0
```

### Aligned DAT Tables

```spin2
DAT
            ALIGNL
sinTable    LONG    0[256]              ' long-aligned table start

            ALIGNW
pixelData   WORD    0[320]              ' word-aligned table start
```

### A Word Table in PASM2 Code

To put a table of `WORD` pointers inside PASM2 code, word-align before the table so every entry lands on an even offset, then long-align after it before the next instruction:

```spin2
DAT
            ORG
start       NOP
            ALIGNW
vectors     WORD    target0, target1, target2
            ALIGNL
target0     NOP
target1     NOP
target2     NOP
```

### Locals with and without Alignment

`ALIGNW` and `ALIGNL` affect only the declaration they precede. Later declarations in the same list are not re-aligned:

```spin2
PUB ExampleAligned() | BYTE a, ALIGNW BYTE b, ALIGNL WORD c, LONG d
  ' a at offset 0
  ' 1 byte of padding (ALIGNW)
  ' b at offset 2
  ' 1 byte of padding (ALIGNL)
  ' c at offset 4
  ' d at offset 6, misaligned: ALIGNL only affected c
```

```spin2
PUB ProcessData() | BYTE status, ALIGNW WORD values[10], ALIGNL LONG result
  ' status at offset 0
  ' 1 byte of padding (ALIGNW)
  ' values at offset 2, 20 bytes (10 words)
  ' 2 bytes of padding (ALIGNL), from offset 22 to 24
  ' result at offset 24
```

## Anti-patterns

### Assuming ORGH Pads Like ORG

```spin2
DAT
            ORGH
dataByte    BYTE    $FF
entry       MOV     PA, #1              ' WRONG assumption: not long-aligned
```

`ORGH` never pads before an instruction, so `entry` is at offset 1, right after `dataByte`. If a hub-exec routine, or anything that jumps to `entry` expecting a long boundary, needs it aligned, say so:

```spin2
DAT
            ORGH
dataByte    BYTE    $FF
            ALIGNL
entry       MOV     PA, #1              ' now at offset 4, long-aligned
```

### Expecting ALIGNL to Fix What Is Already Placed

```spin2
VAR
  LONG  a
  BYTE  b
  ALIGNL       ' pads to the next multiple of 4, but b is already placed
  LONG  c      ' c is long-aligned; b was never re-aligned

PUB main()
  b := 0
```

`ALIGNL` and `ALIGNW` pad the offset *before* the next declaration. They cannot move something already declared. If `b` needed a boundary, the `ALIGNL` had to come before `b`.

### Predicting Total VAR Size by Guessing the Padding

The end padding depends on where the last item lands, and the total also includes the reserved first long:

```spin2
VAR
  BYTE  status          ' $04
  WORD  sensorValue     ' $05
  LONG  timestamp       ' $07
  BYTE  flags           ' $0B

PUB main()
  status := 0
```

The declared sizes add to 8 bytes (1 + 2 + 4 + 1). The last item ends at `$0C`, which is already long-aligned, so the end padding is 0. The total is 12 bytes: 4 reserved plus 8 declared plus 0 padding. Add `ALIGNW` and `ALIGNL` and the arithmetic changes again:

```spin2
VAR
  BYTE  status          ' $04
  ALIGNW
  WORD  sensorValue     ' $06, after 1 byte of ALIGNW padding
  ALIGNL
  LONG  timestamp       ' $08, 0 bytes of ALIGNL padding (already aligned)
  BYTE  flags           ' $0C

PUB main()
  status := 0
```

The last item ends at `$0D`, so 3 bytes of end padding reach `$10`. The total is 16 bytes: 4 reserved, 8 declared, 1 for `ALIGNW`, 0 for `ALIGNL`, 3 at the end. There is no shortcut formula. Work forward one declaration at a time, as the compiler does.

## Summary Tables

| Directive | Effect | Pads until |
|---|---|---|
| `ALIGNW` | Word-align the next item | `offset & 1 == 0` |
| `ALIGNL` | Long-align the next item | `offset & 3 == 0` |

| Context | Starting offset | Per-item alignment | End-of-block alignment |
|---|---|---|---|
| `VAR` block | `$04`, after the reserved long | None | Long, after the last `VAR` block |
| `DAT` data | Continues the object's running offset | None | None |
| `DAT` instructions under `ORG` | Continues the object's running offset | Long, before every instruction | Not applicable |
| `DAT` instructions under `ORGH` | Continues the object's running offset | None | None |
| Method locals | 0 at the first local, after parameters and results | None | The frame is rounded up to whole longs |

`ALIGNW` and `ALIGNL` work in every one of these contexts except inside inline PASM.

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
