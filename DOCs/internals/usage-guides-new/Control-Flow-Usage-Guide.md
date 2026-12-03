# PNut-TS - Control Flow Usage Guide
A joint project between Chip Gracey and Stephen M Moraco.

![Project Maintenance][maintenance-shield]

[![License][license-shield]](../../../LICENSE)

[![Release][Release-shield]](https://github.com/ironsheep/PNut-TS/releases)

[![GitHub issues][Issues-shield]](https://github.com/ironsheep/PNut-TS/issues)

On this page you'll learn how Spin2 branches and loops: `IF` and its relatives, `CASE` and `CASE_FAST`, the forms of `REPEAT`, and `NEXT`, `QUIT` and `RETURN`. Every rule here was checked against the compiler source (`src/classes/spinResolver.ts`, `src/classes/parseUtils.ts`) and the interpreter (`src/ext/Spin2_interpreter.spin2`), every error message is the text PNut-TS prints, and every code block was compiled with PNut-TS. We have not run these examples on a P2. Where a statement comes from reading the interpreter and not from running it, the text says so.

## Table of Contents

On this Page:

- [Overview](#overview) - the statements this page covers
- [Blocks and Indentation](#blocks-and-indentation) - how a block starts and ends
- [Conditionals](#conditionals) - `IF`, `IFNOT`, `ELSEIF`, `ELSEIFNOT`, `ELSE`
- [CASE](#case) - values, ranges, `OTHER`, and what a match can be
- [CASE_FAST](#case_fast) - the jump-table form and its limits
- [REPEAT](#repeat) - the nine forms
- [NEXT and QUIT](#next-and-quit) - leaving or restarting a loop, including levels
- [Patterns](#patterns) - state machine, retry, timeout, searching
- [Common Mistakes](#common-mistakes) - what goes wrong and what to write instead
- [Summary Tables](#summary-tables) - statements, loop forms, limits
- [Error Messages](#error-messages) - the exact text
- [How to Contribute](#how-to-contribute)

Additional pages:

- [Operators Usage Guide](Operators-Usage-Guide.md) - the comparison and logical operators used in conditions
- [Error-Handling Usage Guide](Error-Handling-Usage-Guide.md) - `ABORT` and the `\` trap as another way out of nested calls
- [Porting Guide](../../../Porting.md) - what PNut-TS accepts that PNut does not
- [PNut-TS documentation index](../../README.md) - the rest of the documentation

## Overview

| Group | Statements |
|-------|------------|
| Conditionals | `IF`, `IFNOT`, `ELSEIF`, `ELSEIFNOT`, `ELSE` |
| Multi-way selection | `CASE`, `CASE_FAST`, with an optional `OTHER` clause |
| Loops | `REPEAT` in nine forms |
| Loop and method exit | `NEXT`, `QUIT`, `RETURN` |

None of these needs a `{Spin2_v##}` version directive.

## Blocks and Indentation

A statement that owns a block (`IF`, `CASE`, `REPEAT` and the rest) ends its block at the first following line that starts in the same column as the statement, or in a column to its left. The compiler compares columns, so keep one indent width per method. A block may be empty: an `IF` whose next line is not indented compiles, and the condition is evaluated for nothing.

## Conditionals

### IF, ELSEIF and ELSE

```spin2
PUB check_value(n) : result
  if n > 0
    result := 1
  elseif n < 0
    result := -1
  else
    result := 0
```

A condition is true when it is not zero and false when it is zero. Any expression can be a condition, including a method call that returns a value and a pointer:

```spin2
CON
  MASK     = $F0
  EXPECTED = $30

PUB condition_examples(flags, ptr)
  if flags                     ' true when flags is not zero
    use_flags(flags)

  if flags & MASK == EXPECTED  ' same as (flags & MASK) == EXPECTED
    match()

  if check_status()            ' a method's return value
    ready()

  if ptr                       ' a pointer is valid when it is not zero
    use_pointer(ptr)
```

**NOTE:** *`&` binds tighter than `==` in Spin2, so `flags & MASK == EXPECTED` masks first and then compares. The [Operators Usage Guide](Operators-Usage-Guide.md#operator-precedence) has the full precedence table.*

There is no `ELSE IF` on one line. Write `ELSEIF`. An `ELSEIF` or `ELSE` has to follow an `IF`, `IFNOT`, `ELSEIF` or `ELSEIFNOT` block directly, and nothing can follow an `ELSE`.

### IFNOT and ELSEIFNOT

`IFNOT` runs its block when the condition is zero. `ELSEIFNOT` is the same test inside an `IF` chain.

```spin2
PUB ifnot_demo(sensor_value, a, b)
  ifnot sensor_value           ' same as: if sensor_value == 0
    handle_no_signal()

  if a > 0
    handle_positive_a()
  elseifnot b                  ' runs when a is not positive and b is zero
    handle_zero_b()
  else
    handle_other()
```

### Nesting

```spin2
PUB quadrant(x, y)
  if x > 0
    if y > 0
      quadrant_1()
    else
      quadrant_4()
  else
    if y > 0
      quadrant_2()
    else
      quadrant_3()
```

## CASE

`CASE` evaluates its target once and then compares it with each clause from the top. The first clause that matches runs, and then execution continues after the `CASE` block. A clause is one or more match items separated by commas, a colon, and a block. The block can sit on the same line as the colon.

```spin2
PUB handle_key(key)
  case key
    " ":
      toggle_pause()
    "Q", "q":
      quit_program()
    "0".."9":
      process_digit(key - "0")
    OTHER:
      ignore_key()
```

### Several values and ranges

`..` makes an inclusive range. The two ends can be written in either order: `9..0` matches the same values as `0..9`.

```spin2
CON
  LETTER = 1
  DIGIT  = 2
  WHITESPACE = 3
  SYMBOL = 4

PUB categorize(char) : category
  case char
    "A".."Z", "a".."z":
      category := LETTER
    "0".."9":
      category := DIGIT
    " ", 9, 10, 13:            ' space, tab, newline, carriage return
      category := WHITESPACE
    OTHER:
      category := SYMBOL

PUB grade_score(score) : grade
  case score
    90..100: grade := "A"
    80..89:  grade := "B"
    70..79:  grade := "C"
    60..69:  grade := "D"
    0..59:   grade := "F"
    OTHER:   grade := "?"      ' score is outside 0..100
```

### Match values can be expressions

`CASE` compares at run time, so a match item may be a variable or an expression. Two clauses may even hold the same value: the first one listed wins and the second never runs. `CASE_FAST` is the form that rejects duplicates.

```spin2
PUB compare_to(x, limit) : r
  case x
    limit:
      r := 1
    limit + 1:
      r := 2
    OTHER:
      r := 0
```

### OTHER

`OTHER` runs when nothing else matched. It has to be the last clause. Without it, an unmatched value does nothing and execution continues after the block.

```spin2
PUB with_other(value)
  case value
    1, 2, 3:
      handle_low()
    4, 5, 6:
      handle_mid()
    OTHER:                     ' must be last
      handle_everything_else()
```

A `CASE` takes at most 256 clauses, not counting `OTHER`.

## CASE_FAST

`CASE_FAST` builds a table with one 16-bit entry for every value from the lowest to the highest in the statement, plus one for `OTHER`, so the jump costs the same for every value. Use it for dense integer codes: command bytes, state numbers, menu choices.

```spin2
PUB fast_dispatch(cmd)
  case_fast cmd
    0:
      cmd_idle()
    1:
      cmd_start()
    2:
      cmd_stop()
    3:
      cmd_reset()
    OTHER:
      cmd_unknown()
```

The compiler enforces these rules:

- Every match item is a constant the compiler can resolve. A variable is rejected with `Expected a constant, unary operator, or "("`.
- The highest and lowest values may differ by at most 255. A span of 255 compiles and a span of 256 stops with `CASE_FAST values must be within 255 of each other`.
- No value may appear twice, including inside ranges: `CASE_FAST index is not unique`.
- At most 256 clauses, not counting `OTHER`.
- `OTHER` must be last.

The table size follows the span and not the number of clauses. We compiled three clauses on 0, 1 and 2, then three on 1, 100 and 200, and the image grew by 392 bytes. Use plain `CASE` for sparse values, for spans wider than 255, and when you need a match item that is not a constant.

```spin2
PUB sparse(code)
  case code                    ' CASE_FAST on these values would cost a table of about 400 bytes
    1:   handle_1()
    100: handle_100()
    200: handle_200()
```

## REPEAT

### Infinite loop

```spin2
PUB main_loop()
  repeat
    read_sensors()
    update_outputs()
    check_commands()
```

Leave it with `QUIT` or `RETURN`:

```spin2
PUB wait_for_event() : event
  repeat
    event := check_event()
    if event
      quit
    waitms(10)
```

### REPEAT count

The count is evaluated once. A count of zero skips the block. Only an exact zero skips it: the compiler emits a test for zero, so a count that can go negative needs a guard of your own.

```spin2
PUB flash_warning(times)
  repeat times
    led_on()
    waitms(100)
    led_off()
    waitms(100)

PUB send_header()
  repeat 8
    send_byte($FF)
```

### REPEAT var FROM start TO end

```spin2
VAR
  long buffer[100]

PUB sum_range(first, last) : total | i
  repeat i from first to last
    total += i

PUB init_array() | i
  repeat i from 0 to 99
    buffer[i] := 0
```

The variable takes every value from the start to the end, inclusive. Three behaviors are easy to miss:

- **Direction is automatic.** If the end is below the start, the loop counts down: `repeat i from 10 to 1` visits 10, 9, ... 1 with no `STEP`.
- **The body always runs once.** The start value is stored and the block runs before any test, so `repeat i from 3 to 3` runs once and `repeat i from 1 to 0` runs for 1 and for 0.
- **After a normal finish the variable is one step past the end.** The interpreter (`repvarl`) writes the new value into the variable before it tests the bound, so `repeat i from 0 to 9` leaves `i` at 10. A `QUIT` leaves the value the variable had. We read this from the interpreter and did not run it on a P2.

### REPEAT var FROM start TO end STEP increment

`STEP` is the size of the step. Its sign is ignored, because the interpreter takes the absolute value and then gives it the sign that points from the start toward the end (`repvari` in the interpreter). These two loops are the same loop:

```spin2
PUB count_down() | i
  repeat i from 10 to 1 step -1
    display(i)
  repeat i from 10 to 1 step 1   ' identical: counts down
    display(i)

PUB every_other() | i
  repeat i from 0 to 100 step 2
    process_even(i)

PUB scan_backwards() | addr
  repeat addr from $7FFF to 0 step 16
    scan_block(addr)
```

A step that does not land on the end value stops the loop when the next value would pass it: `from 0 to 100 step 30` visits 0, 30, 60, 90.

### REPEAT count WITH var

`repeat n with i` counts `i` from 0 to `n - 1`.

```spin2
VAR
  long indices[10]

PUB init_indices() | i
  repeat 10 with i             ' i = 0, 1, ... 9
    indices[i] := i

PUB init_indices_long() | i    ' the same loop written out
  repeat i from 0 to 9
    indices[i] := i
```

We did not verify what `repeat 0 with i` does when the count is zero. If your count can be zero, guard it with an `IF`.

### REPEAT WHILE and REPEAT UNTIL

The test comes first. `WHILE` loops while the condition is true. `UNTIL` loops while it is false. If the condition already says stop, the block never runs.

```spin2
VAR
  byte buffer[64]

CON
  MARKER = $FF
  BUFFER_SIZE = 64

PUB drain_fifo()
  repeat while fifo_not_empty()
    discard(read_fifo())

PUB wait_for_ready()
  repeat until device_ready()
    waitms(1)

PUB find_marker() : position | i
  i := 0
  repeat until buffer[i] == MARKER OR i >= BUFFER_SIZE - 1
    i++
  position := i
```

### Post-condition WHILE and UNTIL

Put `WHILE` or `UNTIL` on a line of its own after the block, at the same indent as the `REPEAT`. The block runs once before the first test.

```spin2
CON
  END_MARKER = $0D

PUB get_valid_input() : value
  repeat
    value := read_input()
  while value < 0 OR value > 100     ' read again if out of range

PUB read_packet() | byte_val
  repeat
    byte_val := receive()
    store(byte_val)
  until byte_val == END_MARKER
```

## NEXT and QUIT

`NEXT` jumps to the loop's test-and-update step and carries on with the next pass: the increment and bound test for the `FROM` and `WITH` forms, the count for `REPEAT n`, and the `WHILE` or `UNTIL` test for the others. `QUIT` leaves the loop. Both work from inside an `IF` or a `CASE` that is inside the loop.

```spin2
VAR
  long data[100]

PUB process_valid_only() | i, value
  repeat i from 0 to 99
    value := data[i]
    if value < 0
      next                     ' skip negative values
    process(value)

PUB find_first(target) : index | i
  index := -1                  ' not found
  repeat i from 0 to 99
    if data[i] == target
      index := i
      quit

PUB command_loop() | i, c
  repeat i from 0 to 99
    c := next_byte()
    case c
      "S":
        start_motor()
        next                   ' next pass of the REPEAT, not of the CASE
      "X":
        quit                   ' leaves the REPEAT
```

### Levels

Plain `NEXT` and `QUIT` act on the innermost `REPEAT`. Add a number from 1 to 15 to act on an enclosing loop: the number is how many `REPEAT` blocks to skip outward first. `QUIT 1` from an inner loop leaves the outer loop too.

```spin2
VAR
  long matrix[100]

PUB search_matrix(target) : row, col | i, j
  row := -1
  col := -1
  repeat i from 0 to 9
    repeat j from 0 to 9
      if matrix[i * 10 + j] == target
        row := i
        col := j
        quit 1                 ' leaves both loops
```

PNut v52a added the level, PNut-TS accepts it without a version directive, and plain `NEXT` or `QUIT` outside any `REPEAT` stops with `NEXT/QUIT is not sufficiently nested within REPEAT block(s)`. A level outside 1 to 15 stops with `NEXT/QUIT level must be from 1 to 15`.

### RETURN

`RETURN` leaves the whole method from any depth. `RETURN value` sets the result and leaves.

```spin2
PUB first_negative(ptr, count) : index | i
  repeat i from 0 to count - 1
    if long[ptr][i] < 0
      return i
  return -1
```

## Patterns

### State machine with CASE_FAST

```spin2
CON
  STATE_IDLE    = 0
  STATE_RUNNING = 1
  STATE_PAUSED  = 2
  STATE_ERROR   = 3

VAR
  long state

PUB run_state_machine()
  repeat
    case_fast state
      STATE_IDLE:
        if start_requested()
          state := STATE_RUNNING
      STATE_RUNNING:
        do_work()
        if pause_requested()
          state := STATE_PAUSED
        if error_detected()
          state := STATE_ERROR
      STATE_PAUSED:
        if resume_requested()
          state := STATE_RUNNING
      STATE_ERROR:
        handle_error()
        state := STATE_IDLE
```

### Timeout

```spin2
PUB wait_with_timeout(ms) : success | deadline
  deadline := getms() + ms
  repeat
    if condition_met()
      success := TRUE
      quit
    if getms() - deadline >= 0
      success := FALSE
      quit
    waitms(1)
```

`getms() - deadline >= 0` is the form that stays correct when the millisecond counter wraps. Comparing `getms() >= deadline` fails once `deadline` has wrapped past zero.

### Retry

```spin2
PUB send_with_retry(data, max_attempts) : success | attempt
  success := FALSE
  repeat max_attempts with attempt
    if try_send(data)
      success := TRUE
      quit
    waitms(100)                ' pause between tries
```

### Search an array

```spin2
PUB find_value(array_ptr, size, target) : index | i
  index := -1
  repeat size with i
    if long[array_ptr][i] == target
      index := i
      quit
```

### Early exit on a bad byte

```spin2
PUB validate_data(ptr, size) : valid | i
  valid := TRUE
  repeat i from 0 to size - 1
    if byte[ptr][i] == 0 OR byte[ptr][i] > 127
      valid := FALSE
      quit
```

## Common Mistakes

### CASE without OTHER

An unmatched value falls through silently. Add an `OTHER` clause when "none of the above" means something went wrong.

```spin2
PUB handle_state(state)
  case state
    0: idle()
    1: running()
    2: stopped()
    OTHER:
      log_error(string("Unknown state"))
      state := 0               ' back to a known state
```

### Deep nesting

Test the unwanted cases first and `RETURN`, which keeps the main path unindented:

```spin2
PUB process_flat(a, b, c)
  if a <= 0
    handle_non_positive_a()
    return

  if b <= 0
    handle_non_positive_b()
    return

  if c > 0
    do_something()
  else
    do_other()
```

### An infinite loop with no way out

A bare `REPEAT` needs a `QUIT`, a `RETURN`, or an intent to run for the life of the cog.

```spin2
PUB good_loop()
  repeat
    process()
    if should_stop()
      quit
```

### Changing the loop variable inside FROM..TO

The interpreter adds the step to whatever the variable holds at the end of the pass, so a change in the body moves the whole sequence. That is defined, we read it in `repvarl`, but it is hard to read and easy to get wrong. When the step is irregular, use a `WHILE` loop and do the arithmetic where a reader can see it:

```spin2
PUB irregular_steps() | i
  i := 0
  repeat while i <= 10
    process(i)
    i += 3
```

### Using a post-condition when you need a pre-condition

A post-condition loop runs its block once before it tests anything, so `process()` sees the first value even when it is invalid:

```spin2
CON
  VALID = 1

PUB risky_post_check() | value
  repeat
    value := read_input()
    process(value)             ' runs for the first value, valid or not
  until value == VALID

PUB safe_pre_check() | value
  value := read_input()
  repeat until value == VALID
    value := read_input()
  process(value)
```

## Summary Tables

### Conditional statements

| Statement | Runs its block when |
|-----------|---------------------|
| `IF cond` | cond is not zero |
| `IFNOT cond` | cond is zero |
| `ELSEIF cond` | no earlier test in the chain ran, and cond is not zero |
| `ELSEIFNOT cond` | no earlier test in the chain ran, and cond is zero |
| `ELSE` | no earlier test in the chain ran |

### CASE and CASE_FAST

| Feature | `CASE` | `CASE_FAST` |
|---------|--------|-------------|
| Match items | any expression | constants only |
| Ranges with `..` | yes, either order | yes, either order |
| Duplicate values | allowed, first wins | error |
| Span of values | unlimited | 255 at most |
| Cost of a jump | one comparison per clause tried | one table lookup |
| Table size | none | about 2 bytes for each value from the lowest to the highest |
| Clauses | 256 | 256 |

### REPEAT forms

| Form | What it does | Loop variable |
|------|--------------|---------------|
| `REPEAT` | loops until `QUIT` or `RETURN` | none |
| `REPEAT n` | runs the block n times, skips it when n is zero | none |
| `REPEAT var FROM a TO b` | counts from a to b, up or down as needed | a, then a step each pass |
| `REPEAT var FROM a TO b STEP s` | same, with a step of the size of s | a, a + s, a + 2s ... |
| `REPEAT n WITH var` | counts a variable from 0 to n - 1 | 0 ... n - 1 |
| `REPEAT WHILE cond` | tests first, loops while true | none |
| `REPEAT UNTIL cond` | tests first, loops while false | none |
| `REPEAT` ... `WHILE cond` | tests after the block, loops while true | none |
| `REPEAT` ... `UNTIL cond` | tests after the block, loops while false | none |

### Loop control

| Statement | Effect |
|-----------|--------|
| `NEXT` | next pass of the innermost `REPEAT` |
| `NEXT n` | next pass of the `REPEAT` n levels further out, n from 1 to 15 |
| `QUIT` | leaves the innermost `REPEAT` |
| `QUIT n` | leaves the `REPEAT` n levels further out, n from 1 to 15 |
| `RETURN` | leaves the method |

## Error Messages

| Text | Cause |
|------|-------|
| `OTHER must be last case (m470)` | a clause follows `OTHER` in a `CASE` (`m471` in a `CASE_FAST`) |
| `CASE_FAST values must be within 255 of each other` | the highest and lowest `CASE_FAST` values differ by more than 255 |
| `CASE_FAST index is not unique` | a value appears twice in one `CASE_FAST` |
| `Expected a constant, unary operator, or "("` | a `CASE_FAST` match item that is not a constant |
| `Limit of 256 CASE elements exceeded` | more than 256 `CASE` clauses (`CASE_FAST` says `CASE_FAST elements`) |
| `NEXT/QUIT is not sufficiently nested within REPEAT block(s)` | `NEXT` or `QUIT` with no enclosing `REPEAT`, or a level larger than the nesting |
| `NEXT/QUIT level must be from 1 to 15` | a level outside 1 to 15 |
| `Expected an instruction or variable` | an `ELSEIF` or `ELSE` with no `IF` before it, or an `ELSEIF` after an `ELSE` |
| `Expected end of line (m281)` | `ELSE IF` written on one line |
| `No cases encountered (m460)` | a `CASE` with no clause but `OTHER` (`m461` in a `CASE_FAST`) |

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
