# PNut-TS - BYTEFIT and WORDFIT Usage Guide
A joint project between Chip Gracey and Stephen M Moraco.

![Project Maintenance][maintenance-shield]

[![License][license-shield]](../../../LICENSE)

[![Release][Release-shield]](https://github.com/ironsheep/PNut-TS/releases)

[![GitHub issues][Issues-shield]](https://github.com/ironsheep/PNut-TS/issues)

On this page you'll learn how `BYTEFIT` and `WORDFIT` declare data like `BYTE` and `WORD` while making the compiler check that every value fits. Every claim here was checked against `enterData()` in `src/classes/spinResolver.ts`, against the original PNut source (`REF-V52A/p2com.asm`), and by compiling the examples.

## Table of Contents

On this Page:

- [Overview](#overview) - what the two directives do and which values they accept
- [Syntax](#syntax) - the forms, and where they can appear
- [Which Values Fit](#which-values-fit) - the exact ranges
- [Examples](#examples) - values, repeats, size overrides and expressions
- [BYTE versus BYTEFIT](#byte-versus-bytefit) - truncation against an error
- [Error Messages](#error-messages) - what you see, and which values cause it
- [When to Use Them](#when-to-use-them) - and when plain `BYTE` or `WORD` is the right tool
- [Common Uses](#common-uses) - tables, protocol bytes, configuration, offsets
- [How to Contribute](#how-to-contribute)

Additional pages:

- [BYTE, WORD, LONG Usage Guide](BYTE-WORD-LONG-Usage-Guide.md) - the plain size directives
- [Data Packing and Alignment Guide](Data-Packing-Alignment-Guide.md) - where each declaration lands
- [PNut-TS documentation index](../../README.md) - the rest of the documentation

## Overview

`BYTEFIT` and `WORDFIT` are data directives for `DAT` blocks. They store data exactly like `BYTE` and `WORD`, and add one check: if a value does not fit the size, the compile stops with an error. With plain `BYTE` and `WORD` the extra bits are dropped without a word.

They are part of the base Spin2 language, so no version directive is needed.

| Directive | Storage | Accepted range |
|-----------|---------|----------------|
| `BYTEFIT` | 1 byte | -$80 to $FF (-128 to 255) |
| `WORDFIT` | 2 bytes | -$8000 to $FFFF (-32768 to 65535) |

## Syntax

The general form, with placeholder names (`label` and `value1` stand for your own names and values):

```text
DAT
  label  BYTEFIT  value1, value2, value3
  label  WORDFIT  value1, value2, value3
```

- The label is optional. A line with no label continues the data of the line above it.
- No parentheses. These are data directives, not method calls.
- Each value can be a constant expression, and each can be followed by `[count]` to repeat it.
- They work in `DAT` blocks and in inline `ORG`/`END` code. In a `VAR` block or a method body they are rejected.

## Which Values Fit

The check looks at the whole 32-bit value, then asks whether it lies between the lowest and highest accepted number. That gives one range per directive and two ways to write the same byte:

| Directive | Lowest | Highest | Notes |
|-----------|--------|---------|-------|
| `BYTEFIT` | -128 (`-$80`) | 255 (`$FF`) | `$FFFFFF80` is the same number as `-$80` and is accepted. `$FFFFFF00` is not |
| `WORDFIT` | -32768 (`-$8000`) | 65535 (`$FFFF`) | `$FFFF8000` is the same number as `-$8000` and is accepted |

So one range covers both the signed values and the unsigned values of the size: for a byte, -128 to 127 as signed and 0 to 255 as unsigned. PNut makes the same check (`@@enter` in `REF-V52A/p2com.asm`).

A repeat count of 0 stores nothing, and the value is not checked.

## Examples

### Values

```spin2
DAT
byteData    BYTEFIT   -$80              ' lowest value
            BYTEFIT   $FF               ' highest value
            BYTEFIT   0, 100, 200, 255  ' several values
            BYTEFIT   -128, -1, 0, 127  ' signed values

wordData    WORDFIT   -$8000            ' lowest value
            WORDFIT   $FFFF             ' highest value
            WORDFIT   1000, 30000       ' several values
            WORDFIT   -32768, 0, 32767  ' signed values
```

### Repeats

`[count]` repeats a value. The value is checked once, then stored `count` times:

```spin2
DAT
zeros       BYTEFIT   0[100]            ' 100 bytes of 0
pattern     WORDFIT   $ABCD[50]         ' 50 words of $ABCD
mixed       BYTEFIT   0[10], 255[5], 128[3]
```

### Size Overrides on the Same Line

A line that starts with `BYTEFIT` or `WORDFIT` keeps its checking when a value on that line has its own size prefix. The prefix picks the size of that value and the check follows that size:

```spin2
DAT
data        BYTEFIT   10, 20, WORD $1234    ' $1234 is checked as a WORDFIT value
            BYTEFIT   40, LONG $12345678    ' LONG values are never range checked
```

A prefix that does not match the directive moves the check with it. `BYTEFIT 10, WORD $12345` stops with the WORDFIT message, and `WORDFIT 10, BYTE $1234` stops with the BYTEFIT message. A prefix on its own line, with no `BYTEFIT` or `WORDFIT` at the start of that line, is plain data and is not checked.

### Expressions

Values are constant expressions, evaluated at compile time:

```spin2
CON
  BASE_VALUE = 100
  MULTIPLIER = 2

DAT
computed    BYTEFIT   BASE_VALUE * MULTIPLIER    ' 200 fits in a byte
            BYTEFIT   BASE_VALUE + 50            ' 150 fits in a byte
```

`BYTEFIT BASE_VALUE * 3` would be 300 and stops with `BYTEFIT values must range from -$80 to $FF`.

## BYTE versus BYTEFIT

| Feature | `BYTE` | `BYTEFIT` |
|---------|--------|-----------|
| Storage | 8 bits | 8 bits |
| Range checking | No | Yes |
| Value too big | Low 8 bits are kept | Compile error |

The same table holds for `WORD` and `WORDFIT`, with 16 bits.

```spin2
DAT
truncated   BYTE      $1234            ' stores $34, the low byte
wordTrunc   WORD      $12345678        ' stores $5678, the low word
```

`BYTEFIT $1234` and `WORDFIT $12345678` stop the compile instead.

## Error Messages

| Directive | Message |
|-----------|---------|
| `BYTEFIT` | `BYTEFIT values must range from -$80 to $FF` |
| `WORDFIT` | `WORDFIT values must range from -$8000 to $FFFF` |

The compiler stops at the first value that does not fit and points at its line. These values each produce the error:

| Line | Why |
|------|-----|
| `BYTEFIT 256` | above $FF |
| `BYTEFIT $100` | above $FF |
| `BYTEFIT -129` | below -$80 |
| `BYTEFIT $FFFFFF00` | below -$80 once read as a 32-bit value |
| `WORDFIT 65536` | above $FFFF |
| `WORDFIT $10000` | above $FFFF |
| `WORDFIT -32769` | below -$8000 |
| `WORDFIT $12345678` | above $FFFF |

## When to Use Them

Use `BYTEFIT` or `WORDFIT` when:

1. The values come from `CON` constants or calculations, so a later edit could push one out of range.
2. The data is a table or a protocol header where a dropped bit would be a silent bug.
3. You want the declaration to say that every value must fit.

Use plain `BYTE` or `WORD` when you want the truncation, for example to store the low byte of a larger value. The two cost the same at run time: the check happens only while compiling.

## Common Uses

### Lookup Table

```spin2
DAT
gammaTable  BYTEFIT   0, 1, 2, 3, 4, 5, 7, 9, 12, 15, 18, 22, 27, 32, 38, 44
            BYTEFIT   51, 58, 67, 76, 86, 96, 108, 120, 134, 148, 163, 180
            BYTEFIT   197, 216, 235, 255

adcOffsets  WORDFIT   -1024, -512, 0, 512, 1024
adcGains    WORDFIT   32768, 33000, 32500, 32768
```

### Protocol Bytes

```spin2
DAT
cmdTable    BYTEFIT   $01, $02, $03, $FF    ' start, stop, reset, invalid
statusCodes WORDFIT   $0000, $0001, $FFFF    ' ok, busy, error
```

### Constants That Might Change

```spin2
CON
  PWM_MIN    = 0
  PWM_MAX    = 255
  PWM_CENTER = 128

DAT
pwmDefaults BYTEFIT   PWM_MIN, PWM_CENTER, PWM_MAX
```

If someone sets `PWM_MAX = 300`, this line stops the compile. With `BYTE` it would store 44 (300 & $FF).

### Computed Offsets

```spin2
CON
  ENTRY_SIZE = 4

DAT
funcOffsets BYTEFIT   0 * ENTRY_SIZE, 1 * ENTRY_SIZE, 2 * ENTRY_SIZE, 3 * ENTRY_SIZE
            BYTEFIT   4 * ENTRY_SIZE, 5 * ENTRY_SIZE, 6 * ENTRY_SIZE, 7 * ENTRY_SIZE
```

With `ENTRY_SIZE = 64` the last entries would be 320 and up, and the compile would stop.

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
