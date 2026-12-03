# PNut-TS - Effect Flag Rules
A joint project between Chip Gracey and Stephen M Moraco.

![Project Maintenance][maintenance-shield]

[![License][license-shield]](../../../LICENSE)

[![Release][Release-shield]](https://github.com/ironsheep/PNut-TS/releases)

[![GitHub issues][Issues-shield]](https://github.com/ironsheep/PNut-TS/issues)

On this page you'll learn which of WC, WZ, WCZ and the extended effects each PASM2 instruction accepts in PNut-TS, and how the instruction database was corrected to match. This page began as a request to add effects the database was missing. It is closed: no effect is missing from the compiler, and the database was corrected to follow the compiler's rules. What remains is a record of those rules, each cited to the routine that enforces it. The page was first written 2025-12-13, probed against a build on 2026-09-16, and its source citations were re-read against the current source on 2026-12-03.

## Table of Contents

On this Page:

- [Result](#result) - which requested effects are present
- [What the compiler checks](#what-the-compiler-checks) - the three routines that decide
- [Effect categories](#effect-categories) - the instructions in each rule
- [How the database was corrected](#how-the-database-was-corrected) - the script and what it changed
- [Verification](#verification) - the probes and the source checks
- [How to Contribute](#how-to-contribute)

Additional pages:

- [Language Specification Package](../README.md) - the databases this page corrects, and their status
- [PNut-TS Documentation](../../README.md) - the rest of the documentation

## Result

Every rule below is present in the current compiler: the instruction tables in `src/classes/parseUtils.ts` still give 9 instructions WC only (`0b10`), 5 instructions WZ only (`0b01`), and 40 pin and bit instructions WCZ only, and `src/classes/spinResolver.ts` still contains `tryWCZ()`, `getCorZ()` and the `attemptedEffects`/`allowedEffects` check described here. Nothing the request asked for is missing from the compiler.

The database state is a separate question. The records for `BITH`, `COGID`, `MUL`, `MODC`, `JMP` and `TESTP` in **PASM2-Instruction-Database.json** follow these rules. The `value` numbers inside the effect objects are not uniform across the file (see the note in the [package README](../README.md#what-the-databases-hold)), so read an effect by its name.

## What the compiler checks

Three routines in `src/classes/spinResolver.ts` decide which effects an instruction takes.

### 1. `tryWCZ()` accepts only WCZ

```typescript
private tryWCZ() {
  if (this.nextElementType() == eElementType.type_asm_effect && this.nextElementValue() == 0b11) {
    this.getElement();
    this.instructionImage |= 0b11 << 19;
  }
}
```

This function accepts WCZ (value `0b11`) and nothing else, so WC or WZ alone is not consumed. The effect then falls through to the validation check below and is refused. It is called for the `operand_bitx` instructions (`BIT*`) and the `operand_pinop` instructions (`DIR*`, `DRV*`, `FLT*`, `OUT*`), which is 40 instructions.

### 2. The effect validation (`assembleInstructionFromLine`)

At the end of the operand switch, the routine checks the effect the source asked for against what the instruction allows:

```typescript
if ((attemptedEffects & allowedEffects) == 0 || (attemptedEffects == 0b11 && allowedEffects != 0b11)) {
  throw new Error('This effect is not allowed for this instruction');
}
```

The `allowedEffects` field comes from the second argument of `setAsmcodeValue()` in `parseUtils.ts`:

- `allowedEffects = 0b10`: only WC is valid.
- `allowedEffects = 0b01`: only WZ is valid.
- `allowedEffects = 0b11`: WC, WZ and WCZ are all valid.
- `allowedEffects = 0b00`: no effect is valid, unless the operand code sets it (the register-mode branches below).

### 3. `getCorZ()` takes the extended effects

```typescript
if (this.currElement.type == eElementType.type_asm_effect2 ||
    (this.currElement.type == eElementType.type_asm_effect && Number(this.currElement.value) != 0b11)) {
  // ... process effect
} else {
  throw new Error('Expected WC, WZ, ANDC, ANDZ, ORC, ORZ, XORC, or XORZ');
}
```

This rejects WCZ (value `0b11`) for the `TEST*` instructions.

## Effect categories

### WCZ only (40 instructions)

These use `tryWCZ()`, which accepts WCZ as a unit:

| Category | Instructions |
|---|---|
| BIT* | BITC, BITH, BITL, BITNC, BITNOT, BITNZ, BITRND, BITZ |
| DIR* | DIRC, DIRH, DIRL, DIRNC, DIRNOT, DIRNZ, DIRRND, DIRZ |
| DRV* | DRVC, DRVH, DRVL, DRVNC, DRVNOT, DRVNZ, DRVRND, DRVZ |
| FLT* | FLTC, FLTH, FLTL, FLTNC, FLTNOT, FLTNZ, FLTRND, FLTZ |
| OUT* | OUTC, OUTH, OUTL, OUTNC, OUTNOT, OUTNZ, OUTRND, OUTZ |

Syntax: `instruction D,S/# WCZ`. WC or WZ alone is rejected with `This effect is not allowed for this instruction`.

### WC only (9 instructions)

These have `allowedEffects = 0b10` in **parseUtils.ts**:

| Instruction | Compiler definition | C flag meaning |
|---|---|---|
| COGID | `setAsmcodeValue(..., 0b10, ...)` | 1 if the checked cog is running |
| COGINIT | `setAsmcodeValue(..., 0b10, ...)` | 1 if no free cog was found (`NEWCOG` launch) |
| GETCT | `setAsmcodeValue(..., 0b10, ...)` | not a flag write: WC selects the upper 32 bits of the 64-bit counter into D (without WC, the lower 32), and C is unchanged |
| LOCKNEW | `setAsmcodeValue(..., 0b10, ...)` | 1 if no lock was available to allocate |
| LOCKREL | `setAsmcodeValue(..., 0b10, ...)` | with a register D: 1 if the lock is currently taken (the owner's cog id goes into D) |
| LOCKTRY | `setAsmcodeValue(..., 0b10, ...)` | 1 if the lock was successfully acquired |
| MODC | `setAsmcodeValue(..., 0b10, ...)` | new C = the bit of the 4-bit `cccc` immediate selected by the old {C,Z} pair (a lookup, not a hardware read) |
| RDPIN | `setAsmcodeValue(..., 0b10, ...)` | the addressed smart pin's own C output, whose meaning depends on the pin mode (for example the previous pin state for `P_STATE_TICKS`) |
| RQPIN | `setAsmcodeValue(..., 0b10, ...)` | the same as RDPIN's C: the smart pin's own C output, mode-dependent |

### WZ only (5 instructions)

These have `allowedEffects = 0b01` in **parseUtils.ts**:

| Instruction | Compiler definition | Z flag meaning |
|---|---|---|
| MODZ | `setAsmcodeValue(..., 0b01, ...)` | new Z = the bit of the 4-bit `zzzz` immediate selected by the old {C,Z} pair (a lookup, not a hardware read; the same mechanism as MODC) |
| MUL | `setAsmcodeValue(..., 0b01, ...)` | 1 if D or S is zero |
| MULS | `setAsmcodeValue(..., 0b01, ...)` | 1 if D or S is zero |
| SCA | `setAsmcodeValue(..., 0b01, ...)` | 1 if the product (before scaling) is zero |
| SCAS | `setAsmcodeValue(..., 0b01, ...)` | 1 if the product (before scaling) is zero |

### WC, WZ, WCZ (5 branch instructions in register mode)

These set `allowedEffects = 0b11` when the operand is a register (and, for CALLD, in one immediate form):

| Instruction | Mode | Effects supported |
|---|---|---|
| CALL | Register (D) | WC, WZ, WCZ |
| CALLA | Register (D) | WC, WZ, WCZ |
| CALLB | Register (D) | WC, WZ, WCZ |
| CALLD | Register (D,S), or D with a relative `#` address that fits in 9 bits | WC, WZ, WCZ |
| JMP | Register (D) | WC, WZ, WCZ |

**NOTE:** *In immediate mode (`CALL #address`), no effects are supported. `CALLD` with an absolute 20-bit `#` address, or with a relative address too far for 9 bits (the PA, PB, PTRA and PTRB forms), takes none either.*

### Extended effects (4 TEST* instructions)

These use `getCorZ()`, which supports the extended effects but not WCZ:

| Instruction | Supported effects |
|---|---|
| TESTP | WC, WZ, ANDC, ANDZ, ORC, ORZ, XORC, XORZ |
| TESTPN | WC, WZ, ANDC, ANDZ, ORC, ORZ, XORC, XORZ |
| TESTB | WC, WZ, ANDC, ANDZ, ORC, ORZ, XORC, XORZ |
| TESTBN | WC, WZ, ANDC, ANDZ, ORC, ORZ, XORC, XORZ |

WCZ is rejected for these instructions.

## How the database was corrected

The original analysis compared a CSV (v35) syntax listing against the database and did not account for the rules above. The script [correct-effects.js](../scripts/correct-effects.js) rewrote **PASM2-Instruction-Database.json** to:

1. Set BIT*, DIR*, DRV*, FLT* and OUT* to WCZ only.
1. Set the COGID group to WC only.
1. Set the MUL group to WZ only.
1. Verify that CALL and JMP have WC, WZ and WCZ.
1. Set the TEST* group to the extended effects, without WCZ.

## Verification

### Probes (2026-09-16)

Each rule was probed by compiling a minimal PASM2 fragment through the build of that day and reading the compiler's exact diagnostic, with both the accepted and the rejected form tried:

| Category | Accepted probe | Rejected probe | Rejected diagnostic |
|---|---|---|---|
| WCZ only (`tryWCZ()`) | `bith $1,#1 wcz` | `bith $1,#1 wc` / `wz` | `This effect is not allowed for this instruction` |
| WC only | `cogid $1 wc` | `cogid $1 wz` / `wcz` | `This effect is not allowed for this instruction` |
| WZ only | `mul $1,#2 wz` | `mul $1,#2 wc` / `wcz` | `This effect is not allowed for this instruction` |
| Register-mode branch (WC/WZ/WCZ) | `call $1 wcz` | `call #$1 wcz` / `wc` | `This effect is not allowed for this instruction` |
| Extended effects (`getCorZ()`) | `testp $1 wc` / `testp $1 andc` | `testp $1 wcz` | `Expected WC, WZ, ANDC, ANDZ, ORC, ORZ, XORC, or XORZ` |

All five rules held on that date.

### Source check (2026-12-03)

We did not recompile the probes. We re-read the source instead:

- `parseUtils.ts` still registers WC-only on exactly the nine instructions above (`0b10`) and WZ-only on exactly the five above (`0b01`).
- `spinResolver.ts` still has `tryWCZ()` (called by the `operand_bitx` and `operand_pinop` cases), `getCorZ()` (called by the `operand_testb` and `operand_testp` cases) and the effect check with the message `This effect is not allowed for this instruction`.
- The register branch of `operand_call` sets `allowedEffects = 0b11`, as does the register branch of `jmp`. `CALLD` sets it for `D,S` registers and for an in-range relative `#` address.

The flag-meaning columns were checked against the P2 Knowledge Base instruction entries and, where the Spin2 interpreter uses the instruction with the effect, against `src/ext/Spin2_interpreter.spin2`. COGID and LOCKTRY (C turned into a -1/0 result), COGINIT, LOCKNEW, RDPIN and RQPIN (C folded into bit 31 of the result), and LOCKREL (owner into D, lock status into C, as `LOCKCHK()` uses it) match. MODC and MODZ write no hardware flag: the `cccc` or `zzzz` immediate is a 4-bit table indexed by the old {C,Z} pair. GETCT's `WC` selects the upper half of the 64-bit counter and leaves C unchanged. We re-read the P2KB entries for GETCT, LOCKREL, MODC and MULS on 2026-12-03 and they agree.

## How to Contribute

This is a project supporting our P2 Development Community. Please feel free to contribute to this project. You can contribute in the following ways:

- File **Feature Requests** or **Issues** (describing things you are seeing while using our code) at the [Project Issue Tracking Page](https://github.com/ironsheep/PNut-TS/issues)
- Fork this repo and then add your code to it. Finally, create a Pull Request to contribute your code back to this repository for inclusion with the projects code. See [Preparing a pull request](../../../BUILD-RUN.md#preparing-a-pull-request)

---

> If you like my work and/or this has helped you in some way then feel free to help me out for a couple of :coffee:'s or :pizza: slices!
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
