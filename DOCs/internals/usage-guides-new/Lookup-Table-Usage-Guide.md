# PNut-TS - Lookup Table Usage Guide
A joint project between Chip Gracey and Stephen M Moraco.

![Project Maintenance][maintenance-shield]

[![License][license-shield]](../../../LICENSE)

[![Release][Release-shield]](https://github.com/ironsheep/PNut-TS/releases)

[![GitHub issues][Issues-shield]](https://github.com/ironsheep/PNut-TS/issues)

On this page you'll learn how to use `LOOKUP`, `LOOKUPZ`, `LOOKDOWN` and `LOOKDOWNZ` to turn an index into a value or a value into an index, how ranges work in the list, and which patterns go wrong. The behaviour here was checked against the compiler source (`src/classes/spinResolver.ts`) and the interpreter source (`src/ext/Spin2_interpreter.spin2`). Every example was compiled. The results the examples show were read from the interpreter source, not run on a P2.

## Table of Contents

On this Page:

- [Overview](#overview) - the four functions and what the `Z` means
- [Basic Usage](#basic-usage) - one worked example for each function
- [Syntax](#syntax) - the argument forms, the return value, ranges
- [Index Base Comparison](#index-base-comparison) - what each function returns for the same list
- [How the List is Evaluated](#how-the-list-is-evaluated) - order, short-circuiting, run-time items
- [Patterns](#patterns) - validation, classification, conversion, dispatch
- [LOOKUP vs CASE vs Array](#lookup-vs-case-vs-array) - choosing between them
- [Anti-Patterns](#anti-patterns) - what to avoid
- [Summary Tables](#summary-tables) - the four functions side by side
- [How to Contribute](#how-to-contribute)

Additional pages:

- [Control Flow Usage Guide](Control-Flow-Usage-Guide.md) - the `CASE` statement for complex dispatch
- [Operators Usage Guide](Operators-Usage-Guide.md) - the range operator `..`
- [String Constants Usage Guide](String-Constants-Usage-Guide.md) - string table patterns
- [PNut-TS documentation index](../../README.md) - the rest of the documentation

## Overview

Spin2 has four lookup functions for table-driven code:

- **LOOKUP / LOOKUPZ** - given an index, return the value at that position
- **LOOKDOWN / LOOKDOWNZ** - given a value, return the index where it is found

The `Z` suffix means zero-based indexing. Without it the index is one-based.

The list can hold single values, ranges, or a mix of both. Typical uses:

- enum-to-value conversion
- value validation
- character classification
- state mapping

## Basic Usage

Each example below is a complete method. They reference only constants and methods defined on this page or in the example itself.

### LOOKUP - Index to Value (One-Based)

`@"text"` makes a zero-terminated string and gives its address. A multi-line list needs `...` at the end of each line that continues, because a plain line break ends the statement:

```spin2
PUB get_day_name(day_num) : name_ptr
  '' Return pointer to day name (1=Sunday, 7=Saturday)

  name_ptr := lookup(day_num : @"Sunday", @"Monday", @"Tuesday", ...
                               @"Wednesday", @"Thursday", @"Friday", ...
                               @"Saturday")
  if name_ptr == 0
    name_ptr := @"Invalid"
```

### LOOKUPZ - Index to Value (Zero-Based)

```spin2
PUB hex_digit(value) : char
  '' Convert 0-15 to hex character

  char := lookupz(value : "0", "1", "2", "3", "4", "5", "6", "7", ...
                          "8", "9", "A", "B", "C", "D", "E", "F")
```

### LOOKDOWN - Value to Index (One-Based)

```spin2
PUB is_vowel(char) : result
  '' Check if character is a vowel (returns 1 to 10 if it is, 0 if not)

  result := lookdown(char : "A", "E", "I", "O", "U", ...
                            "a", "e", "i", "o", "u")
```

### LOOKDOWNZ - Value to Index (Zero-Based)

A value that is not in the list gives 0, which is also the index of the first item. `LOOKDOWNZ` cannot tell the two apart. When "not found" has to be detectable, use `LOOKDOWN` and subtract 1, so a miss comes out as -1:

```spin2
PUB char_to_digit(char) : digit
  '' Convert '0'-'9' to 0-9, returns -1 if invalid

  digit := lookdown(char : "0", "1", "2", "3", "4", "5", "6", "7", "8", "9") - 1
```

`LOOKDOWNZ` is still the right choice when a miss cannot happen, or when a 0 for a miss is harmless:

```spin2
PUB digit_value(char) : digit
  '' Only call this with a character already known to be 0-9

  digit := lookdownz(char : "0", "1", "2", "3", "4", "5", "6", "7", "8", "9")
```

## Syntax

The two forms below are patterns to fill in, not code to compile. `...` stands for more items.

```text
value := LOOKUP(index : item1, item2, ..., itemN)
value := LOOKUPZ(index : item1, item2, ..., itemN)

index := LOOKDOWN(target : item1, item2, ..., itemN)
index := LOOKDOWNZ(target : item1, item2, ..., itemN)
```

| Part | Meaning |
|------|---------|
| `index` / `target` | the expression that selects an item (`LOOKUP`) or the value to find (`LOOKDOWN`) |
| `item` | one expression, or one range written `first..last` |
| Returns | `LOOKUP`: the item at the index, or 0 when the index is out of range. `LOOKDOWN`: the index of the first matching item, or 0 when nothing matches |

The result is 0 for a miss in all four functions, including `LOOKDOWNZ`. The interpreter ends every lookup with the same "done" step, which leaves 0 when no item matched (`bc_look_done` in `Spin2_interpreter.spin2`).

### Using Ranges

A range in the list is written with `..`. `LOOKDOWN` tests whether the target falls inside it:

```spin2
CON
  CAT_DIGIT = 1
  CAT_UPPER = 2
  CAT_LOWER = 3
  CAT_OTHER = 4

PUB classify_char(char) : category
  '' Classify character into categories

  if lookdown(char : "0".."9")
    category := CAT_DIGIT
  elseif lookdown(char : "A".."Z")
    category := CAT_UPPER
  elseif lookdown(char : "a".."z")
    category := CAT_LOWER
  else
    category := CAT_OTHER
```

A range takes the place of as many items as it spans:

- `"A".."Z"` counts as 26 items
- `0..9` counts as 10 items
- `100..105` counts as 6 items

`LOOKUP` works the same way: with `lookup(3 : 10..12, 50)` the third item is 12. The two ends can be in either order. `5..1` counts as 5 items running downward (`bc_lookup_range` and `bc_lookdown_range`).

## Index Base Comparison

| Function | Index Base | First Item | Last Item (N items) |
|----------|------------|------------|---------------------|
| LOOKUP | 1-based | Index 1 | Index N |
| LOOKUPZ | 0-based | Index 0 | Index N-1 |
| LOOKDOWN | 1-based | Returns 1 | Returns N |
| LOOKDOWNZ | 0-based | Returns 0 | Returns N-1 |

The comments show what each call gives for the list `10, 20, 30`:

```spin2
PUB demo() : r
  ' LOOKUP (1-based)
  r := lookup(1 : 10, 20, 30)          ' 10
  r := lookup(2 : 10, 20, 30)          ' 20
  r := lookup(3 : 10, 20, 30)          ' 30
  r := lookup(0 : 10, 20, 30)          ' 0 (out of range)
  r := lookup(4 : 10, 20, 30)          ' 0 (out of range)

  ' LOOKUPZ (0-based)
  r := lookupz(0 : 10, 20, 30)         ' 10
  r := lookupz(1 : 10, 20, 30)         ' 20
  r := lookupz(2 : 10, 20, 30)         ' 30
  r := lookupz(3 : 10, 20, 30)         ' 0 (out of range)

  ' LOOKDOWN (1-based)
  r := lookdown(10 : 10, 20, 30)       ' 1
  r := lookdown(20 : 10, 20, 30)       ' 2
  r := lookdown(30 : 10, 20, 30)       ' 3
  r := lookdown(40 : 10, 20, 30)       ' 0 (not found)

  ' LOOKDOWNZ (0-based)
  r := lookdownz(10 : 10, 20, 30)      ' 0
  r := lookdownz(20 : 10, 20, 30)      ' 1
  r := lookdownz(30 : 10, 20, 30)      ' 2
  r := lookdownz(40 : 10, 20, 30)      ' 0 (not found - the same as the first index)
```

A lookup is an expression. It must be used, as in `r := lookup(...)`. A bare `lookup(1 : 10, 20, 30)` on a line of its own stops with `Expected an instruction or variable`.

## How the List is Evaluated

- **Items are evaluated in order, and evaluation stops at the match.** An item after the match is never evaluated, so a method call or `++` in a later item does not run.
- **Items can be any expression**, not only constants. `lookup(i : a, b, c)` returns the current value of the variable that sits at position `i`.
- **A lookup is a linear scan.** Each item that does not match costs one more step in the interpreter, so a long list takes longer the further down the match is.
- **The list is part of the method's bytecode.** It is not a table in `DAT`, and there is nothing to change at run time.

```spin2
PUB pick(i, a, b) : r
  r := lookup(i : a, b, a + b)         ' the items are ordinary expressions
```

## Patterns

### Enum to String Conversion

```spin2
CON { error codes }
  ERR_NONE     = 0
  ERR_TIMEOUT  = 1
  ERR_OVERFLOW = 2
  ERR_INVALID  = 3
  ERR_BUSY     = 4

PUB error_name(code) : name_ptr
  '' Convert error code to human-readable name

  name_ptr := lookup(code + 1 : @"None", @"Timeout", @"Overflow", ...
                                @"Invalid", @"Busy")
  if name_ptr == 0
    name_ptr := @"Unknown"
```

`LOOKUPZ(code : ...)` does the same without the `+ 1`.

### Value Validation

```spin2
CON { valid pin groups }
  PINS_P0_P15   = 0
  PINS_P16_P31  = 1
  PINS_P32_P47  = 2

PUB validate_pin_group(group) : valid
  '' Check if pin group is valid

  valid := lookdown(group : PINS_P0_P15, PINS_P16_P31, PINS_P32_P47) <> 0
```

### Range Validation

```spin2
CON { voltage settings }
  PWR_7p4V  = 74
  PWR_11p1V = 111
  PWR_12p0V = 120
  PWR_14p8V = 148
  PWR_24p0V = 240

PUB validate_voltage(voltage) : valid
  '' Check if voltage is in valid range

  valid := lookdown(voltage : PWR_7p4V..PWR_24p0V) <> 0
```

### Character Classification

```spin2
PUB is_alphanumeric(char) : result
  '' Check if character is letter or digit

  result := lookdown(char : "0".."9", "A".."Z", "a".."z") <> 0

PUB is_whitespace(char) : result
  '' Check if character is whitespace

  result := lookdown(char : " ", 9, 10, 13) <> 0    ' space, tab, LF, CR

PUB is_operator(char) : result
  '' Check if character is an operator

  result := lookdown(char : "!", "#", "&", "(", ")", "*", "+", ",", ...
                            "-", ".", "/", ":", "<", "=", ">", "?", ...
                            "@", "[", "\", "]", "^", "|", "~") <> 0
```

### Hex Conversion

`LOOKDOWNZ` returns 0 both for a miss and for the first item, so each step checks the character itself when the index is 0:

```spin2
PUB hex_to_value(char) : value
  '' Convert hex character to value (0-15), returns -1 if invalid

  value := lookdownz(char : "0".."9")
  if value > 0 OR char == "0"
    return value

  value := lookdownz(char : "A".."F")
  if value > 0 OR char == "A"
    return value + 10

  value := lookdownz(char : "a".."f")
  if value > 0 OR char == "a"
    return value + 10

  return -1

PUB value_to_hex(value) : char
  '' Convert value (0-15) to hex character

  char := lookupz(value & $F : "0".."9", "A".."F")
```

### State Machine Dispatch

`@method` gives a method pointer, which can sit in a `LONG` and be called like a method. See the [Method Pointer Usage Guide](../usage-guides/Method-Pointer-Usage-Guide.md):

```spin2
CON { states }
  STATE_IDLE    = 0
  STATE_RUNNING = 1
  STATE_PAUSED  = 2
  STATE_ERROR   = 3

VAR
  long current_state
  long state_handlers[4]

PUB init()
  '' Initialize state handler table

  state_handlers[STATE_IDLE] := @handle_idle
  state_handlers[STATE_RUNNING] := @handle_running
  state_handlers[STATE_PAUSED] := @handle_paused
  state_handlers[STATE_ERROR] := @handle_error

PUB process_event(event) | handler
  '' Dispatch to appropriate state handler

  if lookdown(current_state : STATE_IDLE..STATE_ERROR)
    handler := state_handlers[current_state]
    handler(event)

PRI handle_idle(event)

PRI handle_running(event)

PRI handle_paused(event)

PRI handle_error(event)
```

### Comma-Formatted Numbers

This is the number-printing routine from `TEST/SPIN-tests/spin_test2.spin2`, with `emit()` standing in for your output method (`send` is a built-in Spin2 name, so it cannot be used as a method name). It works down from the billions place, skips leading zeros (`flag` turns on at the first non-zero digit), and puts a comma after the billions, millions and thousands digits. It needs `flag`, `place` and `digit` declared as locals and `place` set before the loop:

```spin2
PUB print_with_commas(value) | flag, place, digit
  '' Print number with thousands separators

  flag := false
  place := 1_000_000_000
  repeat
    if flag ||= (digit := value / place // 10) or place == 1
      emit("0" + digit)
      if lookdown(place : 1_000_000_000, 1_000_000, 1_000)
        emit(",")
  while place /= 10

PRI emit(ch)
```

Here `place /= 10` is both the loop test and the step. It takes `place` down one decimal place per pass, and the loop ends when `place` reaches 0.

### Configuration Lookup

```spin2
CON { motor types }
  MOTOR_6_5_INCH = 0
  MOTOR_DOCO_4K  = 1

PUB get_motor_offset(motor_type, voltage_index) : offset
  '' Look up motor timing offset based on type and voltage

  case motor_type
    MOTOR_6_5_INCH:
      offset := lookup(voltage_index : 33, 33, 39, 40, 36, 37, 45)
    MOTOR_DOCO_4K:
      offset := lookup(voltage_index : 52, 53, 53, 53, 54, 54, 53)
    OTHER:
      offset := 0
```

## LOOKUP vs CASE vs Array

### Use LOOKUP When

- the mapping is a small, fixed list
- the answer is a value, not a block of code
- you want the table inline in the expression, with no separate data structure

```spin2
PUB channel_pin(channel) : pin
  pin := lookup(channel : 16, 17, 18, 19)
```

### Use CASE When

- each case runs code, not just returns a value
- the selectors are not a sequence 1, 2, 3 ...

```spin2
CON
  CMD_START = 1
  CMD_STOP  = 2
  CMD_RESET = 3

PUB handle_command(command)
  case command
    CMD_START: do_start()
    CMD_STOP:  do_stop()
    CMD_RESET: do_reset()

PRI do_start()

PRI do_stop()

PRI do_reset()
```

### Use an Array When

- the table is large
- the values change at run time
- you need random access by a computed index

```spin2
DAT
sin_table   long  0, 174, 348, 523       ' a real table has 256 entries

PUB get_sin(angle) : value
  value := long[@sin_table][angle & 3]   ' this short table has 4 entries, so mask to 0..3
```

### Comparison Table

| Aspect | LOOKUP | CASE | Array |
|--------|--------|------|-------|
| Choosing by | position in a list | the value tested | computed position |
| Items | any expressions, evaluated in order until the match | any expressions or ranges, tested in order | stored values |
| Runtime modifiable | no, the list is in the method's bytecode | no | yes (`VAR`; `DAT` is in hub RAM and writable too) |
| Code execution | no, gives a value | yes | no |
| Lives in | the method's bytecode | the method's bytecode | `DAT` or `VAR` |
| Cost of a miss or a late match | one interpreter step per item passed | one test per case passed | none, direct access |

## Anti-Patterns

The fragments below are statements. Each one compiled with the variables it uses declared around it.

### Wrong Index Base

```spin2
' WRONG: Using 0 with one-based LOOKUP
index := 0
pin := lookup(index : PINS_P0_P15, PINS_P16_P31)   ' Returns 0 (out of range!)

' CORRECT: Use LOOKUPZ for zero-based
pin := lookupz(index : PINS_P0_P15, PINS_P16_P31)  ' Returns PINS_P0_P15
```

### Ambiguous Zero Return

```spin2
' WRONG: Can't distinguish "not found" from "found at index 0"
index := lookdownz(value : 0, 1, 2, 3)
if index == 0
  ' Is this "found 0 at index 0" or "not found"?

' CORRECT: Check against expected range or use LOOKDOWN
if lookdown(value : 0, 1, 2, 3)       ' Returns 1-4, or 0 if not found
  found := TRUE

' Or validate the result
index := lookdownz(value : 0, 1, 2, 3)
if index >= 0 AND index <= 3 AND lookupz(index : 0, 1, 2, 3) == value
  found := TRUE
```

### Missing Range Check

```spin2
' WRONG: Assumes LOOKUP always returns valid value
day_name := lookup(day_num : @"Sun", @"Mon", @"Tue", @"Wed", ...
                             @"Thu", @"Fri", @"Sat")
print_string(day_name)                ' Out of range gives 0, so this reads from hub address 0

' CORRECT: Check return value
day_name := lookup(day_num : @"Sun", @"Mon", @"Tue", @"Wed", ...
                             @"Thu", @"Fri", @"Sat")
if day_name == 0
  day_name := @"Invalid"
print_string(day_name)
```

### Inefficient Large Tables

The first form below is a sketch: the `...` stands for the rest of a long list, so it is not code to compile. The second form compiles.

```text
' WRONG: LOOKUP with many items is a long linear scan
value := lookup(index : 0, 1, 2, 3, 4, 5, 6, 7, 8, 9,
                        10, 11, 12, 13, 14, 15, 16, 17, 18, 19,
                        ...)  ' Many more values
```

```spin2
CON
  TABLE_SIZE = 8

DAT
values    long  0, 1, 2, 3, 4, 5, 6, 7

PUB get_value(index) : value
  if index >= 0 AND index < TABLE_SIZE
    value := long[@values][index]
```

### Using LOOKUP for Validation

```spin2
' WRONG: Using LOOKUP when you need LOOKDOWN
if lookup(user_input : VALID1, VALID2, VALID3)    ' This uses the input as an index, not a value!
  process(user_input)

' CORRECT: Use LOOKDOWN to check if value exists
if lookdown(user_input : VALID1, VALID2, VALID3)
  process(user_input)
```

## Summary Tables

### Function Overview

| Function | Direction | Base | Returns on Failure |
|----------|-----------|------|-------------------|
| `LOOKUP` | Index -> Value | 1 | 0 |
| `LOOKUPZ` | Index -> Value | 0 | 0 |
| `LOOKDOWN` | Value -> Index | 1 | 0 |
| `LOOKDOWNZ` | Value -> Index | 0 | 0 |

### Common Use Cases

| Use Case | Function | Example |
|----------|----------|---------|
| Enum to string | LOOKUP | `lookup(code : @"A", @"B")` |
| Validate value | LOOKDOWN | `lookdown(val : 1, 2, 3) <> 0` |
| Char to digit | LOOKDOWN | `lookdown(c : "0".."9") - 1` |
| Array index mapping | LOOKUPZ | `lookupz(i : pin1, pin2)` |
| Range membership | LOOKDOWN | `lookdown(x : min..max)` |

### Index Relationship

```text
Items:        A    B    C    D    E
              |    |    |    |    |
LOOKUP:       1    2    3    4    5    (out of range returns 0)
LOOKUPZ:      0    1    2    3    4    (out of range returns 0)
LOOKDOWN:     1    2    3    4    5    (not found returns 0)
LOOKDOWNZ:    0    1    2    3    4    (not found returns 0)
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
