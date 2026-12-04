# PNut-TS - Debug Strategy Guide
A joint project between Chip Gracey and Stephen M Moraco.

![Project Maintenance][maintenance-shield]

[![License][license-shield]](../../../LICENSE)

[![Release][Release-shield]](https://github.com/ironsheep/PNut-TS/releases)

[![GitHub issues][Issues-shield]](https://github.com/ironsheep/PNut-TS/issues)

On this page you'll learn how to choose between the debug mechanisms available to a Spin2 or PASM2 project so that you stay inside the compiler's limit of 255 unique debug records. The limits and the behavior of each mechanism were checked against the compiler source (`src/classes/debugData.ts`, `src/classes/spinResolver.ts`) and the original PNut source (`REF-V52A/p2com.asm`), and by compiling with `-d`. For the syntax of each constant, see the [DEBUG-MASK Usage Guide](DEBUG-MASK-Usage-Guide.md).

## Table of Contents

On this Page:

- [The Problem](#the-problem) - the limits, and why records run out first
- [Checking Your Budget](#checking-your-budget) - where the compiler tells you how many you have used
- [The Mechanisms at a Glance](#the-mechanisms-at-a-glance) - what reduces the record count and what does not
- [Mechanism 1: The -d Flag](#mechanism-1-the--d-flag) - the master switch
- [Mechanism 2: DEBUG_DISABLE](#mechanism-2-debug_disable) - turn one object off
- [Mechanism 3: DEBUG_MASK and debug\[N\]](#mechanism-3-debug_mask-and-debugn) - select channels
- [Regular debug() Always Compiles](#regular-debug-always-compiles) - the mask does not touch it
- [Runtime Mechanisms](#runtime-mechanisms) - `DEBUG_COGS` and `IF`/`IFNOT`, which do not save records
- [Which Mechanism to Use](#which-mechanism-to-use) - by situation
- [Deduplication](#deduplication) - when two statements share a record
- [Recommended Setups](#recommended-setups) - small, medium and large projects
- [Quick Reference](#quick-reference) - the five mechanisms side by side
- [Common Mistakes](#common-mistakes)
- [How to Contribute](#how-to-contribute)

Additional pages:

- [DEBUG-MASK Usage Guide](DEBUG-MASK-Usage-Guide.md) - the syntax and configuration reference
- [Debug Pin Piggybacking Guide](Debug-Pin-Piggybacking-Guide.md) - sharing the debug pins
- [Porting Guide](../../../Porting.md) - the DEBUG data limit, which both compilers share
- [PNut-TS documentation index](../../README.md) - the rest of the documentation

## The Problem

Every `debug()` statement that compiles into your program uses one **debug record**. The compiler has these limits (`DebugData` and `DebugRecord` in `debugData.ts`):

| Limit | Value | What it means | Error |
|-------|-------|---------------|-------|
| Unique debug records | **255** | Each distinct `debug()` statement takes one slot. The 256th stops the compile | `DEBUG data is too long (m153)` |
| One record | 255 bytes | The bytes of one statement, its zero terminator included. A statement that is one quoted string of 252 characters is already too long (251 fits) | `DEBUG data is too long (m150)` |
| Values per statement | 31 | Each value you print is pushed on the stack. The 32nd stops the compile | `DEBUG data is too long (m152)` |
| All debug data | 10,752 bytes | Counted after the compiler packs the records, with one word per record and one end word. A raw table over 16 KB stops earlier | `DEBUG data is too long (m154)` (packed) or `(m151)` (raw) |

The same 10,752 bytes appear in the [Porting Guide](../../../Porting.md), because PNut has the same limit.

The 255-record limit is the one you reach first in a project of any size. A robotics program with sensor reads, motor control, communication and error handling can easily have 300 debug statements across its files.

The compiler **deduplicates** identical records. Two `debug("hello")` statements in different places share one slot, while `debug("hello A")` and `debug("hello B")` use two.

## Checking Your Budget

Compile with `-d` and `-l` and the listing ends with your budget:

```text
DEBUG records:         255 of 255 (100.0%)
DEBUG data:          1_930 of 10240 bytes (18.8%)
```

The second number on the data line is the 10,752-byte limit less the record index the packed table needs, so it shrinks by 2 bytes with each record you add.

## The Mechanisms at a Glance

Only the compile-time tools reduce your record count:

| Mechanism | Level | Reduces record count? | Granularity |
|-----------|-------|-----------------------|-------------|
| `-d` compiler flag | Compile time | Yes, all or nothing | Whole build |
| `DEBUG_DISABLE` | Compile time | Yes, all or nothing | One object (one source file) |
| `DEBUG_MASK` and `debug[N]()` | Compile time | **Yes, selectively** | Per channel (32 channels) |
| `DEBUG_COGS` | Runtime | No | Per cog |
| `debug(IF(...))` and `debug(IFNOT(...))` | Runtime | No | Per statement |

**The runtime mechanisms still compile their records and use their slots.** They only suppress the output when the program runs. To stay under 255, use a compile-time mechanism.

## Mechanism 1: The -d Flag

The `-d` (or `--debug`) flag is the master switch. Without it, **no** debug records are compiled, whatever your source says.

| Flag | Records used |
|------|--------------|
| No `-d` | 0 |
| `-d` | Up to 255, depending on the source |

```bash
# development: debug enabled
pnut-ts -d myapp.spin2

# production: no debug code at all
pnut-ts myapp.spin2
```

It is required for any debug output. Leave it off for the final build.

## Mechanism 2: DEBUG_DISABLE

`DEBUG_DISABLE` is a source-level switch. Set it to any non-zero integer constant and **every** debug statement in that object is dropped, even under `-d`. It is read per object, so a child object can switch itself off without touching its parent's statements. A value that is not an integer constant stops the compile with `DEBUG_DISABLE can only be defined as an integer constant`.

Use it for a release build from source (change one constant and recompile), or in a library object so that its statements do not count against the parent's 255.

| Setting | Records used |
|---------|--------------|
| `DEBUG_DISABLE = 0`, or not defined | Normal |
| `DEBUG_DISABLE = 1` (any non-zero) | 0 from this object |

```spin2
CON
  RELEASE = 0                   ' change to 1 for release
  DEBUG_DISABLE = RELEASE

PUB main() | val
  debug("Starting up")          ' compiled only when RELEASE = 0
  debug("Sensor: ", UDEC(val))  ' compiled only when RELEASE = 0
```

It removes all of an object's debug code at once, and it cannot keep your error messages while removing the tracing.

## Mechanism 3: DEBUG_MASK and debug[N]

`DEBUG_MASK` is a 32-bit constant where each bit turns on a debug channel from 0 to 31. A statement written `debug[N](...)` compiles only when bit N of the mask is set. **A disabled channel takes no code and no records.**

PNut-TS does not require a version directive for `debug[N]`, and neither does the PNut source it follows. The [DEBUG-MASK Usage Guide](DEBUG-MASK-Usage-Guide.md) names `{Spin2_v46}` as the version that introduced it, so the examples below carry that directive.

Use it when you are close to 255 records, when different people debug different subsystems, or when you want errors always visible and tracing optional.

| 80 debug statements per channel, 4 channels | Mask | Records |
|----------------------------------------------|------|---------|
| All 4 channels on | `%1111` | about 320, which would fail |
| 2 channels on | `%0101` | about 160 |
| Errors only | `%0001` | about 80 |
| All channels off | `%0000` | 0 from channels (plain `debug()` still compiles) |

### Channel per Subsystem

```spin2
{Spin2_v46}
CON
  ' channel assignments (write these down)
  CH_ERROR  = 0                 ' error reporting
  CH_MOTOR  = 1                 ' motor control
  CH_SENSOR = 2                 ' sensor readings
  CH_COMM   = 3                 ' communication

  ' === CHANGE THIS LINE TO CONTROL WHAT COMPILES ===
  DEBUG_MASK = (1 << CH_ERROR) | (1 << CH_SENSOR)   ' errors and sensors

PUB main() | sensorVal, motorSpeed
  debug[CH_ERROR]("System OK")                       ' compiled (bit 0 set)
  debug[CH_SENSOR]("Temp: ", SDEC(sensorVal))        ' compiled (bit 2 set)
  debug[CH_MOTOR]("Speed: ", UDEC(motorSpeed))       ' skipped (bit 1 clear)
  debug[CH_COMM]("Packet TX")                        ' skipped (bit 3 clear)
```

### Verbosity Levels

```spin2
{Spin2_v46}
CON
  LVL_ERROR = 0
  LVL_WARN  = 1
  LVL_INFO  = 2
  LVL_TRACE = 3

  VERBOSITY = 1                 ' show errors and warnings only
  DEBUG_MASK = (1 << (VERBOSITY + 1)) - 1   ' = %11

PUB main()
  debug[LVL_ERROR]("Fatal: null pointer")       ' compiled
  debug[LVL_WARN]("Buffer 90% full")            ' compiled
  debug[LVL_INFO]("Processing record 42")       ' skipped
  debug[LVL_TRACE]("Entering subroutine X")     ' skipped
```

With the mask you can take a 400-statement project down to the 80 records you need right now. The cost is planning: you give each statement a channel as you write it, and a plain `debug()` is not affected by the mask.

## Regular debug() Always Compiles

A plain `debug()` with no channel is **not** controlled by `DEBUG_MASK`. It compiles whenever `-d` is on and `DEBUG_DISABLE` is not set:

```spin2
CON
  DEBUG_MASK = 0                ' every channel disabled

PUB main()
  debug("I always compile")     ' compiled: a plain debug() ignores the mask
  debug[0]("I am disabled")     ' not compiled: channel 0 is masked off
```

Keep plain `debug()` for the few messages you always want, such as a boot confirmation or a fatal error. Give everything else a channel.

## Runtime Mechanisms

These help with noise on the debug output. They do **not** help with the 255-record limit, because they still compile the record.

### DEBUG_COGS

An 8-bit mask of the cogs allowed to produce debug output at run time (bit 0 is cog 0). The compiler patches it into the debugger's cog-enable byte. Every statement on every cog is still compiled and still takes a slot.

```spin2
CON
  DEBUG_COGS = %00000001        ' only cog 0 produces debug output
```

### debug(IF(...)) and debug(IFNOT(...))

`IF` and `IFNOT` are the first item inside the parentheses of the `debug`. The condition is tested when the statement runs, and the output is suppressed when the test fails. The record is still compiled.

```spin2
PUB main() | errorCount
  debug(IF(errorCount > 0), "Errors: ", UDEC(errorCount))   ' always compiled, shown only when errorCount > 0
```

## Which Mechanism to Use

| Situation | What to do |
|-----------|------------|
| Fewer than 100 debug statements | Plain `debug()` everywhere. You are well inside 255 |
| 100 to 255 statements | Plain `debug()`, and watch the count in the listing. Give new subsystems a channel so you can switch them off later |
| 255 or more, or growing toward it | `DEBUG_MASK` and `debug[N]()`. Give each subsystem a channel and enable only what you are working on |
| Shipping a release | Leave off `-d`, or set `DEBUG_DISABLE = 1`. Either one gives zero debug code |
| A reusable object | Set `DEBUG_DISABLE` in the object, or use documented channels, so its statements do not use the parent's budget |
| A multi-cog project with too much output | `DEBUG_COGS` to silence cogs, and `IF`/`IFNOT` to filter. Neither reduces the record count |

## Deduplication

Records are compared byte for byte. Two identical statements share one slot:

```spin2
PUB main()
  debug("tick")                 ' slot 1
  waitms(100)
  debug("tick")                 ' reuses slot 1, identical content
  waitms(100)
  debug("tock")                 ' slot 2, different content
```

A statement in a loop, or in a method called from many places, is one statement and uses one slot. Statements are different when their text differs: a record holds the source text of each expression you print, so `debug("val=", UDEC(x))` and `debug("val=", UDEC(y))` are two records. Spacing does not matter, so `UDEC(x)` and `UDEC( x )` share one.

## Recommended Setups

### Small Project, under 100 Statements

```spin2
CON
  _clkfreq = 200_000_000

PUB main() | sensor
  debug("System starting")
  debug("Sensor: ", SDEC(sensor))
  ' plain debug() everywhere is simple and enough
```

### Medium Project, 100 to 200 Statements

```spin2
{Spin2_v46}
CON
  _clkfreq = 200_000_000

  ' channel assignments
  CH_MAIN   = 0
  CH_SENSOR = 1
  CH_MOTOR  = 2
  CH_COMM   = 3

  ' enable the channels you are debugging now
  DEBUG_MASK = (1 << CH_MAIN) | (1 << CH_SENSOR)

PUB main() | temp, dutyCycle
  debug[CH_MAIN]("System starting")                  ' compiled
  debug[CH_SENSOR]("Temp: ", SDEC(temp))             ' compiled
  debug[CH_MOTOR]("PWM: ", UDEC(dutyCycle))          ' skipped
  debug("CRITICAL: watchdog timeout!")               ' always compiled, no channel
```

### Large Project, 200 or More Statements

```spin2
{Spin2_v46}
CON
  _clkfreq = 200_000_000

  ' --- debug channel plan ---
  ' channels 0 to 3: core
  CH_ERROR  = 0                 ' errors (on while developing)
  CH_INIT   = 1                 ' initialization
  CH_STATE  = 2                 ' state machine transitions
  CH_PERF   = 3                 ' performance metrics

  ' channels 4 to 7: hardware
  CH_SENSOR = 4
  CH_MOTOR  = 5
  CH_SERVO  = 6
  CH_LED    = 7

  ' channels 8 to 11: communication
  CH_UART   = 8
  CH_SPI    = 9
  CH_I2C    = 10
  CH_CAN    = 11

  ' === ACTIVE DEBUG SELECTION ===
  ' enable only what you are investigating right now
  DEBUG_MASK = (1 << CH_ERROR) | (1 << CH_SENSOR) | (1 << CH_I2C)

  ' runtime: only debug cogs 0 and 1
  DEBUG_COGS = %00000011

  ' give the terminal time to connect (milliseconds)
  DEBUG_DELAY = 500

PUB main() | ax, rpm, addr
  debug[CH_INIT]("Boot complete")                     ' skipped (CH_INIT not in the mask)
  debug[CH_ERROR]("Self-test passed")                 ' compiled
  debug[CH_SENSOR]("Accel X: ", SDEC(ax))             ' compiled
  debug[CH_MOTOR]("RPM: ", UDEC(rpm))                 ' skipped
  debug[CH_I2C]("ACK from $", UHEX_BYTE(addr))        ' compiled
```

## Quick Reference

| | `-d` flag | `DEBUG_DISABLE` | `DEBUG_MASK` and `debug[N]` | `DEBUG_COGS` | `debug(IF(...))` |
|---|---|---|---|---|---|
| **Level** | Compile time | Compile time | Compile time | Runtime | Runtime |
| **Granularity** | All debug | One object | Per channel (32) | Per cog (8) | Per statement |
| **Removes records?** | Yes, all | Yes, all of the object | Yes, per channel | No | No |
| **Removes code?** | Yes | Yes | Yes | No | No |
| **How you use it** | Build flag | `CON` constant | `CON` constant and `debug[N]` syntax | `CON` constant | Wrap each statement |

## Common Mistakes

1. **Using `debug(IF(...))` to manage record count.** The record is still compiled and the condition only filters the output. If you are at 255, use `DEBUG_MASK`.

2. **Expecting the mask to switch off a plain `debug()`.** `DEBUG_MASK = 0` disables every channel, and `debug("hello")` still compiles. Use `debug[N]()` for anything you want to mask.

3. **Using `debug[N]()` without defining `DEBUG_MASK`.** Compiling with `-d` stops with `DEBUG_MASK symbol must be defined for DEBUG[0..31] usage`. Define the mask, even as `$FFFF_FFFF` to enable everything. A channel number above 31 stops with `DEBUG mask bit-number must be 0..31`.

4. **Expecting two statements with different variables to share a record.** `debug("x=", UDEC(x))` and `debug("x=", UDEC(y))` are different records. Deduplication needs the whole record to match.

5. **Leaving a brace unpaired in backtick text.** The text of a ``debug(`...)`` statement reads `{ ... }` as a comment, the same as PNut does, and an apostrophe ends that reading for the rest of the line. A `{ ... }` closed on the same line builds, and its bytes stay in the string. An unclosed `{` stops with `Expected "}"`, reported at the **end of the file**, far from the line that caused it. A `}` alone stops with `"}" must be preceeded by "{" to form a comment`, and so does the `}` of a `{` that was closed only on a later line. Pair your braces on the line. A brace after an apostrophe in the text is not read as a comment, so it needs no partner.

   ```spin2
   PUB main() | x
     ' builds: {c} stays in the string
     debug(`a {c} d)
     ' stops: Expected "}" at the end of the file
     debug(`a {open d)
     ' stops: "}" must be preceeded by "{" to form a comment
     debug(`a } d)
     x := 1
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
