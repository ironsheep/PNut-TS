# PNut-TS - Preprocessor
A joint project between Chip Gracey and Stephen M Moraco.

![Project Maintenance][maintenance-shield]

[![License][license-shield]](LICENSE)

![NodeJS][node-badge]

[![Release][Release-shield]](https://github.com/ironsheep/PNut-TS/releases)

[![GitHub issues][Issues-shield]](https://github.com/ironsheep/PNut-TS/issues)

On this page you'll learn what the PNut-TS preprocessor does to your source before the compiler proper reads it: the command line options that reach it, each directive, how a `#define` value is substituted into your text, how includes and redefinitions behave, the messages it reports, and the symbols it predefines. This page ships with the compiler and describes the release it ships with.

## Table of Contents

On this Page:

- [Command Line Options](#command-line-options) - `-D`, `-U`, `-I` and `-i`
- [Preprocessor Directives](#preprocessor-directives) - what each directive does
- [How Substitution Works](#how-substitution-works) - what a `#define` value replaces, and what it leaves alone
- [Redefining a Symbol](#redefining-a-symbol) - warnings, built-ins, and `-D` meeting a source `#define`
- [Including Files](#including-files) - textual includes, shared defines, inactive includes, cycles
- [How this differs from the C preprocessor](#how-this-differs-from-the-c-preprocessor) - four rows
- [\#pragma statements](#pragma-statements) - `exportdef`
- [Diagnostics](#diagnostics) - message format and every condition that is caught
- [Predefined Symbols](#predefined-symbols) - presence-only and substituting
- [How to Contribute](#how-to-contribute)

Additional pages:

- [PNut-TS README](README.md) - what PNut-TS is and how to install it
- [PNut-TS Command Line](CommandLine.md) - every option the compiler takes
- [PNut-TS Porting Guide](Porting.md) - what PNut-TS accepts that PNut does not
- [PNut-TS ChangeLog](CHANGELOG.md) - history of releases

## Command Line Options

A few command line options affect the preprocessing:

| Option | Effect |
| --- | --- |
| <PRE>-D \<symbolName></PRE> | Defines a symbol that can be tested with the `#ifdef`, `#ifndef`, `#elseifdef` or `#elseifndef` statements. Equivalent to `#define SYMBOL` but affects all files in the compilation effort. **`-D` is presence-only:** there is no command-line form of `#define SYMBOL value`, and `-D SYMBOL=value` is rejected with an error rather than defining a symbol literally named `SYMBOL=VALUE`. A `#define SYMBOL value` in your source does give a `-D` symbol that value (see [Redefining a Symbol](#redefining-a-symbol)). |
| <PRE>-U \<symbolName></PRE> | Prevents a `#pragma exportdef` of the named symbol from taking effect: the symbol stays private to the file that defined it instead of being exported to the rest of the compile. <BR>**NOTE:** *The -U option does not remove a symbol defined with -D or #define - it only blocks the export.* **`-U` is presence-only** as well, and rejects `-U SYMBOL=value` the same way. |
| <PRE>-I \<directory></PRE> | Specify the folder to search within for files specified using `#include "filename(.spin2)"` statements, or as `files mentioned in the OBJ or DAT sections of your code`. |
| -- **Diagnostic Use** -- | |
| <PRE>-i, --intermediate</PRE> | Generate a `*__pre.spin2` file after preprocessing, so you can review the preprocessed source that was fed to the compiler. |

**NOTE:** *The `-D` and `-U` options apply to all .spin2 files processed in the compile effort, not just the top-level file. The compilation of every `#include`d file and of every file named in the OBJ block of each object is affected by them. A `#define` in your source is narrower: it reaches the file that wrote it and the files that file includes (see [Including Files](#including-files)), and it does not reach the objects named in an OBJ block.*

A name that is not a legal symbol name (a leading digit, a character other than a letter, digit or underscore, or an empty name) is rejected with `... is not a valid preprocessor symbol name` and a non-zero exit.

## Preprocessor Directives

PNut-TS has a preprocessor that understands a few primitive directives:

- `#define`
- `#undef`
- `#ifdef / #ifndef / #else / #endif`
- `#elseifdef / #elseifndef`
- `#error / #warn`
- `#include`
- `#pragma`

If you see the similarity to the FlexSpin directive set, you are correct! This capability was patterned after the directives supported by FlexSpin so that there will be fewer compatibility issues when utilizing spin2 code with either compiler.

**NOTE:** *C-style `#if` and `#elseif` are **not** supported. This preprocessor has no expression evaluator, so there is nothing for them to test. Use `#ifdef` / `#ifndef` and `#elseifdef` / `#elseifndef` instead. Writing `#if` or `#elseif` is reported as an error that names the supported spelling.*

### Directives

#### \#define {symbol} {value}

```c++
#define FOO hello
```

Defines a new symbol `FOO` with the value `hello`. Whenever the symbol `FOO` appears in your text, the preprocessor substitutes `hello`. [How Substitution Works](#how-substitution-works) says exactly where.

The value is **everything after the symbol**, not just the next word, with the interior spacing kept, so a multi-word value substitutes whole:

```c++
#define MSG hello there world       ' MSG expands to: hello there world
#define NOTED 42 ' trailing comment ' NOTED expands to: 42
```

A trailing tick (`'`) or brace (`{`) comment on the directive line is not part of the value. A tick inside a double-quoted value is kept: `#define QUOTED "it's fine"` substitutes with the quotes and apostrophe intact.

Symbol names are case insensitive, just like Spin2: `#define foo` and `#define FOO` name the same symbol, and a use written `Foo` is replaced too.

Unlike the traditional preprocessors, **this preprocessor** does not accept arguments. Only simple defines are permitted. A function-like define is a compile error, not a silent no-op:

```text
myfile.spin2:1:error:Expected end of line
```

If no value is given, e.g.:

```c++
#define BAR
```

then the symbol `BAR` is defined as the string `1`. This is generally useful when symbol presence is being used, not the value. That is to say that the symbol is being tested by following preprocessor directives and is not expected to be replacing text within the containing file. Be aware that a bare define still has the value `1`, so the word `BAR` in your text becomes `1`.

#### \#ifdef {symbol}

Introduces a conditional compilation section, which is only compiled if the symbol after the `#ifdef` is in fact defined. For example:

```c++
#ifdef __P2__
'' propeller 2 code goes here
#else
'' propeller 1 code goes here
#endif
```

#### \#ifndef {symbol}

Introduces a conditional compilation section, which is only compiled if the symbol after the `#ifndef` is _not_ defined.

```c++
#ifndef __P2__
'' propeller 1 code goes here
#else
'' propeller 2 code goes here
#endif
```

*Pardon this non-traditional example, but you get the point, right?*

#### \#else

Switches the meaning of conditional compilation. Must be preceded by a `#ifdef` or a `#ifndef`. A conditional block takes one `#else`: after it only `#endif` may follow, and a second `#else`, an `#elseifdef` or an `#elseifndef` is the error `Expected #ENDIF`.

#### \#endif

Ends the conditional compilation `#ifdef` or `#ifndef` clause.

#### \#elseifdef {symbol}

A combination of `#else` and `#ifdef`. Must be preceded by a `#ifdef` or a `#ifndef`, and must come before the block's `#else`.

#### \#elseifndef {symbol}

A combination of `#else` and `#ifndef`. Must be preceded by a `#ifdef` or a `#ifndef`, and must come before the block's `#else`.

#### \#error {msg}

Reports an error and stops the compile. Mainly used in conditional compilation to report an unhandled condition. Everything after the `#error` directive is the message; if you surround it with a matching pair of quotes, the quotes are stripped. Example:

```c++
#ifndef __P2__
#error This code only works on Propeller 2
#endif
```

`#error` stops the whole preprocessing pass at once, including when it is written inside an included file: nothing after it, in that file or in the file that included it, is read for further problems.

`#error` and `#warn` are subject to conditional compilation like any other directive: one inside a branch that is **not** taken does not fire. That is what makes the fall-through idiom safe. An `#error` in the final `#else` of a configuration chain fires only when nothing matched:

```c++
#ifdef BOARD_A
  ' Board A settings
#elseifdef BOARD_B
  ' Board B settings
#else
#error Define exactly one of BOARD_A or BOARD_B
#endif
```

#### \#warn {msg}

`#warn` reports a warning and the compile continues; otherwise it is similar to `#error`, including the quote stripping and the branch behavior described above.

#### \#include "{filename}"

Includes a file. The contents of the file are placed in the compilation just as if everything in that file was typed into the original file instead.

```c++
#include "foo.spin2"
#include "bar"
```

Included files are searched in the following order:

1. **Include directories** specified via `-I <dir>` on the command line (searched first if provided)
2. **The source file's directory** (the directory containing the file with the `#include`)

The `-I` option accepts both absolute and relative paths:

- **Absolute paths**: `/home/user/libs/spin2` - used as-is
- **Relative paths**: `libs/includes` - resolved relative to the current working directory, wherever the source file is

If the included file cannot be found in any of the search locations, compilation stops with the error `File [name.spin2] not found in #include`.

**NOTE:** *If the .spin2 suffix is not present on the filename in the include statement it is appended to the name given before opening the file, so every included file is a .spin2 file. Any other suffix is an error and stops the compile.*

What an include shares with the file that wrote it, what happens in an inactive branch, and how cycles are reported are in [Including Files](#including-files).

#### \#undef {symbol}

Removes a prior definition of a symbol, e.g., to undefine `FOO` do:

```c++
#undef FOO
```

Removes the user-defined symbol FOO if it was defined. Removal is complete: after the `#undef`, `#ifdef FOO` is false **and** the text `FOO` is no longer substituted. A later `#define FOO newvalue` installs the new value.

An included file shares the symbol table of the file that includes it, so an `#undef` reaches across an include both ways. An `#undef` in an included file removes the symbol from the includer after the include, and an `#undef` in the includer before the `#include` removes it for the included file.

`#undef` of a symbol that was never defined is a **warning**, not an error. C specifies it as a no-op, so the compile continues and your output files are still written:

```text
myfile.spin2:3:warning:#undef symbol [FOO] not found
```

This means a defensive `#undef`, one written to guarantee a symbol is clear without knowing whether it was ever set, will warn on every build. An `#elseifdef` chain is already mutually exclusive and needs no such guard.

`#undef` of a predefined symbol (the `__*__` set below) is refused: the symbol stays defined, a warning is reported, and the compile continues. These symbols describe the compilation environment, and removing one would misbehave far from the file that removed it. Symbols defined with `-D` are not in the predefined set and can be `#undef`'d normally.

```text
myfile.spin2:1:warning:cannot undefine built-in symbol [__P2__]
```

### How Substitution Works

Every symbol that has a value is replaced by that value wherever its name appears as a **whole word**, in **any letter case**, in code and **inside strings** alike. There is one rule. It is the same for every define you write and for the built-in symbols that carry a value (see [Predefined Symbols](#predefined-symbols)).

With these lines in your source:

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

the compiler reads this:

| You wrote | The compiler reads | Why |
| --- | --- | --- |
| `"Press one key"` | `"Press 5 key"` | a whole word in any case is replaced, in a string too |
| `"flag is FLAG"` | `"1 is 1"` | a bare `#define FLAG` has the value `1` |
| `"NONE and ONEX and xONE"` | unchanged | `ONE` is only part of a longer name each time |
| `Total = ONE + NONE_X` | `Total = 5 + NONE_X` | `NONE_X` keeps its `ONE` |
| `HexVal = $BEEF` | unchanged | a number is read whole, so `$BEEF` is not the name `BEEF` |
| `0..MAXV` | `0..9` | a name right after `..` is replaced |
| `ONE` in a `'`, `{ }` or `{{ }}` comment | unchanged | comments are left as written |

A name right after a single `.` is not replaced. That keeps `object.NAME` pointing at the member of the other object, even when you have defined the same name. After `#define ONE 5`, `limits.ONE` still names the constant `ONE` inside the object `limits`, while a bare `ONE` reads `5`.

A `DEBUG` backtick line is read as code, so a name inside its text is replaced too. With `#define ONE 5`, the line ``debug(`term t title 'one key')`` reads `title '5 key'`.

Two consequences to watch:

- **A defined word in a message changes the message.** After a bare `#define READY`, the string `"System ready"` reads `"System 1"`. There is no escape for a single word. To keep a word out of reach, choose define names that will not appear in your text, such as `FEATURE_READY`, or `#undef` the symbol before the line that needs the plain word.
- **A quoted value breaks a string it lands in.** After `#define MSG "hi"` the line `byte "say MSG", 0` becomes `byte "say "hi"", 0`, which stops with `Empty string (m021)`. Write the value without quotes, or use the define outside a string.

### Redefining a Symbol

When a second `#define` names a symbol that already exists, the new value wins, as it does in the GCC preprocessor:

- A **different value** replaces the old one from that line on, and a warning says so: `#define [LEVEL] redefined: [1] replaced by [2]`.
- The **same value** is silent.
- A **built-in** symbol (the `__*__` set) is never redefined: the build continues with the built-in value and a warning, `#define [__P2__] redefines a built-in symbol; built-in kept`.
- A symbol given with `-D` has no value, so a `#define SYMBOL value` in the source supplies one, without a warning.

```spin2
#define LEVEL 1
#define LEVEL 1                    ' same value: silent
#define __P2__ 5                   ' built-in: warning, built-in kept

CON
  First = LEVEL                    ' 1
#define LEVEL 2                    ' different value: warning, 2 from here on
  Second = LEVEL                   ' 2
```

Warnings do not stop the build, and the output files are written.

### Including Files

An `#include` is textual. The line is replaced by the text of the file as if you had typed it there, and the lines of an included file are reported against that file's own name and line numbers. Four things follow from that:

- **Defines are shared.** An included file shares the symbol table of the file that includes it, so a `#define` in the include is visible after it in the includer, and one made in the includer before the `#include` is visible to the include. The same goes for `#undef`, which reaches across the boundary both ways. The `#ifdef` nesting is per file: a conditional opened in an include must close in it.
- **An inactive include is not read.** An `#include` inside a branch that is not taken is inert, as every directive is there: the file is not opened, not checked, and does not have to exist. The same line in an active branch stops with `File [extras.spin2] not found in #include (m630)`.
- **Each occurrence is read again.** A file included twice is expanded twice, once at each `#include`, and under shared defines the two copies can differ. A file that defines methods therefore stops the build with `Expected a unique method name` at its second copy. Put an include guard in such a file:

  ```spin2
  #ifndef UTILS_INCLUDED
  #define UTILS_INCLUDED

  PUB helper_func()
    waitms(1)

  #endif
  ```

- **Files are told apart by path.** The compiler identifies an included file by its resolved path, not by its name, so a `same.spin2` in a subfolder and another in the current folder are two files and both can be included.

A file that includes itself, directly or through others, is an error that names the whole chain. Each file is shown as its `#include` line writes it, followed by that line's file and line number. With **a.spin2** holding `#include "b"` on line 1 and **b.spin2** holding `#include "a"` on line 1:

```text
b.spin2:1:error:#include cycle: a.spin2 -> b.spin2 (a.spin2:1) -> a.spin2 (b.spin2:1)
```

Every error in an included file is reported along with the errors of the file that included it, in a single build. The one exception is `#error`, which stops the whole pass.

### How this differs from the C preprocessor

If you know the C preprocessor, these are the differences that matter. A `#define` redefinition behaves the same as in GCC (see [Redefining a Symbol](#redefining-a-symbol)).

| Topic | C preprocessor | PNut-TS |
| --- | --- | --- |
| Inside strings | never substitutes inside a string literal | substitutes inside strings, by the one rule in [How Substitution Works](#how-substitution-works), for every define that has a value |
| Letter case | names are case-sensitive | names are case-insensitive, as in Spin2, so `foo` matches `#define FOO` |
| `obj.NAME` | would replace `NAME` | leaves a name right after a single `.` alone, because it names a constant of another object |
| Built-in symbols | `__FILE__`, `__DATE__` and `__TIME__` expand to quoted strings | expand to bare text (`__VERSION__` gives `1.55.13`), so you write them inside quotes: `byte "__VERSION__", 0` |

### \#pragma statements

**Background: \#pragma** is a preprocessor directive that provides a way to give additional instructions to the compiler. It's used for compiler-specific or operating-system-specific actions, allowing control over compilation behavior beyond what's available in the standard language. Pragmas are implementation-defined, meaning their effects can vary between compilers.

The following \#pragma(s) are supported in PNut-TS:

#### \#pragma exportdef {SYMNAME}

The `exportdef` \#pragma exports the **presence** of the symbol `SYMNAME` to the rest of the compile. A symbol you `#define` takes effect in the file that defined it and the files that file includes. `#pragma exportdef` makes the symbol *defined* in all subsequent files, including objects, exactly as if `-D SYMNAME` had been given on the command line.

**What is exported is the fact that the symbol is defined, not its value.** An exported symbol tests true with `#ifdef` / `#ifndef` in every file, but it does not text-substitute in the other files. Use it to select configuration branches in child objects:

Top level file main.spin2:

```spin2
#define USE_PSRAM
#pragma exportdef USE_PSRAM

OBJ flash : "flash.spin2"
```

Subobject flash.spin2:

```spin2
#ifdef USE_PSRAM
OBJ driver : "psram_driver"
#else
OBJ driver : "default_driver"
#endif
```

**NOTE:** *A symbol is exported once. A second `#pragma exportdef` of the same symbol, or one for a symbol that was given with `-D`, changes nothing; the `-i` file records it as a `' NOTE:` comment line. `-U SYMBOL` prevents the export entirely, so command-line options outrank the pragma.*

Because an exported symbol carries presence only, writing it where a quoted filename belongs, for example `DAT ... FILE SYMBOL` instead of `DAT ... FILE "data.bin"`, is an error that names the cause:

```text
myfile.spin2:4:error:Invalid filename: "SYMBOL" is a preprocessor symbol (from -D or #pragma exportdef); such symbols carry presence only and cannot be used as a value here -- use a quoted filename
```

## Diagnostics

### Message format

Preprocessor errors and warnings are written to **stderr**, one per line, in source order:

```text
<filespec>:<line>:error:<message>
<filespec>:<line>:warning:<message>
```

This is the same format compilation errors use. There are no ANSI color codes, so the output can be filtered, matched or recolored by your editor or build wrapper. Every preprocessor error is reported from a single build, including the errors in the files that were included, so you do not have to fix one, rebuild, and discover the next. The exception is `#error`, which stops the pass where it stands.

An error stops the compile and **the output files are deleted**, so a failed build never leaves a stale `.bin`, `.lst`, `.obj`, `.map` or `.flash` behind from an earlier run. A warning leaves the build running and the files are written normally.

### What is caught

| Situation | Result |
| --- | --- |
| `#ifdef`/`#ifndef` never closed by `#endif` | error `Expected #ENDIF`, reported at the **end of the file** |
| `#else`, `#endif`, `#elseifdef` or `#elseifndef` with no open conditional | error `Must be preceeded by #IFDEF or #IFNDEF` |
| A second `#else`, or an `#elseifdef` / `#elseifndef`, after the block's `#else` | error `Expected #ENDIF` |
| A directive that needs a symbol, written without one | error `Expected a preprocessor symbol` |
| `#if` or `#elseif` (C-style, unsupported here) | error naming the supported spelling (`#ifdef`/`#ifndef`, `#elseifdef`/`#elseifndef`), reported on the line that wrote it |
| `{Spin2_vNN}` naming a version this compiler does not support | error `Highest selectable Spin2 version is v55` (or `Lowest selectable Spin2 version is v41`), citing the line the directive is on. `NN` must be exactly two digits; `{Spin2_v5}` is an ordinary comment |
| `#include` with an unsupported filetype, or a filename whose quotes are missing | error describing the actual problem |
| `#include` of a file that cannot be found | error `File [name.spin2] not found in #include (m630)` |
| `#include` that closes a cycle | error `#include cycle: ...` naming the whole chain |
| `#include` in a branch that is not taken | nothing: it is not read and not checked |
| `#error` written in an active branch, in the source or in an include | error with your message; the whole pass stops |
| A preprocessor symbol (from `-D` or `#pragma exportdef`) written where a quoted filename belongs, e.g. `DAT ... FILE SYMBOL` | error `Invalid filename: "SYMBOL" is a preprocessor symbol (from -D or #pragma exportdef); such symbols carry presence only and cannot be used as a value here -- use a quoted filename` |
| `#define` of an existing symbol with a different value | **warning** `#define [SYM] redefined: [old] replaced by [new]`; the new value is used from that line on |
| `#define` of a predefined `__*__` symbol | **warning** `#define [SYM] redefines a built-in symbol; built-in kept` |
| `#undef` of a symbol that was never defined | **warning**; build continues |
| `#undef` of a predefined `__*__` symbol | **warning** `cannot undefine built-in symbol [...]`; the symbol stays defined and the build continues |
| Function-like `#define NAME(args)` | error `Expected end of line` |
| `-D SYMBOL=value` or `-U SYMBOL=value` on the command line | error naming the option and the unsupported form, non-zero exit; `-D` and `-U` take a presence-only symbol name |
| `-D` or `-U` given a name that is not a legal symbol name (leading digit, a character other than letter/digit/underscore, or empty) | error `... is not a valid preprocessor symbol name`, non-zero exit |

An unrecognized directive spelling, such as `#definee` or `#ifdeff`, is not caught as a preprocessor problem by name. It falls through to being parsed as Spin2, and fails there (`Undefined symbol` for a lone `#foo`, `Expected "," or end of line` when more follows it) because a bare `#` followed by identifiers is otherwise the start of a CON enumeration.

Bare directives, `#define`, `#ifdef`, `#include` and friends written with no argument, are caught too. Valid CON enumeration starts are unaffected.

### Wording shared with PNut

Where the original PNut has the same directive, PNut-TS uses PNut's exact message text, so a build log from either compiler matches the same search:

`Expected a preprocessor symbol` · `Must be preceeded by #IFDEF or #IFNDEF` · `Expected #ENDIF`

(The misspelling in the second is PNut's, and is reproduced deliberately.)

`#error`, `#warn`, `#include` and `#pragma` are PNut-TS extensions and use wording of their own.

### If a file that used to build now fails

That is expected for a small class of sources. A stray `#endif`, an unclosed `#ifdef`, a directive missing its symbol, a second `#else`, a C-style `#if`/`#elseif`, or an unsupported `{Spin2_vNN}` never compiled what you intended: a broken conditional nest silently selects the wrong lines. If a source of yours starts failing with one of these after an upgrade, the [CHANGELOG](CHANGELOG.md) lists what changed.

### Nesting depth

The original PNut limits conditional nesting to 8 levels. PNut-TS does not impose that limit, so source nested deeper compiles here. If your source needs to build under both compilers, stay within 8 levels. The [Porting Guide](Porting.md) lists the other differences.

## Predefined Symbols

The predefined symbols come in two kinds:

- **Presence-only** symbols exist to be tested with `#ifdef` / `#ifndef`. They are never text-substituted, and their numeric "value" is not observable: there is no `#if` expression evaluation in this preprocessor, so the only question you can ask is *defined or not*.
- **Substituting** symbols carry a string value that replaces the symbol name by the same rule as every other define (see [How Substitution Works](#how-substitution-works)): whole words, in any case, in code and inside strings. Inside a quoted string is the normal way to use them: `byte "__VERSION__", 0` emits the version string, while `"v__VERSION__x"` is left alone because `__VERSION__` is only part of a longer word there.

| Symbol | Kind | Meaning |
| --- | --- | --- |
| `__propeller__` | presence-only | compiling for a Propeller |
| `__P2__` | presence-only | compiling for Propeller 2 |
| `__propeller2__` | presence-only | compiling for Propeller 2 |
| `__PNUT_TS__` | presence-only | the `PNut-TS` compiler is in use (note the underscore: there is no `__PNUTTS__`) |
| `__DEBUG__` | presence-only | defined only when debug() compilation is enabled (`-d` given) |
| `__DATE__` | substituting | the date compilation of the file began, as `YYYY-MM-DD` |
| `__TIME__` | substituting | the time compilation of the file began, as `HH:MM` |
| `__FILE__` | substituting | the name of the file being preprocessed (e.g. `myfile.spin2`). Inside an `#include`d file this is the **included** file's name, not the top file's |
| `__VERSION__` | substituting | the PNut-TS version, bare with no `v` prefix (e.g. `1.55.13`), matching the version the CLI banner reports |

All predefined symbols are protected from `#undef` and from redefinition (see [Redefining a Symbol](#redefining-a-symbol)).

**NOTE:** *The substituted text of `__VERSION__` is a bare dotted version string, which is not a legal Spin2 expression, so `CON V = __VERSION__` fails at the use site. Use it inside a quoted string, or test it with `#ifdef`.*

## How to Contribute

This is a project supporting our P2 Development Community. Please feel free to contribute to this project. You can contribute in the following ways:

- File **Feature Requests** or **Issues** (describing things you are seeing while using our code) at the [Project Issue Tracking Page](https://github.com/ironsheep/PNut-TS/issues)
- Fork this repo and then add your code to it. Finally, create a Pull Request to contribute your code back to this repository for inclusion with the projects code. See the repository on [GitHub](https://github.com/ironsheep/PNut-TS)

---

> If you like my work and/or this has helped you in some way then feel free to help me out for a couple of :coffee:'s or :pizza: slices!
>
> [![coffee](https://www.buymeacoffee.com/assets/img/custom_images/black_img.png)](https://www.buymeacoffee.com/ironsheep) &nbsp;&nbsp; -OR- &nbsp;&nbsp; [Patreon.com/IronSheep](https://www.patreon.com/IronSheep?fan_landing=true)

---

## Disclaimer and Legal

Parallax, Propeller Spin, and the Parallax and Propeller Hat logos are trademarks of Parallax Inc., dba Parallax Semiconductor

---

## License

Licensed under the MIT License.

Follow these links for more information:

### [Copyright](copyright) | [License](LICENSE)

[maintenance-shield]: https://img.shields.io/badge/maintainer-stephen%40ironsheep%2ebiz-blue.svg?style=for-the-badge

[license-shield]: https://img.shields.io/badge/License-MIT-yellow.svg

[Release-shield]: https://img.shields.io/github/release/ironsheep/PNut-TS/all.svg

[Issues-shield]: https://img.shields.io/github/issues/ironsheep/PNut-TS.svg

[node-badge]: https://img.shields.io/badge/node.js-6DA55F?style=for-the-badge&logo=node.js&logoColor=white
