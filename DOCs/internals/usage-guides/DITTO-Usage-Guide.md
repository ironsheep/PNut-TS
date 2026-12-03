# PNut-TS - DITTO Directive Usage Guide
A joint project between Chip Gracey and Stephen M Moraco.

![Project Maintenance][maintenance-shield]

[![License][license-shield]](../../../LICENSE)

[![Release][Release-shield]](https://github.com/ironsheep/PNut-TS/releases)

[![GitHub issues][Issues-shield]](https://github.com/ironsheep/PNut-TS/issues)

This page shows how to use the `DITTO` directive to repeat a block of PASM2 or data in a DAT block (or in inline assembly) at compile time. It covers the syntax, the `$$` index symbol, the zero-count rule, the restrictions, and the error messages you will see. Every example on the page compiles as written.

## Table of Contents

On this Page:

- [Language Version Requirement](#language-version-requirement) - DITTO needs Spin2 v50 or later
- [Overview](#overview) - what DITTO does
- [Syntax](#syntax) - the directive and its parts
- [Basic Examples](#basic-examples) - data and instruction replication
- [The $$ Symbol](#the--symbol) - the iteration index
- [Zero Count Behavior](#zero-count-behavior) - what a count of 0 does and does not do
- [Multi-Line DITTO Blocks](#multi-line-ditto-blocks) - bodies with several lines
- [Restrictions](#restrictions) - what cannot appear inside a block
- [Use Cases](#use-cases) - tables and per-channel setup
- [Comparison with Manual Replication](#comparison-with-manual-replication) - the same code with and without DITTO
- [Error Messages](#error-messages) - the messages and their causes
- [Summary](#summary) - the rules in one table
- [Best Practices](#best-practices) - habits that keep blocks readable
- [How to Contribute](#how-to-contribute)

Additional pages:

- [ORG Directives Usage Guide](ORG-Directives-Usage-Guide.md) - ORG, ORGH and ORGF, which DITTO bodies cannot contain
- [RES, FIT and END Usage Guide](RES-FIT-END-Usage-Guide.md) - the other PASM2 directives
- [Inline PASM Usage Guide](Inline-PASM-Usage-Guide.md) - DITTO also works inside inline assembly
- [PNut-TS documentation index](../../README.md) - the rest of the documentation

## Language Version Requirement

**The DITTO directive requires Spin2 version 50 or later.**

Put the language version directive in a comment ahead of the first line of code (`getVersionFromHeader()` in `src/classes/spinDocument.ts` reads only the header comments):

```spin2
{Spin2_v50}
CON
  _clkfreq = 200_000_000

PUB main()
  repeat

DAT
        DITTO   4
        LONG    $77777777 + $$
        DITTO   END
```

`{Spin2_v50}` (or a later version such as `{Spin2_v51}`) turns `DITTO` into a keyword (`SYMBOLS_V50` in `src/classes/parseUtils.ts`). Without it the line is not a directive and the compiler reports `Expected a unique name, BYTE, WORD, LONG, or assembly instruction` at the `DITTO` line. A `$$` written without a version directive is rejected as well, with the `$$` message listed under [Error Messages](#error-messages).

## Overview

`DITTO` repeats a block of instructions or data a number of times, chosen at compile time. Inside the block the special symbol `$$` gives the current iteration index.

- The body is assembled `count` times, in source order.
- `$$` runs from 0 to count-1.
- A count of 0 produces no bytes (the [Zero Count Behavior](#zero-count-behavior) section has the one catch).
- It works in COG mode (`ORG`) and in hub mode (`ORGH`), in DAT blocks and in inline assembly.

## Syntax

The template below is pseudocode: `count` stands for any constant expression, so it does not compile as written.

```spin2
DAT
        DITTO   count       ' Start DITTO block, repeat 'count' times
        ' ... code or data to repeat ...
        DITTO   END         ' End DITTO block
```

### Components

| Component | Description |
|-----------|-------------|
| `DITTO count` | Starts a DITTO block. `count` is an integer constant expression, 0 or more, evaluated once at the `DITTO` line. A label on this line names the first byte the block produces. |
| `$$` | Evaluates to the current iteration index (0 to count-1). Valid only where an operand value is expected, inside a block. |
| `DITTO END` | Ends the block. Anything other than `END` after a second `DITTO` is an error. |

`DITTO` blocks do not nest. A second `DITTO count` inside an open block reports `Expected END (m271)`.

---

## Basic Examples

### Simple Data Replication

```spin2
{Spin2_v50}
CON
  _clkfreq = 200_000_000

PUB main()
  repeat

DAT
        DITTO   4                   ' Repeat 4 times
        LONG    $77777777 + $$      ' Each long gets a different value
        DITTO   END

' Produces:
'   LONG  $77777777   (when $$ = 0)
'   LONG  $77777778   (when $$ = 1)
'   LONG  $77777779   (when $$ = 2)
'   LONG  $7777777A   (when $$ = 3)
```

### Instruction Replication

```spin2
{Spin2_v50}
CON
  _clkfreq = 200_000_000
  BasePin  = 16

PUB main()
  repeat

DAT
        ORG     0

        DITTO   8                   ' Repeat for 8 pins
        DRVH    #BasePin + $$       ' Drive high: pin BasePin+0, +1, ... +7
        DITTO   END
```

That is equivalent to writing the eight lines out by hand:

```spin2
{Spin2_v50}
CON
  _clkfreq = 200_000_000
  BasePin  = 16

PUB main()
  repeat

DAT
        ORG     0

        DRVH    #BasePin + 0
        DRVH    #BasePin + 1
        DRVH    #BasePin + 2
        DRVH    #BasePin + 3
        DRVH    #BasePin + 4
        DRVH    #BasePin + 5
        DRVH    #BasePin + 6
        DRVH    #BasePin + 7
```

---

## The $$ Symbol

`$$` is a compile-time constant that evaluates to the current DITTO iteration index.

### Properties

| Property | Value |
|----------|-------|
| First iteration | 0 |
| Last iteration | count - 1 |
| Where it is accepted | An operand expression inside a DITTO block (the checks are in `getConstant()` in `src/classes/spinResolver.ts`) |
| Anywhere else (outside a block, in `CON`, in the `DITTO` count itself) | Error: `"$$" (DITTO index) is only allowed within a DITTO block, inside a DAT block` |

### Using $$ in Expressions

`$$` can be used in any operand expression where a constant is valid:

```spin2
{Spin2_v50}
CON
  _clkfreq = 200_000_000
  BasePin  = 16
  PinStep  = 2

PUB main()
  repeat

DAT
        ORG     0

        DITTO   4
        LONG    $$ * 100            ' 0, 100, 200, 300
        DITTO   END

        DITTO   4
        LONG    1 << $$             ' 1, 2, 4, 8 (bit patterns)
        DITTO   END

        DITTO   4
        DRVH    #BasePin + $$ * PinStep    ' Pins 16, 18, 20, 22
        DITTO   END
```

---

## Zero Count Behavior

When the count is 0, the block puts **no bytes** into the image:

```spin2
{Spin2_v50}
CON
  _clkfreq = 200_000_000

PUB main()
  repeat

DAT
        LONG    $11111111
        DITTO   0                   ' Count is zero
        LONG    $22222222 + $$      ' This long is assembled once, then thrown away
        DITTO   END
        LONG    $33333333           ' Lands right after $11111111
```

Two things to know about a count of 0:

- **The body is still assembled once, with `$$` = 0.** A syntax error or an undefined symbol inside it is still reported. Only the bytes are discarded: at `DITTO END` the compiler winds the image offset back to where the block began (`dittoObjectIndex` in `compile_dat_blocks()`).
- **The origin counters are not wound back.** In COG mode a label defined after the block comes out higher by the size of the body, and `$` does so in both COG and hub mode. For example, `JMP #target` over a zero-count block in COG mode encodes a displacement that is too large. The original PNut behaves the same way (its `@@dittozero` restores only `obj_ptr`, see `REF-V52A/p2com.asm`), and PNut-TS matches it byte for byte. If you need a block that may be empty, put the labels you jump to ahead of it.

This is useful for build-time switches driven by CON constants:

```spin2
{Spin2_v50}
CON
  _clkfreq   = 200_000_000
  MotorCount = 0                    ' No motors in this build

PUB main()
  repeat

DAT
        ORG     0
        NOP                         ' Labels above the block stay correct
        DITTO   MotorCount          ' If MotorCount = 0, no bytes are generated
        DRVH    #$$                 ' ... motor initialization code ...
        DITTO   END
```

---

## Multi-Line DITTO Blocks

A block can hold several lines of code or data:

```spin2
{Spin2_v50}
CON
  _clkfreq   = 200_000_000
  MotorCount = 4
  BasePin    = 8

PUB main()
  repeat

DAT
        ORG     0

        DITTO   MotorCount
        ' Each iteration generates 4 instructions
        WYPIN   speed + $$, #BasePin + $$ * 2 + 0     ' Set step pin speed
        RDPIN   position + $$, #BasePin + $$ * 2 + 1  ' Read direction totalizer
        TESTB   speed + $$, #31                   WC  ' Test direction bit
        DRVC    #BasePin + $$ * 2 + 1                 ' Update direction pin
        DITTO   END

speed       RES     MotorCount
position    RES     MotorCount
```

---

## Restrictions

### Not Allowed Within DITTO Blocks

| Directive | Error Message |
|-----------|---------------|
| `ORG` | `ORG not allowed within a DITTO block` |
| `ORGH` | `ORGH not allowed within a DITTO block` |

The next block fails to compile, with `ORG not allowed within a DITTO block`:

```spin2
{Spin2_v50}
CON
  _clkfreq = 200_000_000

PUB main()
  repeat

DAT
        DITTO   4
        ORG     0           ' ERROR: ORG not allowed within a DITTO block
        DITTO   END
```

### No Labels Inside the Body

A label inside the body would be defined again on the second iteration, so any count of 2 or more stops with `Symbol is already defined (m540)`. Put the label on the `DITTO` line instead, where it names the first byte of the block. The next block fails to compile with that message:

```spin2
{Spin2_v50}
CON
  _clkfreq = 200_000_000

PUB main()
  repeat

DAT
        ORG     0
        DITTO   2
lab     NOP                 ' ERROR: Symbol is already defined (m540)
        DITTO   END
```

### Block Must Be Properly Terminated

A DITTO block must end with `DITTO END`. If the source reaches the end of the file, the next `PUB`/`CON`/`DAT`/`VAR`/`OBJ` block, or (in inline assembly) the closing `END` first, the compiler stops. The next block fails to compile, with `Expected DITTO END (m260)`:

```spin2
{Spin2_v50}
CON
  _clkfreq = 200_000_000

PUB main()
  repeat

DAT
        DITTO   4
        LONG    $$
        ' Missing DITTO END
```

### Count Must Be Non-Negative

The next block fails to compile, with `DITTO count must be a positive integer or zero`:

```spin2
{Spin2_v50}
CON
  _clkfreq = 200_000_000

PUB main()
  repeat

DAT
        DITTO   -1          ' ERROR: DITTO count must be a positive integer or zero
        LONG    $$
        DITTO   END
```

### $$ Only Valid Inside DITTO

The next block fails to compile, with the `$$` message:

```spin2
{Spin2_v50}
CON
  _clkfreq = 200_000_000

PUB main()
  repeat

DAT
        LONG    $$          ' ERROR: "$$" (DITTO index) is only allowed within a DITTO block
```

---

## Use Cases

### 1. Pin Initialization Tables

```spin2
{Spin2_v50}
CON
  _clkfreq    = 200_000_000
  NumChannels = 8
  BasePin     = 0
  PinMode     = 0
  PinX        = 0

PUB main()
  repeat

DAT
        ORG     0

init_pins
        DITTO   NumChannels
        WRPIN   ##PinMode, #BasePin + $$
        WXPIN   ##PinX, #BasePin + $$
        DRVL    #BasePin + $$
        DITTO   END
        RET
```

### 2. Indexed Data Structures

```spin2
{Spin2_v50}
CON
  _clkfreq  = 200_000_000
  TableSize = 16

PUB main()
  repeat

DAT
        ORGH

lookupTable
        DITTO   TableSize
        LONG    $$ * $$ * 10        ' Quadratic sequence: 0, 10, 40, 90, ...
        DITTO   END
```

### 3. Motor/Servo Control Arrays

A per-motor update with one slot of state per motor. The `MotorStat` structure is `sizeof()`-ed so the stride stays in step with its definition:

```spin2
{Spin2_v50}
CON
  _clkfreq   = 200_000_000
  MotorCount = 4
  BasePin    = 8

CON
  STRUCT MotorStat(long ncov, long totl)

PUB main()
  repeat

DAT
        ORG     0

' Update step/direction pins for each motor
        DITTO   MotorCount
        WYPIN   MotorStats + sizeof(MotorStat)/4 * $$ + 0, #BasePin + $$ * 2 + 0
        RDPIN   MotorStats + sizeof(MotorStat)/4 * $$ + 1, #BasePin + $$ * 2 + 1
        TESTB   MotorStats + sizeof(MotorStat)/4 * $$ + 0, #31    WC
        DRVC    #BasePin + $$ * 2 + 1
        DITTO   END
        RET

MotorStats  RES     MotorCount * (sizeof(MotorStat) / 4)
```

### 4. Lookup Table Generation

DITTO bodies take constant expressions only. A table that needs a sine does not fit, because the constant-expression evaluator has no `sin()` (`WORD round(sin(1.0))` stops with `Expected ")" (m301)`). A ramp does:

```spin2
{Spin2_v50}
CON
  _clkfreq      = 200_000_000
  RampTableSize = 256

PUB main()
  repeat

DAT
        ORGH    $400

rampTable
        DITTO   RampTableSize
        WORD    $$ * 257            ' 0 to 65535 in 256 steps
        DITTO   END
```

### 5. Channel Configuration

```spin2
{Spin2_v50}
CON
  _clkfreq = 200_000_000
  NumADC   = 4
  ADCBase  = $100

PUB main()
  repeat

DAT
adcConfig
        DITTO   NumADC
        LONG    ADCBase + $$ * $10  ' ADC channel addresses
        DITTO   END

adcGain
        DITTO   NumADC
        LONG    $8000 + $$ * $100   ' Per-channel gain values
        DITTO   END
```

---

## Comparison with Manual Replication

### Without DITTO

```spin2
CON
  _clkfreq = 200_000_000

PUB main()
  repeat

DAT
        ORG     0

        ' Manual replication is verbose and easy to get wrong
        DRVH    #16
        DRVH    #17
        DRVH    #18
        DRVH    #19
        DRVH    #20
        DRVH    #21
        DRVH    #22
        DRVH    #23
```

### With DITTO

```spin2
{Spin2_v50}
CON
  _clkfreq = 200_000_000

PUB main()
  repeat

DAT
        ORG     0

        ' Same eight instructions, parameterized
        DITTO   8
        DRVH    #16 + $$
        DITTO   END
```

### Benefits of DITTO

1. **Maintainability** - change the count in one place
2. **Readability** - the intent is visible
3. **Parameterization** - a CON constant can supply the count
4. **Flexibility** - expressions with `$$` build patterns
5. **No runtime cost** - the replication happens at compile time

---

## Error Messages

The text is what the compiler prints, including the `(mNNN)` suffix where it has one.

| Error | Cause |
|-------|-------|
| `DITTO count must be a positive integer or zero` | Negative count value |
| `Expected END (m271)` | A `DITTO` line inside an open block that is not `DITTO END` (this includes a nested `DITTO count`) |
| `Expected DITTO END (m260)` | The source file ended with the block open |
| `Expected DITTO END (m261)` | Inline assembly reached its closing `END` with the block open |
| `Expected DITTO END (m262)` | The next `PUB`, `PRI`, `CON`, `VAR`, `OBJ` or `DAT` block began with the block open |
| `ORG not allowed within a DITTO block` | `ORG` directive inside DITTO |
| `ORGH not allowed within a DITTO block` | `ORGH` directive inside DITTO |
| `Symbol is already defined (m540)` | A label inside a body that runs two or more times |
| `"$$" (DITTO index) is only allowed within a DITTO block, inside a DAT block` | `$$` outside a block, in `CON`, or in the `DITTO` count |
| `Cog address exceeds limit (m113)` | The repeated body does not fit in the cog |

---

## Summary

| Aspect | Details |
|--------|---------|
| Location | DAT blocks and inline assembly |
| Version | `{Spin2_v50}` or later |
| Syntax | `DITTO count` ... `DITTO END` |
| Index access | `$$` (0 to count-1) |
| Count range | 0 up to whatever the address space holds |
| Zero count | No bytes emitted; the body is assembled once; origin counters still advance (matches PNut) |
| Restrictions | No ORG, ORGH, nesting, or labels inside the block |
| Mode support | COG (`ORG`) and hub (`ORGH`) |

---

## Best Practices

1. **Use constants for counts** - the block follows the constant:
   ```spin2
   {Spin2_v50}
   CON
     _clkfreq     = 200_000_000
     ChannelCount = 8

   PUB main()
     repeat

   DAT
           ORG     0
           DITTO   ChannelCount
           DRVL    #$$
           DITTO   END
   ```

2. **Comment the purpose** - say what the block generates:
   ```spin2
   {Spin2_v50}
   CON
     _clkfreq = 200_000_000

   PUB main()
     repeat

   DAT
           ORG     0
           DITTO   8                       ' Initialize 8 PWM channels
           DRVL    #$$
           DITTO   END
   ```

3. **Keep blocks focused** - one logical operation per DITTO block.

4. **Verify with the listing** - compile with `-l` and read the generated code.

5. **Plan for the zero case** - if the count can be 0, keep jump targets and labels ahead of the block (see [Zero Count Behavior](#zero-count-behavior)).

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
