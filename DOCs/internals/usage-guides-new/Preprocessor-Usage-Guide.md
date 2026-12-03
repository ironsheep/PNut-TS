# PNut-TS - Preprocessor Usage Guide
A joint project between Chip Gracey and Stephen M Moraco.

![Project Maintenance][maintenance-shield]

[![License][license-shield]](../../../LICENSE)

[![Release][Release-shield]](https://github.com/ironsheep/PNut-TS/releases)

[![GitHub issues][Issues-shield]](https://github.com/ironsheep/PNut-TS/issues)

On this page you'll learn how to put the Spin2 preprocessor to work: selecting code with `#ifdef`, substituting values with `#define`, sharing files with `#include`, and building the usual configuration patterns. The directive-by-directive reference is **[Preprocessor.md](../../../Preprocessor.md)**, the one copy of the directive descriptions, the command line options, the predefined symbols, the diagnostics and the PNut comparison. This guide links there instead of repeating it. Everything here was checked against the compiler source (`src/classes/spinDocument.ts`, `src/classes/symbolTable.ts`) and compiled, as of release 1.55.13.

## Table of Contents

On this Page:

- [Overview](#overview) - what the preprocessor does and where the reference lives
- [Basic Usage](#basic-usage) - symbols, conditionals, else and elseifdef
- [How Substitution Behaves](#how-substitution-behaves) - what a `#define` value replaces, and what it leaves alone
- [Redefining a Symbol](#redefining-a-symbol) - warnings, built-ins, and `-D` meeting a source `#define`
- [Including Files](#including-files) - textual includes, shared defines, inactive includes, cycles
- [Patterns](#patterns) - debug builds, board selection, feature flags, shared configuration
- [Anti-Patterns](#anti-patterns) - things that fail, or build, in ways that surprise
- [Looking at the Result](#looking-at-the-result) - the `-i` dump
- [When the Build Fails](#when-the-build-fails) - exit codes, output files, seeing every error
- [Summary Tables](#summary-tables) - directives and the `-D` logic
- [Compatibility with PNut](#compatibility-with-pnut) - which directives are portable
- [How to Contribute](#how-to-contribute)

Additional pages:

- [Preprocessor Reference](../../../Preprocessor.md) - the directives, options, predefined symbols and diagnostics
- [Control Flow Usage Guide](Control-Flow-Usage-Guide.md) - runtime conditionals (`IF`, `CASE`)
- [Spin2 Object Patterns Guide](Spin2-Object-Patterns-Guide.md) - configurable object patterns
- [Porting Guide](../../../Porting.md) - what PNut-TS accepts that PNut does not
- [PNut-TS documentation index](../../README.md) - the rest of the documentation

## Overview

The preprocessor runs before the compiler proper sees your source. It keeps or drops lines according to the symbols you have defined, replaces the names of symbols that carry a value, splices in `#include` files, and reports `#error` and `#warn` messages. One source file can then serve several boards, clock speeds or build types.

A directive starts with `#` as the first thing on a line, with or without leading spaces, and directive names are case-insensitive: `  #DEFINE Foo 3` and `#IfDef FOO` both work.

**NOTE:** *`#` is also how a `CON` block starts an enumeration (`#0, FIRST, SECOND`). That is Spin2, not a directive.*

These parts of the preprocessor are described once, in [Preprocessor.md](../../../Preprocessor.md), and are not repeated here:

| Topic | What you find in Preprocessor.md |
|-------|----------------------------------|
| The directives | `#define`, `#undef`, `#ifdef`, `#ifndef`, `#else`, `#endif`, `#elseifdef`, `#elseifndef`, `#error`, `#warn`, `#include`, `#pragma exportdef`: what each one does, and the search order for includes |
| Command line options | `-D`, `-U`, `-I` and `-i` |
| Predefined symbols | `__P2__`, `__DEBUG__`, `__DATE__`, `__TIME__`, `__FILE__`, `__VERSION__` and the others, and which of them substitute |
| Diagnostics | the message format, every condition that is caught with its exact text, the wording shared with PNut |
| Nesting depth | PNut stops at 8 levels, PNut-TS does not |

C-style `#if` and `#elseif` are not supported. They are reported as errors that name the spelling to use.

## Basic Usage

### Defining Symbols

```spin2
#define DEBUG_MODE                 ' no value given, so the symbol is defined as 1
#define BUFFER_SIZE 256            ' a symbol with a value
#define MySymbol                   ' names are case-insensitive: same as MYSYMBOL

CON
  BufferLongs = BUFFER_SIZE / 4    ' BUFFER_SIZE is replaced by 256

VAR
  long buffer[BUFFER_SIZE]

PUB main()
#ifdef MYSYMBOL
  buffer[0] := BufferLongs
#endif
```

The value of a `#define` is the rest of the line, with the spacing inside it kept. A trailing `'` or `{` comment is not part of it:

```spin2
#define GREETING hello there world
#define TIMEOUT_MS 5000            ' this comment is not part of the value

DAT
  banner  byte  "GREETING", 0      ' the bytes are: hello there world

PUB main()
  waitms(TIMEOUT_MS)
```

A function-like define such as `#define SQ(x) ((x)*(x))` stops the build with `Expected end of line`, because it could never expand.

### Conditional Compilation

`#ifdef` keeps the lines that follow when the symbol is defined, `#ifndef` keeps them when it is not, and `#endif` closes the group:

```spin2
#define USE_LED

CON
#ifdef USE_LED
  LED_PIN = 56
#endif

PUB main()
#ifdef USE_LED
  pinhigh(LED_PIN)
#endif
  waitms(100)
```

### Conditional with Else

```spin2
#define CLOCK_200MHZ

CON
#ifdef CLOCK_300MHZ
  CLK_FREQ = 300_000_000
#else
  CLK_FREQ = 200_000_000
#endif
  _clkfreq = CLK_FREQ

PUB main()
  waitms(1)
```

### A Chain of Choices

`#elseifdef` and `#elseifndef` test another symbol when the earlier tests failed. The first branch that matches wins and the rest are skipped:

```spin2
#define CLOCK_200MHZ

CON
#ifdef CLOCK_300MHZ
  CLK_FREQ = 300_000_000
#elseifdef CLOCK_250MHZ
  CLK_FREQ = 250_000_000
#elseifdef CLOCK_200MHZ
  CLK_FREQ = 200_000_000
#else
  CLK_FREQ = 160_000_000
#endif
  _clkfreq = CLK_FREQ

PUB main()
  waitms(1)
```

Groups nest, and PNut-TS puts no limit on the depth:

```spin2
#define USE_PSRAM16
#define USE_PSRAM_SLOW

CON
#ifdef USE_PSRAM16
  MA_CHAR_ASHIFT = 1
  #ifdef USE_PSRAM_SLOW
    MA_CLKDIV = 3
  #else
    MA_CLKDIV = 2
  #endif
#elseifdef USE_PSRAM8
  MA_CHAR_ASHIFT = 2
#endif

PUB main()
  waitms(MA_CLKDIV)
```

## How Substitution Behaves

Every symbol that has a value is replaced by that value wherever its name appears as a whole word, in any case, inside strings as well as in code. A bare `#define FLAG` has the value `1`. The rule is the same for every define. With these lines in the source:

```spin2
#define ONE 5
#define FLAG
#define MAXV 9
#define BEEF 1

CON
  NONE_X = 2
  HexVal = $BEEF
  Total = ONE + NONE_X

DAT
  msg1  byte  "Press one key", 0
  msg2  byte  "flag is FLAG", 0
  msg3  byte  "NONE and ONEX and xONE", 0

PUB main() | idx
  repeat idx from 0 to MAXV
    case idx
      0..MAXV: waitms(ONE)
```

the compiler sees this:

| You wrote | The compiler reads | Why |
|-----------|--------------------|-----|
| `"Press one key"` | `"Press 5 key"` | a whole word in any case is replaced, in a string too |
| `"flag is FLAG"` | `"1 is 1"` | a bare `#define FLAG` has the value `1` |
| `"NONE and ONEX and xONE"` | unchanged | `ONE` is only part of a longer name each time |
| `Total = ONE + NONE_X` | `Total = 5 + NONE_X` | `NONE_X` keeps its `ONE` |
| `HexVal = $BEEF` | unchanged | a number is read whole, so `$BEEF` is not the name `BEEF` |
| `0..MAXV` | `0..9` | a name right after `..` is replaced |
| `ONE` in a `'` or `{ }` comment | unchanged | comments are left as written |

A name right after a single `.` is not replaced. That keeps `object.NAME` pointing at the object's own member, even when you have defined the same name. Here the child **limits.spin2** has its own constant `ONE`:

**limits.spin2**
```spin2
CON
  ONE = 1

PUB placeholder()
  waitms(1)
```

**top.spin2**
```spin2
#define ONE 5

OBJ
  limits : "limits"

PUB main()
  waitms(ONE + limits.ONE)        ' reads as: waitms(5 + limits.ONE), so 5 + 1
```

A `#define` in one file does not carry into the objects named in its `OBJ` block, which is why `limits.spin2` still sees its own `ONE`. `-D` symbols and `#pragma exportdef` do reach them, as presence only: see [Preprocessor.md](../../../Preprocessor.md).

Substituting inside strings is what makes `"__VERSION__"` useful, and it is also the way to surprise yourself. Two things to watch:

- **A defined word in a message changes the message.** After a bare `#define READY`, the string `"System ready"` reads `"System 1"`. Give defines distinctive upper-case names such as `FEATURE_READY`, and keep ordinary words out of the define list.
- **A quoted value breaks a string it lands in.** After `#define MSG "hi"` the line `byte "say MSG", 0` becomes `byte "say "hi"", 0`, which stops with `Empty string (m021)`. Write the value without quotes, or use the define outside a string.

A `DEBUG` backtick line is substituted as code, so a name inside its single-quoted text is replaced too. With `#define ONE 5`, the line ``debug(`bitmap a title 'one key' size 8 8)`` reads `title '5 key'`.

## Redefining a Symbol

When a second `#define` names a symbol that already exists, the new value wins, as it does in C's preprocessor:

- A different value replaces the old one from that line on, and a warning says so.
- The same value is silent.
- A built-in symbol (the `__*__` set) is never redefined: the build continues with the built-in and a warning.

```spin2
#define LEVEL 1
#define LEVEL 1                    ' same value: silent
#define __P2__ 5                   ' built-in: warning, built-in kept

CON
  First = LEVEL                    ' 1
#define LEVEL 2                    ' different value: warning, 2 from here on
  Second = LEVEL                   ' 2

PUB main()
  waitms(First + Second)
```

```text
r.spin2:3:warning:#define [__P2__] redefines a built-in symbol; built-in kept
r.spin2:7:warning:#define [LEVEL] redefined: [1] replaced by [2]
```

Warnings do not stop the build, and the output files are written.

A `-D SYM` on the command line gives `SYM` no value, so a `#define SYM 9` in the source supplies one, without a warning. The source value applies:

```spin2
#define SYM 9

CON
  A = SYM                          ' 9, with or without -D SYM

PUB main()
  waitms(A)
```

```bash
# the source #define supplies the value; -D only said "defined"
pnut-ts -D SYM source.spin2
```

## Including Files

`#include "name"` replaces the line with the text of the file, as if you had typed it there. Leave the `.spin2` off the name or write it, and only `.spin2` files can be included. The search order and the `-I` option are in [Preprocessor.md](../../../Preprocessor.md).

**main.spin2**
```spin2
PUB main()
  driver_init()

#include "driver_methods"
```

**driver_methods.spin2**
```spin2
PUB driver_init()
  pinhigh(56)
```

A name can carry a subfolder, as in `#include "inc/utility_methods"`.

### Defines Flow Both Ways

An included file shares the symbol table of the file that includes it. A `#define` in the include is visible after it in the includer, and an `#undef` in the include reaches back across the boundary:

**main.spin2**
```spin2
#define TOPDEF 4
#include "inc/defs"

CON
#ifdef TOPDEF
  A = TOPDEF
#else
  A = 0                            ' taken: the include removed TOPDEF
#endif
  B = FROMINC                      ' 3: defined in the include

PUB main()
  waitms(A + B)
```

**inc/defs.spin2**
```spin2
#define FROMINC 3
#undef TOPDEF
```

Only the symbols are shared. The `#ifdef` nesting is per file, so a conditional opened in an include must close in it.

### An Inactive Include is Not Read

An `#include` inside a branch that is not taken is not read at all. The file does not have to exist:

```spin2
#ifdef HAVE_EXTRAS
#include "extras"                  ' not read unless HAVE_EXTRAS is defined
#endif

PUB main()
  waitms(1)
```

The same line in an active branch stops with `File [extras.spin2] not found in #include (m630)`.

### Cycles

A file that includes itself, directly or through others, is an error that names the whole chain. Each file is shown as you wrote it in its `#include` line, followed by that line's file and line number. With **a.spin2** holding `#include "b"` on line 1 and **b.spin2** holding `#include "a"` on line 1:

```text
b.spin2:1:error:#include cycle: a.spin2 -> b.spin2 (a.spin2:1) -> a.spin2 (b.spin2:1)
```

### Files are Told Apart by Path

The compiler tells two included files apart by their full path, not their name. A **same.spin2** in a subfolder and another in the current folder are two files, so both can be included:

```spin2
#include "sub/same"
#include "same"

PUB main()
  waitms(1)
```

The same path included twice is two copies of the text, and the second copy repeats every method. A cycle through same-named files in different folders is reported with the paths you wrote, for example `#include cycle: sub/same.spin2 (top.spin2:1) -> ../same.spin2 (sub/same.spin2:1) -> sub/same.spin2 (../same.spin2:1)`.

For a file you may include from several places, add an include guard (see [Anti-Patterns](#anti-patterns)).

## Patterns

### Debug vs Release Builds

Leave the symbol out of the source and supply it on the command line, so the build script and not the source file decides which build this is:

```spin2
PUB main() | data, result
  data := 42
  result := data * 2

#ifdef DEBUG_BUILD
  debug("Input: ", uhex(data))
  debug("Output: ", uhex(result))
#endif

  waitms(result)
```

```bash
# debug build: DEBUG_BUILD selects the lines, -d turns debug() on
pnut-ts -d -D DEBUG_BUILD source.spin2

# release build: the lines are left out
pnut-ts source.spin2
```

`-U` cannot give you the release build from an in-source `#define`. It does not remove symbols, it only blocks a `#pragma exportdef`.

### Hardware Configuration Selection

Require the builder to name the board, and let the final `#else` catch the case where nobody did. An `#error` in a branch that is not taken stays silent:

```spin2
CON
#ifdef BOARD_A
  LED_PIN = 56                     ' example pin numbers: use your board's
  BUTTON_PIN = 57
#elseifdef BOARD_B
  LED_PIN = 0
  BUTTON_PIN = 1
#else
#error Define one of BOARD_A or BOARD_B
#endif

PUB main()
  pinhigh(LED_PIN)
  waitms(BUTTON_PIN)
```

```bash
pnut-ts -D BOARD_A source.spin2
```

With no `-D`, the build stops and writes no output files:

```text
source.spin2:9:error:Define one of BOARD_A or BOARD_B
```

**WARNING:** *Do not give the chain a default by defining one board when `BOARD_TYPE` is unset, such as `#ifndef BOARD_TYPE` then `#define BOARD_A`. `-D BOARD_B` does not define `BOARD_TYPE`, so `BOARD_A` would be defined as well and win the chain.*

### Feature Flags

A flag chooses which objects are built in:

**logger.spin2**
```spin2
PUB log(value)
  waitms(value)
```

**main.spin2**
```spin2
#define FEATURE_LOGGING
' #define FEATURE_BLUETOOTH        ' disabled

OBJ
#ifdef FEATURE_LOGGING
  log : "logger"
#endif

PUB main()
#ifdef FEATURE_LOGGING
  log.log(10)
#endif
  waitms(1)
```

### Memory Configuration Variants

```spin2
#define USE_PSRAM16

CON
#ifdef USE_PSRAM16
  MEM_SHIFT = 1
  MEM_CYCLES = 4
#elseifdef USE_PSRAM8
  MEM_SHIFT = 2
  MEM_CYCLES = 8
#else
#error Must define USE_PSRAM16 or USE_PSRAM8
#endif

PUB main()
  waitms(MEM_SHIFT + MEM_CYCLES)
```

### Shared Include Files

Put the common definitions in a file every part of the project includes. The includer sees what the include defines, and the include sees what the includer defined first:

**config.spin2**
```spin2
#define SYSTEM_VERSION 1

#ifndef CLOCK_300MHZ
#define CLOCK_200MHZ
#endif

#ifdef CLOCK_300MHZ
  CLK_FREQ = 300_000_000
#elseifdef CLOCK_200MHZ
  CLK_FREQ = 200_000_000
#endif
```

**main.spin2**
```spin2
CON
#include "config"
  _clkfreq = CLK_FREQ

PUB main()
  waitms(SYSTEM_VERSION)
```

### Mutual Exclusivity

An `#elseifdef` chain is exclusive by construction: the first match wins and the rest are skipped. No defensive `#undef` of the other options is needed:

```spin2
#define USE_UART

CON
#ifdef USE_UART
  LINK = 1
#elseifdef USE_USB
  LINK = 2
#elseifdef USE_BLUETOOTH
  LINK = 3
#else
#error Must define USE_UART, USE_USB or USE_BLUETOOTH
#endif

PUB main()
  waitms(LINK)
```

## Anti-Patterns

### Deeply Nested Conditionals

Four nested levels to choose one constant are hard to read, and anything deeper than 8 levels builds here and fails under PNut:

```spin2
' WRONG: hard to read and to maintain
CON
#ifdef FEATURE_A
  #ifdef OPTION_1
    #ifdef VARIANT_X
      #ifdef DEBUG
        VALUE = 1
      #else
        VALUE = 2
      #endif
    #else
      VALUE = 3
    #endif
  #else
    VALUE = 4
  #endif
#else
  VALUE = 5
#endif

PUB main()
  waitms(VALUE)
```

Name each variant and use one chain:

```spin2
' BETTER: one chain, one decision
CON
#ifdef BUILD_FAST_DEBUG
  VALUE = 1
#elseifdef BUILD_FAST
  VALUE = 2
#elseifdef BUILD_SMALL
  VALUE = 3
#else
  VALUE = 4
#endif

PUB main()
  waitms(VALUE)
```

### Unbalanced Conditionals

```spin2
' WRONG: the #ifdef is never closed
#ifdef DEBUG_MODE
  debug_init()

PUB main()
  waitms(1)
```

```text
source.spin2:7:error:Expected #ENDIF
```

The error is reported at the end of the file, not at the `#ifdef`. Close the group:

```spin2
' CORRECT: balanced
#ifdef DEBUG_MODE
PUB debug_init()
  waitms(1)
#endif

PUB main()
  waitms(1)
```

### A Chain with No Default

```spin2
' WRONG: nothing is defined if neither symbol is
CON
#ifdef OPTION_A
  VALUE = 1
#elseifdef OPTION_B
  VALUE = 2
#endif

PUB main()
  waitms(VALUE)
```

```text
source.spin2:10:error:Expected an expression term (m172)
```

End the chain with a default value or with an `#error`:

```spin2
' CORRECT: a default, or an #error
CON
#ifdef OPTION_A
  VALUE = 1
#elseifdef OPTION_B
  VALUE = 2
#else
  VALUE = 0                        ' the default
#endif

PUB main()
  waitms(VALUE)
```

### A Defensive `#undef`

```spin2
' WRONG: warns on every build when the symbol was never defined
#undef USE_MODE_B
#define USE_MODE_A

CON
#ifdef USE_MODE_A
  MODE = 1
#endif

PUB main()
  waitms(MODE)
```

```text
source.spin2:2:warning:#undef symbol [USE_MODE_B] not found
```

The build goes on and writes its files, but the warning is noise you will learn to ignore. An `#elseifdef` chain already makes the modes exclusive.

### Using the Preprocessor for Runtime Logic

```spin2
' WRONG: a rebuild to change the sensor
#ifdef SENSOR_TYPE_1
PUB read_sensor() : value
  value := 1
#elseifdef SENSOR_TYPE_2
PUB read_sensor() : value
  value := 2
#endif

PUB main()
  waitms(1)
```

When the choice can be made while the program runs, make it there:

```spin2
' BETTER: one build, chosen at run time
CON
  SENSOR_TYPE_1 = 1
  SENSOR_TYPE_2 = 2

VAR
  long sensor_type

PUB init(kind)
  sensor_type := kind

PUB read_sensor() : value
  case sensor_type
    SENSOR_TYPE_1: value := 1
    SENSOR_TYPE_2: value := 2

PUB main()
  init(SENSOR_TYPE_1)
```

### Including Code Multiple Times

An include is plain text, so a file that is included twice, whether directly or through two other includes, is read twice and defines its methods twice. Take **utils.spin2** with no guard:

```spin2
PUB helper_func()
  waitms(1)
```

When **main.spin2** includes `"utils"` two times, the second copy stops the build:

```text
utils.spin2:1:error:Expected a unique method name
```

Put a guard in the file that gets included, and the second copy comes out empty:

```spin2
#ifndef UTILS_INCLUDED
#define UTILS_INCLUDED

PUB helper_func()
  waitms(1)

#endif
```

## Looking at the Result

The `-i` (`--intermediate`) option writes the preprocessed source to a `*__pre.spin2` file beside the source. Take this source:

```spin2
#define DEBUG_MODE

CON
#ifdef DEBUG_MODE
  DEBUG_FLAG = TRUE
#else
  DEBUG_FLAG = FALSE
#endif
  SIZE = DEBUG_MODE

PUB main()
  waitms(SIZE)
```

The dump keeps your directives as comments, drops every line in a branch that is not taken, and puts the substituted form of a changed line right after a commented copy of the original:

```text
' #define DEBUG_MODE

CON
' #ifdef DEBUG_MODE
  DEBUG_FLAG = TRUE
' #endif
'   SIZE = DEBUG_MODE
  SIZE = 1

PUB main()
  waitms(SIZE)
```

The compiler still reports errors against your original line numbers, not the dump's.

## When the Build Fails

| Outcome | Exit code | Output files |
|---------|-----------|--------------|
| Success, no diagnostics | 0 | written |
| Warnings only | 0 | written |
| Any error | 1 | none |

A failed build removes the `.lst`, `.map`, `.flash`, `.obj` and binary from an earlier successful build of the same source, so a script cannot pick up a stale binary. Nothing is removed when the failure comes before the source file is found: a typo in the file name on the command line leaves the earlier output alone.

The `*__pre.spin2` dump is never removed. It is written once preprocessing has succeeded, so a build that then fails in the compiler (a syntax error, say) leaves a fresh dump. A build that fails in the preprocessor writes no dump and leaves any older one as it was.

An error does not stop the preprocessing pass. Every preprocessor error in a file is reported, in source order, and then the build stops, so a file with three broken conditionals takes one build to diagnose:

```spin2
#endif
#ifdef
#ifdef NEEDS_MORE
PUB main()
  waitms(1)
```

```text
source.spin2:1:error:Must be preceeded by #IFDEF or #IFNDEF
source.spin2:2:error:Expected a preprocessor symbol
source.spin2:6:error:Expected #ENDIF
```

`#error` is the exception. It stops the pass at once, because "stop here" is what the author who wrote it meant, and anything after it is not read for further problems.

## Summary Tables

### Preprocessor Directives

| Directive | Purpose | Example |
|-----------|---------|---------|
| `#define` | Define a symbol | `#define DEBUG_MODE` |
| `#define` | Define with a value | `#define SIZE 100` |
| `#undef` | Remove a symbol | `#undef DEBUG_MODE` |
| `#ifdef` | If defined | `#ifdef DEBUG_MODE` |
| `#ifndef` | If not defined | `#ifndef RELEASE` |
| `#else` | Else clause | `#else` |
| `#elseifdef` | Else if defined | `#elseifdef OTHER` |
| `#elseifndef` | Else if not defined | `#elseifndef OTHER` |
| `#endif` | End the group | `#endif` |
| `#include` | Include a file | `#include "utils"` |
| `#error` | Emit an error | `#error message` |
| `#warn` | Emit a warning | `#warn message` |
| `#pragma` | Compiler directive (`exportdef`) | `#pragma exportdef SYM` |

### Conditional Compilation Logic

| Source directive | `-D SYMBOL` given | Result |
|------------------|-------------------|--------|
| `#ifdef SYMBOL` | Yes | Code included |
| `#ifdef SYMBOL` | No | Code excluded |
| `#ifndef SYMBOL` | Yes | Code excluded |
| `#ifndef SYMBOL` | No | Code included |

## Compatibility with PNut

PNut-TS is a superset of the original Windows PNut compiler. Source that sticks to the directives PNut has builds under both, and source that uses the others builds under PNut-TS only.

| Directives | In PNut |
|------------|---------|
| `#define`, `#undef`, `#ifdef`, `#ifndef`, `#elseifdef`, `#elseifndef`, `#else`, `#endif` | Yes, portable |
| `#error`, `#warn`, `#include`, `#pragma exportdef` | No, PNut-TS extensions |

The shared message wording, the nesting limit and the handling of misspelled directives are in [Preprocessor.md](../../../Preprocessor.md), and [Porting.md](../../../Porting.md) lists the other differences.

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
