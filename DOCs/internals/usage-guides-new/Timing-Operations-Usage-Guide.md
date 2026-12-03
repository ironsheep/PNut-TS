# PNut-TS - Timing Operations Usage Guide
A joint project between Chip Gracey and Stephen M Moraco.

![Project Maintenance][maintenance-shield]

[![License][license-shield]](../../../LICENSE)

[![Release][Release-shield]](https://github.com/ironsheep/PNut-TS/releases)

[![GitHub issues][Issues-shield]](https://github.com/ironsheep/PNut-TS/issues)

On this page you'll learn how to read the P2 system counter, wait for a time or a counter value, measure elapsed time, and structure periodic work so it does not drift. The behaviour here was checked against the interpreter source (`src/ext/Spin2_interpreter.spin2`) and the compiler's symbol tables (`src/classes/parseUtils.ts`). Every Spin2 example was compiled. Anything that depends on how long the hardware really takes is marked as not measured.

## Table of Contents

On this Page:

- [Overview](#overview) - what the timing functions are and which counter they use
- [Basic Usage](#basic-usage) - delays, elapsed time, a precise pulse
- [Counter Operations](#counter-operations) - `GETCT`, `WAITCT`, `POLLCT` and rollover
- [Time Unit Operations](#time-unit-operations) - `WAITMS`, `WAITUS` and the PASM2 `WAITX`
- [Time Measurement](#time-measurement) - `GETMS` and `GETSEC`
- [Patterns](#patterns) - periodic work, timeouts, debouncing, pulse width, software PWM
- [Clock Frequency Considerations](#clock-frequency-considerations) - converting units, resolution, execution time
- [Anti-Patterns](#anti-patterns) - what to avoid
- [Summary Tables](#summary-tables) - functions, conversions, rollover times
- [How to Contribute](#how-to-contribute)

Additional pages:

- [Clock Configuration Usage Guide](Clock-Configuration-Usage-Guide.md) - setting `CLKFREQ`
- [Multi-Cog Usage Guide](Multi-Cog-Usage-Guide.md) - timing coordination between cogs
- [Control Flow Usage Guide](Control-Flow-Usage-Guide.md) - `REPEAT` loops with timing
- [PNut-TS documentation index](../../README.md) - the rest of the documentation

## Overview

The P2 has a 32-bit system counter that increments every system clock. Spin2 gives you both raw counter access and functions that work in time units.

- **Counter access** - `GETCT` reads the counter. `WAITCT` and `POLLCT` wait for, or test for, a counter value.
- **Time delays** - `WAITMS` and `WAITUS` wait for a time. `WAITX` waits for a number of clocks, but only in PASM2.
- **Time measurement** - `GETMS` and `GETSEC` give elapsed milliseconds and seconds since boot.

All the Spin2 integers below are signed 32-bit, which matters when you compare counter values (see [Counter Rollover](#counter-rollover)).

The counter rolls over every 2^32 clocks, which is about 21.5 seconds at 200 MHz. `GETMS` and `GETSEC` do not roll over at that rate: they are computed from the full 64-bit system counter (`getms_` in `Spin2_interpreter.spin2`).

## Basic Usage

### Simple Delays

```spin2
PUB blink_led(pin)
  repeat
    pinhigh(pin)
    waitms(500)              ' Wait 500 milliseconds
    pinlow(pin)
    waitms(500)
```

### Measuring Elapsed Time

```spin2
PUB time_operation() | start, elapsed
  start := getms()
  perform_operation()
  elapsed := getms() - start
  debug("Operation took ", udec(elapsed), " ms")
```

(This one uses `debug`, so compile it with `-d`.)

### Precise Timing with Counter

```spin2
PUB precise_pulse(pin, width_us) | target
  target := getct() + (clkfreq / 1_000_000 * width_us)
  pinhigh(pin)
  waitct(target)
  pinlow(pin)
```

## Counter Operations

### GETCT - Get System Counter

Read the counter like this:

```spin2
PUB read_counter() : counter_value
  counter_value := GETCT()
```

It returns the low 32 bits of the system counter, which increments every clock cycle.

```spin2
PUB measure_cycles() : cycles | start, stop
  start := getct()
  do_something()
  stop := getct()
  cycles := stop - start         ' Works even with rollover
```

### Counter Rollover

The 32-bit counter rolls over after 2^32 clocks:

| Clock Frequency | Rollover Period |
|-----------------|-----------------|
| 20 MHz | ~214.7 seconds |
| 100 MHz | ~42.9 seconds |
| 200 MHz | ~21.5 seconds |
| 300 MHz | ~14.3 seconds |
| 500 MHz | ~8.6 seconds |

**Rollover-safe subtraction**: subtracting two counter values gives the right elapsed clocks even if the counter rolled over between them, as long as the elapsed time is less than the rollover period.

**Comparing is different.** Spin2 compares are signed, so `stop > start` is wrong whenever the two values straddle the signed boundary at `$8000_0000`, with or without a rollover. Subtract first, then test the difference. `WAITCT` and `POLLCT` do this for you (see below).

```spin2
PUB elapsed_ok() : elapsed | start, stop
  start := getct()
  waitms(100)
  stop := getct()
  elapsed := stop - start        ' Correct even if rollover happened
```

### WAITCT - Wait for Counter Value

```spin2
PUB precise_delay(cycles) | target
  target := getct() + cycles
  waitct(target)

PUB periodic_task() | next_time
  next_time := getct()
  repeat
    next_time += clkfreq / 100   ' 10ms interval
    do_work()
    waitct(next_time)            ' Wait until next period
```

`WAITCT(target)` ends once the counter has passed the target. The interpreter loops on `GETCT` and `CMPM` until the top bit of `(counter - target)` is 0 (`pwct` in `Spin2_interpreter.spin2`). That makes two things true:

- A target that is already in the past returns at once.
- The target has to be less than `$8000_0000` clocks ahead of the counter. That is about 10.7 seconds at 200 MHz. A target further ahead looks like it is already in the past, so the call returns without waiting.

### POLLCT - Poll Counter Event

```spin2
PUB wait_with_work(target) | done
  done := FALSE
  repeat until done
    if pollct(target)
      done := TRUE
    else
      do_background_work()
```

`POLLCT(target)` is the non-blocking form of `WAITCT`. It uses the same test and returns -1 (TRUE) when the target has been passed and 0 when it has not (`pwct` with the `bc_pollct` skip pattern). The same `$8000_0000` clock window applies.

## Time Unit Operations

### WAITMS - Wait Milliseconds

```spin2
PUB wait_demo()
  waitms(1000)                     ' Wait 1 second
  waitms(50)                       ' Wait 50 ms
```

`WAITMS(ms)` reads `CLKFREQ` when it runs, multiplies by the time in 64 bits, divides down to clocks, adds the counter and then waits exactly as `WAITCT` does (`waitus_` in `Spin2_interpreter.spin2`). So it has the same limit: the delay must not exceed `$8000_0000` clocks. The ceiling in milliseconds is `$8000_0000 / (clkfreq / 1000)`:

| Clock Frequency | Longest `WAITMS` |
|-----------------|------------------|
| 20 MHz | 107,374 ms |
| 100 MHz | 21,474 ms |
| 200 MHz | 10,737 ms |
| 300 MHz | 7,158 ms |

For a longer wait, repeat a shorter one or compare `GETMS` differences (see [Timeout with Polling](#timeout-with-polling)).

### WAITUS - Wait Microseconds

```spin2
PUB waitus_demo()
  waitus(100)                      ' Wait 100 microseconds
  waitus(1)                        ' Wait 1 microsecond (if clock allows)
```

`WAITUS(us)` is the same code as `WAITMS` with a different divisor, and the same `$8000_0000` clock limit. It reads the counter first, so the target counts from the start of the call. The interpreter's own time to get into and out of the call comes on top of that.

### WAITX - Wait Clock Cycles (PASM2)

There is no Spin2 `WAITX`. Used as a statement it stops with `Expected an instruction or variable`. In PASM2, including inline PASM2 in a Spin2 method, the form is:

```text
WAITX   {#}D
```

It waits `2 + D` clocks (the instruction timing in the PASM2 reference; not measured here). A `#` literal operand is limited to 9 bits (0 to 511). For a larger literal write `##`.

```spin2
PUB pulse_pin(pin, delay_reg)
  org
        drvh    pin
        waitx   #100             ' Wait 100 clock cycles (plus the instruction's own 2)
        drvl    pin
        waitx   delay_reg        ' Wait cycles from register
  end
```

## Time Measurement

### GETMS - Get Milliseconds Since Boot

```spin2
PUB read_ms() : ms
  ms := GETMS()
```

It returns the milliseconds counted by the 64-bit system counter at the current `CLKFREQ`. It is a 32-bit value, so it wraps after 2^32 ms, about 49.7 days. The count is divided by the `CLKFREQ` value read at the time of the call, so changing the clock mode without updating `clkfreq` skews it.

```spin2
PUB timestamp_event() | now
  now := getms()
  debug("Event at ", udec(now), " ms")

PUB timeout_example() : ok | deadline
  deadline := getms() + 5000     ' 5 second timeout
  repeat
    if check_condition()
      return TRUE
    if getms() >= deadline
      return FALSE               ' Timeout
    waitms(10)
```

The `getms() >= deadline` test is fine for short timeouts. It fails if the deadline lands past the 49.7-day wrap or past the signed boundary at `$8000_0000` ms. To be safe for any length of run, test the difference as in the [Timeout with Polling](#timeout-with-polling) pattern.

### GETSEC - Get Seconds Since Boot

```spin2
PUB uptime() : seconds
  seconds := getsec()

PUB log_with_timestamp(message)
  debug("[", udec(getsec()), "s] ", zstr(message))
```

`GETSEC` is the whole-second quotient of the same 64-bit count and `CLKFREQ`.

## Patterns

### Periodic Execution (Jitter-Free)

```spin2
PUB run_periodic(interval_ms) | period, next_tick
  period := clkfreq / 1000 * interval_ms
  next_tick := getct()

  repeat
    next_tick += period
    do_periodic_work()
    waitct(next_tick)            ' Maintains precise spacing
```

Each target is computed from the previous target and not from when the work finished. So the spacing holds regardless of how long the work takes, as long as the work finishes before the next tick. `period` must stay under `$8000_0000` clocks for `WAITCT`.

### Timeout with Polling

```spin2
PUB wait_for_response(timeout_ms) : success | start
  start := getms()

  repeat
    if response_ready()
      return TRUE
    if getms() - start >= timeout_ms
      return FALSE
    waitms(1)                    ' Small delay between polls
```

### Debouncing

```spin2
CON
  DEBOUNCE_MS = 50

PUB read_button(pin) : pressed | sample1, sample2
  pinfloat(pin)
  sample1 := pinread(pin)
  waitms(DEBOUNCE_MS)
  sample2 := pinread(pin)
  pressed := (sample1 == sample2) AND (sample1 == 0)
```

### Pulse Width Measurement

```spin2
PUB measure_pulse_width(pin) : width_us | start, stop
  ' Wait for the start of a new high pulse
  repeat while pinread(pin) == 1
  repeat while pinread(pin) == 0

  ' Measure high time
  start := getct()
  repeat while pinread(pin) == 1
  stop := getct()

  width_us := (stop - start) / (clkfreq / 1_000_000)
```

### Rate Limiting

```spin2
VAR
  long last_action_time

PUB rate_limited_action(min_interval_ms) : allowed
  if getms() - last_action_time >= min_interval_ms
    last_action_time := getms()
    allowed := TRUE
  else
    allowed := FALSE
```

### Software PWM

```spin2
PUB soft_pwm(pin, duty_percent, freq_hz) | period, on_time, next_cycle
  period := clkfreq / freq_hz
  on_time := period * duty_percent / 100
  next_cycle := getct()

  repeat
    pinhigh(pin)
    waitct(next_cycle + on_time)
    pinlow(pin)
    next_cycle += period
    waitct(next_cycle)
```

`period * duty_percent` has to stay inside 32 bits. At 200 MHz and 1 kHz, `period` is 200,000, so this is safe. A frequency below about 9.3 Hz at 200 MHz makes it overflow. Spin2 interpreter timing limits how fast this loop can switch (not measured here). For fast PWM use a smart pin.

### Multi-Timer Pattern

```spin2
CON
  TIMER_COUNT = 4

VAR
  long timer_targets[TIMER_COUNT]
  long timer_active[TIMER_COUNT]

PUB start_timer(index, ms)
  timer_targets[index] := getms() + ms
  timer_active[index] := TRUE

PUB check_timer(index) : expired
  if timer_active[index]
    if getms() >= timer_targets[index]
      timer_active[index] := FALSE
      expired := TRUE

PUB process_timers() | i
  repeat i from 0 to TIMER_COUNT - 1
    if check_timer(i)
      handle_timer_expired(i)
```

## Clock Frequency Considerations

### Converting Time Units

```spin2
PUB ms_to_cycles(ms) : cycles
  cycles := clkfreq / 1000 * ms

PUB us_to_cycles(us) : cycles
  cycles := clkfreq / 1_000_000 * us

PUB cycles_to_ms(cycles) : ms
  ms := cycles / (clkfreq / 1000)

PUB cycles_to_us(cycles) : us
  us := cycles / (clkfreq / 1_000_000)
```

Dividing `clkfreq` first keeps every step inside 32 bits. It loses precision only when `clkfreq` is not a multiple of 1000 (or 1,000,000).

### Resolution

One system clock lasts:

| Clock Freq | 1 clock |
|------------|---------|
| 20 MHz | 50 ns |
| 100 MHz | 10 ns |
| 200 MHz | 5 ns |
| 300 MHz | 3.3 ns |

Spin2 runs as bytecode in the interpreter, and every statement takes many clocks. Delays in the range of tens of nanoseconds are a PASM2 job. We have not measured the Spin2 overhead per statement for this page.

### Execution Time Does Not Need Compensating

If you want a fixed period, you do not need to measure the loop's overhead and take it off the period. Waiting for an absolute target already takes the time the work used out of the wait, as the [jitter-free pattern](#periodic-execution-jitter-free) shows. Subtracting a measured overhead from `period` would make every period too short.

## Anti-Patterns

### Busy Waiting

Both loops below occupy the cog until the time is up. `WAITMS` is a single call, though. The hand-written loop spends interpreter bytecode on every pass, and the loop body would be empty:

```spin2
' WORSE: a polling loop with an empty body
PUB bad_wait(ms) | deadline
  deadline := getms() + ms
  repeat while getms() < deadline
    ' Doing nothing but consuming cycles

' BETTER: one call
PUB good_wait(ms)
  waitms(ms)
```

If the cog has other work, use the non-blocking form shown at the end of this section.

### Ignoring Rollover

```spin2
' WRONG: Fails when counter rolls over
PUB bad_elapsed() : elapsed | start, stop
  start := getct()
  do_work()
  stop := getct()
  if stop > start                ' May be false after rollover!
    return stop - start

' CORRECT: Subtraction handles rollover
PUB good_elapsed() : elapsed | start, stop
  start := getct()
  do_work()
  stop := getct()
  return stop - start            ' Always correct
```

### Drift in Periodic Tasks

```spin2
' WRONG: Drifts over time due to execution time
PUB drifty_periodic()
  repeat
    do_work()
    waitms(100)                  ' 100ms AFTER work completes

' CORRECT: Maintain absolute timing
PUB precise_periodic() | next_time
  next_time := getct()
  repeat
    next_time += clkfreq / 10    ' 100ms interval
    do_work()
    waitct(next_time)            ' Wait until next period
```

### Integer Overflow and Truncation

```spin2
' LIMITED: Truncates when clkfreq is not a multiple of 1_000_000
PUB limited_us_delay(us) : cycles
  cycles := clkfreq / 1_000_000 * us

' WRONG: Reordering to multiply first overflows 32 bits
PUB bad_us_delay(us) : cycles
  cycles := clkfreq * us / 1_000_000    ' At 200 MHz this overflows from us = 11 up

' BETTER: MULDIV64 keeps the full 64-bit product
PUB better_us_delay(us) : cycles
  cycles := muldiv64(clkfreq, us, 1_000_000)

' Or let the library do it
PUB best_us_delay(us)
  waitus(us)                     ' Uses a 64-bit product internally
```

The `$8000_0000` clock limit still applies to anything you pass to `WAITCT`.

### Blocking in Time-Critical Code

```spin2
CON
  SENSOR_WAITING = 1
  SENSOR_READY = 2

' WRONG: Blocks other processing
PUB bad_sensor_read() : value
  request_reading()
  waitms(100)                    ' Blocks everything for 100ms
  return get_reading()

' BETTER: Non-blocking with state machine
VAR
  long sensor_state
  long sensor_deadline

PUB start_sensor_read()
  request_reading()
  sensor_deadline := getms() + 100
  sensor_state := SENSOR_WAITING

PUB check_sensor_read() : ready
  if sensor_state == SENSOR_WAITING
    if getms() >= sensor_deadline
      sensor_state := SENSOR_READY
      ready := TRUE
```

## Summary Tables

### Spin2 Timing Functions

| Function | Parameters | Returns | Description |
|----------|------------|---------|-------------|
| `GETCT()` | - | counter | Get the low 32 bits of the system counter |
| `WAITCT(target)` | target value | - | Wait until the counter has passed the target |
| `POLLCT(target)` | target value | -1 / 0 | -1 (TRUE) if the target has been passed |
| `WAITMS(ms)` | milliseconds | - | Wait the given milliseconds |
| `WAITUS(us)` | microseconds | - | Wait the given microseconds |
| `GETMS()` | - | milliseconds | Milliseconds since boot (wraps at about 49.7 days) |
| `GETSEC()` | - | seconds | Seconds since boot |

### Time Conversions

| From | To | Formula |
|------|-----|---------|
| Milliseconds | Cycles | `clkfreq / 1000 * ms` |
| Microseconds | Cycles | `clkfreq / 1_000_000 * us` |
| Cycles | Milliseconds | `cycles / (clkfreq / 1000)` |
| Cycles | Microseconds | `cycles / (clkfreq / 1_000_000)` |

### Counter Rollover Times

| Clock Frequency | Rollover Period |
|-----------------|-----------------|
| 20 MHz | 214.7 seconds |
| 100 MHz | 42.9 seconds |
| 200 MHz | 21.5 seconds |
| 300 MHz | 14.3 seconds |
| 500 MHz | 8.6 seconds |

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
