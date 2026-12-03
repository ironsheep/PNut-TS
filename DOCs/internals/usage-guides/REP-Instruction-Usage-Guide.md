# PNut-TS - REP Instruction Usage Guide
A joint project between Chip Gracey and Stephen M Moraco.

![Project Maintenance][maintenance-shield]

[![License][license-shield]](../../../LICENSE)

[![Release][Release-shield]](https://github.com/ironsheep/PNut-TS/releases)

[![GitHub issues][Issues-shield]](https://github.com/ironsheep/PNut-TS/issues)

On this page you'll learn how the PASM2 `REP` instruction repeats a block of instructions, how the compiler assembles its three forms, what limits and errors apply, and where `REP` shields code from interrupts. The assembling rules come from the compiler (`operand_rep` in `src/classes/spinResolver.ts`) and were checked by compiling. What the cog does with the block at run time is hardware behavior that the compiler does not model, so those statements come from the P2 Knowledge Base entry for `REP` and from how the Spin2 interpreter source uses it.

## Table of Contents

On this Page:

- [Overview](#overview) - what `REP` does
- [Syntax](#syntax) - the forms and their operands
- [Encoding](#encoding) - the bits
- [The @label Form](#the-label-form) - how the compiler counts the block
- [Limits and Errors](#limits-and-errors) - ranges, space, alignment and effects
- [Nesting](#nesting) - one `REP` at a time
- [Interrupts and CORDIC](#interrupts-and-cordic) - the shield
- [Examples](#examples) - labels, counts, registers and loops
- [Conditional REP](#conditional-rep) - and what an unexecuted `REP` leaves behind
- [Inline PASM](#inline-pasm) - `REP` inside a Spin2 method
- [REP Compared with a Branch Loop](#rep-compared-with-a-branch-loop)
- [Compiler Source References](#compiler-source-references)
- [How to Contribute](#how-to-contribute)

Additional pages:

- [PASM2 Authoring Guide](PASM2-Authoring-Guide.md) - general PASM2 guidance
- [Inline PASM Usage Guide](Inline-PASM-Usage-Guide.md) - `ORG` and `END` inside a method
- [WC, WZ and WCZ Effects Guide](WC-WZ-WCZ-Effects-Guide.md) - effects, which `REP` does not take
- [PNut-TS documentation index](../../README.md) - the rest of the documentation

The PASM2 fragments below show only the instructions in question. They assemble inside a `DAT` block after an `ORG`, with the registers and labels they name declared elsewhere in that block.

## Overview

`REP` repeats the next block of instructions a number of times without a branch instruction. You give it a block size D and a repeat count S. The cog then runs the next D instructions S times and goes on after the block. In cog and LUT code the loop costs no branch cycles. Under `ORGH` (hub) code `REP` also works, and each repeat includes a hidden jump back to the top of the block.

Two values of the operands have special meaning to the hardware:

- **A block size of 0 repeats nothing.**
- **A count of 0 repeats the block indefinitely**, when the block size is above 0. It does not skip the block.

## Syntax

These are the two forms, written with placeholder operands (the operand table below gives the real ranges):

```text
REP  @label, S/#      ' the compiler counts the block for you
REP  D/#, S/#         ' you give the instruction count
```

| Operand | Forms | Range |
|---------|-------|-------|
| D, the block size | `@label` | 0 to 511, worked out from the label (see below) |
| | `#count` | 0 to 511. A larger value stops with `Constant must be from 0 to 511 (m130)` |
| | `##count` | assembles with an `AUGD` word, but the cog uses only D[8:0], so it never gives a block larger than 511 |
| | a register | the cog uses bits 8:0 of the register's value when `REP` runs |
| S, the count | `#count` | 0 to 511. A larger value stops with `Constant must be from 0 to 511 (m130)` |
| | `##count` | any 32-bit count, assembled with an `AUGS` word in front |
| | a register | the register's full 32-bit value when `REP` runs |

An instruction with a `##` operand inside the block is two instruction words (the augment word and the instruction). `@label` counts both. With `REP #D` you have to count both yourself.

## Encoding

```text
Format: EEEE_OOOOOOOO_DI_SI_DDDDDDDDD_SSSSSSSSS

Bits 31:28 (E)  - execution condition (IF_ALWAYS, IF_C and so on)
Bits 27:20      - opcode, 11001101
Bit  19    (DI) - 1 when D is an immediate (#) or an @label
Bit  18    (SI) - 1 when S is an immediate (#)
Bits 17:9  (D)  - block size, 0 to 511
Bits 8:0   (S)  - count, 0 to 511, or a register number
```

`REP` takes no effect: its permission field in the compiler's table is `0b00`, so `WC`, `WZ` and `WCZ` all stop with `This effect is not allowed for this instruction`. Bit 19 is the D-immediate bit here, not the `WZ` effect bit it is elsewhere.

## The @label Form

With `@label` the compiler sets bit 19, takes the address of the label, and works out the block size on the final pass (`operand_rep`):

```text
cog mode (ORG):   byteOffset = (labelAddress << 2) - cogOrg
hub mode (ORGH):  byteOffset = labelAddress - hubOrg
blockSize = (byteOffset >> 2) - 1
```

`cogOrg` or `hubOrg` is the address of the `REP` instruction itself, so the label marks the first instruction after the block. A block of 3 instructions ends at a label 4 longs after the `REP`.

The compiler then checks two things, in this order:

| Error | When |
|-------|------|
| `REP block end is out of alignment` | The byte offset is not a multiple of 4. This can only happen in hub mode, since cog addresses are longs |
| `REP block end is out of range` | The block size is below 0 or above 511. A label before the `REP` gives a negative size, so the label must come after it |

Every long between the `REP` and the label counts as one instruction, data longs included.

## Limits and Errors

### Block Size

The largest block is 511 instructions, in every mode. In hub mode, `long 0[511]` between the `REP` and the label assembles, and `long 0[512]` stops with `REP block end is out of range`.

### Room for the Block

`REP` itself does not check where the block ends against cog, LUT or hub memory. The check comes from the instructions inside the block, as they are assembled, against the limit that the last `ORG` or `ORGH` set:

| Mode | Where the limit comes from | Error when the block does not fit |
|------|----------------------------|-----------------------------------|
| `ORG` | `$1F8` longs for a bare `ORG`, `$200` for `ORG` below `$200`, `$400` from `$200` up, or the limit after the comma | `Cog address exceeds limit (m113)` |
| `ORGH` | `$100000` unless you gave a limit | `Hub address exceeds limit (m372)` |

So a block that starts near the end of cog RAM and runs on into LUT needs a limit on the `ORG`:

```spin2
DAT
            ORG     $1F0, $3FF          ' allow code to run past $1FF into LUT
            REP     @.end, #32
            ADD     sum, #1
            ADD     sum, #1
.end
sum         LONG    0
```

Without the `, $3FF`, an instruction past `$1FF` stops the compile with `Cog address exceeds limit (m113)`.

### Effects

`REP` accepts no effect, as above.

## Nesting

A cog has one repeat state, so **`REP` blocks cannot be nested**. A `REP` that runs inside a running `REP` block replaces the outer one: the inner block runs, and the outer block does not repeat. The compiler does not check for this. The next fragment assembles without an error and does not do what its layout suggests.

```spin2
' assembles, but the inner REP replaces the outer one
            REP     @.outer_end, #10
            REP     @.inner_end, #5
            ADD     sum, #1
.inner_end
            ADD     counter, #1
.outer_end
```

Use a branch loop for the outer loop, and let `REP` do the inner one:

```spin2
            MOV     outer_count, #10
.outer_loop REP     @.inner_end, #5
            ADD     sum, #1
.inner_end
            ADD     counter, #1
            DJNZ    outer_count, #.outer_loop
```

A branch inside a `REP` block, such as `JMP`, `CALL`, `DJNZ` or a taken conditional jump, **cancels** the repeat. That is how you leave a block early.

## Interrupts and CORDIC

A `REP` block is shielded from interrupts while it runs, including the debug interrupt that cannot normally be stalled. A branch that cancels the `REP` ends the shield.

The Spin2 interpreter (`src/ext/Spin2_interpreter.spin2`) uses this to protect its CORDIC operations, so Spin2 code needs no help. It does it in two ways:

- For the unary `SQRT`, `LOG` and `EXP` (`op_quna`) and the binary `*`, `/`, `+/`, `//`, `+//`, `SCA`, `SCAS` and `FRAC`, it starts with `rep #99, #1`, a block size larger than the code that follows, with a count of 1. The shield lasts until the routine's `ret` or `_ret_` leaves the block.
- For the timing routines such as `WAITUS` and `WAITMS`, it wraps just the CORDIC instructions with `rep @.stall, #1` and a label after them.

In your own PASM2, a CORDIC sequence (`QMUL`, `QDIV`, `QFRAC`, `QSQRT`, `QROTATE`, `QLOG`, `QEXP` followed by `GETQX` and `GETQY`) needs the same shield **only if interrupts are enabled** and an interrupt routine might also use the CORDIC:

```spin2
            REP     @.done, #1
            QMUL    y, x                ' CORDIC multiply
            GETQX   x                   ' low long of the product
            GETQY   y                   ' high long
.done
```

## Examples

### A Label-Counted Block

```spin2
' repeat 3 instructions, 5 times
            REP     @.end, #5
            ADD     sum, #1
            SUB     counter, #1
            NOP
.end
```

### An Explicit Count

`REP #8, #9` repeats the next 8 instructions. The `JMP` is a taken branch, so it ends the repeat early:

```spin2
' repeat 8 instructions, 9 times
            REP     #8, #9
            TESTP   sda                 WC
  if_c      JMP     #.done
            DRVL    scl
            WAITX   tix
            WAITX   tix
            DRVH    scl
            WAITX   tix
            WAITX   tix
.done
```

### A Count in a Register

```spin2
            MOV     counter, #8
            REP     @.end, counter
            ADD     sum, #2
.end
```

### A Big Count

```spin2
            REP     @.end, ##1000       ' 1000 repeats, AUGS word in front
            ADD     sum, #1
.end
```

### A Count of Zero Runs Forever

A count of 0 repeats the block with no end, until a branch cancels it. If the count can be 0, test it first:

```spin2
            CMP     counter, #0         WZ
  if_z      JMP     #.skip              ' a count of 0 would repeat forever
            REP     @.end, counter
            ADD     sum, #100
.end
.skip
```

### Filling an Array

```spin2
            MOV     counter, #0
            LOC     PTRA, #\hub_array
            REP     @.arr_end, #8
            ADD     counter, #1
            WRLONG  counter, PTRA++
.arr_end
```

### Bit-Banged Output, MSB First

```spin2
' output 8 bits, MSB first
.wr_byte    REP     #8, #8
            SHL     data, #1            WC
            DRVC    sda
            DRVH    scl
            WAITX   delay
            DRVL    scl
            WAITX   delay
            NOP
            NOP
```

## Conditional REP

`REP` can carry a condition. When the condition is false, the `REP` does nothing and the instructions after it run once, as ordinary code:

```spin2
            TESTP   pin                 WC
  if_c      REP     @.end, #5           ' repeats the block only when C is set
            ADD     sum, #1
.end
```

Instructions inside a `REP` block can have conditions too:

```spin2
            REP     @.end, #4
            ADD     sum, #1
            TEST    sum, #1             WZ
  if_z      ADD     result, #1          ' conditional inside the block
.end
```

## Inline PASM

`REP` works inside an inline `ORG` ... `END` block in a method. Local labels start with a dot:

```spin2
PUB ReadByte(sda, scl, tix) : value
  ORG
                REP     #8, #9
                TESTP   sda             WC
    if_c        JMP     #.done
                DRVL    scl
                WAITX   tix
                WAITX   tix
                DRVH    scl
                WAITX   tix
                WAITX   tix
.done
  END
```

## REP Compared with a Branch Loop

| Aspect | `REP` | `DJNZ` loop |
|--------|-------|-------------|
| Branch overhead | None in cog or LUT code | One instruction per iteration |
| Nesting | One at a time | Any depth |
| Interrupts | Shielded during the block | Taken between instructions |
| Count with `#` | 0 to 511 | Limited by the register |
| Count with `##` or a register | Up to 32 bits | Limited by the register |
| Block size | 511 instructions at most | No limit |

## Compiler Source References

- `parseUtils.ts`, `setAsmcodeValue(0b110011010, 0b00, eValueType.operand_rep)`: the opcode, with allowed effects `0b00`
- `spinResolver.ts`, `case eValueType.operand_rep`: the operand handling, the alignment and range errors
- `types.ts`: the `operand_rep` value type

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
