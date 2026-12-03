# PNut-TS - RES, FIT and END Directives Usage Guide
A joint project between Chip Gracey and Stephen M Moraco.

![Project Maintenance][maintenance-shield]

[![License][license-shield]](../../../LICENSE)

[![Release][Release-shield]](https://github.com/ironsheep/PNut-TS/releases)

[![GitHub issues][Issues-shield]](https://github.com/ironsheep/PNut-TS/issues)

On this page you'll learn how the `RES`, `FIT` and `END` directives work in Spin2 and PASM2 as PNut-TS compiles them: what each one checks, which error it raises, and the one ordering rule that `RES` has. Every example here compiles as shown (the DAT-only fragments need nothing more than a `PUB` method somewhere in the file).

## Table of Contents

On this Page:

- [Overview](#overview) - the three directives side by side
- [RES - Reserve COG/LUT Space](#res---reserve-coglut-space) - working registers with no object code
- [FIT - Verify Code Fits](#fit---verify-code-fits) - the compile-time limit check
- [END - Terminate Inline Assembly](#end---terminate-inline-assembly) - closing an inline PASM block
- [Complete PASM Directive Reference](#complete-pasm-directive-reference) - where each directive is covered
- [Summary](#summary) - quick references
- [Best Practices](#best-practices) - habits that catch errors early
- [How to Contribute](#how-to-contribute)

Additional pages:

- [ORG Directives Usage Guide](ORG-Directives-Usage-Guide.md) - ORG, ORGH and ORGF
- [Inline PASM Usage Guide](Inline-PASM-Usage-Guide.md) - inline assembly in depth
- [DITTO Usage Guide](DITTO-Usage-Guide.md) - code and data replication
- [Data Packing and Alignment Guide](Data-Packing-Alignment-Guide.md) - ALIGNW and ALIGNL
- [PNut-TS documentation index](../../README.md) - the rest of the documentation

## Overview

| Directive | Purpose | Context |
|-----------|---------|---------|
| `RES` | Reserve uninitialized COG/LUT space | DAT blocks and inline assembly, COG mode only |
| `FIT` | Verify code and data fit within a limit | DAT blocks and inline assembly, COG or hub mode |
| `END` | Terminate an inline assembly block | PUB/PRI methods |

---

## RES - Reserve COG/LUT Space

### Purpose

`RES` reserves space in COG or LUT RAM and generates no object code. Use it to allocate working registers for PASM routines.

### Syntax

```spin2
DAT
        ORG     0
label   RES     4           ' Reserve 4 longs
alias   RES     0           ' Create a label at the current address without reserving space
```

### Parameters

| Parameter | Description |
|-----------|-------------|
| `label` | Symbol name for the reserved space (optional, but typical) |
| `count` | Number of longs to reserve (can be 0) |

### Key Characteristics

1. **COG mode only** - RES works after `ORG`, not in ORGH mode.
2. **No object code** - RES advances the COG address counter and produces no bytes in the object file.
3. **Uninitialized** - the compiler writes nothing to the reserved registers, so set a register before you read it.
4. **Long-aligned** - RES advances to the next long boundary before it reserves.
5. **It must come last** - the object image does not advance over a RES, but the COG address does. Anything that generates bytes after a RES lands in the image directly after the preceding code, yet is labelled with an address that skips the reserved space, so its labels no longer match where the data loads. The compiler does not warn about this (PNut doesn't either). Put every RES after all code and data, as the examples do.

### Examples

**Basic register allocation:**
```spin2
DAT
        ORG     0

entry   MOV     temp, #100
        ADD     temp, value
        RET

temp    RES     1               ' Reserve 1 long for a temporary variable
value   RES     1               ' Reserve 1 long for a value
buffer  RES     16              ' Reserve 16 longs for a buffer
```

**Zero-count label (alias):**
```spin2
DAT
        ORG     0

' Create an alias - both labels point to the same register
ma      RES     0               ' ma is an alias for x (RES 0 reserves no space)
x       RES     1               ' x occupies 1 long
```

**Task pointer array:**
```spin2
DAT
        ORG     $100

taskptr RES     $20             ' Reserve 32 longs for the task pointer list
```

### Restrictions

| Restriction | Error Message |
|-------------|---------------|
| Used in ORGH mode | `RES is not allowed in ORGH mode` |
| The reservation passes the limit set by `ORG` | `Cog address exceeds limit (m110)` |
| Count above $400, or negative | `Cog address exceeds limit (m114)` |

A plain `ORG` allows addresses up to $1F8 longs. `ORG 0` with an explicit start allows up to $200, and `ORG $200` allows up to $400. `ORG start,limit` sets the limit itself (the [ORG Directives Usage Guide](ORG-Directives-Usage-Guide.md) covers the details). The `RES` count is read as an unsigned 32-bit value, which is why -1 reports m114 and not m110.

### RES vs LONG for Data

| Aspect | `RES count` | `LONG 0[count]` |
|--------|-------------|-----------------|
| Initializes memory | No | Yes (to 0) |
| Generates object code | No | Yes |
| Valid in ORGH mode | No | Yes |
| Use case | COG working registers | Initialized data |

---

## FIT - Verify Code Fits

### Purpose

`FIT` checks at compile time that the current address has not passed a limit. It raises an error when your code or data is too large, and does nothing otherwise.

### Syntax

```spin2
DAT
        ORG     0
        NOP
        FIT     $1F0        ' Verify current address <= limit
```

### Parameters

| Parameter | Description |
|-----------|-------------|
| `limit` | Maximum address: in longs for COG mode, in bytes for hub mode |

### Behavior by Mode

**In COG mode (after ORG):**
- `limit` is a long address.
- The check is `cogOrg <= limit * 4` (a byte comparison inside the compiler), so an address equal to the limit passes.
- Error: `Cog address exceeds FIT limit`

**In hub mode (after ORGH, or in a DAT block with no ORG):**
- `limit` is a byte address, compared with the hub address counter.
- The check is `hubOrg <= limit`, so an address equal to the limit passes.
- Error: `Hub address exceeds FIT limit`

Both match `@@dirfit` in `REF-V52A/p2com.asm`.

### Common Limit Values

| Limit | Meaning |
|-------|---------|
| `$1F0` | User COG RAM, stopping short of the interrupt vector registers at $1F0-$1F5 and the PA/PB registers at $1F6-$1F7 |
| `$1F8` | COG RAM up to the end of PA/PB, which is also where a plain `ORG` stops on its own |
| `$200` | The end of COG RAM (the LUT starts here) |
| `$400` | COG plus LUT RAM |
| `496` | Decimal equivalent of $1F0 |

### Examples

**Standard COG program:**
```spin2
DAT
        ORG     0

entry   MOV     PA, #1
        ' ... lots of code ...
        JMP     #entry

vars    RES     10

        FIT     $1F0            ' Ensure we don't overwrite the special registers
```

**Split COG/LUT program:**
```spin2
DAT
        ORG     0

        ' COG code
        MOV     PA, #1
        CALL    #\lut_routine
        JMP     #$

        FIT     $200            ' Must fit in COG before the LUT

        ORG     $200            ' LUT code

lut_routine
        MOV     PB, #2
        RET

        FIT     $400            ' Must fit in the LUT
```

**Hub data table:**
```spin2
DAT
        ORGH    $400

zeroTable
        LONG    0[256]          ' 1KB of zeros: $400 up to $800

        FIT     $800            ' Table must not pass $800
```

**Calculated limits:**
```spin2
CON
  OverlayStart = $300

DAT
        ORG     0
        NOP                     ' ... base code ...
        FIT     OverlayStart    ' Must end before the overlay area
```

### FIT Without Errors

FIT is a pure compile-time check, so it does nothing when the limit is not exceeded:

```spin2
DAT
        ORG     0

        NOP                     ' Address $000
        NOP                     ' Address $001
        NOP                     ' Address $002

        FIT     $100            ' OK: $003 < $100, no error
```

### Restrictions

| Restriction | Error |
|-------------|-------|
| A label before `FIT` | `This directive cannot be preceded by a symbol` |
| Address passes the COG limit | `Cog address exceeds FIT limit` |
| Address passes the hub limit | `Hub address exceeds FIT limit` |

The next block fails to compile, with `This directive cannot be preceded by a symbol`:

```spin2
DAT
        ORG     0
        NOP
lab     FIT     5               ' ERROR: a label cannot sit on a FIT line
```

The next block fails to compile, with `Cog address exceeds FIT limit`:

```spin2
DAT
        ORG     0
        NOP
        NOP
        FIT     1               ' ERROR: the address is now 2, past the limit of 1
```

---

## END - Terminate Inline Assembly

### Purpose

`END` marks the end of an inline assembly block inside a PUB or PRI method. Inline assembly lets you put PASM code directly in a Spin2 method.

### Syntax

Pseudocode, as the placeholders are not real code:

```text
PUB/PRI method() | locals
  ' Spin2 code before inline assembly

  ORG                           ' or ORGH for hub-exec
  ' ... PASM instructions ...
  END                           ' End inline assembly block

  ' Spin2 code after inline assembly
```

### Key Characteristics

1. **Terminates the inline block** - `END` marks where PASM ends and Spin2 resumes.
2. **Inserts a RET** - the compiler enters a `RET` instruction at `END` (`enterDataLong(0xfd64002d)` in `compile_dat_blocks()`).
3. **Pairs with ORG/ORGH** - it is only valid inside an inline block.
4. **Alone on its line** - anything after `END` reports `Expected end of line (m281)`.

### Inline Assembly Basics

```spin2
PUB FastToggle(pin)

  ORG                           ' Begin inline PASM (COG execution)
                DRVNOT  pin     ' Toggle the pin (the register holds the pin number)
  END                           ' End inline PASM, implicit RET

  ' Execution returns here
```

### ORG vs ORGH for Inline

| Directive | Execution Location | Address Space |
|-----------|--------------------|---------------|
| `ORG` | COG RAM | Origin 0 to $120 longs (`ORG start,limit` also takes a limit up to $120) |
| `ORGH` | Hub RAM (hub-exec) | Up to $FFFF longs, including the added `RET` |

Code running from hub RAM fetches its instructions through the hub, so it is slower than code running from COG RAM. Both forms reach local variables the same way.

```spin2
PUB CogInline()
  ORG                           ' Execute from COG
                NOP
  END

PUB HubInline()
  ORGH                          ' Execute from hub RAM
                NOP
  END
```

### Full Example: I2C Start Sequence

```spin2
CON
  _clkfreq = 200_000_000

PUB start() | scl, sda, tix

  longmove(@scl, @sclpin, 3)    ' Copy pins and timing into the locals

  ORG
                DRVH    sda     ' SDA high
                DRVH    scl     ' SCL high
                WAITX   tix     ' Delay

                DRVL    sda     ' SDA low (start condition)
                WAITX   tix     ' Delay
                DRVL    scl     ' SCL low
                WAITX   tix     ' Delay
  END

DAT
sclpin  long    8               ' scl
sdapin  long    9               ' sda
ticks   long    100             ' tix
```

### Full Example: SPI Send

```spin2
CON
  _clkfreq = 200_000_000
  SF_MOSI  = 58
  SF_SCLK  = 61

PUB flash_send(p_buffer, count) | tx_byte

  ORG
                RDFAST  #0, p_buffer     ' Start fast read from hub

.byte           RFBYTE  tx_byte          ' Read byte to send
                SHL     tx_byte, #24+1  WC  ' MSB-justify, get D7 into C

                REP     @.done, #8       ' Repeat 8 times
                DRVC    #SF_MOSI         ' Output data bit
                DRVNOT  #SF_SCLK         ' Toggle clock
                WAITX   #2               ' Delay
                DRVNOT  #SF_SCLK         ' Toggle clock
                SHL     tx_byte, #1     WC  ' Next bit
.done
                DJNZ    count, #.byte    ' Loop for all bytes

                DRVL    #SF_MOSI         ' MOSI low when done
  END
```

### Local Variable Access

Inline PASM reaches the method's local variables by name:

```spin2
PUB Example() : sum | value

  value := 100

  ORG
                MOV     sum, value       ' Read a local variable
                ADD     sum, #50         ' Modify it
  END

  ' sum now contains 150
```

### Restrictions on Inline Assembly

| Restriction | Error Message |
|-------------|---------------|
| Missing `END`, end of file reached | `Expected END (m270)` |
| Missing `END`, the next PUB/PRI/CON/DAT block starts | `Expected instruction, directive, BYTE/WORD/LONG, or END` |
| `ORG` inside an inline block | `ORG not allowed within inline assembly code` |
| `ORGH` inside an inline block | `ORGH not allowed within inline assembly code` |
| `ALIGNW`/`ALIGNL` inside | `ALIGNW/ALIGNL not allowed within inline assembly code` |
| A `DITTO` block still open at `END` | `Expected DITTO END (m261)` |

`DITTO` itself works inside inline assembly, as long as its block closes with `DITTO END` before `END`. See the [DITTO Usage Guide](DITTO-Usage-Guide.md).

The next block fails to compile, with `Expected END (m270)`:

```spin2
CON
  _clkfreq = 200_000_000

PUB main()
  ORG
                NOP
```

### END vs RET

| Aspect | END | RET instruction |
|--------|-----|-----------------|
| Purpose | End the inline block | Return from a subroutine |
| Automatic RET | Yes, the compiler adds it | Manual |
| Returns to | Spin2 code | The PASM caller |
| Context | Inline only | Any PASM |

---

## Complete PASM Directive Reference

The directives and where each is covered:

| Directive | Guide | Purpose |
|-----------|-------|---------|
| ORG | [ORG Directives Usage Guide](ORG-Directives-Usage-Guide.md) | Set COG/LUT origin |
| ORGH | [ORG Directives Usage Guide](ORG-Directives-Usage-Guide.md) | Set hub origin |
| ORGF | [ORG Directives Usage Guide](ORG-Directives-Usage-Guide.md) | Fill to a COG address |
| RES | This guide | Reserve COG space |
| FIT | This guide | Verify code fits |
| END | This guide | End inline assembly |
| ALIGNW | [Data Packing and Alignment Guide](Data-Packing-Alignment-Guide.md) | Word alignment |
| ALIGNL | [Data Packing and Alignment Guide](Data-Packing-Alignment-Guide.md) | Long alignment |
| DITTO | [DITTO Usage Guide](DITTO-Usage-Guide.md) | Code/data replication |
| FILE | [FILE Usage Guide](FILE-Usage-Guide.md) | Include a binary file |

---

## Summary

### RES Quick Reference

```spin2
DAT
        ORG     0
        NOP
temp    RES     1               ' Reserve 1 long
alias   RES     0               ' Create an alias (no space)
buffer  RES     16              ' Reserve 16 longs
        FIT     $1F0            ' Verify fit
```

### FIT Quick Reference

```spin2
DAT
        ORG     0
        NOP                     ' ... code ...
        FIT     $1F0            ' COG mode: long address limit

        ORGH    $400
        LONG    0               ' ... data ...
        FIT     $800            ' Hub mode: byte address limit
```

### END Quick Reference

```spin2
PUB Method() | local
  ' Spin2 code

  ORG                           ' Begin inline PASM
                MOV     local, #100
  END                           ' End inline PASM (implicit RET)

  ' More Spin2 code
```

---

## Best Practices

1. **Always use FIT** - add `FIT` after COG code to catch overflow early:
   ```spin2
   DAT
           ORG
           NOP                     ' ... code ...
           FIT     $1F0
   ```

2. **Document RES allocations** - comment the purpose of each reserved register:
   ```spin2
   DAT
           ORG     0
           NOP
   temp    RES     1               ' Temporary calculation register
   count   RES     1               ' Loop counter
   buffer  RES     8               ' 8-long data buffer
   ```

3. **Use RES 0 for aliases** - give overlapping uses meaningful names:
   ```spin2
   DAT
           ORG     0
           NOP
   float_a RES     0               ' Alias for x during float ops
   x       RES     1               ' General purpose / float operand
   ```

4. **Keep inline assembly short** - put complex PASM in a DAT routine and start it on its own cog:
   ```spin2
   CON
     _clkfreq = 200_000_000

   PUB toggle(pin)
     ' Good: simple, focused inline
     ORG
             DRVNOT  pin
     END

   PUB launch()
     ' Better for complex code: call a DAT routine
     COGINIT(NEWCOG, @complex_routine, 0)

   DAT
           ORG     0
   complex_routine
           NOP                     ' ... the complex code ...
           JMP     #complex_routine
   ```

5. **Test FIT limits** - pick the limit from the Common Limit Values table above: `$1F0` for the standard user area, `$1F8` to include PA and PB, `$200` for full COG, `$400` for COG plus LUT.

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
