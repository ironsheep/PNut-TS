# PNut-TS - Error Handling Usage Guide
A joint project between Chip Gracey and Stephen M Moraco.

![Project Maintenance][maintenance-shield]

[![License][license-shield]](../../../LICENSE)

[![Release][Release-shield]](https://github.com/ironsheep/PNut-TS/releases)

[![GitHub issues][Issues-shield]](https://github.com/ironsheep/PNut-TS/issues)

On this page you'll learn how Spin2 signals and catches errors: `ABORT` to raise one, the backslash trap `\` to catch it, what value a trap gives you, how an `ABORT` travels up through calls, and what happens when nothing catches it. What the compiler accepts and rejects was checked by compiling every example. What the program does at run time was checked against the Spin2 v55 interpreter source (`src/ext/Spin2_interpreter.spin2`).

## Table of Contents

On this Page:

- [Overview](#overview) - the three facts everything else rests on
- [Basic Usage](#basic-usage) - an error code out, data through a pointer
- [Syntax and Forms](#syntax-and-forms) - `ABORT`, statement traps, value traps, object and pointer calls
- [Propagation](#propagation) - how an `ABORT` unwinds, and where an untrapped one ends
- [Patterns](#patterns) - flags, cleanup, retry, supervising a cog
- [Anti-Patterns](#anti-patterns) - what does not work
- [Summary Tables](#summary-tables) - what a trap produces, `RETURN` versus `ABORT`
- [How to Contribute](#how-to-contribute)

Additional pages:

- [Control Flow Usage Guide](Control-Flow-Usage-Guide.md) - `IF` and `CASE` for checking error codes
- [Spin2 Object Patterns Guide](Spin2-Object-Patterns-Guide.md) - error handling in objects
- [Method Pointer Usage Guide](../usage-guides/Method-Pointer-Usage-Guide.md) - calling through method pointers
- [PNut-TS documentation index](../../README.md) - the rest of the documentation

## Overview

Spin2 signals errors with `ABORT` and catches them with the backslash trap operator, `\`. An `ABORT` stops the current method and unwinds through its callers until it reaches a call that was made with `\`. Execution continues there.

Three facts govern everything else on this page:

- **A trapped call produces one value: the abort value, or 0.** If the call aborts, the trap gives the abort value (0 for a bare `ABORT`). If the call completes normally, the trap gives **0**. The method's own results never come back through a trap.
- **An `ABORT` travels to the nearest trap and stops there.** It passes through any number of untrapped calls, skipping the rest of each one. To send it further, the handler must `ABORT` again.
- **An `ABORT` that nothing traps stops the task or cog it is running in.** Other cogs, and other tasks in the same cog, keep running. The abort value is lost.

In the interpreter these are the return and abort routines (`returnh` and `aborth`): a trapped call pushes 0 when it returns normally, `ABORT` pops stack frames until it finds one made with the trap flag, and every cog and task starts its top-level method with that flag set.

## Basic Usage

Because a trap gives 0 on success, a method that can abort returns its data some other way, here through a pointer, and the trap's value is the error code:

```spin2
CON
  ERR_BAD_CHANNEL = -1

PUB main() | level, err
  err := \read_channel(3, @level)
  if err
    debug("read failed: ", sdec(err))
  else
    debug("pin 3 reads ", sdec(level))

PRI read_channel(channel, pLevel)
  if channel < 0 or channel > 7
    abort ERR_BAD_CHANNEL
  long[pLevel] := pinread(channel)
```

`err` is 0 when `read_channel` completes, and `ERR_BAD_CHANNEL` when it aborts. Use non-zero abort codes: a trap cannot tell `ABORT 0` from success.

## Syntax and Forms

### ABORT

```spin2
PUB main() | err
  err := \quit_now()                   ' err is 0

PRI quit_now()
  abort
```

A bare `ABORT` stops the method and unwinds to the nearest trap. A trap that wants a value receives 0.

### ABORT expression

```spin2
PUB main() | err
  err := \quit_with()                  ' err is -5
  err := \quit_big()                   ' err is the largest positive long

PRI quit_with()
  abort -5

PRI quit_big()
  abort POSX
```

`ABORT expression` stops the method and unwinds to the nearest trap. A trap that wants a value receives the expression's value, any 32-bit value including `NEGX` and `POSX`. `ABORT` carries exactly one value:

```spin2
PUB main()
  abort 1, 2
```

```text
source.spin2:2:error:Expected end of line (m281)
```

### Statement Trap

```spin2
PUB main()
  \risky()                             ' an ABORT inside risky() stops here
  waitms(1)                            ' and execution continues with this statement

PRI risky()
  abort -1
```

`\method()` as a statement calls the method with a trap and discards the outcome. An `ABORT` inside the call stops here, its value is thrown away, and execution continues with the next statement. If the method completes normally, its results are thrown away too.

### Value Trap

`x := \method()` produces a single value:

| What the called method does | Value of `\method()` |
|---|---|
| Completes normally | `0` |
| `ABORT expression` | the expression's value |
| `ABORT` | `0` |

This holds however many results the method declares: none, one, or several. It is why a method with no results may be trapped as a value, although calling it untrapped as a value is an error:

```spin2
PUB main() | x
  x := \log_event()     ' accepted: the trap supplies the value
  x := log_event()      ' rejected

PRI log_event()
  debug("event")
```

```text
source.spin2:3:error:This method returns no results
```

For the same reason a trapped call cannot feed a multiple assignment. With a method `PRI two() : a, b`:

```spin2
PUB main() | x, y
  x, y := \two()

PRI two() : a, b
  a := 1
  b := 2
```

```text
source.spin2:2:error:Expected ","
```

A value trap is an ordinary term and can appear anywhere in an expression. The rest of the expression is evaluated normally:

```spin2
PUB main() | total
  total := 1000 + \measure()  ' 1000 + abort value, or 1000 if measure() completes

PRI measure()
  abort 7
```

### Object Methods and Method Pointers

The trap rules are the same for every call form:

**sensor.spin2**
```spin2
PUB read()
  abort -3

PUB handler(arg)
  abort arg
```

**main.spin2**
```spin2
OBJ
  sensor : "sensor"
  sensors[2] : "sensor"

PUB main() | err, i, pHandler, arg
  i := 1
  arg := 4
  pHandler := @local_handler
  err := \sensor.read()
  err := \sensors[i].read()
  err := \pHandler(arg):1

PRI local_handler(arg) : r
  abort arg
```

For a method pointer, the `:results` count describes the target method, and a trapped pointer call still produces one value.

## Propagation

When an `ABORT` executes:

1. The current method stops. Nothing after the `ABORT` runs.
2. Each untrapped caller is abandoned in turn. Nothing after the call runs in any of them, including the rest of an expression the call was part of.
3. At the first call made with `\`, execution resumes in that caller. Its local variables, and the part of the expression it had already evaluated, are intact.
4. If no call on the way up was trapped, the task stops. If it was the only task in its cog, the cog stops.

```spin2
PUB main() | err
  err := \level_1()
  debug("level_1 gave ", sdec(err))   ' prints -99

PRI level_1() : val
  val := level_2() + 10               ' abandoned: the + 10 never happens

PRI level_2() : val
  val := level_3() + 5                ' abandoned

PRI level_3() : val
  abort -99
```

### A Trap Stops Propagation

```spin2
PUB main() | err
  err := \outer()
  debug("outer gave ", sdec(err))     ' prints 0 because outer() completed

PRI outer() : r
  \helper()                           ' catches helper's ABORT and discards it
  r := 1

PRI helper()
  abort -1
```

To pass an error further up, catch it and `ABORT` again:

```spin2
PUB main() | err
  err := \outer()
  debug("outer gave ", sdec(err))     ' prints -2

PRI outer() : r | err
  err := \helper()
  if err
    abort err * 2

PRI helper()
  abort -1
```

### Where an Untrapped ABORT Ends

Every cog and every task starts its top-level method as if it had been called with a trap. An `ABORT` that reaches that level ends the top-level method, which stops the task, or the cog if no other task is running in it. A top-level method therefore cannot catch its own `ABORT`: wrap the work in a method and trap the call.

From outside, `COGCHK(cog)` reads -1 while a cog runs and 0 once it has stopped, and `TASKCHK(task)` reads 0 for a stopped task (1 for a running task, 2 for a halted one). Neither tells you *why* it stopped, and the abort value is gone.

## Patterns

### Error Code Out, Data Through a Pointer

The [Basic Usage](#basic-usage) example is the general shape: the trap carries the error, and results travel through a pointer or a `VAR` variable.

### Detecting Any Abort, Including ABORT 0

A value trap reads 0 both for success and for a bare `ABORT`. When a method may abort without a code, have it set a flag as its last action:

```spin2
VAR
  long done

PUB main() | err
  done := false
  err := \calibrate()
  if not done
    debug("calibration aborted, code ", sdec(err))

PRI calibrate()
  if pinread(12) == 0
    abort                             ' no code, so only the flag reveals it
  done := true
```

### Clean Up, Then Pass the Error On

```spin2
PUB main() | err
  err := \transmit()
  if err
    debug("transmit failed: ", sdec(err))

PRI transmit() | err
  pinhigh(20)                         ' claim the bus
  err := \send_frame()
  pinlow(20)                          ' release it on every path
  if err
    abort err

PRI send_frame()
  if pinread(21)
    abort -5                          ' bus busy
  pintoggle(22)
```

### Retry

```spin2
CON
  ERR_TIMEOUT = -2

PUB main() | err, value
  err := \read_with_retry(@value)
  if err
    debug("gave up: ", sdec(err))
  else
    debug("value ", sdec(value))

PRI read_with_retry(pValue) | attempt, err
  repeat attempt from 1 to 3
    err := \read_device(pValue)
    if err == 0
      return
    waitms(100)
  abort err

PRI read_device(pValue)
  if pinread(16) == 0
    abort ERR_TIMEOUT
  long[pValue] := pinread(17)
```

### Supervising a Cog

A cog's top-level method cannot catch its own `ABORT`, so trap its work one level down and record the result where the starting cog can read it:

```spin2
VAR
  long workerError
  long workerStack[64]

PUB main() | cog
  cog := cogspin(NEWCOG, worker(), @workerStack)
  waitms(500)
  if workerError
    debug("worker failed: ", sdec(workerError))

PRI worker()
  workerError := \worker_body()
  repeat                              ' stay alive so the error can be read

PRI worker_body()
  if pinread(8) == 0
    abort -7
  pinhigh(9)
```

## Anti-Patterns

### Reading a Result Through a Trap

```spin2
' WRONG: the trap gives 0 whenever read_level() completes
PUB main() | level
  level := \read_level()
  debug("level ", sdec(level))        ' always 0 on success

PRI read_level() : level
  if pinread(4) == 0
    abort -1
  level := pinread(5)
```

The trap replaces every normal result with 0, so this prints 0 for every successful read. Return data through a pointer or `VAR` variable, as in [Basic Usage](#basic-usage), and use the trap only for the error code.

### Treating 0 as No Abort

```spin2
' WRONG: ABORT with no value is indistinguishable from success
PUB main() | err
  err := \check_sensor()              ' 0 on success and on the bare ABORT

PRI check_sensor()
  if pinread(6) == 0
    abort
```

Give every abort a non-zero code, or use a completion flag as shown in [Patterns](#patterns).

### An Untrapped ABORT in a Cog

```spin2
' WRONG: an ABORT anywhere below monitor() stops this cog silently
VAR
  long monitorStack[64]

PUB main()
  cogspin(NEWCOG, monitor(), @monitorStack)

PRI monitor()
  repeat
    sample()                          ' if sample() aborts, the cog stops
    waitms(10)

PRI sample()
  if pinread(10) == 0
    abort -4
```

Nothing reports the stop. Trap the call inside the loop (`err := \sample()`) and decide what to do with the code.

### Swallowing Errors with a Statement Trap

```spin2
' WRONG: the error code is discarded
PUB main()
  \save_settings()
  start_motor()                       ' runs even if save_settings() aborted

PRI save_settings()
  abort -6

PRI start_motor()
  pinhigh(30)
```

A statement trap is right only when the outcome really does not matter. When it does, trap as a value and check it.

### Leaving a Resource Claimed

```spin2
' WRONG: if send_frame() aborts, transmit() is abandoned with the bus claimed
PUB main() | err
  err := \transmit()

PRI transmit()
  pinhigh(20)
  send_frame()
  pinlow(20)

PRI send_frame()
  abort -5
```

An untrapped call is abandoned partway when it aborts. Trap it, release the resource, then abort again, as in [Clean Up, Then Pass the Error On](#clean-up-then-pass-the-error-on).

### Using ABORT for Normal Results

```spin2
' WRONG: ABORT used to deliver a found index
VAR
  long table[10]

PUB main() | where
  where := \find(5)

PRI find(target) : index | i
  repeat i from 0 to 9
    if table[i] == target
      abort i                         ' i = 0 cannot be told from "not found"
  index := -1
```

Use `RETURN` for results. Beyond the ambiguity, every caller would need a trap.

## Summary Tables

### What a Trap Produces

| Form | Method completes | Method `ABORT x` | Method `ABORT` |
|---|---|---|---|
| `\method()` | nothing | nothing (value discarded) | nothing |
| `x := \method()` | `0` | `x` | `0` |
| `method()` untrapped | its results | unwinds further | unwinds further |

### RETURN versus ABORT

| | `RETURN` | `ABORT` |
|---|---|---|
| Goes to | the immediate caller | the nearest trapped call |
| Value delivered | the method's results | the abort value, or 0 |
| With no trap anywhere | returns normally | stops the task or cog |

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
