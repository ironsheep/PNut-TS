# PNut-TS - WC, WZ and WCZ Effects Guide
A joint project between Chip Gracey and Stephen M Moraco.

![Project Maintenance][maintenance-shield]

[![License][license-shield]](../../../LICENSE)

[![Release][Release-shield]](https://github.com/ironsheep/PNut-TS/releases)

[![GitHub issues][Issues-shield]](https://github.com/ironsheep/PNut-TS/issues)

On this page you'll learn what the `WC`, `WZ` and `WCZ` effects on a PASM2 instruction do, how the compiler encodes them, which instructions accept which effects, and what the extended effects (`ANDC`, `ORZ` and friends) add. The encoding and the accept lists come from the compiler (`src/classes/spinResolver.ts`, `src/classes/parseUtils.ts`) and were checked by compiling. What each instruction puts in C and Z is hardware behavior that the compiler does not model, so those tables come from the P2 Knowledge Base entry for each instruction (the Parallax documents differ from it in places, and the entries note where).

## Table of Contents

On this Page:

- [Quick Reference](#quick-reference) - which effects each group of instructions accepts
- [C and Z, and How They Persist](#c-and-z-and-how-they-persist) - the two flags
- [The Effect Modifiers](#the-effect-modifiers) - `WC`, `WZ`, `WCZ` and the `WC WZ` mistake
- [Encoding](#encoding) - where the bits go
- [Why There Are Three Effects](#why-there-are-three-effects) - independent flag control
- [What Sets C and Z](#what-sets-c-and-z) - per instruction
- [Conditional Execution](#conditional-execution) - the `IF_` conditions and their aliases
- [Which Instructions Accept Which Effects](#which-instructions-accept-which-effects) - the full split
- [Extended Effects](#extended-effects) - `ANDC`, `ANDZ`, `ORC`, `ORZ`, `XORC`, `XORZ`
- [Examples](#examples) - worked fragments
- [Common Patterns](#common-patterns) - test and branch, count and loop, locks
- [Best Practices](#best-practices)
- [How to Contribute](#how-to-contribute)

Additional pages:

- [PASM2 Authoring Guide](PASM2-Authoring-Guide.md) - general PASM2 guidance
- [REP Instruction Usage Guide](REP-Instruction-Usage-Guide.md) - `REP` takes no effects
- [PNut-TS documentation index](../../README.md) - the rest of the documentation

The PASM2 fragments below show only the instructions in question. They assemble inside a `DAT` block after an `ORG`, with the registers and labels they name declared elsewhere in that block.

## Quick Reference

| Group | Effects accepted | Instructions |
|-------|------------------|--------------|
| Most ALU, read and wait instructions (105) | `WC`, `WZ`, `WCZ` | `ADD`, `SUB`, `CMP`, `AND`, `OR`, `XOR`, `MOV`, `SHL`, `SHR`, `RDLONG`, `WAITX` and more |
| Pin and bit operations (40) | `WCZ` only | `BIT*`, `DIR*`, `DRV*`, `FLT*`, `OUT*` |
| Carry-only (9) | `WC` only | `COGID`, `COGINIT`, `GETCT`, `LOCKNEW`, `LOCKREL`, `LOCKTRY`, `MODC`, `RDPIN`, `RQPIN` |
| Zero-only (5) | `WZ` only | `MODZ`, `MUL`, `MULS`, `SCA`, `SCAS` |
| Extended (4) | one of `WC`, `WZ`, `ANDC`, `ANDZ`, `ORC`, `ORZ`, `XORC`, `XORZ`, required, no `WCZ` | `TESTP`, `TESTPN`, `TESTB`, `TESTBN` |
| Register-form branches (5) | `WC`, `WZ`, `WCZ`, but only in the register form | `JMP`, `CALL`, `CALLA`, `CALLB`, `CALLD` |
| Everything else | none | `DJNZ`, `NOP`, `REP`, `WRLONG`, `SETQ` and the rest |

**NOTE:** *`GETBRK` and `GETRND` are in the first row but take their effect differently: `GETBRK` must have one, and `GETRND` can be written with no register, just an effect.*

You cannot write `WC WZ` as two tokens. Use `WCZ` to update both flags.

## C and Z, and How They Persist

The P2 has two status flags, **C** (carry) and **Z** (zero). Instructions use C for things like a carry out, a shifted-out bit, a comparison result or a pin state, and Z for a zero result, equality or a pin state. The flags **keep their values** from one instruction to the next. An instruction changes them only when you give it an effect, and every later instruction, conditional or not, sees what the last effect left:

```spin2
        ADD     x, y    WC          ' C is updated, Z unchanged
        SUB     a, b                ' neither flag changed
        MOV     temp, x WZ          ' Z is updated, C still from the ADD
  if_c  JMP     #somewhere          ' uses the C from the ADD
```

An instruction never updates a flag on its own. If you test a flag, the instruction that produces it needs the effect.

## The Effect Modifiers

| Effect | C updated | Z updated | Bits [20:19] |
|--------|-----------|-----------|--------------|
| (none) | No | No | `00` |
| `WZ` | No | Yes | `01` |
| `WC` | Yes | No | `10` |
| `WCZ` | Yes | Yes | `11` |

`WC` updates C from the result of the instruction, `WZ` updates Z, and `WCZ` updates both:

```spin2
        ADD     x, #100     WC      ' C = carry out
        MOV     value, x    WZ      ' Z = 1 if value is now 0
        SUB     a, b        WCZ     ' both flags
```

Each effect is a single token. **Yes, you need `WCZ` when you want both**: the assembler stops at `ADD x, y WC WZ` and at `ADD x, y WC, WZ` with `Expected end of line (m281)`:

```spin2
        ADD     x, y    WCZ     ' correct: updates both flags
```

## Encoding

Effects live in bits [20:19] of the instruction word. The compiler gives each effect symbol a value and ORs it in, shifted left by 19 (`parseUtils.ts` and `spinResolver.ts`):

```text
WC  = 0b0010   bit 20
WZ  = 0b0001   bit 19
WCZ = 0b0011   both

this.instructionImage |= attemptedEffects << 19;
```

For each instruction the compiler's table carries a 2-bit permission: bit 1 allows `WC`, bit 0 allows `WZ`. Before it ORs an effect in, it checks the permission with this test (`spinResolver.ts`):

```text
if ((attemptedEffects & allowedEffects) == 0 ||
    (attemptedEffects == 0b11 && allowedEffects != 0b11)) {
  throw new Error('This effect is not allowed for this instruction');
}
```

## Why There Are Three Effects

`WC` and `WZ` are separate so that you can update one flag and keep the other. A `WCZ` is allowed only on an instruction that allows both, because an instruction whose second flag means nothing has no result to write there.

Keep one flag while updating the other:

```spin2
        CMP     a, b        WC      ' C = a < b
        MOV     temp, x     WZ      ' Z = temp is zero, C kept
  if_c_and_z  JMP #special          ' uses both
```

Test two different conditions on one result:

```spin2
        SUB     count, #1   WCZ
  if_z  JMP     #done               ' count reached zero
  if_c  JMP     #underflow          ' count was zero before the subtract
```

Combine two comparisons into one condition:

```spin2
        CMP     x, #10      WC      ' C = x < 10
        CMP     y, #20      WZ      ' Z = y == 20
  if_c_and_z  JMP #both             ' x < 10 and y == 20
```

An effect adds no clock cycles.

## What Sets C and Z

These are the flag results for the instructions people reach for most. All of them are `Dest, {#}Src` with `WC`, `WZ` or `WCZ` unless noted.

### Arithmetic

| Instruction | C | Z |
|-------------|---|---|
| `ADD` | unsigned carry out | result is zero |
| `ADDX` | unsigned carry of D + S + C | previous Z and result is zero |
| `ADDS` | sign of the true sum (1 if negative, correct even when the sum overflows). It is not a plain overflow flag | result is zero |
| `ADDSX` | sign of the true sum D + S + C | previous Z and result is zero |
| `SUB` | unsigned borrow | result is zero |
| `SUBX` | unsigned borrow of D - (S + C) | previous Z and result is zero |
| `SUBS` | sign of the true difference | result is zero |

### Comparison

| Instruction | C | Z |
|-------------|---|---|
| `CMP` | D < S, unsigned | D == S |
| `CMPS` | D < S, signed | D == S |
| `CMPX` | D < S + C, unsigned | previous Z and D == S + C |
| `CMPSX` | D < S + C, signed | previous Z and D == S + C |
| `CMPR` | S < D, unsigned (CMP with the operands swapped) | D == S |
| `TEST D,S` | odd parity of D AND S | D AND S is zero |

### Logic, Shift and Rotate

| Instruction | C | Z |
|-------------|---|---|
| `AND`, `OR`, `XOR` | odd parity of the result | result is zero |
| `NOT` | inverse of S[31] | result is zero |
| `SHL`, `ROL` | last bit shifted out, or D[31] when the count is 0 | result is zero |
| `SHR`, `SAR`, `ROR`, `RCR` | last bit shifted out, or D[0] when the count is 0 | result is zero |
| `RCL` | last bit shifted out, or D[31] when the count is 0 | result is zero |

### Move and Convert

| Instruction | C | Z |
|-------------|---|---|
| `MOV` | S[31] | result is zero |
| `ABS` | S[31] (the sign before the absolute value) | result is zero |
| `NEG` | sign of the result (1 if negative) | result is zero |
| `ENCOD` | source is not zero | result is zero |
| `GETRND` | RND[31] | RND[30] |

`ENCOD` with `WZ` sets Z when the **result** is 0, and the result is 0 both for an input of 0 and for an input of 1. To tell those apart, use `WC`: C is 0 only when the input was 0.

### Pins, Time and Hub

| Instruction | C | Z |
|-------------|---|---|
| `TESTP #pin` | with `WC`: the pin's input state | with `WZ`: the pin's input state |
| `TESTPN #pin` | the inverse of the pin state, same rules | the same |
| `TESTB D,#n` | with `WC`: bit n of D | with `WZ`: bit n of D |
| `DRVH`, `DRVL`, `OUTH`, `DIRH`... with `WCZ` | the original state of the bit that was changed | the same value as C |
| `GETCT` | not written. `WC` makes D receive the upper 32 bits of the counter instead of the lower | not used |
| `COGID #n` | with `WC`: 1 if cog n is running | not used |
| `COGINIT` | with `WC`: 1 if no cog was available, 0 if one started | not used |
| `LOCKNEW` | with `WC`: 1 if no lock was available | not used |
| `LOCKTRY #n` | with `WC`: 1 if you got the lock | not used |
| `LOCKREL #n` | with `WC`: 1 if the lock is currently taken | not used |

## Conditional Execution

Every PASM2 instruction can carry a condition. These are the 16 combinations of C and Z, with the names the compiler accepts (`parseUtils.ts`):

| Condition | True when | Aliases |
|-----------|-----------|---------|
| `IF_ALWAYS` | always (the default) | |
| `IF_C` | C = 1 | `IF_B`, `IF_LT` |
| `IF_NC` | C = 0 | `IF_AE`, `IF_GE` |
| `IF_Z` | Z = 1 | `IF_E` |
| `IF_NZ` | Z = 0 | `IF_NE` |
| `IF_C_AND_Z` | C = 1 and Z = 1 | |
| `IF_C_AND_NZ` | C = 1 and Z = 0 | |
| `IF_NC_AND_Z` | C = 0 and Z = 1 | |
| `IF_NC_AND_NZ` | C = 0 and Z = 0 | `IF_GT`, `IF_A` |
| `IF_C_OR_Z` | C = 1 or Z = 1 | `IF_LE`, `IF_BE` |
| `IF_C_OR_NZ` | C = 1 or Z = 0 | |
| `IF_NC_OR_Z` | C = 0 or Z = 1 | |
| `IF_NC_OR_NZ` | C = 0 or Z = 0 | |
| `IF_C_EQ_Z` | C equals Z | `IF_SAME` |
| `IF_C_NE_Z` | C differs from Z | `IF_DIFF` |

Each name also has an order-swapped form (`IF_NZ_AND_C` for `IF_C_AND_NZ`), and the four-bit forms `IF_00`, `IF_01`, `IF_10`, `IF_11` and `IF_X0`, `IF_X1`, `IF_0X`, `IF_1X` name the C and Z values directly. `NOP` cannot carry a condition.

A comparison followed by three conditions:

```spin2
        CMP     value, #100     WCZ     ' compare value to 100
  if_z  MOV     result, #0              ' equal
  if_c  NEG     result, #1              ' below: result = -1
  if_nc_and_nz  MOV result, #1          ' above
```

## Which Instructions Accept Which Effects

The compiler's table splits the instruction set this way (counted from `parseUtils.ts`):

| Permission | Count | What it means |
|------------|-------|---------------|
| `WC`, `WZ` and `WCZ` | 105 | the common case |
| `WC` only | 9 | Z has no meaning for the instruction |
| `WZ` only | 5 | C has no meaning |
| `WCZ` only, via a special check | 40 | the pin and bit operations, whose permission field is `00` |
| Extended effects, no `WCZ` | 4 | `TESTP`, `TESTPN`, `TESTB`, `TESTBN` |
| None | the rest | an effect is an error |

### WCZ Only: the Pin and Bit Operations

`BITL BITH BITC BITNC BITZ BITNZ BITRND BITNOT`, and the same eight endings on `DIR`, `DRV`, `FLT` and `OUT` (40 instructions). For these, C and Z both take the same value, the original state of the bit or pin the instruction changes, so one flag alone has no use. The compiler checks for an upcoming `WCZ` (`tryWCZ()`) and accepts only that. `WC` and `WZ` fall to the general check and are refused:

```spin2
        DRVH    #pin        WCZ     ' valid: C and Z = the original OUT bit
        DRVH    #pin                ' valid: no effect
        ' DRVH  #pin        WC      ' error: This effect is not allowed for this instruction
        ' DRVH  #pin        WZ      ' same error
```

### WC Only

| Instruction | C with `WC` |
|-------------|-------------|
| `COGID` | 1 if the cog is running |
| `COGINIT` | 1 if no cog was available |
| `GETCT` | not written (see the table above) |
| `LOCKNEW` | 1 if no lock was available |
| `LOCKREL` | 1 if the lock is currently taken |
| `LOCKTRY` | 1 if you got the lock |
| `MODC` | `cccc[{C,Z}]`, the modifier applied to the old flags |
| `RDPIN`, `RQPIN` | the smart pin's modal result |

```spin2
        COGID   result      WC      ' valid: C = 1 if the cog is running
        ' COGID result      WZ      ' error: This effect is not allowed for this instruction
        ' COGID result      WCZ     ' same error
```

### WZ Only

| Instruction | Z with `WZ` |
|-------------|-------------|
| `MODZ` | `zzzz[{C,Z}]` |
| `MUL`, `MULS` | S or D was 0 |
| `SCA`, `SCAS` | result is 0 |

```spin2
        MUL     a, b        WZ      ' valid
        ' MUL   a, b        WC      ' error: This effect is not allowed for this instruction
```

### TESTP, TESTPN, TESTB, TESTBN

These four **require** one of `WC`, `WZ`, `ANDC`, `ANDZ`, `ORC`, `ORZ`, `XORC`, `XORZ`. With none, or with `WCZ`, the compile stops with `Expected WC, WZ, ANDC, ANDZ, ORC, ORZ, XORC, or XORZ`. The compiler does this in `getCorZ()`.

### JMP, CALL, CALLA, CALLB, CALLD

The effects work only in the register form. The `#` forms take none:

```spin2
        CALL    r           WCZ     ' register form: all three effects accepted
        JMP     r           WC      ' register form
        ' JMP   #lbl        WC      ' error: This effect is not allowed for this instruction
        ' CALL  #lbl        WC      ' same error
```

`CALLD d, s` (two registers) takes effects. `CALLD d, #rel` does not: the effect is refused in both PNut-TS and PNut (`@@op_calld_ir` in `REF-V52A/p2com.asm` returns on pass 0 before it enables effects).

### Everything Else

`DJNZ`, `NOP`, `REP`, `WRLONG` and the rest take no effect: `DJNZ r, #$ WC` and `NOP WC` both stop with `This effect is not allowed for this instruction`. `GETBRK` must have an effect and says `Expected WC, WZ, or WCZ` if you leave it off.

## Extended Effects

`ANDC`, `ANDZ`, `ORC`, `ORZ`, `XORC` and `XORZ` combine the new bit with the flag instead of replacing it. They exist only on the four test instructions:

| Effect | Value | Result |
|--------|-------|--------|
| `ANDC` | `0110` | C = C AND the tested bit |
| `ANDZ` | `0101` | Z = Z AND the tested bit |
| `ORC` | `1010` | C = C OR the tested bit |
| `ORZ` | `1001` | Z = Z OR the tested bit |
| `XORC` | `1110` | C = C XOR the tested bit |
| `XORZ` | `1101` | Z = Z XOR the tested bit |

The low two bits pick the flag (`01` is Z, `10` is C) and go into bits [20:19] like any effect. The high two bits pick the operation (`01` AND, `10` OR, `11` XOR) and the compiler places them elsewhere in the word: bits [23:22] for `TESTB` and `TESTBN`, bits [2:1] for `TESTP` and `TESTPN` (`logicFunction` in `assembleInstructionFromLine()`).

```spin2
        ' all three pins high?
        TESTP   #pin0       WC      ' C = pin0
        TESTP   #pin1       ANDC    ' C = C AND pin1
        TESTP   #pin2       ANDC    ' C = C AND pin2
  if_c  JMP     #all_high

        ' any of three pins high?
        TESTP   #pin0       WC
        TESTP   #pin1       ORC
        TESTP   #pin2       ORC
  if_c  JMP     #any_high
```

```spin2
        ' bits 0, 4 and 7 of flags all set?
        TESTB   flags, #0   WC
        TESTB   flags, #4   ANDC
        TESTB   flags, #7   ANDC
  if_c  JMP     #all_set
```

## Examples

### 64-bit Add

```spin2
        ADD     lo_r, lo2       WC      ' add the low longs, keep the carry
        ADDX    hi_r, hi2               ' add the high longs plus the carry
```

### 64-bit Compare

```spin2
        CMP     lo1, lo2        WCZ     ' compare the low longs
        CMPX    hi1, hi2        WCZ     ' compare the high longs, extended
  if_c  JMP     #less_than              ' hi1:lo1 < hi2:lo2
  if_z  JMP     #equal                  ' hi1:lo1 == hi2:lo2
        JMP     #greater_than
```

### Loop with a Counter

`DJNZ` decrements and jumps while the result is not zero, and it needs no effect:

```spin2
        MOV     count, #10
.loop
        ' ... loop body ...
        DJNZ    count, #.loop
```

### Wait for a Pin to go High

```spin2
.wait   TESTP   #input_pin  WC
  if_nc JMP     #.wait                  ' loop while the pin is low
```

### Serial Bit Out, MSB First

```spin2
        MOV     bits, #8
.bitloop
        SHL     data, #1        WC      ' the top bit goes to C
        DRVC    #tx_pin                 ' drive the pin to C
        WAITX   bit_time
        DJNZ    bits, #.bitloop
```

### Highest Set Bit

`ENCOD` gives the position of the top set bit, and `WC` tells you whether there was one:

```spin2
        ENCOD   result, value   WC      ' C = 1 if value was not zero
  if_nc NEG     result, #1              ' no bits set: result = -1
```

### Pick a Value

```spin2
        CMP     a, b            WC      ' C = a < b, unsigned
  if_c  MOV     result, x
  if_nc MOV     result, y
```

### Read Pins into a Byte

```spin2
        MOV     result, #0
        TESTP   #pin7           WC      ' the top pin first
        RCL     result, #1              ' C shifts into the low bit
        TESTP   #pin6           WC
        RCL     result, #1
        ' ... repeat for pins 5 to 0 ...
```

## Common Patterns

Test and branch:

```spin2
        TEST    flags, #MASK    WZ
  if_nz JMP     #bits_set               ' any bit of MASK is set
```

Count and loop with the effect on `SUB`:

```spin2
        MOV     count, #N
.loop   ' ... body ...
        SUB     count, #1       WZ
  if_nz JMP     #.loop
```

Clamp to a minimum:

```spin2
        CMP     value, limit    WC
  if_c  MOV     value, limit            ' value was below limit
```

Saturate on overflow:

```spin2
        ADD     sum, delta      WC
  if_c  MOV     sum, ##$FFFFFFFF        ' carry out: saturate
```

Two conditions on one decision (`CMPS` is signed, `CMP` is unsigned):

```spin2
        CMPS    x, #0           WC      ' C = x < 0
        CMPS    x, #100         WZ      ' Z = x == 100, C kept
  if_c_or_z JMP #special                ' x < 0 or x == 100
```

Take a lock:

```spin2
.retry  LOCKTRY #lock_num       WC
  if_nc JMP     #.retry                 ' try again until we have it
        ' ... critical section ...
        LOCKREL #lock_num
```

## Best Practices

1. **Put the effect on the instruction that produces the flag.** An instruction does not update flags unless you ask:

   ```spin2
           SUB     count, #1               ' no effect: Z is stale
     if_z  JMP     #done                   ' tests an old Z

           SUB     count, #1       WZ      ' updates Z
     if_z  JMP     #done                   ' tests this result
   ```

2. **Use `WCZ` when you need both flags.** `WC WZ` does not assemble.

3. **Keep track of what changes flags in between.** Instructions without an effect leave C and Z alone:

   ```spin2
           CMP     a, b            WC      ' set C
           MOV     temp, x                 ' no effect: C kept
           ADD     y, #1                   ' no effect: C kept
     if_c  JMP     #a_less_b               ' still the C from the CMP
   ```

4. **Pick the compare that matches your data.** `CMP` is unsigned, `CMPS` is signed, `TEST` is parity and zero of a bit mask.

5. **Comment complex flag logic:**

   ```spin2
           ' (pin0 AND pin1) OR pin2
           TESTP   #pin0       WC
           TESTP   #pin1       ANDC
           TESTP   #pin2       ORC
     if_c  JMP     #condition_met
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
