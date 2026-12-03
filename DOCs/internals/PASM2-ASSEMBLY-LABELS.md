# PNut-TS - PASM2 Assembly Labels Specification
A joint project between Chip Gracey and Stephen M Moraco.

![Project Maintenance][maintenance-shield]

[![License][license-shield]](../../LICENSE)

[![Release][Release-shield]](https://github.com/ironsheep/PNut-TS/releases)

[![GitHub issues][Issues-shield]](https://github.com/ironsheep/PNut-TS/issues)

On this page you'll learn how global and local labels scope inside a DAT block, which reference operators the compiler accepts, and the limits it enforces.

## Table of Contents

On this Page:

- [Overview](#overview) - global and local labels
- [Label Syntax Summary](#label-syntax-summary) - the three forms in one table
- [Global Labels](#global-labels) - definition, syntax, characteristics
- [Local Labels](#local-labels) - the dot and colon forms
- [Label Reference Operators](#label-reference-operators) - `#`, `#\`, `@`, `@@`, `$`, `$$`
- [Scope Boundary Rules](#scope-boundary-rules) - what starts a new local scope
- [Best Practices](#best-practices) - naming
- [Compiler Implementation Notes](#compiler-implementation-notes) - the scope counter and the limits
- [See Also](#see-also)
- [How to Contribute](#how-to-contribute)

Additional pages:

- [Theory of Operations](Theory-of-Operations.md) - overall compiler architecture
- [SPIN2 .bin format](SPIN2-BIN-Format.md) - binary output format details
- [PNut-TS documentation index](../README.md) - the rest of the documentation

## Overview

PASM2 (Propeller 2 Assembly) supports two scoping levels for labels within DAT blocks: **global labels** and **local labels**. This scoping mechanism allows code reuse of common label names (like `loop`, `done`, `exit`) without naming collisions across different routines.

## Label Syntax Summary

| Label Type | Syntax | Scope | Example Definition | Example Reference |
|------------|--------|-------|-------------------|-------------------|
| Global | `name` | Entire DAT block | `my_routine` | `#my_routine` |
| Local (dot) | `.name` | Current global scope | `.loop` | `#.loop` |
| Local (colon) | `:name` | Current global scope | `:retry` | `#:retry` |

## Global Labels

### Definition

Global labels are defined by placing an identifier at the start of a line (or in the label field) without any prefix character.

### Syntax

```
labelname    [instruction]    [operands]    [effects]    'comment
```

### Characteristics

- Visible throughout the entire `DAT` block
- Can be referenced from Spin2 code using `@labelname`
- Defining a new global label resets the local label scope
- Must begin with a letter (A-Z, a-z) or underscore (_)
- May contain letters, digits (0-9), and underscores
- Maximum length: 30 characters, enforced; a longer symbol is a compile error

### Examples

```spin2
DAT             org

' Global labels - visible everywhere in DAT block
init_routine    mov     x, #0           ' routine entry point
                add     x, #1
                ret

data_table      long    $DEAD_BEEF      ' data with global label
                long    $CAFE_BABE

math_helper     abs     x               ' another routine
                ret
```

## Local Labels

### Definition

Local labels are defined by prefixing an identifier with either a dot (`.`) or colon (`:`). Both prefixes are functionally equivalent.

### Syntax

```
.labelname   [instruction]    [operands]    [effects]    'comment
:labelname   [instruction]    [operands]    [effects]    'comment
```

### Characteristics

- Visible only within the scope of the preceding global label
- Scope ends when the next global label is defined
- Same local name can be reused under different global labels
- Internally mangled by the compiler (e.g., `loop'0001`) for uniqueness
- Must begin with a letter or underscore (after the prefix)
- Each new global label or storage line takes one step of the scope counter,
  which allows 9,999 steps per object (see Compiler Implementation Notes)

### Examples

```spin2
DAT             org

send_byte       rdbyte  x, ptr          ' global: send_byte
                call    #.wait          ' reference local .wait
.loop           testp   tx_pin    wc    ' local: .loop (scope: send_byte)
        if_nc   jmp     #.loop
                wypin   x, tx_pin
.wait           testp   tx_pin    wc    ' local: .wait (scope: send_byte)
        if_c    jmp     #.wait
                ret

recv_byte       testp   rx_pin    wc    ' global: recv_byte (new scope begins)
        if_nc   jmp     #.wait          ' this .wait is different from above
.wait           testp   rx_pin    wc    ' local: .wait (scope: recv_byte)
        if_nc   jmp     #.wait
                rdpin   x, rx_pin
.loop           shr     x, #24          ' local: .loop (scope: recv_byte)
                ret
```

## Label Reference Operators

| Operator | Meaning | Context |
|----------|---------|---------|
| `#label` | Immediate value. In `JMP` and `CALL` it is a relative branch; elsewhere it is the label's value (a cog label's cog address) | PASM instructions |
| `#.local` | The same, for a local label | PASM instructions |
| `#\label` | Forces an absolute 20-bit address (`R = 0`) in `JMP`, `CALL` and the other branches that take one (`p2kbPasm2BranchAddressing`) | PASM instructions |
| `#\.local` | The same, for a local label | PASM instructions |
| `@label` | Hub address of label | Spin2 or PASM |
| `@@label` | In a Spin2 expression, adds the object base to the operand (the compiler emits `bc_add_pbase`) | Spin2 |
| `$` | Current origin: the cog long address after `ORG`, the hub address after `ORGH` | DAT blocks only; an error in `CON` and `OBJ` blocks |
| `$$` | The DITTO index | Inside a `DITTO` block only |

### Reference Examples

```spin2
DAT             org

routine         jmp     #.skip          ' jump to local label
                long    0
.skip           mov     x, #routine     ' load address of global
                call    #\.helper       ' absolute call to local
                ret

.helper         nop
                ret

' In ORGH (hub) mode:
                orgh
hub_data        byte    "Hello", 0
hub_routine     long    @routine        ' hub address of COG routine
```

## Scope Boundary Rules

1. **Global label definition** - Starts a new local scope; resets the local scope counter
2. **Storage lines** (`BYTE`, `WORD`, `LONG`, `RES`, or a DAT `STRUCT` symbol at the start of a line, with no label of their own) - Also increment the scope counter when defining data
3. **End of DAT block** - Terminates all label scopes

### Scope Boundary Example

```spin2
DAT             org

func_a          mov     x, #1           ' Global: func_a, scope #1 begins
.loop           djnz    x, #.loop       ' Local .loop in scope #1

data_block      long    0, 0, 0, 0      ' Global: data_block, scope #2 begins

func_b          mov     y, #2           ' Global: func_b, scope #3 begins
.loop           djnz    y, #.loop       ' Local .loop in scope #3 (different from scope #1)
.done           ret                     ' Local .done in scope #3
```

## Best Practices

1. **Use descriptive global names** for routine entry points: `send_packet`, `init_uart`, `calc_crc`
2. **Use short local names** for flow control: `.loop`, `.done`, `.retry`, `.skip`, `.exit`
3. **Prefer dot notation** (`.label`) over colon notation (`:label`) for consistency with modern convention
4. **Keep local labels near their references** to improve readability
5. **Limit symbol names to 30 characters**: this is a language rule enforced by both compilers, not a portability courtesy; exceeding it is a compile error

## Compiler Implementation Notes

- The compiler maintains an internal scope counter (`asmLocal`, in `SpinResolver`) that increments with each new global label or storage line (`incrementLocalScopeCounter()`) and is reset at the start of each object's compile
- Local labels are internally stored as `name'NNNN` where `NNNN` is the 4-digit scope counter (`checkLocalSymbol()`)
- The counter stops at 9,999 per object: the next step is the error `Limit of 10k DAT symbols exceeded` (`incrementLocalScopeCounter()`)
- **PNut-TS enforces the 30-character symbol limit**, as original PNut does.
  Over-length symbols are rejected with `Symbol exceeds 30 characters`
  (`symbolNameConversion()` in `src/classes/spinElementizer.ts`,
  `MAX_SYMBOL_LENGTH = 30`); original PNut reports the same text
  (`error_sexc`, `REF-V52A/p2com.asm`)

## See Also

- [Theory-of-Operations.md](Theory-of-Operations.md) - Overall compiler architecture
- [SPIN2-BIN-Format.md](SPIN2-BIN-Format.md) - Binary output format details

---

*Verified against the compiler source for 1.55.13 (2026-12-03): the 30-character
limit, the scope-counter limit, the `asmLocal` scope counter and the
`name'NNNN` local-label mangling, each by the routine named above. The three
scoping examples (the send/recv example, the reference example and the scope
boundary example) were compiled with the names they use (`x`, `y`, `ptr`,
`tx_pin`, `rx_pin`) defined.*

## How to Contribute

This is a project supporting our P2 Development Community. Please feel free to contribute to this project. You can contribute in the following ways:

- File **Feature Requests** or **Issues** (describing things you are seeing while using our code) at the [Project Issue Tracking Page](https://github.com/ironsheep/PNut-TS/issues)
- Fork this repo and then add your code to it. Finally, create a Pull Request to contribute your code back to this repository for inclusion with the projects code. See [Preparing a pull request](../../BUILD-RUN.md#preparing-a-pull-request)

---

> If you find this kind of written explanation useful, helpful I would be honored by your helping me out for a couple of :coffee:'s or :pizza: slices -or- you can support my efforts by contributing at my Patreon site!
>
> [![coffee](https://www.buymeacoffee.com/assets/img/custom_images/black_img.png)](https://www.buymeacoffee.com/ironsheep) &nbsp;&nbsp; -OR- &nbsp;&nbsp; [![Patreon](../images/patreon.png)](https://www.patreon.com/IronSheep?fan_landing=true)[Patreon.com/IronSheep](https://www.patreon.com/IronSheep?fan_landing=true)

---

## Disclaimer and Legal

Parallax, Propeller Spin, and the Parallax and Propeller Hat logos are trademarks of Parallax Inc., dba Parallax Semiconductor

---

## License

Licensed under the MIT License.

Follow these links for more information:

### [Copyright](../../copyright) | [License](../../LICENSE)

[maintenance-shield]: https://img.shields.io/badge/maintainer-stephen%40ironsheep%2ebiz-blue.svg?style=for-the-badge

[license-shield]: https://img.shields.io/badge/License-MIT-yellow.svg

[Release-shield]: https://img.shields.io/github/release/ironsheep/PNut-TS/all.svg

[Issues-shield]: https://img.shields.io/github/issues/ironsheep/PNut-TS.svg
