# PNut-TS - Operators Usage Guide
A joint project between Chip Gracey and Stephen M Moraco.

![Project Maintenance][maintenance-shield]

[![License][license-shield]](../../../LICENSE)

[![Release][Release-shield]](https://github.com/ironsheep/PNut-TS/releases)

[![GitHub issues][Issues-shield]](https://github.com/ironsheep/PNut-TS/issues)

On this page you'll learn what each Spin2 operator does, how tightly each one binds, and which assignment forms exist. The precedence levels and the assignment rules come straight from the compiler's operator table (`src/classes/parseUtils.ts`). Every value quoted for an integer operator was produced by compiling a `CON` expression into a `DAT` table with PNut-TS and reading the value back from the listing. Run-time behavior comes from the interpreter source (`src/ext/Spin2_interpreter.spin2`) and is marked as such. We have not run these examples on a P2.

## Table of Contents

On this Page:

- [Operator Precedence](#operator-precedence) - the 15 levels and how equal levels group
- [Arithmetic](#arithmetic) - add, divide, remainder, scale, fractions
- [Comparison](#comparison) - signed, unsigned and three-way
- [Logical Operators](#logical-operators) - `AND`, `OR`, `XOR`, `NOT` and their symbols
- [Bitwise Operators](#bitwise-operators) - masks, shifts, rotates, reverse, extend
- [Unary Functions](#unary-functions) - `ENCOD`, `DECOD`, `BMASK`, `ONES`, `ABS`, `SQRT`, `QLOG`, `QEXP`
- [Limit and Pin-Field Operators](#limit-and-pin-field-operators) - `#>`, `<#`, `ADDBITS`, `ADDPINS`
- [Assignment](#assignment) - `:=`, multiple assignment, compound forms, `\` exchange
- [Post-Operators on a Variable](#post-operators-on-a-variable) - `++`, `--`, `~`, `~~`, `!`, `!!`
- [Random Numbers](#random-numbers) - `??` and `GETRND()`
- [Address and Field Operators](#address-and-field-operators) - `@`, `@@`, `^@`, `..`, `.[ ]`
- [Ternary](#ternary) - `? :`
- [Floating-Point Operators](#floating-point-operators) - the `.` forms
- [Patterns](#patterns) - division, bit manipulation, clamping, powers of two
- [Common Mistakes](#common-mistakes) - what to write instead
- [Summary Tables](#summary-tables) - one line per operator
- [Error Messages](#error-messages) - the exact text
- [How to Contribute](#how-to-contribute)

Additional pages:

- [Control Flow Usage Guide](Control-Flow-Usage-Guide.md) - `IF`, `CASE` and `REPEAT` with these operators as conditions
- [Floating-Point Usage Guide](Floating-Point-Usage-Guide.md) - float operator details
- [Lookup Table Usage Guide](Lookup-Table-Usage-Guide.md) - `LOOKUP` and `LOOKDOWN` with `..`
- [Random Number Usage Guide](Random-Number-Usage-Guide.md) - `??` and `GETRND()` in depth
- [Addressing Usage Guide](../usage-guides/Addressing-Usage-Guide.md) - `@`, `@@` and `^@` in depth
- [FIELD Operator Usage Guide](../usage-guides/FIELD-Operator-Usage-Guide.md) - field pointers made with `^@`
- [Porting Guide](../../../Porting.md) - what PNut-TS accepts that PNut does not
- [PNut-TS documentation index](../../README.md) - the rest of the documentation

## Operator Precedence

There are 15 levels, numbered 0 to 14. A lower number binds tighter and is evaluated first. Operators on the same level group left to right: `10 - 3 - 2` is 5, and `5 <# 3 #> 4` is `(5 <# 3) #> 4`, which is 4.

| Level | Operators | What they are |
|-------|-----------|---------------|
| 0 | `!` `-` `ABS` `ENCOD` `DECOD` `BMASK` `ONES` `SQRT` `QLOG` `QEXP` | unary |
| 1 | `>>` `<<` `SAR` `ROR` `ROL` `REV` `ZEROX` `SIGNX` | shift, rotate, reverse, extend |
| 2 | `&` | bitwise AND |
| 3 | `^` | bitwise XOR |
| 4 | `\|` | bitwise OR |
| 5 | `*` `/` `+/` `//` `+//` `SCA` `SCAS` `FRAC` | multiply, divide, scale |
| 6 | `+` `-` | add, subtract |
| 7 | `#>` `<#` | limit minimum, limit maximum |
| 8 | `ADDBITS` `ADDPINS` | pin-field builders |
| 9 | `<` `+<` `<=` `+<=` `==` `<>` `>=` `+>=` `>` `+>` `<=>` | comparison |
| 10 | `!!` `NOT` | logical NOT |
| 11 | `&&` `AND` | logical AND |
| 12 | `^^` `XOR` | logical XOR |
| 13 | `\|\|` `OR` | logical OR |
| 14 | `? :` | ternary |

The float operators sit on the level of their integer twin: `*.` and `/.` on 5, `+.` and `-.` on 6, the float comparisons on 9. `POW` (needs `{Spin2_v51}`) is on level 6.

**NOTE:** *Two places where Spin2 differs from C. `&`, `^` and `|` bind tighter than the comparisons, so `flags & MASK == EXPECTED` masks first and then compares. And `NOT` is on level 10, below the comparisons, so `NOT a > b` means `NOT (a > b)`.*

Each line below is a constant expression checked by compiling it. The comments give the value PNut-TS computed.

```spin2
CON
  P1 = 2 + 3 * 4               ' 14
  P2 = (2 + 3) * 4             ' 20
  P3 = 2 << 2 + 1              ' 9, the shift binds tighter: (2 << 2) + 1
  P4 = $F0 & $FF == $F0        ' -1 (true), the & binds tighter: ($F0 & $FF) == $F0
  P5 = NOT 3 > 5               ' -1 (true), NOT (3 > 5)
  P6 = 1 | 2 & 3               ' 3, the & binds tighter
  P7 = 1 OR 0 AND 0            ' -1 (true), AND binds tighter than OR
  P8 = 5 > 3 == 1              ' 0 (false), same level: (5 > 3) == 1 is -1 == 1
  P9 = 1 ? 2 : 0 ? 3 : 4       ' 2, a chain groups to the right
  Q1 = ABS -5 + 1              ' 6, ABS binds tighter than +
  Q2 = 1 + 2 ADDBITS 1         ' $23, ADDBITS binds looser than +: (1 + 2) ADDBITS 1
```

## Arithmetic

```spin2
PUB calculate() | a, b, result
  a := 100
  b := 7

  result := a + b              ' 107
  result := a - b              ' 93
  result := a * b              ' 700
  result := a / b              ' 14, signed divide
  result := a // b             ' 2, signed remainder
```

### Signed and unsigned divide

`/` and `//` are signed. `/` truncates toward zero. `//` gives a remainder with the sign of the first operand. `+/` and `+//` treat both operands as unsigned 32-bit values.

| Expression | Value |
|------------|-------|
| `100 / 7` | 14 |
| `-100 / 7` | -14 |
| `100 // 7` | 2 |
| `-100 // 7` | -2 |
| `-7 // 2` | -1 |
| `7 // -2` | 1 |
| `-100 +/ 7` | 613566742 (that is 4294967196 / 7) |
| `-100 +// 7` | 2 |

Use `+/` and `+//` for addresses, pixel values and other quantities that are never negative.

### SCA, SCAS and FRAC

These work on fixed-point values.

| Operator | Result | Example |
|----------|--------|---------|
| `a SCA b` | `(a * b) >> 32`, unsigned | `$4000_0000 SCA 100` is 25: scaling by 0.25 |
| `a SCAS b` | `(a * b) >> 30`, signed | `-$4000_0000 SCAS 100` is -100: scaling by -1.0 |
| `a FRAC b` | `(a << 32) / b`, unsigned | `1 FRAC 3` is `$5555_5555` |

`SCA` and `SCAS` use different scales because their fixed-point formats differ: `$4000_0000` is 0.25 to `SCA` and 1.0 to `SCAS`. `FRAC` needs `a` below `b`, or the quotient does not fit. A constant `5 FRAC 3` stops with `Division overflow`.

```spin2
PUB scale_sensor(raw_value) : quarter | half_scale
  quarter := raw_value SCA $4000_0000    ' raw_value * 0.25
  half_scale := raw_value SCA $8000_0000 ' raw_value * 0.5

PUB fraction(numerator, denominator) : q
  q := numerator FRAC denominator        ' numerator / denominator as a 0.32 fraction
```

## Comparison

Comparisons return -1 for true and 0 for false.

| Operator | Meaning | Unsigned form |
|----------|---------|---------------|
| `==` | equal | none, the same test |
| `<>` | not equal | none, the same test |
| `<` | less than | `+<` |
| `<=` | less than or equal | `+<=` |
| `>` | greater than | `+>` |
| `>=` | greater than or equal | `+>=` |
| `<=>` | three-way: -1 if less, 0 if equal, 1 if greater (signed) | none |

```spin2
PUB compare_addresses(addr1, addr2) : result
  if addr1 +< addr2            ' unsigned: addresses at or above $8000_0000 are not "negative"
    result := -1
  elseif addr1 +> addr2
    result := 1
  else
    result := 0

PUB three_way(a, b)
  case a <=> b
    -1: handle_less()
    0:  handle_equal()
    1:  handle_greater()
```

`-5 < 3` is true and `-5 +< 3` is false, because `+<` reads -5 as 4294967291. Use the unsigned forms for memory addresses, unsigned counters, and any value whose top bit is data.

Comparison operators have no compound assignment form: `v <= 2` as a statement stops with `Variable needs an operator`.

## Logical Operators

Logical operators treat any non-zero value as true and return -1 or 0. Each has a keyword form and a symbol form with the same meaning:

| Keyword | Symbol | Result |
|---------|--------|--------|
| `AND` | `&&` | -1 if both are non-zero |
| `OR` | `\|\|` | -1 if either is non-zero |
| `XOR` | `^^` | -1 if exactly one is non-zero |
| `NOT` | `!!` | -1 if the operand is zero, otherwise 0 |

```spin2
PUB logic_demo(a, b) : result
  if a > 0 AND b > 0           ' both
    result := TRUE
  if a > 0 OR b > 0            ' either
    result := TRUE
  if a > 0 XOR b > 0           ' exactly one
    result := TRUE
  if NOT a                     ' a is zero
    result := TRUE
  if a && b                    ' same as: a AND b
    result := TRUE
  if a || b                    ' same as: a OR b
    result := TRUE
```

`5 AND 2` is -1 and `5 & 2` is 0. The logical forms look at truth, the bitwise forms at bits.

**Both operands are always evaluated.** `AND` and `OR` do not short-circuit. The interpreter works out both operands, pops them, and then combines them (`log_mod` in the interpreter), so `if ptr AND method(ptr)` calls `method` even when `ptr` is zero. Write a nested `IF` when the second test depends on the first.

## Bitwise Operators

```spin2
PUB bitwise_demo() | a, b, result
  a := %1100_1010
  b := %1010_1010

  result := a & b              ' %1000_1010
  result := a | b              ' %1110_1010
  result := a ^ b              ' %0110_0000
  result := !a                 ' all 32 bits inverted: $FFFF_FFFF - a
```

### Shifts and rotates

`>>` and `<<` fill with zeros. `SAR` copies the top bit in. `ROR` and `ROL` wrap bits around. The shift count is taken modulo 32, so `1 << 33` is 2.

| Expression | Value |
|------------|-------|
| `%1100_0011 >> 2` | `%0011_0000` |
| `%1100_0011 << 2` | `$30C` |
| `$8000_0000 SAR 4` | `$F800_0000` |
| `-1 >> 1` | `$7FFF_FFFF` |
| `-8 SAR 1` | -4 |
| `%1100_0011 ROR 2` | `$C000_0030` |
| `$8000_0000 ROL 1` | 1 |

### REV, ZEROX and SIGNX

For these three, the right operand `n` is a bit position, so the field is `n + 1` bits wide.

| Operator | Result | Example |
|----------|--------|---------|
| `v REV n` | reverses the low `n + 1` bits, clears the rest | `%1010_0011 REV 7` is `%1100_0101` (`$C5`) and `$1F5 REV 3` is 10 |
| `v ZEROX n` | keeps the low `n + 1` bits, clears the rest | `$1FF ZEROX 7` is `$FF` |
| `v SIGNX n` | sign-extends from bit `n` | `$FF SIGNX 7` is -1 and `$1FF SIGNX 7` is -1 |

```spin2
PUB extend_demo() | raw, result
  raw := $FF
  result := raw ZEROX 7        ' $0000_00FF, treated as unsigned
  result := raw SIGNX 7        ' $FFFF_FFFF, treated as a signed byte
```

## Unary Functions

All of these sit on level 0, so they bind tighter than anything else: `ABS -5 + 1` is 6.

| Operator | Result | Examples |
|----------|--------|----------|
| `-` | negate | `- 2 + 5` is 3 |
| `!` | invert all 32 bits | `!0` is -1 |
| `ABS` | absolute value | `ABS -5` is 5 |
| `ENCOD` | position of the highest set bit, 0 to 31. 0 gives 0 | `ENCOD %1000` is 3, `ENCOD 0` is 0, `ENCOD 1` is 0 |
| `DECOD` | a long with only bit `n` set. `n` is taken modulo 32 | `DECOD 5` is `$20`, `DECOD 32` is 1 |
| `BMASK` | a mask of the low `n + 1` bits | `BMASK 7` is `$FF`, `BMASK 31` is `$FFFF_FFFF` |
| `ONES` | number of set bits | `ONES %1010_1010` is 4 |
| `SQRT` | integer square root of an unsigned value | `SQRT 99` is 9, `SQRT $FFFF_FFFF` is `$FFFF` |
| `QLOG` | log base 2 of an unsigned value as a 5.27 fixed-point number | `QLOG 1000` is `$4FB9_ED1C`, about 9.966 |
| `QEXP` | the inverse of `QLOG` | `QEXP $4FB9_ED1C` is 1000 |

`ENCOD` gives 0 for both 0 and 1, so it cannot tell them apart.

```spin2
PUB bit_helpers(pin_number, data) : nibble | mask
  mask := DECOD pin_number               ' one bit for a pin
  nibble := (data >> 4) & BMASK 3        ' 4 bits starting at bit 4
```

## Limit and Pin-Field Operators

### #> and <#

`#>` returns the larger of its operands, so it forces a minimum. `<#` returns the smaller, so it forces a maximum. Both are signed and group left to right, so `value #> 0 <# 255` clamps to 0 through 255.

| Expression | Value |
|------------|-------|
| `-4 #> 0` | 0 |
| `300 <# 255` | 255 |
| `300 #> 0 <# 255` | 255 |
| `-4 #> 0 <# 255` | 0 |

```spin2
PUB set_pwm(duty)
  duty := duty #> 0 <# 100               ' keep 0..100
  apply_pwm(duty)
```

### ADDBITS and ADDPINS

These build packed operands: `ADDPINS` the pin-field form that the pin methods take (the compiler uses it for a pin range written with `..`), `ADDBITS` the bit-field form. `a ADDBITS b` is `a | ((b & $1F) << 5)` and `a ADDPINS b` is `a | ((b & $3F) << 6)`, so `3 ADDBITS 4` is `$83` and `3 ADDPINS 4` is `$103`. They are on level 8, looser than `+` and tighter than the comparisons.

## Assignment

### := and multiple assignment

```spin2
PUB assign_demo() | a, b
  a := 10
  a, b := 10, 20               ' several at once
  a, b := b, a                 ' all the right-hand values are worked out first
```

### Compound assignment

Put the operator before the `=`. These all work:

| Group | Operators |
|-------|-----------|
| Arithmetic | `+=` `-=` `*=` `/=` `//=` `+/=` `+//=` `SCA=` `SCAS=` `FRAC=` |
| Bitwise | `&=` `\|=` `^=` |
| Shift, rotate, extend | `>>=` `<<=` `SAR=` `ROR=` `ROL=` `REV=` `ZEROX=` `SIGNX=` |
| Limit, fields | `#>=` `<#=` `ADDBITS=` `ADDPINS=` |
| Logical | `AND=` `OR=` `XOR=` `&&=` `\|\|=` `^^=` |

```spin2
PUB compound_demo() | value
  value := 10
  value += 5                   ' value := value + 5
  value //= 3
  value &= $FF
  value |= $100
  value <<= 1
  value SAR= 1
  value ROR= 8
  value #>= 0                  ' value := value #> 0
```

Three groups have no compound form: the comparisons, the float operators (`+.=` and the rest), and `POW`. Writing one stops compilation, with the text in [Error Messages](#error-messages).

### Exchange with \

`var \ value` stores `value` in `var` and gives back what `var` held before. It is an expression term, so it has to be used as a value:

```spin2
PUB exchange_demo() | pending, old
  pending := 5
  old := pending \ 0           ' old is 5 and pending is now 0
```

There is no `a :=: b` swap for plain variables. `:=:` works on whole `STRUCT` records only (see the [STRUCT Usage Guide](../usage-guides/STRUCT-Usage-Guide.md)). Swap two ordinary variables with a third:

```spin2
VAR
  long array[10]

PUB swap_items(i, j) | temp
  temp := array[i]
  array[i] := array[j]
  array[j] := temp
```

The exchange is a read followed by a write in the interpreter, not a locked operation, so it is not safe against another cog changing the same variable.

## Post-Operators on a Variable

| Form | Effect | Value as a term |
|------|--------|-----------------|
| `++v` | add 1 | the new value |
| `v++` | add 1 | the old value |
| `--v` | subtract 1 | the new value |
| `v--` | subtract 1 | the old value |
| `v~` | store 0 | the old value (it is `v \ 0`) |
| `v~~` | store -1 | the old value (it is `v \ -1`) |
| `v!` | invert all bits of `v` in place | the old value |
| `v!!` | logical NOT of `v` in place | the old value |

```spin2
PUB inc_dec_demo() | value, result
  value := 10
  result := ++value            ' value 11, result 11
  result := value++            ' result 11, value 12
  result := --value            ' value 11, result 11
  result := value--            ' result 11, value 10
  value~                       ' value is 0
  value~~                      ' value is -1, all bits set
  value!                       ' value is 0 again
```

The `~` and `~~` here are not the sign-extend operators from Spin1. There is no `~value` or `~~value` in Spin2, and writing one stops with `Expected an expression term (m172)`. To sign-extend, use `SIGNX`: `(value SIGNX 7)` for a byte and `(value SIGNX 15)` for a word.

## Random Numbers

`??v` steps a pseudo-random generator whose state is the variable `v` and gives you the new value. The interpreter runs the P2 `XORO32` instruction on the variable (`??var` in the interpreter), so you seed it by storing a value in `v`, and nothing else uses that state. It works as a statement and as a term:

```spin2
VAR
  long seed

PUB random_demo() : r
  seed := getct()              ' any starting value
  ??seed                       ' step the generator
  r := ??seed                  ' step it and use the value
  r := (??seed) +// 100        ' 0 to 99, unsigned remainder so the result is never negative
```

`??` has to be followed by a variable. `value := ??` and `value??` both fail to compile (`Expected a variable (m251)` and `Expected end of line (m281)`). `GETRND()` is the other source: it reads the P2's hardware random number generator and needs no variable. The [Random Number Usage Guide](Random-Number-Usage-Guide.md) covers both.

## Address and Field Operators

| Operator | Meaning |
|----------|---------|
| `@v` | the hub address of `v`, in a method |
| `@@x` | `x` plus the object's base address |
| `^@v` | a field pointer to a variable, register or bitfield, for `FIELD[]` |
| `a..b` | an inclusive range, in `CASE`, `LOOKUP`, `LOOKDOWN` and pin fields |
| `v.[hi..lo]` | a bitfield of `v`, readable and writable |

`@@` is not a second kind of address-of. It adds the object base to a value you already hold, which is how a table of `@label` entries stored in a `DAT` becomes a table of hub addresses. The [Addressing Usage Guide](../usage-guides/Addressing-Usage-Guide.md) explains the difference between `@` in a method and `@` in a `DAT`, and the [FIELD Operator Usage Guide](../usage-guides/FIELD-Operator-Usage-Guide.md) covers `^@`.

```spin2
DAT
  strings   word  @str1, @str2    ' object-relative offsets
  str1      byte  "First", 0
  str2      byte  "Second", 0

PUB get_string(index) : addr
  addr := @@strings[index]       ' offset plus the object base: a hub address

PUB bitfield_demo() | value, part
  value := $ABCD_1234
  part := value.[15..8]          ' $12
  part := value.[7..0]           ' $34
  value.[15..8] := $FF           ' value is now $ABCD_FF34
  value.[3] := 1                 ' a single bit
```

## Ternary

`cond ? a : b` gives `a` when `cond` is not zero and `b` when it is zero. It is the loosest operator, and a chain groups to the right:

```spin2
PUB sign_of(a, b) : r
  r := a > b ? 1 : a < b ? -1 : 0
```

**Both `a` and `b` are always evaluated**, like the operands of `AND` and `OR`: the compiler works out all three parts and the `ternary` routine in the interpreter then picks one. A ternary does not guard a risky operation. If `b` is zero, `x ? y / b : 0` still runs the divide.

## Floating-Point Operators

A float operator is the integer operator with a `.` after it. Float values are IEEE-754 single-precision numbers held in an ordinary long, and the operators accept and return those bits.

| Group | Operators |
|-------|-----------|
| Arithmetic | `+.` `-.` `*.` `/.` and unary `-.` |
| Comparison | `<.` `<=.` `==.` `<>.` `>=.` `>.` |
| Functions | `FABS`, `FSQRT`, `FLOAT()`, `TRUNC()`, `ROUND()` |

```spin2
PUB float_demo() : result | f1, f2
  f1 := 3.14159
  f2 := 2.0

  result := f1 +. f2           ' add
  result := f1 *. f2           ' multiply
  if f1 >. f2
    result := FSQRT f1
  result := FLOAT(7) /. 2.0    ' 3.5
  result := ROUND(f1)          ' 3
```

The P2 has no floating-point hardware. The interpreter does float arithmetic in subroutines (the unpack and pack code near `float_` in the interpreter), so it costs more than the integer operators. The float operators have no compound assignment form: `f1 +.= 2.0` stops with `This operator cannot be used for assignment (m611)`. Write `f1 := f1 +. 2.0`.

## Patterns

### Divide by a value that might be zero

The ternary does not protect the divide, so test first:

```spin2
PUB safe_divide(a, b) : result
  if b == 0
    result := 0                ' or return an error value
  else
    result := a / b
```

### Setting, clearing and testing a bit

```spin2
PUB bit_patterns(n, value, p) : extracted | flags
  flags |= DECOD n             ' set bit n
  flags &= !DECOD n            ' clear bit n
  flags ^= DECOD n             ' toggle bit n
  if flags & DECOD n           ' test bit n
    bit_is_set()
  extracted := (value >> p) & BMASK (n - 1)   ' n bits starting at bit p
```

### Clamping and wrapping

```spin2
PUB clamp(value, min_val, max_val) : clamped
  clamped := value #> min_val <# max_val

PUB wrap(value, max_val) : wrapped
  wrapped := value // max_val  ' the remainder has the sign of value
  if wrapped < 0
    wrapped += max_val         ' bring a negative remainder back into 0..max_val-1
```

### Powers of two

```spin2
PUB is_power_of_two(n) : result
  result := n > 0 AND ONES n == 1        ' exactly one bit set

PUB next_power_of_two(n) : result
  result := DECOD (ENCOD (n - 1) + 1)    ' for n of 2 or more: 5 gives 8, 4 gives 4
```

`next_power_of_two(1)` gives 2 because `ENCOD 0` and `ENCOD 1` are both 0. Test for 1 yourself if you need it to return 1.

## Common Mistakes

### Wrong precedence habits from C

In C a mask needs parentheses before a comparison. In Spin2 it does not, and parentheses cost nothing if you want them for the reader:

```spin2
PUB masks(flags) : r
  if flags & $F0 == $30        ' same as (flags & $F0) == $30
    r := 1
  if (flags & $F0) == $30      ' same value, clearer to some readers
    r := 2
  r := (flags << 2) + 1        ' the shift binds tighter anyway
```

The real traps are the levels people do not expect. `NOT` is below the comparisons, `AND` binds tighter than `XOR` and `XOR` tighter than `OR`, and `ADDBITS` is below `+`. When a line mixes logical operators with anything else, add parentheses.

### Signed comparison and divide on unsigned data

```spin2
PUB unsigned_data(addr1, addr2, total_pixels, width) : r
  if addr1 < addr2             ' wrong when an address is at or above $8000_0000
    r := 1
  if addr1 +< addr2            ' right
    r := 2
  r := total_pixels / width    ' wrong when total_pixels is above $7FFF_FFFF
  r := total_pixels +/ width   ' right
```

### Integer divide truncates

```spin2
PUB average(a, b) : r
  r := (a + b) / 2             ' rounds toward zero
  r := (a + b + 1) / 2         ' rounds up for positive sums
  r := (FLOAT(a) +. FLOAT(b)) /. 2.0   ' a float result
```

### Bitwise where you meant logical, and the reverse

```spin2
PUB bitwise_vs_logical(a, b, flags) : r
  if a & b                     ' true if any bit is set in both
    r := 1
  if a AND b                   ' true if both are not zero
    r := 2
  flags := a AND b             ' -1 or 0, not a bit intersection
  flags := a & b               ' the bit intersection
```

### Expecting short-circuit evaluation

```spin2
PUB guarded(ptr) : r
  if ptr AND long[ptr] > 0     ' reads long[0] when ptr is 0
    r := 1
  if ptr                       ' safe: the second test only runs when ptr is not 0
    if long[ptr] > 0
      r := 1
```

## Summary Tables

### Arithmetic

| Operator | Name | Notes |
|----------|------|-------|
| `+` `-` `*` | add, subtract, multiply | |
| `/` | divide, signed | truncates toward zero |
| `+/` | divide, unsigned | |
| `//` | remainder, signed | takes the sign of the first operand |
| `+//` | remainder, unsigned | |
| `SCA` | scale, unsigned | `(a * b) >> 32` |
| `SCAS` | scale, signed | `(a * b) >> 30` |
| `FRAC` | fraction | `(a << 32) / b`, needs `a` below `b` |

### Comparison and logical

| Operator | Meaning | Result |
|----------|---------|--------|
| `==` `<>` `<` `<=` `>` `>=` | signed comparison | -1 or 0 |
| `+<` `+<=` `+>` `+>=` | unsigned comparison | -1 or 0 |
| `<=>` | three-way, signed | -1, 0 or 1 |
| `AND` `&&` | logical AND | -1 or 0 |
| `OR` `\|\|` | logical OR | -1 or 0 |
| `XOR` `^^` | logical XOR | -1 or 0 |
| `NOT` `!!` | logical NOT | -1 or 0 |

### Bitwise

| Operator | Name |
|----------|------|
| `&` `\|` `^` | AND, OR, XOR |
| `!` | NOT, all 32 bits |
| `>>` `<<` | logical shift right, left |
| `SAR` | arithmetic shift right |
| `ROR` `ROL` | rotate right, left |
| `REV` | reverse the low `n + 1` bits |
| `ZEROX` `SIGNX` | zero-extend, sign-extend from bit `n` |

### Special

| Operator | Name | Notes |
|----------|------|-------|
| `:=` | assign | |
| `a, b := c, d` | multiple assign | |
| `\` | exchange | `old := v \ new` |
| `??` | random step | `??v`, `v` is the state |
| `~` `~~` | post-clear, post-set | `v~` stores 0, `v~~` stores -1 |
| `@` `@@` `^@` | address, add object base, field pointer | |
| `..` | range | `CASE`, `LOOKUP`, `LOOKDOWN`, pin fields |
| `.[ ]` | bitfield | `v.[15..8]` |
| `? :` | ternary | all three parts evaluated |
| `++` `--` | increment, decrement | before or after the variable |

## Error Messages

| Text | Cause |
|------|-------|
| `Division overflow` | a constant `a FRAC b` where `a` is not below `b` |
| `Variable needs an operator` | a variable alone on a line, or followed by a comparison or `:=:` on a plain variable |
| `This operator cannot be used for assignment (m611)` | a compound form of a comparison, a float operator, or `POW` |
| `Expected an expression term (m172)` | `~v` or `~~v` used as a prefix, or an undefined name |
| `Expected a variable (m251)` | `??` with nothing after it |
| `Expected end of line (m281)` | `v??` |
| `Floating-point not allowed in integer expression` | a float constant mixed into an integer `CON` expression, such as `7 + 1.5` |
| `Integer not allowed in floating-point expression` | an integer constant mixed into a float `CON` expression, such as `1.5 + 2` |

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
