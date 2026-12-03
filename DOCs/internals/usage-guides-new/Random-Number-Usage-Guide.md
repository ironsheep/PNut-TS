# PNut-TS - Random Number Usage Guide
A joint project between Chip Gracey and Stephen M Moraco.

![Project Maintenance][maintenance-shield]

[![License][license-shield]](../../../LICENSE)

[![Release][Release-shield]](https://github.com/ironsheep/PNut-TS/releases)

[![GitHub issues][Issues-shield]](https://github.com/ironsheep/PNut-TS/issues)

On this page you'll learn the two ways a P2 program gets random numbers, `GETRND()` and the `??` operator, when to pick each, and how to turn a random long into a range, a percentage, a float or a shuffle. Every example was compiled with PNut-TS. The behavior of the generators themselves (`GETRND`, `XORO32`) is silicon behavior described in the P2 documentation, and the text says where a claim rests on that.

## Table of Contents

On this Page:

- [Overview](#overview) - the two generators and how they differ
- [Basic Usage](#basic-usage) - `GETRND()` and `??`
- [Random Range Patterns](#random-range-patterns) - integers, percentages and floats
- [PRNG Seeding](#prng-seeding) - from `GETRND()`, fixed, or from the counter
- [Patterns](#patterns) - selection, weights, shuffles, noise, ids, walks, Monte Carlo
- [GETRND Compared with ??](#getrnd-compared-with-) - what each one is for
- [The ?? Operator and XORO32](#the--operator-and-xoro32) - the state, the zero trap and the PASM2 instruction
- [Anti-Patterns](#anti-patterns) - bias, zero seeds, reseeding
- [Summary Tables](#summary-tables) - functions, patterns and seeding
- [How to Contribute](#how-to-contribute)

Additional pages:

- [Operators Usage Guide](Operators-Usage-Guide.md) - `??` and the unsigned operators
- [Floating-Point Usage Guide](Floating-Point-Usage-Guide.md) - the float operators the float examples use
- [PNut-TS documentation index](../../README.md) - the rest of the documentation

## Overview

The P2 offers three ways to get random values:

- **GETRND()** returns a 32-bit value from the chip's own pseudo-random generator, which runs continuously and was seeded at start-up from thermal noise. It needs no seed and you cannot make it repeat.
- **??** is the pseudo-random operator. `??variable` iterates a long variable you own as the generator state, and returns the new pseudo-random value. The same starting state always gives the same sequence.
- **XORO32** is the PASM2 instruction behind `??`.

Both generators are pseudo-random, and this page makes no claim that either suits cryptography. The practical difference is repeatability: use `GETRND()` when each run should differ, and `??` when you want to replay a sequence.

## Basic Usage

### GETRND

```spin2
CON
  LED_PIN = 56

PUB get_random() : value
  '' Get a random 32-bit value

  value := getrnd()

PUB random_pin_state()
  '' Set a pin to a random state

  pinwrite(LED_PIN, getrnd() & 1)

PUB main()
  random_pin_state()
```

`GETRND()` takes no seed and returns the full 32-bit range.

### The ?? Operator

```spin2
VAR
  long seed

PUB init_random()
  '' Seed the generator from GETRND, never with zero

  seed := getrnd()
  if seed == 0
    seed := 1

PUB get_prng_random() : value
  '' Get the next value (updates seed)

  value := ??seed

PUB main()
  init_random()
  get_prng_random()
```

`??seed` does three things:

- iterates the XORO32 generator using `seed` as its state
- stores the new state back in `seed`
- returns the pseudo-random value

## Random Range Patterns

### Random Integer in a Range

```spin2
PUB random_range(min_val, max_val) : value
  '' Return a random integer in [min_val, max_val], both included

  value := (getrnd() +// (max_val - min_val + 1)) + min_val

PUB random_0_to_n(n) : value
  '' Return a random integer in [0, n-1]

  value := getrnd() +// n

PUB main()
  random_range(5, 10)
  random_0_to_n(6)
```

**NOTE:** *`+//` is the unsigned divide that returns the remainder. A random long can have its top bit set, and the signed `//` then gives a negative remainder, so use `+//` to limit the range.*

### Random Percentage

```spin2
PUB random_percent() : percent
  '' Return a random value 0 to 100

  percent := getrnd() +// 101

PUB chance(percent) : result
  '' Return TRUE with the given probability (0 to 100)

  result := (getrnd() +// 100) < percent

PUB main()
  random_percent()
  chance(25)
```

### Random Float from 0.0 up to 1.0

`FLOAT()` converts a long as a signed number, so `float(getrnd())` is negative half the time. Take 24 random bits instead. A float has 24 bits of precision, so every value is exact and the result is never 1.0:

```spin2
PUB random_float() : value
  '' Return a random float in [0.0, 1.0)

  value := float(getrnd() >> 8) /. 16777216.0

PUB random_float_range(min_val, max_val) : value
  '' Return a random float in [min_val, max_val)

  value := random_float() *. (max_val -. min_val) +. min_val

PUB main()
  random_float()
  random_float_range(2.0, 5.0)
```

## PRNG Seeding

### Seeding from GETRND

```spin2
VAR
  long prng_state

PUB seed_prng()
  '' Seed the generator from GETRND

  prng_state := getrnd()
  if prng_state == 0                   ' a zero state never changes
    prng_state := 1

PUB next_random() : value
  value := ??prng_state

PUB main()
  seed_prng()
  next_random()
```

### Fixed Seed (Reproducible)

```spin2
CON
  FIXED_SEED = $DEADBEEF

VAR
  long prng_state

PUB seed_reproducible()
  '' Seed for a reproducible sequence (testing, debugging)

  prng_state := FIXED_SEED

PUB test_prng_sequence() | i, value
  '' Generate the same sequence every time

  seed_reproducible()
  repeat i from 0 to 9
    value := ??prng_state
    debug("Random[", udec(i), "] = ", uhex(value))

PUB main()
  test_prng_sequence()
```

### Seeding from the System Counter

```spin2
VAR
  long prng_state

PUB seed_from_time()
  '' Seed from the system counter: varies with when you call it, so it is a weaker seed than GETRND

  prng_state := getct()
  if prng_state == 0
    prng_state := 1

PUB main()
  seed_from_time()
```

## Patterns

### Random Selection

```spin2
PUB random_element(array_ptr, count) : value
  '' Select a random element from a long array

  value := long[array_ptr][getrnd() +// count]

PUB random_char(str_ptr) : ch
  '' Select a random character from a string

  ch := byte[str_ptr][getrnd() +// strsize(str_ptr)]

PUB main()
  random_char(string("abcdef"))
```

### Weighted Random

```spin2
CON
  ' Cumulative weights (must be sorted ascending)
  WEIGHT_COMMON   = 70                 ' 70% chance
  WEIGHT_UNCOMMON = 90                 ' 20% chance (90-70)
  WEIGHT_RARE     = 100                ' 10% chance (100-90)

  CATEGORY_COMMON   = 0
  CATEGORY_UNCOMMON = 1
  CATEGORY_RARE     = 2

PUB weighted_random() : result | roll
  '' Return a weighted random category

  roll := getrnd() +// 100
  if roll < WEIGHT_COMMON
    result := CATEGORY_COMMON
  elseif roll < WEIGHT_UNCOMMON
    result := CATEGORY_UNCOMMON
  else
    result := CATEGORY_RARE

PUB main()
  weighted_random()
```

### Array Shuffle (Fisher-Yates)

```spin2
PUB shuffle(array_ptr, count) | i, j, temp
  '' Shuffle a long array in place using the Fisher-Yates algorithm

  repeat i from count - 1 to 1
    j := getrnd() +// (i + 1)          ' random index 0..i
    temp := long[array_ptr][i]         ' swap the elements
    long[array_ptr][i] := long[array_ptr][j]
    long[array_ptr][j] := temp

PUB main()
  shuffle(@deck, 4)

DAT
deck    long    1, 2, 3, 4
```

### Noise Generation

The top byte of a `??` result is a convenient 8-bit sample:

```spin2
VAR
  long noise_state

PUB init_noise(seed)
  '' Initialize the noise generator

  noise_state := seed
  if noise_state == 0
    noise_state := 1

PUB white_noise() : sample
  '' Generate a white noise sample (-128 to 127)

  sample := (??noise_state >> 24) - 128

PUB noise_byte() : sample
  '' Generate a noise byte (0 to 255)

  sample := ??noise_state >> 24

PUB main()
  init_noise($1234_5678)
  white_noise()
  noise_byte()
```

### Random Identifiers

```spin2
PUB generate_id_bits(buffer_ptr) | i
  '' Fill 16 bytes with random bits

  repeat i from 0 to 3
    long[buffer_ptr][i] := getrnd()

PUB generate_session_id() : id
  '' A random session identifier

  id := getrnd()

PUB main()
  generate_id_bits(@idbuf)
  generate_session_id()

DAT
idbuf   long    0[4]
```

Random bits make a collision unlikely, and nothing here guarantees uniqueness. If two ids must never match, check them against the ids already issued. These are not RFC 4122 UUIDs either, which fix some bits to mark their version.

### Random Walk

```spin2
VAR
  long position

PUB init_walk(start)
  position := start

PUB random_walk(step_size) : new_pos
  '' Move up or down by step_size at random

  if getrnd() & 1
    position += step_size
  else
    position -= step_size
  new_pos := position

PUB main()
  init_walk(100)
  random_walk(5)
```

### Monte Carlo Simulation

```spin2
PUB estimate_pi(iterations) : pi_estimate | i, x, y, inside
  '' Estimate pi by sampling points in the unit square

  inside := 0
  repeat i from 0 to iterations - 1
    x := random_float()
    y := random_float()
    if (x *. x +. y *. y) <. 1.0
      inside++

  pi_estimate := float(inside) *. 4.0 /. float(iterations)

PUB random_float() : value
  value := float(getrnd() >> 8) /. 16777216.0

PUB main()
  estimate_pi(1000)
```

## GETRND Compared with ??

| Aspect | `GETRND()` | `??` |
|--------|------------|------|
| What it is | the chip's pseudo-random generator, seeded from thermal noise at start-up | the XORO32 generator, iterating a state variable you own |
| State | none for you to keep | one long per generator |
| Repeatable | no | yes: the same starting state gives the same sequence |
| Seed | none | a non-zero long |
| Cost | `GETRND` is a 2-clock instruction | `XORO32` is a 2-clock instruction |
| Use for | values that should differ on every run | simulations and tests that must replay |

The two Spin2 forms differ only in the bytecode work around the instruction, which this page has not measured, so neither is claimed faster.

### When to Use GETRND

- Values that should differ from run to run: delays, jitter, dice in a game
- The initial seed for a `??` generator
- Anything where you do not want to carry a state variable

### When to Use ??

- Simulations and tests that must be reproducible
- A sequence you want several parts of a program to share or replay
- Several independent generators: give each its own state variable

## The ?? Operator and XORO32

`??variable` runs the PASM2 `XORO32` instruction on the variable. According to the P2 documentation, the state is the whole 32-bit long, the instruction iterates it with the xoroshiro32+ algorithm, and the result is a separate value that is returned while the new state goes back into the variable.

What matters when you use it:

- **A zero state never leaves zero.** The result is 0 forever. Seed with a non-zero value.
- **The same starting state gives the same sequence.** That is the point of `??`.
- **The result is a full long.** Results recorded on silicon had bits set in bits 31 to 24, so `??state >> 24` gives a byte.
- **The state is only 32 bits**, so the whole sequence is determined by one long.

In PASM2 the result replaces the source operand of the instruction that follows `XORO32`, and the new state is left in the register you named:

```spin2
DAT
            org     0
rnd_demo    getrnd  seed                    ' seed from the chip's generator
            cmp     seed, #0    wz
    if_z    mov     seed, #1                ' never leave the seed at zero
            xoro32  seed                    ' iterate: new state goes into seed
            mov     result, seed            ' this S operand is replaced by the XORO32 result
            jmp     #$

seed        long    0
result      long    0

PUB main()
  waitms(1)
```

The exact constants of the algorithm are not published in the P2 documentation, so this page gives none.

## Anti-Patterns

### Modulo Bias

```spin2
' WRONG: signed remainder, so a negative random long gives a negative result
PUB bad_range() : value
  value := getrnd() // 10                ' -9 to 9

' BETTER: unsigned remainder, 0 to 9
PUB good_range() : value
  value := getrnd() +// 10

PUB main()
  bad_range()
  good_range()
```

Even `+//` has a very small bias when the range does not divide 2^32 evenly: the lowest `2^32 mod n` results come up once more than the rest. For `n` far below 2^32 the effect is far too small to notice. If you must remove it, discard the values that fall in the incomplete last block:

```spin2
PUB unbiased_random(max_val) : value | excess
  '' Return a random integer in [0, max_val-1] with no bias

  excess := (($FFFF_FFFF +// max_val) + 1) +// max_val   ' 2^32 mod max_val
  repeat
    value := getrnd()
  while excess <> 0 and value +>= -excess                ' reject the incomplete block
  value := value +// max_val

PUB main()
  unbiased_random(1000)
```

### Zero Seed

```spin2
' WRONG: a zero state produces zero forever
VAR
  long state

PUB bad_init()
  state := 0                           ' ??state returns 0 every time

' CORRECT: make sure the seed is non-zero
PUB good_init()
  state := getrnd()
  if state == 0
    state := 1

PUB main()
  bad_init()
  good_init()
```

### Not Seeding the Generator

```spin2
' WRONG: VAR longs start at zero, so this returns 0 every time
VAR
  long prng

PUB bad_random() : value
  value := ??prng

' CORRECT: always seed first
PUB init()
  prng := getrnd()
  if prng == 0
    prng := 1

PUB main()
  init()
  bad_random()
```

### Reseeding Too Often

```spin2
' WRONG: reseeding on every call throws the generator away
VAR
  long seed

PUB bad_random() : value
  seed := getrnd()
  value := ??seed

' CORRECT: seed once, then iterate
VAR
  long initialized
  long state

PUB random() : value
  if not initialized
    state := getrnd()
    if state == 0
      state := 1
    initialized := TRUE
  value := ??state

PUB main()
  bad_random()
  random()
```

## Summary Tables

### Random Functions

| Function | Source | Returns | Use case |
|----------|--------|---------|----------|
| `GETRND()` | the chip's generator | 32-bit value | values that differ every run |
| `??var` | XORO32 state in `var` | 32-bit value | reproducible sequences |
| `XORO32` | PASM2 instruction | result in the next instruction's S | assembly code |

### Common Patterns

| Pattern | Implementation |
|---------|----------------|
| Range [0, n-1] | `getrnd() +// n` |
| Range [min, max] | `(getrnd() +// (max-min+1)) + min` |
| Boolean (50%) | `getrnd() & 1` |
| Percent chance | `(getrnd() +// 100) < percent` |
| Float [0, 1) | `float(getrnd() >> 8) /. 16777216.0` |

### Seeding Strategies

| Strategy | Code | Use case |
|----------|------|----------|
| Chip generator | `state := getrnd()` | each run differs |
| Fixed seed | `state := $DEADBEEF` | testing |
| Counter | `state := getct()` | quick and weak |

Whichever way you seed, replace a zero with 1.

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
