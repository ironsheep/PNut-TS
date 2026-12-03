# PNut-TS - PASM2 Authoring Guide
A joint project between Chip Gracey and Stephen M Moraco.

![Project Maintenance][maintenance-shield]

[![License][license-shield]](../../../LICENSE)

[![Release][Release-shield]](https://github.com/ironsheep/PNut-TS/releases)

[![GitHub issues][Issues-shield]](https://github.com/ironsheep/PNut-TS/issues)

On this page you'll learn what to know when writing PASM2 (Propeller 2 assembly) for the PNut-TS compiler: the address spaces and origin limits, operand encoding and `##`, the `PTRx` forms, condition codes and effects, expressions, labels, the built-in constants, and the errors you can expect. Every claim was checked against `src/classes/spinResolver.ts`, `src/classes/parseUtils.ts` or `src/classes/types.ts`, and every code block was compiled with PNut-TS. This page is about how the compiler reads your source. For what each instruction does, use the P2 instruction reference.

## Table of Contents

On this Page:

- [Memory Model and Address Spaces](#memory-model-and-address-spaces) - cog, LUT, hub, and the origin limits
- [Special Registers](#special-registers) - `PA` to `INB`
- [Operand Encoding](#operand-encoding) - `#`, `##`, `\`, and the AUG instructions
- [PTRx Addressing Modes](#ptrx-addressing-modes) - indexes, pre and post modification
- [Condition Codes](#condition-codes) - the sixteen conditions and their names
- [Instruction Effects](#instruction-effects) - `WC`, `WZ`, `WCZ`, `ANDC` and friends
- [Expression Evaluation](#expression-evaluation) - precedence, number forms, floats, `$`, `DITTO`
- [Symbols and Labels](#symbols-and-labels) - naming, global and local labels
- [Built-in Constants](#built-in-constants) - values the compiler defines
- [Error Conditions and Constraints](#error-conditions-and-constraints) - messages and what causes them
- [Quick Reference](#quick-reference) - addresses and names on one screen
- [How to Contribute](#how-to-contribute)

Additional pages:

- [ORG Directives Usage Guide](ORG-Directives-Usage-Guide.md) - `ORG`, `ORGH`, `ORGF` and the limits in detail
- [RES, FIT and END Usage Guide](RES-FIT-END-Usage-Guide.md) - the space-reserving directives
- [WC, WZ and WCZ Effects Guide](WC-WZ-WCZ-Effects-Guide.md) - flag effects
- [DITTO Usage Guide](DITTO-Usage-Guide.md) - repeating source lines
- [Inline PASM Usage Guide](Inline-PASM-Usage-Guide.md) - `ORG` inside a method
- [Addressing Usage Guide](Addressing-Usage-Guide.md) - `@`, `@@` and `^@`
- [PNut-TS documentation index](../../README.md) - the rest of the documentation

## Memory Model and Address Spaces

### Address spaces

| Memory | Address range | Size | Notes |
|--------|---------------|------|-------|
| Cog RAM | $000 - $1FF | 512 longs | local to each cog; addresses count longs |
| LUT RAM | $200 - $3FF | 512 longs | local to each cog; `RDLUT`/`WRLUT` |
| Hub | $00000 - $FFFFF | 1 MB of address space | shared by all cogs; addresses count bytes |

The compiler accepts hub addresses up to $FFFFF (`obj_size_limit`, 20 bits). The RAM on a P2 chip is 512 KB of that range, so a program has to fit in $00000 to $7FFFF to run. The compiler does not check that.

### Cog RAM layout

```text
$000 - $1EF  general purpose registers (496 longs)
$1F0 - $1FF  special purpose registers (16 longs)
```

The special registers are in [Special Registers](#special-registers).

### Hub notes

- In a Spin2 program the image is the interpreter (6,280 bytes in the current release) followed by your program, and the interpreter keeps the clock settings in hub long `CLKMODE` ($40) and long `CLKFREQ` ($44), the addresses the compiler gives those two symbols. A PASM2-only file has no interpreter.
- The default `ORGH` origin in a Spin2 file is $400, and `ORGH` below $400 in a Spin2 file stops with `Hub address below $400 limit`. Hub-exec code runs at $400 and up on the P2.
- LUT RAM can also hold code or data, and two cogs can share their LUT with `SETLUTS`.

### Origin directives and their limits

| Directive | Counts in | Start | Limit |
|-----------|-----------|-------|-------|
| `ORG` | longs (cog) | 0 | $1F8 |
| `ORG address`, address below $200 | longs | address | $200 |
| `ORG address`, address $200 or more | longs | address | $400 |
| `ORG address, limit` | longs | address | limit |
| `ORGH` in a Spin2 file | bytes (hub) | $400 | $100000 |
| `ORGH` in a PASM2-only file | bytes | the current offset | $100000 |
| `ORGH address, limit` | bytes | address | limit |
| `ORG` inside a method (inline) | longs | 0 or the address given | $120 |

The default cog limit of $1F8 leaves the sixteen special registers above it free. `ORG address` with an address above $400 stops with `Cog address exceeds $400 limit (m120)`.

## Special Registers

| Address | Register | Notes |
|---------|----------|-------|
| $1F0 | IJMP3 | interrupt 3 jump address |
| $1F1 | IRET3 | interrupt 3 return address |
| $1F2 | IJMP2 | interrupt 2 jump address |
| $1F3 | IRET2 | interrupt 2 return address |
| $1F4 | IJMP1 | interrupt 1 jump address |
| $1F5 | IRET1 | interrupt 1 return address |
| $1F6 | PA | general register, also a `CALLD` and `LOC` target |
| $1F7 | PB | general register, also a `CALLD` and `LOC` target |
| $1F8 | PTRA | hub pointer A |
| $1F9 | PTRB | hub pointer B |
| $1FA | DIRA | pin direction, pins 0 to 31 |
| $1FB | DIRB | pin direction, pins 32 to 63 |
| $1FC | OUTA | output state, pins 0 to 31 |
| $1FD | OUTB | output state, pins 32 to 63 |
| $1FE | INA | input state, pins 0 to 31 |
| $1FF | INB | input state, pins 32 to 63 |

The interrupt registers pair up by level:

| Level | Jump | Return |
|-------|------|--------|
| INT1 | IJMP1 ($1F4) | IRET1 ($1F5) |
| INT2 | IJMP2 ($1F2) | IRET2 ($1F3) |
| INT3 | IJMP3 ($1F0) | IRET3 ($1F1) |

```spin2
DAT
        org

start   mov     PTRA, ##hubBuf        ' load a hub address into PTRA
        rdlong  value, PTRA           ' read the long it points to
        wrlong  value, PTRA           ' write it back
        mov     PA, #5                ' PA is also an ordinary register
        wxpin   value, PA             ' here it names pin 5
        jmp     #start

value   long    0

        orgh
hubBuf  long    $12345678

PUB main()
```

## Operand Encoding

### Immediate prefixes

| Prefix | Range | How it is encoded |
|--------|-------|-------------------|
| `#` | 0 to 511 | 9 bits in the S (or D) field. Over 511 stops with `Constant must be from 0 to 511 (m130)` |
| `##` | any 32-bit value | an AUGS (or AUGD) instruction carrying bits 31 to 9, and the low 9 bits in the instruction |

The hub-memory instructions (`RDBYTE`, `RDLONG`, `WRLONG` and the like) read bit 8 of S as the `PTRx` select, so their `#` immediate is limited to 0 to 255. `rdlong a, #300` stops with `Constant must be from 0 to 255`. Use `##` for the full range.

### Automatic augmentation

When you write `##value`, the compiler emits the augment instruction in front. The AUG word is `$0F000000` for AUGS and `$0F800000` for AUGD, with your condition in bits 31 to 28 (a `_RET_` condition becomes always) and `value >> 9` in the low 23 bits (`emitAugDS()`).

```spin2
DAT
        org

        mov     acc, #255             ' fits in 9 bits, no augment
        mov     acc, ##$12345678      ' AUGS $12345678>>9, then MOV with the low 9 bits
        wrlong  ##$12345678, ptra     ' ## in the D position gives an AUGD

acc     long    0

PUB main()
```

Compiling the `##$12345678` line puts `AUGS` first, and the listing shows the long `$FF091A2B`, which is `$0F000000 | (condition << 28) | ($12345678 >> 9)`.

### Branch targets: `#`, `##` and `\`

For `JMP`, `CALL` and the other branches, an immediate target is encoded **relative** to the instruction by default, when the target is in the same space: hub addresses of $400 and up in hub mode, cog addresses below $400 in cog mode. A backslash forces an **absolute** target:

```spin2
DAT
        org

entry   jmp     #target               ' relative
        jmp     #\target              ' absolute address
        call    #\target
target  nop

PUB main()
```

- A `#` branch reaches -$100 to +$FF longs. Further stops with `Relative address is out of range`. A `##` branch uses AUGS and reaches 20 bits.
- A relative target that is not on an instruction boundary stops with `Relative address is not aligned with instruction (m500)` or `(m501)`.
- An address above $FFFFF stops with `Address must not exceed $FFFFF (m001)`.
- A branch from cog code to a hub address (or the reverse) stops with `Relative addresses cannot cross between cog and hub domains`.
- `CALLD` with a long-form target needs D to be PA, PB, PTRA or PTRB, or it stops with `D register must be PA/PB/PTRA/PTRB (m160)` and its siblings.

### `@` in a DAT block

In `DAT`, `@label` is the offset of the label from the start of the object, not a hub address. `mov ptr, ##@label` loads that offset. To get a hub address in Spin2 code, use `@label` there, see the [Addressing Usage Guide](Addressing-Usage-Guide.md).

### The S field

```text
bits [8:0]   S value (0 to 511)
bit  [18]    I flag, 1 when S is an immediate
```

With I = 1, S holds the literal, and `##` extends it through AUGS. With I = 0, S names a register, $000 to $1FF (`Register cannot exceed $1FF`).

## PTRx Addressing Modes

`PTRA` and `PTRB` are the hub pointers. The forms the compiler accepts, from `tryPtraPtrb()`:

| Form | Syntax | Index | Update |
|------|--------|-------|--------|
| Plain | `PTRA` | none | none |
| Indexed | `PTRA[n]` | -32 to 31 | none |
| Long index | `PTRA[##n]` | 20 bits | none |
| Post-increment | `PTRA++` or `PTRA++[n]` | n is 1 to 16 | after the access |
| Post-decrement | `PTRA--` or `PTRA--[n]` | n is 1 to 16 | after the access |
| Pre-increment | `++PTRA` or `++PTRA[n]` | n is 1 to 16 | before the access |
| Pre-decrement | `--PTRA` or `--PTRA[n]` | n is 1 to 16 | before the access |

`PTRB` works the same way. Without an index, the step is one item. An index outside the range stops with `PTRA/PTRB index constant must range from -32 to 31` for the plain form and `... from 1 to 16` for the modifying forms. `PTRA[#5]` is not accepted; the single `#` stops with `Expected "#"`, so write `PTRA[5]` or `PTRA[##5]`. The index counts items of the instruction's size, as the P2 does: longs for `RDLONG`, bytes for `RDBYTE`.

```spin2
DAT
        org

        rdlong  value, PTRA           ' read at PTRA
        rdlong  value, PTRA[5]        ' read 5 items past PTRA
        rdlong  value, PTRA[-3]       ' read 3 items before PTRA
        rdlong  value, PTRA[##100000] ' long index

        rdlong  value, PTRA++         ' read, then step on
        rdlong  value, PTRA++[4]      ' read, then step 4
        rdlong  value, PTRA--[2]      ' read, then step back 2
        rdlong  value, ++PTRA         ' step, then read
        rdlong  value, ++PTRA[4]
        rdlong  value, --PTRB[2]

value   long    0

PUB main()
```

## Condition Codes

The condition occupies bits 31 to 28 of the instruction. Prefix an instruction with it: `IF_Z MOV x, #1`.

### The sixteen conditions

| Value | Name | Aliases | Runs when |
|-------|------|---------|-----------|
| $0 | `_RET_` | none | always, then returns |
| $1 | `IF_NC_AND_NZ` | `IF_NZ_AND_NC`, `IF_GT`, `IF_A` | C clear and Z clear |
| $2 | `IF_NC_AND_Z` | `IF_Z_AND_NC` | C clear and Z set |
| $3 | `IF_NC` | `IF_GE`, `IF_AE` | C clear |
| $4 | `IF_C_AND_NZ` | `IF_NZ_AND_C` | C set and Z clear |
| $5 | `IF_NZ` | `IF_NE` | Z clear |
| $6 | `IF_C_NE_Z` | `IF_Z_NE_C`, `IF_DIFF` | C and Z differ |
| $7 | `IF_NC_OR_NZ` | `IF_NZ_OR_NC` | C clear or Z clear |
| $8 | `IF_C_AND_Z` | `IF_Z_AND_C` | C set and Z set |
| $9 | `IF_C_EQ_Z` | `IF_Z_EQ_C`, `IF_SAME` | C and Z the same |
| $A | `IF_Z` | `IF_E` | Z set |
| $B | `IF_NC_OR_Z` | `IF_Z_OR_NC` | C clear or Z set |
| $C | `IF_C` | `IF_LT`, `IF_B` | C set |
| $D | `IF_C_OR_NZ` | `IF_NZ_OR_C` | C set or Z clear |
| $E | `IF_C_OR_Z` | `IF_Z_OR_C`, `IF_LE`, `IF_BE` | C set or Z set |
| $F | `IF_ALWAYS` | none | always |

Condition value 0 is `_RET_`: the instruction executes and then the cog returns. There is no `IF_NEVER` on the P2. A line that begins `if_never mov a, #1` is read as a label named `if_never`.

### Binary-pattern names

Each name gives the C and Z pattern that runs the instruction. `IF_0000` to `IF_1111` are the sixteen values written as four bits in the order of the table above.

| Name | C | Z | Same as |
|-------|---|---|---------|
| `IF_00` | 0 | 0 | `IF_NC_AND_NZ` |
| `IF_01` | 0 | 1 | `IF_NC_AND_Z` |
| `IF_10` | 1 | 0 | `IF_C_AND_NZ` |
| `IF_11` | 1 | 1 | `IF_C_AND_Z` |
| `IF_X0` | any | 0 | `IF_NZ` |
| `IF_X1` | any | 1 | `IF_Z` |
| `IF_0X` | 0 | any | `IF_NC` |
| `IF_1X` | 1 | any | `IF_C` |
| `IF_NOT_00` | | | `IF_C_OR_Z` |
| `IF_NOT_01` | | | `IF_C_OR_NZ` |
| `IF_NOT_10` | | | `IF_NC_OR_Z` |
| `IF_NOT_11` | | | `IF_NC_OR_NZ` |

### Comparison names after `CMP`

| Condition | Names | Meaning |
|-----------|-------|---------|
| `IF_C` | `IF_B`, `IF_LT` | below, less than |
| `IF_NC` | `IF_AE`, `IF_GE` | above or equal, greater or equal |
| `IF_NC_AND_NZ` | `IF_A`, `IF_GT` | above, greater than |
| `IF_C_OR_Z` | `IF_BE`, `IF_LE` | below or equal, less or equal |
| `IF_Z` | `IF_E` | equal |
| `IF_NZ` | `IF_NE` | not equal |

### MODCZ constants

`MODCZ` takes two of the condition values as constants, spelled with a leading underscore (`_CLR` is 0, `_SET` is 15, and `_C`, `_NC`, `_Z`, `_NZ` and the rest follow the table above):

```spin2
DAT
        org

        modcz   _clr, _set wcz        ' C = 0, Z = 1
        modcz   _c, _z wc             ' C = C, Z = Z, so no change
        modcz   _nc, _nz wz           ' C = NOT C, Z = NOT Z

PUB main()
```

## Instruction Effects

An effect is written after the operands. The compiler ORs the effect value, shifted left 19, into the instruction (`attemptedEffects << 19`).

| Effect | Value | Sets |
|--------|-------|------|
| none | 0000 | no flag |
| `WZ` | 0001 | Z |
| `WC` | 0010 | C |
| `WCZ` | 0011 | C and Z |
| `ANDC` | 0110 | C = C AND result |
| `ANDZ` | 0101 | Z = Z AND result |
| `ORC` | 1010 | C = C OR result |
| `ORZ` | 1001 | Z = Z OR result |
| `XORC` | 1110 | C = C XOR result |
| `XORZ` | 1101 | Z = Z XOR result |

```spin2
DAT
        org

        add     x, y wc               ' update carry
        add     x, y wz               ' update zero
        add     x, y wcz              ' update both
        testp   #5 andc               ' C = C AND pin state
        testp   #5 orc
        testp   #5 xorc

x       long    0
y       long    0

PUB main()
```

Not every instruction takes every effect. An effect the instruction does not allow stops with `This effect is not allowed for this instruction`. `NOP` takes no condition at all: `NOP cannot have a condition or _RET_`.

## Expression Evaluation

### Operator precedence

Highest binding first. These tables list the operators the compiler knows, from `parseUtils.ts`.

| Level | Operators |
|-------|-----------|
| 0 | unary: `-` `!` `ABS` `FABS` `ENCOD` `DECOD` `BMASK` `ONES` `SQRT` `FSQRT` `QLOG` `QEXP` `LOG2` `LOG10` `LOG` `EXP2` `EXP10` `EXP` |
| 1 | `>>` `<<` `SAR` `ROR` `ROL` `REV` `ZEROX` `SIGNX` |
| 2 | `&` |
| 3 | `^` |
| 4 | `\|` |
| 5 | `*` `*.` `/` `/.` `+/` `//` `+//` `SCA` `SCAS` `FRAC` |
| 6 | `+` `+.` `-` `-.` `POW` |
| 7 | `#>` `<#` (limit to a minimum, to a maximum) |
| 8 | `ADDBITS` `ADDPINS` |
| 9 | `<` `<.` `+<` `<=` `<=.` `+<=` `==` `==.` `<>` `<>.` `>=` `>=.` `+>=` `>` `>.` `+>` `<=>` |
| 10 | `!!` `NOT` |
| 11 | `&&` `AND` |
| 12 | `^^` `XOR` |
| 13 | `\|\|` `OR` |
| 14 | `? :` (ternary), lowest |

### Number forms

| Form | Prefix | Example |
|------|--------|---------|
| Decimal | none | `123` |
| Hexadecimal | `$` | `$DEAD` |
| Binary | `%` | `%1010` |
| Quaternary | `%%` | `%%0213` |
| Packed characters | `%"` | `%"ABCD"` (up to four characters, first one in the low byte) |
| Character | `"` | `"A"` |

Underscores are allowed in numbers: `$DEAD_BEEF`, `%1010_0011`.

### Floating point

```spin2
DAT
        long    3.14159               ' decimal float, $40490FCF
        long    1.23e-4               ' scientific notation, $3900F990
        long    $40490FDB             ' the float PI, written as hex
        long    FLOAT(3)              ' integer to float
        long    ROUND(2.6)            ' float to the nearest integer, 3
        long    TRUNC(2.6)            ' float to an integer, cut off, 2

PUB main()
```

### `$` and `DITTO`

`$` is the current origin of the `DAT` block: a cog address in cog mode and a hub address in hub mode. `$$` is the repeat index inside a `DITTO` block. **`DITTO` needs `{Spin2_v50}`.**

```spin2
{Spin2_v50}
DAT
        org

        jmp     #$                    ' jump to self
        jmp     #$-1                  ' jump back one instruction

        ditto   4
        long    $$ * 100              ' emits 0, 100, 200, 300
        ditto   end

PUB main()
```

## Symbols and Labels

### Naming

- The first character is a letter or an underscore. The rest are letters, digits or underscores.
- Names are not case sensitive.
- A name can be at most **30 characters**, and a longer one stops with `Symbol exceeds 30 characters`. PNut has the same limit.
- Names that are reserved words cannot be labels. `next`, `other`, `cmp`, `add` and the instruction and directive names are among them.

### Global labels

A label at the start of a line, with no prefix, is global. It is visible through the whole `DAT` block and from Spin2 as `@label`. A new global label begins a new local scope.

```spin2
DAT
        org

init_routine
        mov     x, #0
        ret

main_loop
        call    #init_routine
        jmp     #main_loop

x       long    0

PUB main()
```

### Local labels

A local label starts with `.`, or with `:` (the older form), and belongs to the global label above it.

```spin2
DAT
        org

send_byte
        mov     bits, #8
.loop   shl     data, #1 wc           ' local to send_byte
        djnz    bits, #.loop
        ret

recv_byte
        mov     bits, #8
.loop   testp   #5 wc                 ' a different .loop, in recv_byte
        rcl     data, #1
        djnz    bits, #.loop
        ret

bits    long    0
data    long    0

PUB main()
```

The compiler stores a local label as `name'NNNN`, where `NNNN` is the scope counter padded to four digits. The counter goes up for each line that starts a global symbol or reserves storage, and the compile stops with `Limit of 10k DAT symbols exceeded` when it passes 9,999. A bad prefix stops with `Expected a local symbol`.

### Label references

| Syntax | Meaning |
|--------|---------|
| `#label` | immediate address, relative for a branch |
| `#.local` | the same, for a local label |
| `#\label` | absolute address |
| `@label` | in `DAT`, the offset of the label from the start of the object |

## Built-in Constants

### Booleans and limits

| Constant | Value | Notes |
|----------|-------|-------|
| `FALSE` | $00000000 | |
| `TRUE` | $FFFFFFFF | all bits set |
| `NEGX` | $80000000 | most negative |
| `POSX` | $7FFFFFFF | most positive |
| `PI` | $40490FDB | a float |

### Execution modes for `COGINIT` and `COGSPIN`

| Constant | Value |
|----------|-------|
| `COGEXEC` | %000000 |
| `HUBEXEC` | %100000 |
| `NEWCOG` | %010000 |
| `COGEXEC_NEW` | %010000 |
| `HUBEXEC_NEW` | %110000 |
| `COGEXEC_NEW_PAIR` | %010001 |
| `HUBEXEC_NEW_PAIR` | %110001 |

### Smart pin constants

These start `P_`. Examples that exist:

```spin2
CON
  v1 = P_ADC             ' ADC mode
  v2 = P_ADC_1X          ' ADC with 1x gain
  v3 = P_ADC_10X         ' ADC with 10x gain
  v4 = P_DAC_990R_3V     ' DAC, 990 ohm, 3.3V
  v5 = P_PULSE           ' pulse mode
  v6 = P_PWM_TRIANGLE    ' triangle PWM
  v7 = P_PWM_SAWTOOTH    ' sawtooth PWM
  v8 = P_SYNC_TX         ' synchronous transmit
  v9 = P_SYNC_RX         ' synchronous receive
  v10 = P_ASYNC_TX       ' asynchronous transmit
  v11 = P_ASYNC_RX       ' asynchronous receive

PUB main()
```

There are many more. A bare `P_DAC` is not defined.

### Streamer constants

These start `X_`. Examples that exist:

```spin2
CON
  s1 = X_IMM_32X1_LUT        ' immediate, 32 bits by 1, LUT
  s2 = X_IMM_16X2_2DAC1      ' immediate, 16 bits by 2, 2 DACs
  s3 = X_PINS_ON
  s4 = X_PINS_OFF
  s5 = X_WRITE_OFF
  s6 = X_ALT_ON

PUB main()
```

A name must match one in `parseUtils.ts` exactly (the `X_IMM_*`, `X_RFBYTE_*`, `X_RFWORD_*`, `X_RFLONG_*` and `X_DACS_*` families). `X_IMM_8X1_1DAC1` and `X_IMM_32X1_2DAC1`, for example, are not defined.

### Event constants

| Constant | Value | | Constant | Value |
|----------|-------|-|----------|-------|
| `EVENT_INT` | 0 | | `EVENT_PAT` | 8 |
| `EVENT_CT1` | 1 | | `EVENT_FBW` | 9 |
| `EVENT_CT2` | 2 | | `EVENT_XMT` | 10 |
| `EVENT_CT3` | 3 | | `EVENT_XFI` | 11 |
| `EVENT_SE1` | 4 | | `EVENT_XRO` | 12 |
| `EVENT_SE2` | 5 | | `EVENT_XRL` | 13 |
| `EVENT_SE3` | 6 | | `EVENT_ATN` | 14 |
| `EVENT_SE4` | 7 | | `EVENT_QMT` | 15 |

## Error Conditions and Constraints

The messages below are what the compiler prints. Some end in a code such as `(m120)` that says which check fired.

### Address errors

| Error | Cause |
|-------|-------|
| `Cog address exceeds $400 limit (m120)`, `(m121)` | `ORG` address or limit above $400 |
| `Cog address exceeds limit (m110)` to `(m115)` | code, `RES`, `ORGF` or `FILE` past the cog limit; `ORG start, limit` with start above limit; `RES` count above $400 or negative |
| `Hub address exceeds $100000 ceiling (m360)`, `(m361)` | `ORGH` address or limit above $100000 |
| `Hub address below $400 limit` | `ORGH` below $400 in a Spin2 file |
| `Hub address cannot decrease` | `ORGH` below the current offset in a PASM2-only file |
| `Hub address exceeds limit (m370)` and friends | data or code past the `ORGH` limit |
| `Inline cog address exceeds $11F limit (m380)`, `(m381)` | inline `ORG` address or limit above $120 |
| `Origin already exceeds target` | `ORGF` to an address already passed |
| `Cog symbol must be long-aligned` | a label on `BYTE` or `WORD` data in cog code, not on a long boundary |

### FIT errors

| Error | Cause |
|-------|-------|
| `Cog address exceeds FIT limit` | cog code past the `FIT` address |
| `Hub address exceeds FIT limit` | hub code or data past the `FIT` address |

### Register and operand errors

| Error | Cause |
|-------|-------|
| `Register cannot exceed $1FF` | register number above 511 |
| `D register must be PA/PB/PTRA/PTRB (m160)` and siblings | long-form `CALLD` with another D |
| `Register is not allowed here` | a register where a constant is needed |
| `Constant must be from 0 to 511 (m130)` | `#` immediate above 511: use `##` |
| `Constant must be from 0 to 255` | `#` immediate above 255 on a hub read or write |
| `PTRA/PTRB index constant must range from -32 to 31` | plain index out of range |
| `PTRA/PTRB index constant must range from 1 to 16` | pre or post step out of range |
| `Relative address is out of range` | `#` branch too far: use `##` or `#\` |
| `Address must not exceed $FFFFF (m001)` | branch address above 20 bits |

### Symbol errors

| Error | Cause |
|-------|-------|
| `Symbol is already defined (m540)` | duplicate symbol |
| `Undefined symbol` | name never defined |
| `Limit of 10k DAT symbols exceeded` | scope counter past 9,999 |
| `Expected a local symbol` | `.` or `:` with no name |
| `Symbol exceeds 30 characters` | name over 30 characters |

### Directive errors

| Error | Cause |
|-------|-------|
| `ORG not allowed within inline assembly code` | `ORG` nested in inline PASM |
| `ORGH not allowed within inline assembly code` | `ORGH` in inline PASM |
| `ORG not allowed within a DITTO block` | `ORG` inside `DITTO` |
| `ORGH not allowed within a DITTO block` | `ORGH` inside `DITTO` |
| `RES is not allowed in ORGH mode` | `RES` in hub mode |
| `ORGF is not allowed in ORGH mode` | `ORGF` in hub mode |
| `ALIGNW/ALIGNL not allowed within inline assembly code` | alignment inline |

### DITTO errors

| Error | Cause |
|-------|-------|
| `DITTO count must be a positive integer or zero` | negative count |
| `Expected DITTO END (m260)` and siblings | a `DITTO` with no `END` |
| `"$$" (DITTO index) is only allowed within a DITTO block, inside a DAT block` | `$$` outside `DITTO` |

### Instruction errors

| Error | Cause |
|-------|-------|
| `NOP cannot have a condition or _RET_` | a conditional `NOP` |
| `This effect is not allowed for this instruction` | an effect the instruction lacks |
| `REP block end is out of range` | the `REP` block is longer than 512 instructions |
| `REP block end is out of alignment` | the `REP` block end is not on an instruction |

### Data errors

| Error | Cause |
|-------|-------|
| `BYTEFIT values must range from -$80 to $FF` | value too big for a byte |
| `WORDFIT values must range from -$8000 to $FFFF` | value too big for a word |
| `STRING characters must range from 1 to 255 (m510)` | a zero or oversized string character |
| `@"string"/STRING/LSTRING data cannot exceed 254 bytes (m520)` | string too long |

### Constraint summary

| Constraint | Limit |
|------------|-------|
| Cog and LUT addresses | $000 to $3FF |
| Hub addresses | up to $FFFFF |
| Inline cog code | up to $120 longs |
| Register numbers | $000 to $1FF |
| `#` immediate | 0 to 511 (0 to 255 on hub reads and writes) |
| `PTRx` index | -32 to 31, and 1 to 16 when stepping |
| Symbol length | 30 characters |
| `DAT` scopes | 9,999 |
| Inline string | 254 bytes |
| `_CLKFREQ` | 3,333,333 to 500,000,000 Hz (`_CLKFREQ must be from 3_333_333 to 500_000_000`) |

## Quick Reference

### Memory

```text
COG    $000-$1FF  512 longs
LUT    $200-$3FF  512 longs
HUB    $00000-$FFFFF  address space the compiler accepts
```

### Special registers

```text
PA=$1F6  PB=$1F7  PTRA=$1F8  PTRB=$1F9
DIRA=$1FA  DIRB=$1FB  OUTA=$1FC  OUTB=$1FD  INA=$1FE  INB=$1FF
IJMP3=$1F0  IRET3=$1F1  IJMP2=$1F2  IRET2=$1F3  IJMP1=$1F4  IRET1=$1F5
```

### Conditions and effects

```text
_RET_  IF_ALWAYS  IF_C  IF_NC  IF_Z  IF_NZ
IF_C_AND_Z  IF_C_OR_Z  IF_NC_AND_NZ  IF_NC_OR_NZ
WC  WZ  WCZ  ANDC  ANDZ  ORC  ORZ  XORC  XORZ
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
