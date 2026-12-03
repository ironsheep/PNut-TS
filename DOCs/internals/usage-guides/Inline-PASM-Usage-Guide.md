# PNut-TS - Inline PASM Usage Guide
A joint project between Chip Gracey and Stephen M Moraco.

![Project Maintenance][maintenance-shield]

[![License][license-shield]](../../../LICENSE)

[![Release][Release-shield]](https://github.com/ironsheep/PNut-TS/releases)

[![GitHub issues][Issues-shield]](https://github.com/ironsheep/PNut-TS/issues)

On this page you'll learn how to put PASM2 instructions inside a PUB or PRI method, how the inline block reaches the method's local variables, and which mistakes the compiler stops with an error. Every example compiles as shown. Where an example is meant to fail, the sentence before it says which error you will get.

## Table of Contents

On this Page:

- [Overview](#overview) - what an inline block gives you
- [Basic Usage](#basic-usage) - the smallest working block
- [Syntax / Forms](#syntax--forms) - ORG, ORGH, locals, labels, conditions, REP, `$`, flags, data
- [Patterns](#patterns) - complete routines
- [Anti-patterns](#anti-patterns) - the errors you will meet
- [Summary Table](#summary-table) - the rules in one place
- [Related Documentation](#related-documentation) - the neighbouring guides
- [How to Contribute](#how-to-contribute)

Additional pages:

- [ORG Directives Usage Guide](ORG-Directives-Usage-Guide.md) - `ORG`/`ORGH` outside inline code, in top-level `DAT` blocks
- [WC/WZ/WCZ Effects Guide](WC-WZ-WCZ-Effects-Guide.md) - which instructions accept which flag effects
- [REP Instruction Usage Guide](REP-Instruction-Usage-Guide.md) - `REP` in full, including its non-inline forms
- [RES, FIT and END Usage Guide](RES-FIT-END-Usage-Guide.md) - `RES`, `FIT` and block termination in top-level `DAT` code
- [PASM2 Authoring Guide](PASM2-Authoring-Guide.md) - writing PASM2 outside of inline blocks
- [PNut-TS documentation index](../../README.md) - the rest of the documentation

## Overview

Inline PASM puts PASM2 instructions straight into the body of a PUB or PRI method, bracketed by `ORG`/`ORGH` and `END`. It gives you:

- **Speed**: the instructions run directly on the P2 core, not through the Spin2 bytecode interpreter.
- **Hardware access**: direct register and pin manipulation.
- **Cycle-level control**: precise instruction sequencing when timing matters.
- **Local integration**: an inline block reads and writes the enclosing method's LONG locals and parameters by name.

| Block Type | Start | End | Execution Location |
|------------|-------|-----|--------------------|
| COG Inline | `ORG` | `END` | COG RAM |
| Hub Inline | `ORGH` | `END` | Hub RAM |

---

## Basic Usage

```spin2
PUB blinkOnce(pin)

  ORG
                drvnot    pin              ' Toggle pin
                waitx     ##1_000_000      ' Delay 1_000_000 clocks (5 ms at 200 MHz)
                drvnot    pin              ' Toggle pin back
  END
```

`ORG` opens a COG-mode inline block and `END` closes it. The compiler enters an implicit `RET` at `END`, so execution returns to the surrounding Spin2 code. You only write your own `RET` for an early exit from partway through the block.

---

## Syntax / Forms

### COG mode (`ORG` ... `END`)

```spin2
PUB Method() | local1, local2
  ' Spin2 code before inline

  ORG                           ' Begin inline PASM (COG execution)
                mov       local1, #1
                mov       local2, #2
  END                           ' End inline PASM (implicit RET inserted here)

  ' Spin2 code after inline
```

### Hub mode (`ORGH` ... `END`)

```spin2
PUB Method() | local1, local2
  ' Spin2 code before inline

  ORGH                          ' Begin inline PASM (Hub execution)
                mov       local1, #1
                mov       local2, #2
  END                           ' End inline PASM

  ' Spin2 code after inline
```

### ORG with optional start address and limit

```spin2
PUB Method() | value
  ORG                           ' Start at address 0, default limit
                mov       value, #1
  END

  ORG 0, $100                   ' Start at 0, custom limit $100
                mov       value, #2
  END
```

An origin or a limit above $120 is rejected (`Inline cog address exceeds $11F limit (m380)` for the origin, `(m381)` for the limit). The message names $11F, but the compiler's own test is "above $120", so $120 is accepted. That is how PNut does it.

### ORG vs ORGH

| Aspect | ORG (COG Mode) | ORGH (Hub Mode) |
|--------|----------------|-----------------|
| Execution location | COG RAM | Hub RAM |
| Default block-size limit | $120 longs (288 longs, including the implicit `RET`) | $FFFF longs (65,535 longs, including the implicit `RET`) |
| `RES` directive | Allowed | Not allowed (`RES is not allowed in ORGH mode`) |
| Use case | Timing-critical, tight loops | Larger routines that do not fit in COG RAM |

The $120 figure is a COG-address ceiling, checked after every instruction and data item is emitted. The $FFFF figure is a total-block-length ceiling, checked once at `END`. Both counts include the `RET` the compiler adds. A block of exactly 287 instructions plus the implicit `RET` fits the COG limit exactly. 288 instructions do not, and report `Cog address exceeds limit (m113)`.

### Local variable access

Inline PASM reads and writes the enclosing method's locals, with these rules:

1. **LONG, structure or pointer types only.** BYTE and WORD locals cannot be reached from inline code.
2. **Long-aligned.** A LONG declared after a BYTE or WORD local is not long-aligned, so it cannot be reached either. Declare your LONG locals first.
3. **Within the first 16 longs.** The count runs through the parameters, then the return variables, then the locals, in declaration order. The 17th long and later are out of reach.

```spin2
PUB write(i2cbyte) : ackbit | scl, sda, tix, bits

  scl := 18
  sda := 19
  tix := 40

  ORG
                shl       i2cbyte, #24          ' Access method parameter
                mov       bits, #8              ' Access local variable
.loop           shl       i2cbyte, #1       wc  ' Shift and set carry
                drvc      sda                   ' Use local as pin number
                waitx     tix                   ' Use local as timing value
                djnz      bits, #.loop          ' Loop using local counter
  END

  ' ackbit return value is available after END
```

Breaking any of those rules stops the compile with this message, ending in `(m450)` for a BYTE or WORD local and `(m451)` for a LONG that is misaligned or past the 16th:

```text
For access via inline assembly, a local variable must be either a long, a structure, or a pointer, and be both within the first 16 longs and long-aligned
```

The next block fails to compile, with the `(m450)` form of that message:

```spin2
PUB badExample() | longVar, byte myByte, word myWord

  ORG
                mov     longVar, #0           ' OK - LONG local, declared first
                mov     myByte, #0            ' ERROR: BYTE local (m450)
  END
```

Local LONG variables map to fixed COG addresses, first declared to sixteenth declared:

| Local Position | COG Address |
|----------------|-------------|
| 1st LONG | $1E0 |
| 2nd LONG | $1E1 |
| ... | ... |
| 16th LONG | $1EF |

### Labels

Local labels, prefixed with `.`, are the normal choice inside an inline block:

```spin2
PUB i2cWrite(i2cbyte) : ackbit | scl, sda, tix, bits

  ORG
                shl       i2cbyte, #24

.wr_byte        mov       bits, #8              ' Local label
.wb0            shl       i2cbyte, #1       wc  ' Another local label
                drvc      sda
                waitx     tix
                drvh      scl
                waitx     tix
                waitx     tix
                drvl      scl
                waitx     tix
                djnz      bits, #.wb0           ' Branch to local label

.get_ack        drvh      sda                   ' Another local label
                waitx     tix
                drvh      scl
                waitx     tix
                testp     sda                wc
                muxc      ackbit, #1
                waitx     tix
                drvl      scl
  END
```

Global labels (without the `.` prefix) are also accepted inside an inline block. They live in a symbol table that is cleared at the end of each `ORG`/`ORGH` block. You can reuse a global label, unchanged, in a later inline block of the same method, but you cannot reference it from a different block than the one that defines it. That reference fails with `Undefined symbol`. Prefer local labels for anything that does not need to be visible elsewhere.

Use `#` to reference a label as an immediate branch target:

```spin2
PUB loopDemo(count)
  ORG
.loop           nop
                djnz      count, #.loop         ' Branch to label
                jmp       #.done                ' Jump to label
.done           nop
  END
```

### Conditional execution

Every PASM2 condition code works inside inline blocks, with one exception: `NOP` cannot carry a condition (`NOP cannot have a condition or _RET_`). That is a P2 instruction-set rule, not an inline one. Use a real instruction, such as a harmless `mov`, when you need a placeholder under a condition:

```spin2
PUB checkPin(pin, value) | result

  ORG
                testp     pin               wc  ' Set C flag
    if_c        jmp       #.high                ' Jump if pin high
    if_nc       jmp       #.low                 ' Jump if pin low

                cmp       value, #10        wz  ' Set Z flag
    if_z        mov       result, #1            ' If equal
    if_nz       mov       result, #0            ' If not equal

    if_c_and_z  mov       result, #2            ' If C and Z
    if_c_or_z   mov       result, #3            ' If C or Z
.high
.low
  END
```

### REP

```spin2
PUB repDemo() | sda, scl, tix
  ORG
                rep       #8, #9                ' Repeat next 8 instructions, 9 times
                 testp    sda               wc
    if_c         jmp      #.done
                 drvl     scl
                 waitx    tix
                 waitx    tix
                 drvh     scl
                 waitx    tix
                 waitx    tix
.done
  END
```

### Current address (`$`)

```spin2
PUB dollarDemo(pin)
  ORG
                jmp       #$                    ' Infinite loop (jump to self)
                testp     pin               wc
    if_nc       jmp       #$-2                  ' Jump back 2 instructions
  END
```

### Flag effects (WC, WZ, WCZ)

Flag modifiers follow the same rules as top-level PASM2. The [WC/WZ/WCZ Effects Guide](WC-WZ-WCZ-Effects-Guide.md) lists which instructions accept which effects:

```spin2
PUB effectsDemo(pin) | value
  ORG
                testp     pin               wc  ' Set C to pin state
                add       value, #1         wz  ' Set Z if result is zero
                shl       value, #1        wcz  ' Set both C and Z
  END
```

### Data declarations

Data goes inline the same way as in a DAT block. The block runs top to bottom, so put an early `ret` before the data, or the CPU will try to execute it:

```spin2
PUB dataDemo() : value
  ORG
                mov       value, k              ' Read the inline data
                ret                             ' Return before the data
k               long      12345                 ' Inline data
  END
```

---

## Patterns

### All standard PASM2 instructions

```spin2
DAT
hubAddr long 0

PUB example() | pin, value, count

  ORG
                ' I/O instructions
                drvh      pin                   ' Drive pin high
                drvl      pin                   ' Drive pin low
                drvc      pin                   ' Drive pin to C flag
                drvnot    pin                   ' Toggle pin
                testp     pin               wc  ' Test pin state

                ' ALU instructions
                mov       value, #100
                add       value, #1
                sub       value, #1
                shl       value, #8
                shr       value, #8

                ' Control flow
.loop           djnz      count, #.loop         ' Decrement and jump if not zero
                jmp       #.done                ' Unconditional jump

                ' Timing
                waitx     #100                  ' Wait for clock cycles (9-bit immediate: 0-511)

                ' Memory access
                rdlong    value, ##hubAddr      ' Read from hub
                wrlong    value, ##hubAddr      ' Write to hub
.done
  END
```

### I2C start sequence

```spin2
DAT
sclpin  long 18
sdapin  long 19
tixval  long 40

PUB start() | scl, sda, tix

  longmove(@scl, @sclpin, 3)              ' Copy pins & timing to locals

  ORG
                drvh      sda              ' SDA high
                drvh      scl              ' SCL high
                waitx     tix              ' Delay

                drvl      sda              ' SDA low (start condition)
                waitx     tix              ' Delay
                drvl      scl              ' SCL low
                waitx     tix              ' Delay
  END
```

### Pin toggle with count

```spin2
PUB togglePin(pin, count)

  ORG
.loop           drvnot    pin              ' Toggle pin
                waitx     ##1000           ' Delay (## since 1000 exceeds the 9-bit #imm range)
                djnz      count, #.loop    ' Repeat count times
  END
```

### Reading from hub memory

```spin2
PUB readBlock(p_buffer, count) | value

  ORG
.loop           rdbyte    value, p_buffer  ' Read byte from hub
                add       p_buffer, #1     ' Increment pointer
                ' ... process value ...
                djnz      count, #.loop    ' Loop for all bytes
  END
```

### SPI byte transfer

A `PRI` helper using inline PASM, called from a `PUB` method in the same object:

```spin2
CON
  SF_MOSI = 0
  SF_SCLK = 1

PUB main()
  flashSend(0, 0)

PRI flashSend(p_buffer, count) | tx_byte, bits

  ORG
.byte           rdbyte    tx_byte, p_buffer
                add       p_buffer, #1
                shl       tx_byte, #24+1  wc  ' MSB-justify, get D7 into C

                rep       @.done, #8          ' Repeat 8 times
                drvc      #SF_MOSI            ' Output data bit
                drvnot    #SF_SCLK            ' Toggle clock
                waitx     #2                  ' Delay
                drvnot    #SF_SCLK            ' Toggle clock
                shl       tx_byte, #1     wc  ' Next bit
.done
                djnz      count, #.byte       ' Loop for all bytes

                drvl      #SF_MOSI            ' MOSI low when done
  END
```

### Clock-stretch handling

The `testp`/`if_nc jmp #$-1` pair loops on the `testp` while the clock line is held low:

```spin2
PUB write(i2cbyte) : ackbit | scl, sda, tix, bits

  ORG
                shl       i2cbyte, #24

.wr_byte        mov       bits, #8
.wb0            shl       i2cbyte, #1     wc
                drvc      sda
                waitx     tix
                drvh      scl
                testp     scl             wc  ' Check for clock stretch
    if_nc       jmp       #$-1                ' Wait if clock held low
                waitx     tix
                waitx     tix
                drvl      scl
                waitx     tix
                djnz      bits, #.wb0

.get_ack        drvh      sda
                waitx     tix
                drvh      scl
                testp     scl             wc  ' Check for clock stretch
    if_nc       jmp       #$-1
                waitx     tix
                testp     sda             wc  ' Sample ack bit
                muxc      ackbit, #1
                waitx     tix
                drvl      scl
                waitx     tix
  END
```

---

## Anti-patterns

### Nesting ORG, ORGH, ALIGNW, or ALIGNL inside inline code

None of these directives can appear between an `ORG`/`ORGH` and its matching `END`, because an inline block is a single flat instruction stream. The compiler stops at the first one it meets. The next block fails to compile, with `ORG not allowed within inline assembly code`:

```spin2
PUB badExample()
  ORG
                nop
                ORG     $100              ' ERROR: ORG not allowed within inline assembly code
  END
```

| Directive inside the block | Error |
|----------------------------|-------|
| `ORG` | `ORG not allowed within inline assembly code` |
| `ORGH` | `ORGH not allowed within inline assembly code` |
| `ALIGNW` or `ALIGNL` | `ALIGNW/ALIGNL not allowed within inline assembly code` |

If you need a second inline region, close the current block with `END` and open a new `ORG`/`ORGH` afterward. That is legal and common (see "ORG with optional start address and limit" above).

### Accessing a BYTE, WORD, or 17th-and-later local

The next block fails to compile, with the `(m450)` form of the inline-local message:

```spin2
PUB badExample() | byte myByte, word myWord, longVar

  ORG
                mov     myByte, #0            ' ERROR: BYTE local (m450)
  END
```

Copy the value into one of the first 16 LONG locals before the inline block (with `longmove`, a plain assignment, or a method parameter) if you need it inside PASM.

### Giving `NOP` a condition

The next block fails to compile, with `NOP cannot have a condition or _RET_`:

```spin2
PUB badExample()
  ORG
    if_c        nop                           ' ERROR: NOP cannot have a condition or _RET_
  END
```

`NOP` is a fixed all-zero instruction word on the P2 and cannot carry a condition field. Use a genuinely conditional instruction, even a harmless one like `mov result, result`, where you need a placeholder under a condition.

### Immediate values wider than an instruction's `#` field

The next block fails to compile, with `Constant must be from 0 to 511 (m130)`:

```spin2
PUB badExample()
  ORG
                waitx     #1000                ' ERROR: Constant must be from 0 to 511 (m130)
  END
```

Most instructions' `D,S/#` and `S/#` forms take a 9-bit immediate (0-511) via the single `#`. Use `##` for a full 32-bit immediate (as in the "Pin toggle with count" pattern above), or load the value into a register first.

### Exceeding the block-size limit

A COG block of more than 287 instructions, plus the implicit `RET`, goes past the $120 ceiling and reports `Cog address exceeds limit (m113)`. An `ORGH` block of more than $FFFF longs reports `ORGH inline block exceeds $FFFF longs (including the added RET instruction)`. For routines too large for an inline block, put the code in a `DAT` block and launch it with `COGINIT` instead.

---

## Summary Table

| Feature | Supported | Notes |
|---------|-----------|-------|
| Local labels (`.name`) | Yes | Preferred |
| Global labels | Yes | Cleared at the end of each inline block |
| LONG local variables/parameters | Yes | First 16 only, declared before any BYTE/WORD local |
| BYTE/WORD locals | No | `... within the first 16 longs and long-aligned (m450)` |
| All PASM2 instructions | Yes | Subject to the instruction's own operand/effect rules |
| Conditional execution | Yes | All condition codes, except `NOP` cannot carry one |
| REP instruction | Yes | |
| Data declarations (BYTE/WORD/LONG) | Yes | |
| `$` current address | Yes | |
| `DITTO` blocks | Yes | A block still open at `END` reports `Expected DITTO END (m261)` |
| `ORG`/`ORGH`/`ALIGNW`/`ALIGNL` nested inside inline | No | Each errors by name |
| Empty `ORG`/`END` (no instructions between them) | Yes | The implicit `RET` fills the block; it compiles |
| ORG (COG) block-size limit | $120 longs (288, including implicit `RET`) | |
| ORGH (Hub) block-size limit | $FFFF longs (65,535, including implicit `RET`) | |

---

## Related Documentation

- [ORG Directives Usage Guide](ORG-Directives-Usage-Guide.md) - `ORG`/`ORGH` outside inline code, in top-level `DAT` blocks
- [WC/WZ/WCZ Effects Guide](WC-WZ-WCZ-Effects-Guide.md) - which instructions accept which flag effects
- [REP Instruction Usage Guide](REP-Instruction-Usage-Guide.md) - `REP` in full, including its non-inline forms
- [RES, FIT and END Usage Guide](RES-FIT-END-Usage-Guide.md) - `RES`, `FIT` and block termination in top-level `DAT` code
- [PASM2 Authoring Guide](PASM2-Authoring-Guide.md) - writing PASM2 outside of inline blocks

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
