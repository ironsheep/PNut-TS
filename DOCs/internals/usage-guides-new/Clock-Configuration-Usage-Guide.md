# PNut-TS - Clock Configuration Usage Guide
A joint project between Chip Gracey and Stephen M Moraco.

![Project Maintenance][maintenance-shield]

[![License][license-shield]](../../../LICENSE)

[![Release][Release-shield]](https://github.com/ironsheep/PNut-TS/releases)

[![GitHub issues][Issues-shield]](https://github.com/ironsheep/PNut-TS/issues)

On this page you'll learn how to set the P2 clock from the `CON` block of your top-level file: which symbols the compiler reads, which combinations it accepts, how it turns them into a clock mode value, and how to change the clock while the program runs. Every claim about what the compiler does was checked against `src/classes/spinResolver.ts` (`determine_clock`, `pllCalc`) and `src/ext/Spin2_interpreter.spin2`, and compiled. Where a figure comes from the P2 hardware documents instead, the text says so.

## Table of Contents

On this Page:

- [Overview](#overview) - the clock sources and what the compiler decides for you
- [Basic Usage](#basic-usage) - the three common configurations
- [Clock Configuration Constants](#clock-configuration-constants) - the symbols, the allowed combinations and the errors
- [Runtime Clock Variables](#runtime-clock-variables) - `CLKMODE`, `CLKFREQ`, `clkmode_` and `clkfreq_`
- [Clock Mode Configurations](#clock-mode-configurations) - RCFAST, RCSLOW, crystal and external input
- [PLL Operation](#pll-operation) - constraints, the error budget and the mode register
- [Changing the Clock at Run Time](#changing-the-clock-at-run-time) - `CLKSET` and the `HUBSET` sequence
- [Common Configurations](#common-configurations) - frequencies worked out by the compiler
- [Patterns](#patterns) - reading the clock, timing that follows it
- [Anti-Patterns](#anti-patterns) - settings that fail or mislead
- [Summary Tables](#summary-tables) - sources, mode bits and limits
- [How to Contribute](#how-to-contribute)

Additional pages:

- [Timing Operations Usage Guide](Timing-Operations-Usage-Guide.md) - using `CLKFREQ` for timing
- [Spin2 Object Patterns Guide](Spin2-Object-Patterns-Guide.md) - top-level application clock setup
- [Preprocessor Usage Guide](Preprocessor-Usage-Guide.md) - choosing a clock with `#ifdef` and `-D`
- [PNut-TS documentation index](../../README.md) - the rest of the documentation

## Overview

The P2 can run from one of four clock sources, and the compiler picks the source and works out the PLL settings from symbols in your top-level `CON` block:

| Source | What it is | Frequency the compiler records |
|--------|------------|--------------------------------|
| **RCFAST** | Internal fast oscillator, the clock the chip boots on | 20,000,000 Hz |
| **RCSLOW** | Internal slow oscillator | 20,000 Hz |
| **Crystal** | A crystal on the XI and XO pins | the frequency you declare |
| **External input** | A clock signal on the XI pin | the frequency you declare |

Either of the last two can also feed the **PLL**, which multiplies the input to reach a higher system clock. The compiler stores the result in the program image as the values `clkmode_` and `clkfreq_`, and the program's start-up code applies them.

With no clock symbol at all, a normal build runs on RCFAST. A build made with `-d` (DEBUG) runs on a 20 MHz crystal with no PLL, because DEBUG needs a crystal or external clock.

## Basic Usage

### Simple Fixed Frequency

```spin2
CON
  _clkfreq = 200_000_000     ' 200 MHz from the PLL, 20 MHz crystal assumed

PUB main()
  waitms(1000)               ' 1 second delay
```

When only `_clkfreq` is given, the compiler assumes a 20 MHz crystal and finds the PLL settings for you.

### Using a Different Crystal

```spin2
CON
  _xtlfreq = 25_000_000      ' 25 MHz crystal
  _clkfreq = 250_000_000     ' 250 MHz from the PLL

PUB main()
  waitms(1)
```

### No PLL (Crystal Direct)

```spin2
CON
  _xtlfreq = 20_000_000      ' run at the crystal frequency, no PLL

PUB main()
  waitms(1)                  ' the system clock is the crystal: 20 MHz
```

## Clock Configuration Constants

Define these in the `CON` block of your top-level file:

| Constant | Description | What the compiler enforces |
|----------|-------------|----------------------------|
| `_clkfreq` | Desired system frequency | 3,333,333 to 500,000,000 Hz |
| `_xtlfreq` | Crystal frequency | when a PLL is used, 250,000 to 500,000,000 Hz; otherwise no range check |
| `_xinfreq` | External clock input frequency | when a PLL is used, 250,000 to 500,000,000 Hz; otherwise no range check |
| `_rcfast` | Use the internal RCFAST oscillator | any integer value counts as present |
| `_rcslow` | Use the internal RCSLOW oscillator | any integer value counts as present |
| `_errfreq` | Allowed PLL frequency error in Hz | defaults to 1,000,000 |

Each must be an integer constant, or the compiler stops with `_CLKFREQ, _XTLFREQ, _XINFREQ, _ERRFREQ, _RCFAST, _RCSLOW can only be defined as integer constants`.

### Allowed Combinations

The symbols work as a closed set. The compiler accepts exactly these combinations, with `_errfreq` optional wherever `_clkfreq` is given:

| You declare | Result |
|-------------|--------|
| `_clkfreq` | PLL fed by a 20 MHz crystal |
| `_xtlfreq` + `_clkfreq` | PLL fed by your crystal |
| `_xinfreq` + `_clkfreq` | PLL fed by your external clock |
| `_xtlfreq` | crystal direct, no PLL |
| `_xinfreq` | external clock direct, no PLL |
| `_rcfast` | RCFAST |
| `_rcslow` | RCSLOW |
| nothing (or only `_errfreq`) | RCFAST, or a 20 MHz crystal when the build uses `-d` |

Anything else, such as `_rcfast` together with `_clkfreq`, or `_xtlfreq` together with `_xinfreq`, stops the compile:

```spin2
CON
  _rcfast = TRUE
  _clkfreq = 200_000_000

PUB main()
  waitms(1)
```

```text
source.spin2:1:error:Conflicting or deficient _CLKFREQ/_XTLFREQ/_XINFREQ/_RCFAST/_RCSLOW symbols found
```

Only the top-level file counts. A `_clkfreq` declared in a child object is ignored, and the top-level file's own symbols decide. Do not declare `CLKMODE_` or `CLKFREQ_` yourself: the compiler sets them, and a declaration stops with `CLKMODE_ and CLKFREQ_ cannot be declared, since they are set by the compiler`.

## Runtime Clock Variables

The program keeps its clock information at two fixed hub addresses:

| Variable | Address | Description |
|----------|---------|-------------|
| `CLKMODE` | $00040 | Current clock mode value |
| `CLKFREQ` | $00044 | Current clock frequency in Hz |

Both start with the values the compiler worked out. The compiler's own copies are available in `CON` as `clkmode_` and `clkfreq_`:

```spin2
CON
  _clkfreq = 200_000_000
  FAST = _clkfreq >= 200_000_000     ' a constant expression, worked out at compile time

PUB show_clock()
  debug("Clock frequency: ", udec(clkfreq), " Hz")
  debug("Clock mode: ", uhex(clkmode))
  debug("Compiled for: ", udec(clkfreq_), " Hz")

PUB main()
  show_clock()
```

## Clock Mode Configurations

### RCFAST - Internal Oscillator

```spin2
CON
  _rcfast = TRUE             ' use the internal fast oscillator

PUB main()
  waitms(1)                  ' no external crystal required
```

The compiler treats RCFAST as 20 MHz, so `clkfreq` reads 20,000,000. Parallax gives 20 MHz as the minimum and about 24 MHz as typical for the chip itself, so timing that depends on the exact clock needs a crystal. A DEBUG build cannot use RCFAST or RCSLOW: with `-d` the compile stops with `DEBUG requires at least 10 MHz of crystal/external clocking`.

### RCSLOW - Slow Oscillator

```spin2
CON
  _rcslow = TRUE             ' use the internal slow oscillator

PUB main()
  waitms(1)                  ' clkfreq reads 20,000
```

### Crystal with PLL

```spin2
CON
  _xtlfreq = 20_000_000      ' 20 MHz crystal
  _clkfreq = 200_000_000     ' 200 MHz from the PLL

PUB main()
  waitms(1)
```

The compiler also selects the crystal's loading capacitors from `_xtlfreq`: 15 pF per pin at 16 MHz and above, 30 pF per pin below 16 MHz.

### External Input with PLL

```spin2
CON
  _xinfreq = 10_000_000      ' 10 MHz external clock on XI
  _clkfreq = 160_000_000     ' 160 MHz from the PLL

PUB main()
  waitms(1)
```

An external clock needs no loading capacitors, so the mode value selects none.

## PLL Operation

The PLL multiplies the input frequency to reach the system clock. The compiler tries the input divider (1 to 64) and the post divider (1, 2, 4, 6 ... 30), computes the multiplier for each, and keeps the setting with the smallest error from `_clkfreq`.

### PLL Constraints

A setting is accepted only when all of these hold:

- the input to the PLL is 250 kHz to 500 MHz
- `_clkfreq` is 3,333,333 to 500,000,000 Hz
- the phase detector frequency (input divided by the input divider) is at least 250 kHz
- the multiplier is 1024 or less
- the VCO frequency is at least 99 MHz, and at most 201 MHz or at most `_clkfreq` plus `_errfreq`
- the resulting frequency is within `_errfreq` of `_clkfreq`

These are the compiler's checks. What the chip itself can run is a hardware matter: Parallax's documents give 320 MHz as the PLL's maximum, with higher figures as overclocking.

### Error Budget

```spin2
CON
  _xtlfreq = 12_000_000      ' 12 MHz crystal
  _clkfreq = 200_000_000     ' target 200 MHz
  _errfreq = 500_000         ' allow 0.5 MHz of error (default is 1 MHz)

PUB main()
  waitms(1)
```

When no setting fits the budget, the compile stops. With a 20 MHz crystal, 200,000,001 Hz and no error allowed is out of reach:

```spin2
CON
  _xtlfreq = 20_000_000
  _clkfreq = 200_000_001
  _errfreq = 0

PUB main()
  waitms(1)
```

```text
source.spin2:1:error:PLL settings could not be achieved per _CLKFREQ
```

A frequency outside the range gives `_CLKFREQ must be from 3_333_333 to 500_000_000`, and an input outside it gives `_XINFREQ must be from 250_000 to 500_000_000`.

### PLL Mode Register Format

The compiler builds the clock mode value with these fields:

| Bits | Field | Meaning |
|------|-------|---------|
| 24 | E | PLL enable (1 = on) |
| 23-18 | DDDDDD | input divider minus 1 |
| 17-8 | MMMMMMMMMM | multiplier minus 1 |
| 7-4 | PPPP | post divider code: %0000 is divide by 2, %0001 is 4, %0010 is 6, and so on up to %1110 for 30; %1111 is divide by 1 |
| 3-2 | CC | crystal pins: %00 not used, %01 XI input with no capacitors, %10 15 pF, %11 30 pF |
| 1-0 | SS | clock source: %00 RCFAST, %01 RCSLOW, %10 XI, %11 PLL |

For `_clkfreq = 200_000_000` with the assumed 20 MHz crystal the compiler produces `$010009FB`: E = 1, divider 1, multiplier 10, post divider 1 (PPPP = %1111), CC = %10, SS = %11. That is 20 MHz x 10 = 200 MHz.

## Changing the Clock at Run Time

### CLKSET

`CLKSET(mode, freq)` changes the clock safely and updates `clkmode` and `clkfreq` to match. Take the values from the compiler's `clkmode_` and `clkfreq_` to go back to the compiled clock:

```spin2
CON
  _clkfreq = 200_000_000

PUB main()
  clkset(0, 20_000_000)                ' mode %00 is RCFAST, which runs at 20 MHz as far as the compiler knows
  waitms(100)
  clkset(clkmode_, clkfreq_)           ' back to the compiled PLL mode
```

The interpreter's `CLKSET` first switches to RCFAST while keeping the old PLL and crystal settings. If the new mode uses the crystal or PLL (bit 1 of the mode set), it applies the new settings while still on RCFAST and waits about 10 ms before it switches. Interrupts are held off for the whole sequence. Use `CLKSET` instead of writing the hub variables yourself.

### HUBSET in PASM2

From PASM2 you do the sequence yourself with `HUBSET`. Stay on RCFAST while the crystal and PLL start, wait, then switch the source bits:

```spin2
DAT
        org     0
clock_up
        hubset  #$F0                                    ' RCFAST
        hubset  ##%1_000000_0000000111_1111_10_00       ' crystal and PLL on, still on RCFAST
        waitx   ##20_000_000/100                        ' about 10 ms at RCFAST speed
        hubset  ##%1_000000_0000000111_1111_10_11       ' switch to the PLL: 20 MHz x 8 = 160 MHz
        jmp     #$

PUB main()
  waitms(1)
```

The 10 ms wait and the `#$F0` step come from the Parallax P2 documents, not from the compiler. The compiler only assembles the instructions.

## Common Configurations

### 200 MHz with a 20 MHz Crystal

```spin2
CON
  _clkfreq = 200_000_000

PUB main()
  waitms(1)
```

The compiler assumes a 20 MHz crystal and uses a multiplier of 10.

### 297 MHz

```spin2
CON
  _clkfreq = 297_000_000

PUB main()
  waitms(1)
```

With the assumed 20 MHz crystal the compiler picks an input divider of 20 and a multiplier of 297, giving the mode value `$014D28FB`.

### 160 MHz with a 16 MHz Crystal

```spin2
CON
  _xtlfreq = 16_000_000
  _clkfreq = 160_000_000

PUB main()
  waitms(1)
```

### No Crystal

```spin2
CON
  _rcfast = TRUE                 ' no crystal needed, the compiler records 20 MHz

PUB main()
  waitms(1)
```

### Debug-Enabled Default

When DEBUG statements are present, no clock symbol is given and the build uses `-d`, the compiler runs the program on a 20 MHz crystal with no PLL so the debug output has a usable clock.

## Patterns

### Checking the Clock Frequency

```spin2
CON
  _clkfreq = 200_000_000

PUB main() : ok
  ok := (clkfreq >= 180_000_000) and (clkfreq <= 220_000_000)
  if not ok
    debug("Warning: clock outside expected range")
```

### Frequency-Dependent Timing

```spin2
PUB delay_microseconds(us)
  waitct(getct() + clkfreq / 1_000_000 * us)

PUB calculate_baud_divisor(baud) : divisor
  divisor := clkfreq / baud

PUB main()
  delay_microseconds(10)
```

### Clock-Independent Timing

```spin2
PUB wait_ms(ms)
  waitms(ms)                     ' uses CLKFREQ

PUB wait_us(us)
  waitus(us)                     ' uses CLKFREQ

PUB main()
  wait_ms(1)
  wait_us(10)
```

### Choosing a Clock at Build Time

The preprocessor has no expressions, so it cannot compare `_clkfreq` with a number. Select the clock with a symbol instead, and test the constant in `CON`:

```spin2
CON
#ifdef CLOCK_300MHZ
  _clkfreq = 300_000_000
#else
  _clkfreq = 200_000_000
#endif
  FAST_MODE = _clkfreq >= 200_000_000

PUB main()
  waitms(1)
```

Build the fast variant with `pnut-ts -D CLOCK_300MHZ source.spin2`.

## Anti-Patterns

### Conflicting Clock Definitions

See [Allowed Combinations](#allowed-combinations): `_rcfast` and `_rcslow` stand alone. Declaring one with another source stops the compile with `Conflicting or deficient ... symbols found`.

### Missing Crystal Frequency for a Non-20 MHz Crystal

```spin2
' WRONG: assumes a 20 MHz crystal, so a 25 MHz crystal runs 25% fast
CON
  _clkfreq = 200_000_000

PUB main()
  waitms(1)
```

```spin2
' CORRECT: name the crystal you have
CON
  _xtlfreq = 25_000_000
  _clkfreq = 200_000_000

PUB main()
  waitms(1)
```

### Unreachable PLL Frequency

A tight `_errfreq` on a frequency the crystal cannot divide to fails with `PLL settings could not be achieved per _CLKFREQ`, as shown under [Error Budget](#error-budget). Relax `_errfreq`, or pick a frequency that is a whole ratio of the crystal. For a 12 MHz crystal, 336,000,000 is exactly 12 MHz x 28:

```spin2
CON
  _xtlfreq = 12_000_000
  _clkfreq = 336_000_000         ' 28 x 12 MHz, with the default error budget

PUB main()
  waitms(1)
```

### Hardcoded Timing Values

```spin2
' WRONG: only right at 200 MHz
PUB delay_1ms()
  waitct(getct() + 200_000)
```

```spin2
' CORRECT: follow the clock
PUB delay_1ms()
  waitms(1)

PUB delay_1ms_manual()
  waitct(getct() + clkfreq / 1000)

PUB main()
  delay_1ms()
  delay_1ms_manual()
```

### Clock Symbols in a Child Object

```spin2
' WRONG: this does nothing in a child object, only the top-level file is read
CON
  _clkfreq = 200_000_000

PUB go()
  waitms(1)
```

The top-level file decides the clock for the whole program. A child object that needs a particular clock should check `clkfreq` and report a problem, not declare one.

## Summary Tables

### Clock Source Selection

| Configuration | Clock source | Frequency |
|---------------|--------------|-----------|
| `_rcfast` | Internal RCFAST | recorded as 20 MHz |
| `_rcslow` | Internal RCSLOW | recorded as 20 kHz |
| `_xtlfreq` only | Crystal direct | the crystal frequency |
| `_xinfreq` only | External input direct | the input frequency |
| `_clkfreq` only | PLL, 20 MHz crystal | 3,333,333 to 500,000,000 Hz |
| `_xtlfreq` + `_clkfreq` | PLL, your crystal | 3,333,333 to 500,000,000 Hz |
| `_xinfreq` + `_clkfreq` | PLL, external input | 3,333,333 to 500,000,000 Hz |

### Clock Mode Register Bits

| Bits | Value | Meaning |
|------|-------|---------|
| [1:0] | 00 | RCFAST source |
| [1:0] | 01 | RCSLOW source |
| [1:0] | 10 | XI source |
| [1:0] | 11 | PLL source |
| [3:2] | 00 | crystal pins not used |
| [3:2] | 01 | XI input, no capacitors |
| [3:2] | 10 | crystal, 15 pF per pin |
| [3:2] | 11 | crystal, 30 pF per pin |
| [24] | 1 | PLL enable |

### Frequency Limits

| Parameter | Minimum | Maximum |
|-----------|---------|---------|
| `_clkfreq` | 3,333,333 Hz | 500,000,000 Hz |
| PLL input (`_xtlfreq` or `_xinfreq` with `_clkfreq`) | 250,000 Hz | 500,000,000 Hz |
| PLL VCO | 99,000,000 Hz | 201,000,000 Hz, or `_clkfreq` + `_errfreq` |
| PLL phase detector | 250,000 Hz | - |
| PLL multiplier | 1 | 1024 |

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
