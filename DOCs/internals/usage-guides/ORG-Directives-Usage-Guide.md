# PNut-TS - ORG Directives Usage Guide
A joint project between Chip Gracey and Stephen M Moraco.

![Project Maintenance][maintenance-shield]

[![License][license-shield]](../../../LICENSE)

[![Release][Release-shield]](https://github.com/ironsheep/PNut-TS/releases)

[![GitHub issues][Issues-shield]](https://github.com/ironsheep/PNut-TS/issues)

On this page you'll learn how the `ORG`, `ORGH` and `ORGF` directives set the origin of PASM2 code and data in a DAT block, which limits the compiler enforces, and which error each mistake raises. The examples compile as shown. DAT-only fragments need nothing more than a `PUB` method somewhere in the file, unless the text says the example is a PASM-only file.

## Table of Contents

On this Page:

- [Overview](#overview) - COG/LUT RAM and hub RAM, and the three directives
- [The $ Symbol (Current Origin)](#the--symbol-current-origin) - reading the current address
- [ORG - COG/LUT RAM Origin](#org---coglut-ram-origin) - syntax, defaults, regions
- [ORGH - Hub RAM Origin](#orgh---hub-ram-origin) - Spin2 objects and PASM-only objects
- [ORGF - Fill to Address (COG Mode Only)](#orgf---fill-to-address-cog-mode-only) - padding to an exact address
- [Switching Between Modes](#switching-between-modes) - ORG and ORGH in one DAT block
- [Address References with @](#address-references-with-) - hub addresses of labels
- [Interaction with Other Directives](#interaction-with-other-directives) - FIT, RES, ALIGNW and ALIGNL
- [Restrictions](#restrictions) - the errors, directive by directive
- [Common Patterns](#common-patterns) - five complete layouts
- [Memory Layout Reference](#memory-layout-reference) - the cog map and the default limits
- [Summary](#summary) - the directives in one table
- [How to Contribute](#how-to-contribute)

Additional pages:

- [RES, FIT and END Usage Guide](RES-FIT-END-Usage-Guide.md) - the directives that work with the origin
- [DITTO Usage Guide](DITTO-Usage-Guide.md) - DITTO blocks cannot contain ORG or ORGH
- [Inline PASM Usage Guide](Inline-PASM-Usage-Guide.md) - inline ORG and ORGH are different
- [Data Packing and Alignment Guide](Data-Packing-Alignment-Guide.md) - ALIGNW and ALIGNL
- [PNut-TS documentation index](../../README.md) - the rest of the documentation

## Overview

The P2 has two memory spaces where code and data can live:

1. **COG/LUT RAM** - fast memory local to each cog (512 longs of COG plus 512 longs of LUT).
2. **Hub RAM** - memory shared by all cogs. The P2X8C4M64P has 512KB of it at $00000-$7FFFF. The compiler accepts hub addresses up to $100000.

The ORG directives choose the space you are targeting and where in it your code or data is placed.

| Directive | Memory Space | Purpose |
|-----------|--------------|---------|
| `ORG` | COG/LUT RAM | Set the origin for cog-executable code |
| `ORGH` | Hub RAM | Set the origin for hub-resident code and data |
| `ORGF` | COG/LUT RAM | Fill with zeros to reach a target address |

Two kinds of file matter below. A **Spin2 object** has at least one `PUB`, `PRI`, `VAR` or `OBJ` block. A **PASM-only object** has only `CON` and `DAT` blocks (`determinePasmMode()` in `src/classes/spinResolver.ts`, `determine_mode` in `REF-V52A/p2com.asm`). A PASM-only object has no interpreter, and its hub origin follows the object image from address 0.

---

## The $ Symbol (Current Origin)

Inside a DAT block, `$` is the current origin address:

- **In COG mode** (after `ORG`): `$` is the current COG address in longs (0-$3FF).
- **In hub mode** (after `ORGH`): `$` is the current hub address in bytes.

```spin2
DAT
        ORG     0
        LONG    $                   ' = 0 (COG address 0)
        NOP
        LONG    $                   ' = 2 (the first LONG and the NOP came before it)

        ORGH    $400
        BYTE    $ & $FF             ' = $00 (hub address $400)
        BYTE    $ & $FF             ' = $01 (hub address $401)
```

---

## ORG - COG/LUT RAM Origin

### Syntax

```text
ORG                         ' Reset to COG address 0, limit $1F8
ORG address                 ' Set COG address, auto-calculate limit
ORG address, limit          ' Set COG address and limit
```

The block above is pseudocode (a template, not a program). The examples further down are real.

### Parameters

| Parameter | Range | Description |
|-----------|-------|-------------|
| `address` | 0 to $400 | Starting COG/LUT address (in longs) |
| `limit` | 0 to $400 | The highest address the code and data after this ORG may reach |

The limit is enforced on everything that follows: instructions, data, `RES`, `FILE` and `ORGF`. A `FIT` line is a separate, optional check that you place yourself.

### Behavior

1. **Without parameters** (`ORG`):
   - Sets the COG address to 0.
   - Sets the limit to $1F8.

2. **With an address only** (`ORG address`):
   - Sets the COG address to the value.
   - Picks the limit from the address: below $200 the limit is $200 (the COG RAM boundary), from $200 up it is $400 (the LUT RAM boundary).

3. **With an address and a limit** (`ORG address, limit`):
   - Sets the COG address and the limit to the values.

`ORG` emits no bytes. It changes the COG address counter and limit, and the object image carries on from where it was.

### Memory Regions

| Address Range | Memory | Notes |
|---------------|--------|-------|
| $000 - $1EF | COG RAM | General purpose registers |
| $1F0 - $1F5 | COG RAM | Interrupt vectors: IJMP3, IRET3, IJMP2, IRET2, IJMP1, IRET1 |
| $1F6 - $1F7 | COG RAM | PA and PB |
| $1F8 - $1FF | COG I/O registers | PTRA, PTRB, DIRA, DIRB, OUTA, OUTB, INA, INB |
| $200 - $3FF | LUT RAM | Lookup table / additional code space |

The compiler's own symbols `PR0` to `PR7` stand for registers $1D8-$1DF, which sit inside the general purpose range.

### Examples

```spin2
DAT
        ORG                     ' Start at COG address 0

entry   MOV     PA, #1          ' Address $000
        ADD     PA, #1          ' Address $001
        JMP     #entry          ' Address $002

        FIT     $1F0            ' Verify code fits in user COG space
```

```spin2
DAT
        ORG     $100            ' Start at COG address $100

routine MOV     temp, PA        ' Address $100
        RET                     ' Address $101

temp    RES     1               ' Address $102
```

```spin2
DAT
        ORG     $200            ' Start in LUT RAM

lut_code
        MOV     PA, #0          ' LUT address $200
        RET                     ' LUT address $201

        FIT     $400            ' Verify fits in LUT
```

---

## ORGH - Hub RAM Origin

### Syntax

```text
ORGH                        ' Reset to the default hub position
ORGH address                ' Set hub address
ORGH address, limit         ' Set hub address and limit
```

This block is pseudocode too.

### Parameters

| Parameter | Range | Description |
|-----------|-------|-------------|
| `address` | $400 to $100000 in a Spin2 object, 0 to $100000 in a PASM-only object | Starting hub address (in bytes) |
| `limit` | `address` to $100000 | Highest hub address the code and data after this ORGH may reach |

### Behavior

1. **Without parameters** (`ORGH`):
   - In a Spin2 object the hub address becomes $400, every time.
   - In a PASM-only object the hub address becomes the current object position.
   - The limit becomes $100000.

2. **With an address only** (`ORGH address`):
   - In a Spin2 object the address must be $400 or more.
   - In a PASM-only object the compiler pads with zero bytes up to the address.

3. **With an address and a limit** (`ORGH address, limit`):
   - Sets the hub address and the limit to the values.

In a Spin2 object the $400 floor is PNut's rule (`error_habxl` in `REF-V52A/p2com.asm`), and PNut-TS matches it.

### Address Constraints

| Context | Minimum | Maximum |
|---------|---------|---------|
| Spin2 objects | $400 | $100000 |
| PASM-only objects | the current object position | $100000 |

### Examples

```spin2
DAT
        ORGH                    ' Hub mode at the default address

' Hub data here
bytesA  BYTE    $12, $34
        BYTE    $56, $78
```

```spin2
DAT
        ORGH    $1000           ' Start at hub address $1000

hubData LONG    $DEADBEEF       ' Hub address $1000
        LONG    $CAFEBABE       ' Hub address $1004
```

```spin2
DAT
        ORGH    $400, $800      ' Hub from $400 to $800 limit

        BYTE    0[1024]         ' 1KB of data
        FIT     $800            ' Verify fits within limit
```

---

## ORGF - Fill to Address (COG Mode Only)

### Syntax

```text
ORGF address                ' Fill with zeros to reach address
```

This one is pseudocode as well.

### Parameters

| Parameter | Range | Description |
|-----------|-------|-------------|
| `address` | current address to the limit | Target COG address to fill to |

### Behavior

- Pads from the current position with zero bytes until the target address.
- Only works in COG mode, so it is not valid in ORGH mode.
- The target address must be at or above the current address.
- The target address must be at or below the current limit.

### Purpose

ORGF is used to:
1. Make specific code or data land at an exact address.
2. Leave gaps in COG RAM for specific purposes.
3. Place data structures at known locations.

### Examples

```spin2
DAT
        ORG     0

' Code section
entry   MOV     PA, #1
        JMP     #entry

        ORGF    $10             ' Fill to address $10

' Data section starts exactly at $10
data    LONG    0[4]            ' Addresses $10-$13
```

```spin2
DAT
        ORG     $200            ' LUT RAM, limit $400
        NOP                     ' ... earlier code ...

        ORGF    $27A            ' Pad to exactly $27A

marker  LONG    1               ' At exactly $27A
second  LONG    2               ' At exactly $27B
```

---

## Switching Between Modes

A DAT block can switch between COG and hub modes as often as it needs. This one is a PASM-only file (it has no `PUB`):

```spin2
DAT
        ORGH                    ' Hub mode: jump table

vectors
        WORD    @routine1
        WORD    @routine2

        ALIGNL

        ORG     $100            ' COG mode: register code

routine1
        MOV     PA, #1
        RET

routine2
        MOV     PA, #2
        RET

        ORGH                    ' Back to hub mode

hub_data
        LONG    $12345678
```

### Mode Indicator: hubMode

Internally the compiler tracks a `hubMode` flag:
- `hubMode = false`: COG mode (ORG active).
- `hubMode = true`: hub mode (ORGH active).

DAT blocks start in hub mode.

### Labels after a second ORGH in a Spin2 object

In a Spin2 object, a hub-mode label's value is its object position plus the offset set by the most recent `ORGH`. A bare `ORGH` resets that offset to $400 each time. The result is that labels defined before a later bare `ORGH` read a different value afterwards. In the block below `a` reads $3FC, not $400 (the compiler adds `orgh_offset` when the label is used, as `p2com.asm` does at `@@orghsymbol`):

```spin2
CON
  _clkfreq = 200_000_000

PUB main()

DAT
        ORGH
a       LONG    1
        ORGH
b       LONG    a, b, @a, @b    ' a = $3FC, b = $400, @a and @b are object offsets
```

Give `ORGH` an explicit address when you come back to hub mode, or use `@label` where you need an address.

---

## Address References with @

`@` gives the hub address of a label:

```spin2
DAT
        ORGH    $400

hubLabel
        LONG    0

        ORG     0

cogCode MOV     PA, ##@hubLabel ' Get hub address of hubLabel
        RDLONG  temp, PA        ' Read from hub
        RET

temp    RES     1
```

---

## Interaction with Other Directives

### FIT - Verify Code Fits

```spin2
DAT
        ORG     0

        NOP                     ' ... code ...

        FIT     $1F0            ' Error if code exceeds $1F0
```

```spin2
DAT
        ORGH    $400

        LONG    0               ' ... data ...

        FIT     $800            ' Error if data exceeds $800
```

### RES - Reserve COG Space

RES only works in COG mode:

```spin2
DAT
        ORG     0

entry   MOV     temp, #0
        RET

temp    RES     1               ' Reserve 1 long in COG RAM
buffer  RES     16              ' Reserve 16 longs
```

### ALIGNW / ALIGNL

Alignment works in both modes:

```spin2
DAT
        ORGH

        BYTE    $AA
        ALIGNW                  ' Align to a word boundary
        WORD    $BBCC
        ALIGNL                  ' Align to a long boundary
        LONG    $DDEEFF00
```

---

## Restrictions

### ORG Restrictions

| Restriction | Error Message |
|-------------|---------------|
| Inside inline assembly | `ORG not allowed within inline assembly code` |
| Inside a DITTO block | `ORG not allowed within a DITTO block` |
| Address above $400 | `Cog address exceeds $400 limit (m120)` |
| Limit above $400 | `Cog address exceeds $400 limit (m121)` |
| Address above the limit (`ORG start, limit`) | `Cog address exceeds limit (m115)` |
| A label before `ORG` | `This directive cannot be preceded by a symbol` |

### ORGH Restrictions

| Restriction | Error Message |
|-------------|---------------|
| Inside inline assembly | `ORGH not allowed within inline assembly code` |
| Inside a DITTO block | `ORGH not allowed within a DITTO block` |
| Address below $400 (Spin2 object) | `Hub address below $400 limit` |
| Address above $100000 | `Hub address exceeds $100000 ceiling (m360)` |
| Limit above $100000 | `Hub address exceeds $100000 ceiling (m361)` |
| Address below the current position (PASM-only) | `Hub address cannot decrease` |
| Limit below the address | `Hub address exceeds limit (m370)` |
| A label before `ORGH` | `This directive cannot be preceded by a symbol` |

### ORGF Restrictions

| Restriction | Error Message |
|-------------|---------------|
| In ORGH mode | `ORGF is not allowed in ORGH mode` |
| Target below the current address | `Origin already exceeds target` |
| Target above the limit | `Cog address exceeds limit (m111)` |
| A label before `ORGF` | `This directive cannot be preceded by a symbol` |

The next block fails to compile, with `ORGF is not allowed in ORGH mode`:

```spin2
DAT
        ORGH
        ORGF    $10             ' ERROR: a DAT block starts in hub mode, and ORGH keeps it there
```

The next block fails to compile, with `Cog address exceeds limit (m111)`:

```spin2
DAT
        ORG     $100            ' limit is $200
        ORGF    $27A            ' ERROR: the target is above the limit
```

---

## Common Patterns

### 1. Standard COG Program

```spin2
DAT
        ORG     0

entry   ASMCLK                  ' Set clock
        NOP                     ' ... main code ...
        JMP     #entry

        FIT     $1F0            ' Ensure user area only
```

### 2. COG + LUT Code

The LUT code is stored in the object after the COG code, then copied into LUT RAM at run time. The labels `lut_image` and `lut_end` mark the stored copy and its end:

```spin2
DAT
        ORG     0               ' COG RAM

begin   SETQ2   #(lut_end - lut_routine) - 1
        RDLONG  0, ##@lut_image ' Load the LUT code from hub into LUT address 0 (COG address $200)
        CALL    #\lut_routine   ' Call the LUT routine
        JMP     #begin

        FIT     $1F0

lut_image                       ' Hub address of the stored LUT code
        ORG     $200            ' LUT RAM

lut_routine
        MOV     PA, #42
        RET

lut_end
```

### 3. Hub Data Tables

```spin2
DAT
        ORGH    $400

firstTable
        LONG    0, 100, 199, 296    ' First lookup values
        LONG    389, 479, 565, 644
        LONG    0                   ' ... more values ...

secondTable
        LONG    1000, 995, 980, 956
        LONG    0                   ' ... more values ...
```

### 4. Spin2 Object with PASM

```spin2
CON
  _clkfreq = 200_000_000

PUB Start()
  coginit(NEWCOG, @entry, 0)

DAT
        ORG     0

entry   ASMCLK
        DRVH    #56             ' Drive pin 56 high
.loop   JMP     #.loop
```

### 5. PASM-Only Program

This one is a PASM-only file. The second `ORG 0` restarts the COG address, because the code for the new cog loads at COG address 0:

```spin2
DAT
        ORG     0

        ASMCLK
        COGINIT #$10, ##@worker ' Start a new cog on the code below
        COGID   PA
        COGSTOP PA              ' Stop the loader cog

        ORG     0               ' The new cog's code starts at COG address 0

worker  DRVH    #56
.loop   JMP     #.loop
```

---

## Memory Layout Reference

### P2 Memory Map

```text
Hub (Spin2 object):   hub-mode addresses start at $400
Hub (PASM-only):      hub-mode addresses start at the object position (0)

COG Internal:
$000 - $1EF         General purpose registers
$1F0 - $1F5         Interrupt vectors (IJMP3, IRET3, IJMP2, IRET2, IJMP1, IRET1)
$1F6 - $1F7         PA, PB
$1F8 - $1FF         I/O registers (PTRA, PTRB, DIRA, DIRB, OUTA, OUTB, INA, INB)
$200 - $3FF         LUT RAM
```

### Default Limits

| Mode | Default Start | Default Limit |
|------|---------------|---------------|
| ORG (no params) | $000 | $1F8 |
| ORG address (below $200) | address | $200 |
| ORG address ($200 and up) | address | $400 |
| ORGH (Spin2) | $400 | $100000 |
| ORGH (PASM-only) | current offset | $100000 |

---

## Summary

| Directive | Mode | Address Type | Usage |
|-----------|------|--------------|-------|
| `ORG` | COG/LUT | Long addresses | Execute code from COG RAM |
| `ORGH` | Hub | Byte addresses | Store code and data in hub RAM |
| `ORGF` | COG only | Long addresses | Pad to a specific address |
| `$` | Both | Mode-dependent | Current origin address |

### Quick Reference

```spin2
DAT
        ORG                     ' COG mode, address 0
        NOP
        ORG     $100            ' COG mode, address $100
        NOP
        ORGF    $110            ' Pad to COG address $110
        ORG     $200, $400      ' LUT mode, limit $400
        NOP

        ORGH                    ' Hub mode, default address
        LONG    0
        ORGH    $1000           ' Hub mode, address $1000
        LONG    0
        ORGH    $2000, $3000    ' Hub mode, address $2000, limit $3000
        LONG    0
```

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
