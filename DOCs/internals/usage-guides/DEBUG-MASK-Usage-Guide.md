# PNut-TS - Debug Configuration and Selective Debug Usage Guide
A joint project between Chip Gracey and Stephen M Moraco.

![Project Maintenance][maintenance-shield]

[![License][license-shield]](../../../LICENSE)

[![Release][Release-shield]](https://github.com/ironsheep/PNut-TS/releases)

[![GitHub issues][Issues-shield]](https://github.com/ironsheep/PNut-TS/issues)

On this page you'll learn the `CON` constants that control `debug()` in Spin2 and PASM2 for the Parallax Propeller 2 (P2): which statements get compiled (`DEBUG_DISABLE`, `DEBUG_MASK` and the `debug[N]()` form), how the debug system is set up at start-up (`DEBUG_COGS`, `DEBUG_DELAY`, `DEBUG_TIMESTAMP`, the pins and the baud rate), and the automatic breakpoints. Every claim was checked against `src/classes/spinResolver.ts`, `src/classes/spin2Parser.ts` and the debugger image source `src/ext/Spin2_debugger.spin2`, and every code block was compiled with `pnut-ts -d`.

## Table of Contents

On this Page:

- [Switch and Version Requirements](#switch-and-version-requirements) - `-d`, and no version directive
- [Overview](#overview) - the four groups of constants
- [Part 1: Code Instrumentation](#part-1-code-instrumentation) - `DEBUG_DISABLE`, `DEBUG_MASK`, `debug[N]()`
- [Part 2: Debug Output Infrastructure](#part-2-debug-output-infrastructure) - cogs, delay, timestamps, pins, baud
- [Part 3: Automatic Breakpoint Configuration](#part-3-automatic-breakpoint-configuration) - `DEBUG_MAIN`, `DEBUG_COGINIT`
- [Part 4: Host Application Configuration](#part-4-host-application-configuration) - the window constants
- [Error Messages](#error-messages) - what each refusal says
- [Summary Tables](#summary-tables) - every constant at a glance
- [Complete Configuration Example](#complete-configuration-example) - all of it in one file
- [DEBUG_MASK and DEBUG_COGS Together](#debug_mask-and-debug_cogs-together) - the two levels
- [Practical Notes](#practical-notes) - habits that help
- [How to Contribute](#how-to-contribute)

Additional pages:

- [Debug Strategy Guide](Debug-Strategy-Guide.md) - choosing what to debug and how
- [Debug Pin Piggybacking Guide](Debug-Pin-Piggybacking-Guide.md) - sharing the debug pins
- [Debug-Window Directive Matrix](../DEBUG-WINDOW-DIRECTIVE-MATRIX.md) - the debug display windows
- [Single-Step Debugger Theory of Operations](../SingleStep-Debugger-Theory-of-Operations.md) - what runs on the P2 side
- [PNut-TS documentation index](../../README.md) - the rest of the documentation

## Switch and Version Requirements

All of the constants on this page are plain `CON` constants, and they only matter when you compile with the **`-d`** (`--debug`) switch:

```bash
# compile with the debugger installed and debug() statements compiled in
pnut-ts -d myprogram.spin2
```

Without `-d`, no `debug()` or `debug[N]()` statement produces code and no debugger image is added. A few of the constants are still checked on every compile, and those are named below.

**No `{Spin2_vNN}` directive is needed for `debug[N]()` or for any constant here.** The compiler handles the form the same way at every selectable version (checked with the default, `{Spin2_v45}` and `{Spin2_v46}`), and PNut's own `check_debug` in `REF-V52A/p2com.asm` has no version test either. Which PNut release introduced the form is not recorded in this repository, so this page does not say.

```spin2
CON
  DEBUG_MASK = %0101          ' channels 0 and 2

PUB go()
  debug[0]("Channel 0 message")
  debug[2]("Channel 2 message")
```

## Overview

The debug system has four levels of control, each in its own part below:

1. **Code instrumentation (compile time).** Whether a `debug()` statement becomes code at all.
2. **Debug output infrastructure.** How the debugger image that handles all `debug()` output is set up.
3. **Automatic breakpoints.** Where single-step debugging stops by itself.
4. **Host application values.** Window positions and similar, accepted and ignored by PNut-TS.

Instrumentation constants change what is compiled. The infrastructure constants change the debugger that runs on the P2. They are independent.

---

## Part 1: Code Instrumentation

These constants decide whether a `debug()` statement is compiled. They are read when the compile starts.

| Symbol | Purpose |
|--------|---------|
| `DEBUG_DISABLE` | Any non-zero value drops every debug statement |
| `DEBUG_MASK` | 32-bit mask that picks which `debug[N]()` channels compile |
| `debug[N](...)` | A channel-specific debug statement, compiled only if bit N of `DEBUG_MASK` is set |

### DEBUG_DISABLE

A non-zero `DEBUG_DISABLE` removes **every** debug statement, plain and channel, in Spin2 and in PASM2. A zero value or no definition leaves them in.

1. If `DEBUG_DISABLE` is not defined, debug statements compile (with `-d`).
2. If `DEBUG_DISABLE = 0`, they compile.
3. If it is any other integer, they are all skipped.

```spin2
CON
  DEBUG_DISABLE = 1       ' 1 for a release build, 0 while developing

PUB main()
  debug("This is skipped when DEBUG_DISABLE is non-zero")
```

The value can be an expression of other constants, computed at compile time:

```spin2
CON
  RELEASE_BUILD = 1
  DEBUG_DISABLE = RELEASE_BUILD     ' disable debug for release builds

PUB main()
  debug("Skipped")
```

```spin2
CON
  DEBUG_OBJECT_MASK = $FFFF
  DEBUG_OBJECT_BIT  = $0100
  DEBUG_DISABLE = (DEBUG_OBJECT_MASK & DEBUG_OBJECT_BIT)     ' non-zero, so disabled

PUB main()
  debug("Skipped")
```

- It must be an integer constant. A float or other non-integer stops with `DEBUG_DISABLE can only be defined as an integer constant`, with or without `-d`.
- **`DEBUG_DISABLE` removes the statements, not the debugger.** With `-d` the debugger image is still added to the binary. In a ten-line test program on this build, the binary was 6,292 bytes without `-d`, and 9,226 bytes with `-d` and `DEBUG_DISABLE = 1`: the 2,934 bytes in between are the debugger. A binary with no debugger at all comes from compiling without `-d`.

### DEBUG_MASK

`DEBUG_MASK` is a 32-bit `CON` constant. Bit N set means the `debug[N]()` statements compile. Bits run 0 to 31.

```spin2
CON
  DEBUG_MASK = %00000000_00000000_00000000_00001111     ' channels 0 to 3

PUB main()
```

`$0000_000F` and `15` are the same value. The bit-to-channel map:

| Bit | Channel | Binary mask |
|-----|---------|-------------|
| 0   | `debug[0]` | `%00000000_00000000_00000000_00000001` |
| 1   | `debug[1]` | `%00000000_00000000_00000000_00000010` |
| 2   | `debug[2]` | `%00000000_00000000_00000000_00000100` |
| 3   | `debug[3]` | `%00000000_00000000_00000000_00001000` |
| 31  | `debug[31]` | `%10000000_00000000_00000000_00000000` |

```spin2
CON
  DEBUG_MASK = %0101          ' channels 0 and 2 only

PUB main()
  debug[0]("Channel 0")       ' compiled, bit 0 is set
  debug[1]("Channel 1")       ' not compiled, bit 1 is clear
  debug[2]("Channel 2")       ' compiled, bit 2 is set
  debug[3]("Channel 3")       ' not compiled, bit 3 is clear
```

- `DEBUG_MASK` must be an integer constant (`DEBUG_MASK can only be defined as an integer constant`, with or without `-d`).
- A mask of 0 compiles no numbered channel, and plain `debug()` still compiles.
- `$FFFF_FFFF` and `-1` both set all 32 channels.

### debug[N](...)

`debug[channel](...)` takes the same arguments as `debug()`. The channel is a constant from 0 to 31. A named constant works:

```spin2
CON
  DBG_INIT   = 0              ' initialization messages
  DBG_COMM   = 1              ' communication
  DBG_SENSOR = 2              ' sensor readings
  DBG_MOTOR  = 3              ' motor control
  DBG_ERROR  = 4              ' error conditions

  DEBUG_MASK = (1 << DBG_INIT) | (1 << DBG_ERROR)     ' init and errors only

PUB main() | speed, errorCode
  debug[DBG_INIT]("System starting...")             ' compiled
  debug[DBG_COMM]("Comm check")                     ' not compiled
  debug[DBG_SENSOR]("Reading sensor")               ' not compiled
  debug[DBG_MOTOR]("Motor at ", udec(speed))        ' not compiled
  debug[DBG_ERROR]("Error: ", uhex(errorCode))      ' compiled
```

For one to compile, all four must hold:

1. You compiled with `-d`.
2. `DEBUG_DISABLE` is undefined or 0.
3. `DEBUG_MASK` is defined.
4. Bit N of `DEBUG_MASK` is 1.

| Condition | Result |
|-----------|--------|
| Bit N set in `DEBUG_MASK` | compiled |
| Bit N clear | skipped |
| `DEBUG_MASK` not defined | `DEBUG_MASK symbol must be defined for DEBUG[0..31] usage` |
| Channel below 0 or above 31 | `DEBUG mask bit-number must be 0..31` |
| Channel not a constant | `Expected a constant, unary operator, or "("` |

The channel and `DEBUG_MASK` tests happen only when `-d` is on and `DEBUG_DISABLE` is clear. Compiled without `-d`, a bad channel number or a missing `DEBUG_MASK` is not reported.

A plain `debug()` is not affected by `DEBUG_MASK`:

```spin2
CON
  DEBUG_MASK = 0              ' every numbered channel off

PUB main()
  debug("Always compiled with -d")      ' plain debug() is untouched
  debug[0]("Not compiled")              ' channel 0 is off
```

A compiled statement costs bytecode in Spin2 and one instruction in PASM2. A skipped one costs nothing. In a test with three `debug[N]` lines at the head of cog code, the cog address of the next label moved on by 0, 2 and 3 longs for a `DEBUG_MASK` of `0`, `%0011` and `%0111`.

### PASM2

`debug[N]()` works the same way in PASM2:

```spin2
CON
  DEBUG_MASK = %0011          ' channels 0 and 1

DAT
        ORG

entry   debug[0]("PASM Entry")         ' compiled
        debug[1]("Loop start")         ' compiled
        debug[2]("Not shown")          ' not compiled, no instruction

loop    NOP
        debug[0]("In loop")            ' compiled
        JMP     #loop

PUB main()
```

### Code instrumentation examples

Development against production:

```spin2
CON
  PRODUCTION = 0              ' set to 1 for production builds

  DEBUG_DISABLE = PRODUCTION

  ' in production, keep only channel 0
  DEBUG_MASK = PRODUCTION ? %00001 : %11111

PUB main()
  debug[0]("Critical message")
  debug[3]("Detail")
```

One bit per module, turned on one at a time:

```spin2
CON
  DBG_UI      = 0
  DBG_NETWORK = 1
  DBG_STORAGE = 2
  DBG_AUDIO   = 3

  DEBUG_MASK = 1 << DBG_NETWORK         ' only the network

PUB main()
  debug[DBG_NETWORK]("Network up")
  debug[DBG_UI]("Not compiled")
```

Verbosity levels, where one number sets every channel up to it:

```spin2
CON
  DBG_ERROR   = 0
  DBG_WARNING = 1
  DBG_INFO    = 2
  DBG_DEBUG   = 3
  DBG_TRACE   = 4

  VERBOSITY = 2                                  ' errors, warnings and info

  DEBUG_MASK = (1 << (VERBOSITY + 1)) - 1        ' %00000111 for VERBOSITY = 2

PUB main()
  debug[DBG_ERROR]("Error")
  debug[DBG_INFO]("Info")
  debug[DBG_TRACE]("Not compiled")
```

---

## Part 2: Debug Output Infrastructure

These constants set up the **debugger image** that the compiler puts in front of your program when you use `-d`. They affect all `debug()` output, not only single-step debugging. The compiler writes each value into a fixed place in that image (`patch offsets in debugger` in `spin2Parser.ts`), and the image's own source documents the same places in `Spin2_debugger.spin2`.

| Symbol | Purpose | Offset in the image |
|--------|---------|------|
| `DEBUG_COGS` | Which cogs can take a debug interrupt | `$0E8`, low byte |
| `DEBUG_DELAY` | Start-up delay in milliseconds | `$0E0` |
| `DEBUG_TIMESTAMP` | Timestamps on all output | `$147`, bit 7 |
| `DEBUG_PIN` / `DEBUG_PIN_TX` | Transmit pin | `$140` |
| `DEBUG_PIN_RX` | Receive pin | `$144` |
| `DEBUG_BAUD` | Baud rate | `$148` |

### DEBUG_COGS

`DEBUG_COGS` is an 8-bit mask: bit 0 for cog 0, bit 1 for cog 1, up to bit 7. The compiler writes its low byte into the debugger's cog-debug-enable setting (`_hubset_`, default `$FF`, so every cog). A cog whose bit is clear takes no debug interrupt, so its `debug()` statements print nothing even though they were compiled.

```spin2
CON
  DEBUG_COGS = %00000011      ' debug cogs 0 and 1 only

PUB main()
  debug("Cog 0 is enabled")
```

| Bit | Cog |
|-----|-----|
| 0 | Cog 0 |
| 1 | Cog 1 |
| 2 | Cog 2 |
| 3 | Cog 3 |
| 4 | Cog 4 |
| 5 | Cog 5 |
| 6 | Cog 6 |
| 7 | Cog 7 |

- It must be an integer constant. `DEBUG_COGS can only be defined as an integer constant` is reported only when you compile with `-d`.
- If it is not defined, all cogs can debug.

### DEBUG_DELAY

`DEBUG_DELAY` is a start-up delay in milliseconds, so a serial terminal has time to connect. The debugger runs it once, after it has switched to the external clock and before your program starts, so it delays **all** debug output.

The compiler stores `(CLKFREQ / 1000) * DEBUG_DELAY` (the clock frequency is divided in whole kilohertz first) in the debugger's `_delay_` register, limited to `$FFFF_FFFF`, and the debugger runs `waitx _delay_`.

```spin2
CON
  _clkfreq = 200_000_000
  DEBUG_DELAY = 2000          ' 2 seconds before any debug output

PUB main()
  debug("This appears after the delay")
```

- It must be an integer constant. The error is reported only with `-d`.
- The default is 0.

### DEBUG_TIMESTAMP

Defining `DEBUG_TIMESTAMP`, with any value, makes the debugger put a timestamp at the start of every output line. The compiler sets bit 7 of the byte at `$147`, which is the top bit of the `_rxpin_` long, and the debugger tests that bit (`tjs _rxpin_,#.time` in `cognout`).

```spin2
CON
  DEBUG_TIMESTAMP = TRUE

PUB main()
  debug("Started")            ' output starts with the cog number and a timestamp
  waitms(100)
  debug("After 100ms")
```

The stamp is the free-running 64-bit system counter (the `CT` value, in clock ticks), written in hex as `hhhhhhhh_llllllll` after the `CogN  ` prefix. It is not time since your program started.

### DEBUG_PIN, DEBUG_PIN_TX and DEBUG_PIN_RX

These set the P2 pins the debug system uses to talk to the host.

```spin2
CON
  DEBUG_PIN = 62              ' transmit pin, same as DEBUG_PIN_TX
  DEBUG_PIN_RX = 63           ' receive pin

PUB main()
```

- `DEBUG_PIN` and `DEBUG_PIN_TX` both set the transmit pin. If a file defines both, `DEBUG_PIN_TX` wins, because the compiler reads it second.
- The defaults are TX 62 and RX 63.
- Only the low 6 bits of the value are kept.
- All three must be integer constants, and the error is reported on every compile.

### DEBUG_BAUD

`DEBUG_BAUD` sets the baud rate of all debug traffic.

```spin2
CON
  DEBUG_BAUD = 2_000_000      ' 2 Mbaud

PUB main()
```

- The default is the value of `DOWNLOAD_BAUD`, which itself defaults to 2,000,000.
- `DEBUG_BAUD` and `DOWNLOAD_BAUD` must be integer constants (`DEBUG_BAUD can only be defined as an integer constant`, `DOWNLOAD_BAUD can only be defined as an integer constant`), and the error is reported on every compile.

---

## Part 3: Automatic Breakpoint Configuration

These constants make the debugger break by itself so you can single-step. They are for interactive debugging, and they work through one long in the debugger image, the break condition at `$11C` (default `$010`).

| Symbol | Writes to `$11C` | Purpose |
|--------|------------------|---------|
| `DEBUG_MAIN` | `$001` | Break at the start of the main program |
| `DEBUG_COGINIT` | `$110` | Break whenever a cog is started with `COGINIT` or `COGSPIN` |

The compiler only checks that the symbol is defined, so **the value does not matter**: `DEBUG_MAIN = TRUE` and `DEBUG_MAIN = 1` are the same. If both are defined, `DEBUG_MAIN` wins, because the compiler writes it last. What the break then does is the job of the debugger image and the host debugger; PNut-TS only sets the condition.

```spin2
CON
  DEBUG_MAIN = TRUE           ' break at program start

PUB main()
  initialize()

PRI initialize()
```

```spin2
CON
  DEBUG_COGINIT = TRUE        ' break on every cog start
  _clkfreq = 200_000_000

VAR
  LONG stack1[64], stack2[64]

PUB main()
  cogspin(NEWCOG, task1(), @stack1)
  cogspin(NEWCOG, task2(), @stack2)

PRI task1()
PRI task2()
```

---

## Part 4: Host Application Configuration

These constants describe the debug display on the host computer: window position and size, log size and whether windows are off. PNut keeps them for its own host application. **PNut-TS accepts them and does nothing with them** (`determine_bauds_pins()` looks the symbols up and discards the answers), and a value that is not an integer is ignored rather than reported.

| Symbol | Meaning | PNut default |
|--------|---------|---------|
| `DEBUG_LEFT` | Left edge of the debug window | -1 (auto) |
| `DEBUG_TOP` | Top edge | -1 (auto) |
| `DEBUG_WIDTH` | Width | -1 (auto) |
| `DEBUG_HEIGHT` | Height | -1 (auto) |
| `DEBUG_DISPLAY_LEFT` | Left of the display area | 0 |
| `DEBUG_DISPLAY_TOP` | Top of the display area | 0 |
| `DEBUG_LOG_SIZE` | Log buffer size | 0 |
| `DEBUG_WINDOWS_OFF` | Windows off when non-zero | 0 (on) |

```spin2
CON
  DEBUG_LEFT = 100
  DEBUG_TOP = 50
  DEBUG_WIDTH = 800
  DEBUG_HEIGHT = 600

  DEBUG_WINDOWS_OFF = TRUE          ' terminal only

PUB main()
```

---

## Error Messages

| Error | Cause | Reported |
|-------|-------|----------|
| `DEBUG mask bit-number must be 0..31` | `debug[N]` with N outside 0 to 31 | with `-d` |
| `DEBUG_MASK symbol must be defined for DEBUG[0..31] usage` | `debug[N]()` with no `DEBUG_MASK` | with `-d` |
| `DEBUG_DISABLE can only be defined as an integer constant` | non-integer value | every compile |
| `DEBUG_MASK can only be defined as an integer constant` | non-integer value | every compile |
| `DEBUG_COGS can only be defined as an integer constant` | non-integer value | with `-d` |
| `DEBUG_DELAY can only be defined as an integer constant` | non-integer value | with `-d` |
| `DEBUG_PIN can only be defined as an integer constant` | non-integer value | every compile |
| `DEBUG_PIN_TX can only be defined as an integer constant` | non-integer value | every compile |
| `DEBUG_PIN_RX can only be defined as an integer constant` | non-integer value | every compile |
| `DEBUG_BAUD can only be defined as an integer constant` | non-integer value | every compile |
| `DOWNLOAD_BAUD can only be defined as an integer constant` | non-integer value | every compile |

---

## Summary Tables

### Code instrumentation

| Symbol | Type | Purpose | Default |
|--------|------|---------|---------|
| `DEBUG_DISABLE` | CON integer | Drop all debug statements | not defined (debug on with `-d`) |
| `DEBUG_MASK` | CON integer, 32 bits | Which `debug[N]()` channels compile | not defined (needed for `debug[N]`) |

| Statement | Behavior |
|-----------|----------|
| `debug()` | Compiled with `-d` unless `DEBUG_DISABLE` is non-zero |
| `debug[N]()` | Compiled with `-d` only if bit N of `DEBUG_MASK` is set |

### Debug output infrastructure

| Symbol | Type | Debugger offset | Purpose | Default |
|--------|------|-----------------|---------|---------|
| `DEBUG_COGS` | CON integer, 8 bits | `$0E8` | Cogs that can debug | all, `$FF` |
| `DEBUG_DELAY` | CON integer | `$0E0` | Start-up delay (ms) | 0 |
| `DEBUG_TIMESTAMP` | CON, any value | `$147` bit 7 | Timestamps | not defined |
| `DEBUG_PIN_TX` / `DEBUG_PIN` | CON integer | `$140` | Transmit pin | 62 |
| `DEBUG_PIN_RX` | CON integer | `$144` | Receive pin | 63 |
| `DEBUG_BAUD` | CON integer | `$148` | Baud rate | `DOWNLOAD_BAUD` (2,000,000) |

### Automatic breakpoints

| Symbol | Type | Debugger offset | Purpose | Default |
|--------|------|-----------------|---------|---------|
| `DEBUG_COGINIT` | CON, any value | `$11C` = `$110` | Break on cog start | not defined |
| `DEBUG_MAIN` | CON, any value | `$11C` = `$001` | Break at program start | not defined |

### Host application

The eight constants in [Part 4](#part-4-host-application-configuration) are accepted and ignored.

---

## Complete Configuration Example

```spin2
{
  Complete Debug Configuration Example
  Shows every debug option in one file
}

CON
  _clkfreq = 200_000_000

  ' PART 1: what debug code is compiled
  DEBUG_DISABLE = 0           ' set to 1 for release builds

  DBG_MAIN   = 0
  DBG_INIT   = 1
  DBG_COMM   = 2
  DBG_SENSOR = 3
  DBG_ERROR  = 4

  DEBUG_MASK = (1 << DBG_MAIN) | (1 << DBG_INIT) | (1 << DBG_ERROR)

  ' PART 2: how debug output is sent
  DEBUG_COGS = %00000011      ' cogs 0 and 1 only
  DEBUG_DELAY = 500           ' 500 ms for the terminal to connect
  DEBUG_TIMESTAMP = TRUE
  DEBUG_PIN_TX = 62
  DEBUG_PIN_RX = 63
  DEBUG_BAUD = 2_000_000

  ' PART 3: pick at most one of these for single-stepping
  ' DEBUG_MAIN = TRUE
  ' DEBUG_COGINIT = TRUE

  ' PART 4: accepted by PNut-TS and ignored
  DEBUG_LEFT = 100
  DEBUG_TOP = 100
  DEBUG_WIDTH = 1024
  DEBUG_HEIGHT = 768

PUB main()
  debug[DBG_MAIN]("Program started")      ' compiled, bit 0 is set
  debug[DBG_INIT]("Initializing...")      ' compiled, bit 1 is set
  debug[DBG_COMM]("Comm check")           ' not compiled, bit 2 is clear
  debug[DBG_ERROR]("Error test")          ' compiled, bit 4 is set
  debug("Always shows")                   ' plain debug() is not masked
```

---

## DEBUG_MASK and DEBUG_COGS Together

The two work at different levels:

| Constant | Level | Applied | Effect |
|----------|-------|---------|--------|
| `DEBUG_MASK` | compile time | while compiling | whether `debug[N]()` becomes code |
| `DEBUG_COGS` | run time | when a cog takes a debug interrupt | whether that cog's output is shown |

For a `debug[N]()` to produce output **both** must allow it: bit N set in `DEBUG_MASK`, and the running cog's bit set in `DEBUG_COGS`.

```spin2
CON
  _clkfreq = 200_000_000
  DEBUG_MASK = %0011          ' compile debug[0] and debug[1]
  DEBUG_COGS = %00000101      ' only cogs 0 and 2 can output

VAR
  LONG stack[64]

PUB main()                    ' runs on cog 0
  debug[0]("Cog 0 channel 0") ' output: compiled and cog 0 is enabled
  debug[1]("Cog 0 channel 1") ' output: compiled and cog 0 is enabled
  debug[2]("Cog 0 channel 2") ' no code: bit 2 is not in DEBUG_MASK

  cogspin(NEWCOG, worker(), @stack)   ' starts on the lowest free cog, here cog 1

PRI worker()                  ' runs on cog 1
  debug[0]("Cog 1 channel 0") ' no output: compiled, but cog 1 is not in DEBUG_COGS
  debug[1]("Cog 1 channel 1") ' no output: compiled, but cog 1 is not in DEBUG_COGS
```

## Practical Notes

1. **Name the channels.** `debug[DBG_MOTOR]` reads better than `debug[3]`, and the mask can be built from the same names.
2. **Keep `DEBUG_MASK` where you can find it**, near the top of your `CON` block, with a comment for each channel.
3. **Plain `debug()` is for what must always show** while debugging.
4. **Use `DEBUG_DISABLE` to drop the statements, and leave out `-d` to drop the debugger.** A release build wants both.
5. **Use `DEBUG_COGS` in multi-cog programs** to silence the cogs you are not looking at.
6. **Use `DEBUG_DELAY`** when your terminal needs a moment to attach before the first line is sent.
7. **Use `DEBUG_TIMESTAMP`** when you are looking at timing, and read the counter difference between two lines against your clock frequency.
8. **For stepping, pick one of `DEBUG_MAIN` and `DEBUG_COGINIT`.** If both are defined, `DEBUG_MAIN` wins.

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
