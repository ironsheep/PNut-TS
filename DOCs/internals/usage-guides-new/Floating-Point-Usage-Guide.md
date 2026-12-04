# PNut-TS - Floating-Point Usage Guide
A joint project between Chip Gracey and Stephen M Moraco.

![Project Maintenance][maintenance-shield]

[![License][license-shield]](../../../LICENSE)

[![Release][Release-shield]](https://github.com/ironsheep/PNut-TS/releases)

[![GitHub issues][Issues-shield]](https://github.com/ironsheep/PNut-TS/issues)

On this page you'll learn how Spin2 handles IEEE-754 single-precision floats: how to write float constants, the operators and functions that work on them, what the interpreter returns for the awkward cases (divide by zero, overflow, values too big to convert), and when fixed-point is the better tool. The behaviour here was checked against the interpreter source (`src/ext/Spin2_interpreter.spin2`) and the compiler (`src/classes/parseUtils.ts`, `src/classes/spinResolver.ts`). Every example was compiled. The float results shown for constants were produced by the compiler and read from its listing.

## Table of Contents

On this Page:

- [Overview](#overview) - what a float is in Spin2
- [Basic Usage](#basic-usage) - constants, literals, conversions
- [Float Operators](#float-operators) - arithmetic, comparison, math functions
- [IEEE-754 Format](#ieee-754-format) - the bit layout, special values, precision
- [Patterns](#patterns) - conversion, scaling, filtering, PID, interpolation
- [Float vs Fixed-Point](#float-vs-fixed-point) - when each fits
- [Anti-Patterns](#anti-patterns) - what to avoid
- [Summary Tables](#summary-tables) - functions, operators, special results
- [How to Contribute](#how-to-contribute)

Additional pages:

- [Operators Usage Guide](Operators-Usage-Guide.md) - operator precedence and integer operators
- [Timing Operations Usage Guide](Timing-Operations-Usage-Guide.md) - timing for control loops
- [PNut-TS documentation index](../../README.md) - the rest of the documentation

## Overview

Spin2 supports IEEE-754 single-precision (32-bit) floats. There is no floating-point hardware on the P2, so the interpreter does the float arithmetic in software.

**Key Points:**

- A float is stored in 32 bits, the size of a `LONG`.
- The arithmetic runs in interpreter routines, so it is slower than integer math. (We have not measured how much slower for this page.)
- Single precision gives about 7 significant decimal digits.
- Float operators carry a `.` suffix so they can be told apart from the integer operators.
- The operators are `+.` `-.` `*.` `/.`, the comparisons `<.` `>.` `<=.` `>=.` `==.` `<>.`, and a unary `-.`.

## Basic Usage

### Float Constants

A float constant has a decimal point or an exponent. The compiler works float constant expressions out for you. The name `PI` is already built in (`3.14159274`, the float `$40490FDB`), so a constant of your own cannot use it. Declaring `PI = 3.14159` stops with `Expected a unique constant name, "#", or STRUCT (m210)`.

```spin2
CON
  E           = 2.71828
  GRAVITY     = 9.81
  TEMP_SCALE  = 0.0625

VAR
  long temperature                     ' Floats are stored in LONGs

PUB demo()
  temperature := 25.5
  temperature := temperature +. 0.1
```

### Float Literal Syntax

```spin2
CON
  ' Standard decimal notation
  value1 = 3.14159
  value2 = 0.001
  value3 = 100.0

  ' Scientific notation (e or E)
  value4 = 1.0e6                       ' 1,000,000
  value5 = 2.5E-3                      ' 0.0025
  value6 = 6.022e23                    ' Avogadro's number

  ' Negative values
  value7 = -273.15
  value8 = -1.0e-10
```

### Conversion Functions

```spin2
PUB conversion_demo() | int_val, float_val

  ' Integer to float
  int_val := 100
  float_val := float(int_val)          ' 100.0

  ' Float to integer (truncate toward zero)
  float_val := 3.7
  int_val := trunc(float_val)          ' 3

  float_val := -3.7
  int_val := trunc(float_val)          ' -3

  ' Float to integer (round to nearest, halves away from zero)
  float_val := 3.7
  int_val := round(float_val)          ' 4

  float_val := 3.4
  int_val := round(float_val)          ' 3

  float_val := -3.7
  int_val := round(float_val)          ' -4
```

The compiler produced each of these results from the same constants. `FLOAT(100)` is `$42C80000`, `TRUNC(3.7)` is 3, `TRUNC(-3.7)` is -3, `ROUND(3.7)` is 4, `ROUND(3.4)` is 3 and `ROUND(-3.7)` is -4.

**NOTE:** *`TRUNC` and `ROUND` return 0 when the float is `2^31` or larger in magnitude, and for a NaN. They do not clamp to the largest integer. The interpreter tests the exponent and zeroes the result (`round_` in `Spin2_interpreter.spin2`). Check the range first if the input is not under your control.*

## Float Operators

Every float operator has a `.` suffix, so it cannot be mistaken for the integer operator.

### Arithmetic Operators

| Operator | Operation | Example |
|----------|-----------|---------|
| `+.` | Addition | `a +. b` |
| `-.` | Subtraction | `a -. b` |
| `*.` | Multiplication | `a *. b` |
| `/.` | Division | `a /. b` |
| `-.` (unary) | Negation | `-. a` |

```spin2
PUB arithmetic_demo() | a, b, result
  a := 10.5
  b := 3.2

  result := a +. b                     ' 13.7
  result := a -. b                     ' 7.3
  result := a *. b                     ' 33.6
  result := a /. b                     ' 3.28125

  result := -. a                       ' -10.5
```

The compiler gives the same answers for these constants: `$415B3333` (13.7), `$40E9999A` (7.3), `$42066666` (33.6), `$40520000` (3.28125) and `$C1280000` (-10.5). A float shown with more digits than 7 has no more accuracy than the 7.

### Comparison Operators

| Operator | Operation | Returns |
|----------|-----------|---------|
| `<.` | Less than | TRUE (-1) or FALSE (0) |
| `>.` | Greater than | TRUE or FALSE |
| `<=.` | Less or equal | TRUE or FALSE |
| `>=.` | Greater or equal | TRUE or FALSE |
| `==.` | Equal | TRUE or FALSE |
| `<>.` | Not equal | TRUE or FALSE |

Two details come from the interpreter's `frel_` routine. A comparison with a NaN on either side is FALSE, and that includes `<>.`. And `-0.0` compares equal to `0.0`.

```spin2
PUB comparison_demo() | a, b
  a := 3.14
  b := 2.71

  if a >. b
    debug("a is greater")

  if a ==. 3.14
    debug("a equals pi (approximately)")
```

(This one uses `debug`, so compile it with `-d`.)

### Math Functions

| Function | Operation | Example |
|----------|-----------|---------|
| `FABS` | Absolute value | `fabs(a)` |
| `FSQRT` | Square root | `fsqrt(a)` |
| `NAN` | Check for NaN | `nan(a)` |

```spin2
PUB math_demo() | value, result
  value := -5.5
  result := fabs(value)                ' 5.5

  value := 16.0
  result := fsqrt(value)               ' 4.0

  ' Check for invalid result
  if nan(result)
    debug("Result is not a number")
```

`NAN(x)` returns TRUE (-1) when `x` is a NaN and FALSE (0) otherwise. `FSQRT` of a negative number is a NaN, and `FSQRT` of 0 is 0.

### More Float Operations (Spin2 v51)

These need `{Spin2_v51}` or later at the top of the file. Without it they are not known symbols and the line stops with a syntax error such as `Expected end of line (m281)` or `Expected an expression term (m172)`:

| Operator | Operation |
|----------|-----------|
| `a POW b` | `a` raised to the power `b` |
| `LOG2 a` | base-2 logarithm |
| `LOG10 a` | base-10 logarithm |
| `LOG a` | natural logarithm |
| `EXP2 a` | 2 raised to `a` |
| `EXP10 a` | 10 raised to `a` |
| `EXP a` | e raised to `a` |

```spin2
{Spin2_v51}

PUB more_math(a, b) : result
  result := a POW b +. LOG2 a +. LOG10 a +. LOG a
  result := result +. EXP2 a +. EXP10 a +. EXP a
```

The logarithms of a negative number or of zero are NaN (`flog_` in the interpreter).

## IEEE-754 Format

Single-precision floats use 32 bits:

```text
Bit:  31   30-23      22-0
      S    EEEEEEEE   MMMMMMMMMMMMMMMMMMMMMMM
      |    |          |
      |    |          +-- Mantissa (23 bits, implied leading 1)
      |    +------------- Exponent (8 bits, biased by 127)
      +------------------ Sign (0=positive, 1=negative)
```

### Special Values

| Value | Sign | Exponent | Mantissa |
|-------|------|----------|----------|
| +0.0 | 0 | 0 | 0 |
| -0.0 | 1 | 0 | 0 |
| +Infinity | 0 | 255 | 0 |
| -Infinity | 1 | 255 | 0 |
| NaN | X | 255 | Non-zero |

The interpreter itself produces a NaN as `$FFFFFFFF`. It recognises an incoming NaN by any bit pattern above `$7F800000` once the sign is cleared (`unpackf`).

### What the Interpreter Returns for the Awkward Cases

| Case | Result |
|------|--------|
| `x /. 0.0`, for any `x`, including `0.0 /. 0.0` | NaN. The interpreter checks for a zero divisor and does not return an infinity |
| `FSQRT` of a negative | NaN |
| `LOG`, `LOG2` or `LOG10` of zero or a negative | NaN |
| Any arithmetic with a NaN operand | NaN |
| An exponent that would be greater than 255 (overflow) | NaN. A result of exactly 2^128 comes back as the infinity pattern |
| A result too small for the format | 0, after passing through the small (denormal) range |

So a divide by zero, or an overflow, shows up as a NaN and you test for it with `NAN()`. Do not wait for an infinity to appear.

### Constant Expressions Are Checked at Compile Time

A `CON` expression is worked out by the compiler, not the interpreter, and the compiler refuses the cases that would give a NaN. Each of these one-line constants stops the compile:

| Constant expression | Error |
|---------------------|-------|
| `5.0 /. 0.0` or `0.0 /. 0.0` | `Floating-point overflow (m342)` |
| `1.0e30 *. 1.0e30` | `Floating-point overflow (m342)` |
| `TRUNC(3.0e9)` | `Floating-point overflow (m344)` |
| `FSQRT(-1.0)` | `Floating-point constant must be positive` |

```spin2
CON
  BAD = 5.0 /. 0.0                     ' stops the compile with Floating-point overflow (m342)
```

An underflow is not an error: `1.0e-30 *. 1.0e-30` compiles to 0.0.

### Precision Limits

- **Range:** about 1.2e-38 to 3.4e38 for normal values
- **Precision:** about 7 significant decimal digits
- **Smallest step near 1.0:** about 1.2e-7 (`2^-23`)

The compiler turns a literal into a float within one step of it, and values closer together than that step can become the same float. PNut v55 produces the same bits as PNut-TS for the literals shown here, so what follows holds for both compilers. These pairs came out with identical bits:

```spin2
CON
  ' 1.00000002 is closer to 1.0 than to the next float, so it is stored as 1.0
  value1 = 1.0
  value2 = 1.00000002

  ' Precision degrades at larger magnitudes: 16,777,217 is not a float
  large1 = 16777216.0
  large2 = 16777217.0     ' halfway between two floats; stored as 16,777,218.0

  ' An increment smaller than the step at that size is lost
  big     = 1.0e7
  big_inc = 1.0e7 +. 0.001
```

`value1` and `value2` both compile to `$3F800000`, and `big` and `big_inc` both compile to `$4B189680`. `large1` compiles to `$4B800000`. `large2` sits exactly halfway between that and the next float, and the compiler stores it as `$4B800001` (16,777,218.0), so 16,777,217 is still not represented. The values `1.0000001` and `1.0000002` are one and two steps above 1.0 (`$3F800001` and `$3F800002`), so they stay different.

The conversion is not round-to-nearest. A decimal float literal can come out one step (1 ulp) above or below the nearest single. `1.00000005` is just below the halfway point between 1.0 and the next float, and it still compiles to `$3F800001`, one step above 1.0 where round-to-nearest gives `$3F800000`. Some values come out one step low: `3.14159` is `$40490FCF`, where the nearest single is `$40490FD0`.

The same value written two ways can also differ, because a trailing zero counts as a digit:

| Literal | Bits | Note |
|---------|------|------|
| `2.9` | `$4039999A` | the nearest single |
| `2.90` | `$40399999` | the same value, one step lower |
| `0.001` | `$3A83126F` | the nearest single |
| `0.0010` | `$3A83126E` | the same value, one step lower |
| `1.0e-3` | `$3A83126E` | the same value again |

A test such as `x ==. 2.9` can then be false for an `x` that was written as `2.90` somewhere else. Where the exact bits matter, write the long in hex, for example `$4039999A`, and the literal's spelling stops mattering.

## Patterns

The methods below pass floats in ordinary `LONG` parameters. The caller decides what bits they hold.

### Temperature Conversion

```spin2
PUB celsius_to_fahrenheit(celsius) : fahrenheit
  '' Convert Celsius to Fahrenheit

  fahrenheit := celsius *. 1.8 +. 32.0

PUB fahrenheit_to_celsius(fahrenheit) : celsius
  '' Convert Fahrenheit to Celsius

  celsius := (fahrenheit -. 32.0) /. 1.8
```

`*.` binds tighter than `+.`, so the first one is `(celsius *. 1.8) +. 32.0`. For 100.0 the constants give 212.0 (`$43540000`).

### Sensor Scaling

`read_adc()` stands for your own ADC read.

```spin2
CON
  ADC_MAX       = 4095                 ' 12-bit ADC
  VOLTAGE_REF   = 3.3                  ' Reference voltage
  SCALE_FACTOR  = 0.0625               ' Sensor scaling

PUB read_voltage() : voltage | raw
  '' Read ADC and convert to voltage

  raw := read_adc()
  voltage := float(raw) *. VOLTAGE_REF /. float(ADC_MAX)

PUB read_temperature() : temp_c | voltage
  '' Read temperature sensor

  voltage := read_voltage()
  temp_c := (voltage -. 0.5) /. SCALE_FACTOR
```

### Distance Calculation

```spin2
PUB distance(x1, y1, x2, y2) : dist | dx, dy
  '' Calculate distance between two points (all values are floats)

  dx := x2 -. x1
  dy := y2 -. y1
  dist := fsqrt(dx *. dx +. dy *. dy)
```

### Angle Calculations

Use the built-in `PI` and let the compiler work the factors out:

```spin2
CON
  DEG_TO_RAD = PI /. 180.0             ' about 0.01745329
  RAD_TO_DEG = 180.0 /. PI             ' about 57.29578

PUB degrees_to_radians(degrees) : radians
  radians := degrees *. DEG_TO_RAD

PUB radians_to_degrees(radians) : degrees
  degrees := radians *. RAD_TO_DEG

PUB circumference(radius) : circ
  circ := 2.0 *. PI *. radius

PUB area_circle(radius) : area
  area := PI *. radius *. radius
```

### Moving Average Filter

```spin2
CON
  ALPHA = 0.1                          ' Filter coefficient (0-1)

VAR
  long filtered_value
  long first_sample

PUB init_filter()
  first_sample := TRUE

PUB filter(new_sample) : result
  '' Exponential moving average filter

  if first_sample
    filtered_value := float(new_sample)
    first_sample := FALSE
  else
    ' filtered = alpha * new + (1-alpha) * filtered
    filtered_value := ALPHA *. float(new_sample) +. (1.0 -. ALPHA) *. filtered_value

  result := round(filtered_value)
```

### PID Controller

```spin2
CON
  KP = 1.0                             ' Proportional gain
  KI = 0.1                             ' Integral gain
  KD = 0.05                            ' Derivative gain
  DT = 0.01                            ' Time step (seconds)

VAR
  long integral
  long prev_error

PUB init_pid()
  integral := 0.0
  prev_error := 0.0

PUB pid_update(setpoint, measured) : output | error, derivative
  '' Calculate PID controller output

  error := setpoint -. measured

  ' Integral term
  integral := integral +. error *. DT

  ' Derivative term
  derivative := (error -. prev_error) /. DT
  prev_error := error

  ' PID output
  output := KP *. error +. KI *. integral +. KD *. derivative
```

### Linear Interpolation

```spin2
PUB lerp(a, b, t) : result
  '' Linear interpolation: a + (b-a)*t
  '' t=0.0 returns a, t=1.0 returns b

  result := a +. (b -. a) *. t

PUB map_range(value, in_min, in_max, out_min, out_max) : result
  '' Map value from one range to another

  result := (value -. in_min) /. (in_max -. in_min)
  result := result *. (out_max -. out_min) +. out_min
```

## Float vs Fixed-Point

### When to Use Float

- sensor data with decimal values
- scientific calculations
- when precision matters more than speed
- complex formulas (easier to read and write)

### When to Use Fixed-Point

- time-critical code
- PASM routines
- simple scaling operations
- when you control the value range

### Fixed-Point Example

Spin2's `>>` is a logical shift: it fills with zeros, so it does not keep the sign. Use `SAR` for a signed shift. And `a * b` keeps only the low 32 bits of the product. The product of two 16.16 numbers has 32 fraction bits, so it overflows for almost any pair you would use (1.5 times 1.5 needs 34 bits). `MULDIV64` keeps the 64-bit product and divides it down. It is an unsigned operation, so the multiply and divide below are for non-negative values:

```spin2
CON
  ' Fixed-point with 16.16 format
  FIXED_ONE = $0001_0000               ' 1.0 in fixed-point
  FIXED_HALF = $0000_8000              ' 0.5 in fixed-point

PUB fixed_multiply(a, b) : result
  '' Multiply two non-negative 16.16 fixed-point numbers

  result := muldiv64(a, b, FIXED_ONE)

PUB fixed_divide(a, b) : result
  '' Divide two non-negative 16.16 fixed-point numbers

  result := muldiv64(a, FIXED_ONE, b)

PUB int_to_fixed(value) : fixed
  '' Convert integer to 16.16 fixed-point

  fixed := value << 16

PUB fixed_to_int(fixed) : value
  '' Convert 16.16 fixed-point to integer (rounds toward minus infinity)

  value := fixed SAR 16
```

### Performance Comparison

A float operation is one interpreter routine (`fadd_`, `fmul_`, `fdiv_`, `fsqrt_`) that unpacks the operands, does the work and repacks the result. An integer operation is a single bytecode. Fixed-point does its work with integer bytecodes, plus one `MULDIV64` where a product needs its full width. We have not measured the cycle counts, so this page gives no table of them. Time your own loop (see the [Timing Operations Usage Guide](Timing-Operations-Usage-Guide.md)) before you decide on speed.

## Anti-Patterns

### Float Equality Comparison

```spin2
CON
  EPSILON = 0.00001

PUB float_equals(a, b) : equal
  equal := fabs(a -. b) <. EPSILON

PUB demo(result)
  ' WRONG: Direct equality comparison of a computed value
  if result ==. 0.0
    handle_zero()

  ' CORRECT: Compare with tolerance
  if float_equals(result, 0.0)
    handle_zero()
```

### Accumulating Float Errors

`samples` is a pointer to a table of float longs, so the elements are read with `long[samples][i]`.

```spin2
VAR
  long sum

' WRONG: Accumulating small values loses precision
PUB bad_accumulate(samples, count) | i
  sum := 0.0
  repeat i from 0 to count - 1
    sum := sum +. long[samples][i]     ' Error grows with each addition
```

```spin2
VAR
  long sum, compensation

' BETTER: Kahan summation for better precision
PUB kahan_sum(samples, count) | i, y, t
  sum := 0.0
  compensation := 0.0
  repeat i from 0 to count - 1
    y := long[samples][i] -. compensation
    t := sum +. y
    compensation := (t -. sum) -. y
    sum := t
```

### Unnecessary Float Conversion

```spin2
' WRONG: Converting when not needed
PUB bad_scale(value) : result
  result := round(float(value) *. 2.0)

' CORRECT: Use integer math when possible
PUB good_scale(value) : result
  result := value * 2
```

### Float in Tight Loops

```spin2
' WRONG: Float in time-critical loop
PUB bad_loop() : sum | i
  sum := 0.0
  repeat i from 0 to 999
    sum := sum +. float(i)             ' Slow!

' CORRECT: Use integer math, convert once
PUB good_loop() : r | i, sum
  sum := 0
  repeat i from 0 to 999
    sum += i
  return float(sum)                    ' Convert once at end
```

### Mixing Float and Integer Operations

```spin2
' WRONG: Missing float operator
PUB bad_mix(a, b, c) : result
  result := a +. b * c                 ' Integer multiply, then float add!

' CORRECT: Consistent float operators
PUB good_mix(a, b, c) : result
  result := a +. b *. c
```

### Ignoring NaN Results

```spin2
' WRONG: Assumes all operations succeed
PUB bad_root(value) : result
  result := fsqrt(value)
  use_result(result)

' CORRECT: Check for invalid results
PUB good_root(value) : result
  result := fsqrt(value)
  if nan(result)
    handle_error()
  else
    use_result(result)
```

### Loss of Precision in Large Values

```spin2
CON
  LARGE_VALUE = 1.0e7
  SMALL_INCREMENT = 0.001

' WRONG: Adding small value to large value
PUB bad_increment(value) : result
  result := value +. SMALL_INCREMENT   ' With value = LARGE_VALUE the increment is lost

' CORRECT: Track accumulated small values separately
VAR
  long large_part
  long small_part

PUB good_increment()
  small_part := small_part +. SMALL_INCREMENT
  if small_part >=. 1.0
    large_part := large_part +. 1.0
    small_part := small_part -. 1.0
```

## Summary Tables

### Conversion Functions

| Function | Input | Output | Description |
|----------|-------|--------|-------------|
| `FLOAT(x)` | Integer | Float | Convert to float |
| `TRUNC(x)` | Float | Integer | Truncate toward zero (0 at 2^31 and above) |
| `ROUND(x)` | Float | Integer | Round to nearest, halves away from zero (0 at 2^31 and above) |

### Float Operators

| Operator | Operation | Notes |
|----------|-----------|-------|
| `+.` | Addition | |
| `-.` | Subtraction | |
| `*.` | Multiplication | |
| `/.` | Division | A zero divisor gives NaN |
| `-.` | Negation (unary) | |
| `<.` | Less than | Returns TRUE/FALSE |
| `>.` | Greater than | Returns TRUE/FALSE |
| `<=.` | Less or equal | Returns TRUE/FALSE |
| `>=.` | Greater or equal | Returns TRUE/FALSE |
| `==.` | Equal | Returns TRUE/FALSE |
| `<>.` | Not equal | Returns TRUE/FALSE (FALSE if either side is NaN) |

### Float Functions

| Function | Description | Returns |
|----------|-------------|---------|
| `FABS(x)` | Absolute value | Float |
| `FSQRT(x)` | Square root | Float (NaN if x < 0) |
| `NAN(x)` | Check for Not-a-Number | TRUE/FALSE |

### Special Results from the Interpreter

| Condition | Result |
|-----------|--------|
| 0.0 / 0.0 | NaN |
| x / 0.0 (x not 0) | NaN |
| FSQRT of a negative | NaN |
| Overflow | NaN |
| Underflow | 0 |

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
