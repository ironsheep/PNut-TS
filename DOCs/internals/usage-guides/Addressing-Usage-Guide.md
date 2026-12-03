# PNut-TS - Addressing Operators Usage Guide
A joint project between Chip Gracey and Stephen M Moraco.

![Project Maintenance][maintenance-shield]

[![License][license-shield]](../../../LICENSE)

[![Release][Release-shield]](https://github.com/ironsheep/PNut-TS/releases)

[![GitHub issues][Issues-shield]](https://github.com/ironsheep/PNut-TS/issues)

On this page you'll learn what the address operators `@`, `@@` and `^@` give you in Spin2 methods and in `DAT` blocks, and where they differ. Every claim was checked against the compiler source (`ct_at()`, `ct_upat()`, `getCon()` and `compileVariable()` in `src/classes/spinResolver.ts`) and the interpreter (`src/ext/Spin2_interpreter.spin2`), and every code block was compiled with PNut-TS.

## Table of Contents

On this Page:

- [Overview](#overview) - the three operators and the one rule that separates them
- [The @ Operator in a Method](#the--operator-in-a-method) - variables, arrays, strings and methods
- [The @ Operator in a DAT Block](#the--operator-in-a-dat-block) - object-relative offsets
- [The @@ Operator](#the--operator) - turning a stored offset into a hub address
- [The ^@ Operator](#the--operator-1) - field pointers
- [Restrictions](#restrictions) - what `@` refuses
- [Addressing with Structures](#addressing-with-structures) - members and array elements
- [Addressing and PASM2](#addressing-and-pasm2) - handing addresses to cog code
- [Address Arithmetic](#address-arithmetic) - sizes and scaled indexes
- [Built-in Methods Using Addresses](#built-in-methods-using-addresses) - move, compare, swap, registers
- [Common Patterns](#common-patterns) - string tables, defaults, method pointers
- [Gotchas](#gotchas) - the mistakes that compile
- [Summary Tables](#summary-tables) - the operators at a glance
- [How to Contribute](#how-to-contribute)

Additional pages:

- [Pointer Usage Guide](Pointer-Usage-Guide.md) - typed pointers with `^BYTE`, `^WORD`, `^LONG`
- [STRUCT Usage Guide](STRUCT-Usage-Guide.md) - structure definition and member access
- [FIELD Operator Usage Guide](FIELD-Operator-Usage-Guide.md) - bitfield access with `FIELD[]`
- [BYTE, WORD, and LONG Usage Guide](BYTE-WORD-LONG-Usage-Guide.md) - memory access operators
- [ORG Directives Usage Guide](ORG-Directives-Usage-Guide.md) - origin directives for PASM2
- [Method Pointer Usage Guide](Method-Pointer-Usage-Guide.md) - calling through `@method`
- [PNut-TS documentation index](../../README.md) - the rest of the documentation

## Overview

| Operator | Name | What you get |
|----------|------|--------------|
| `@` | address-of | in a method, the absolute hub address of a variable, label or string, or a method pointer. In a `DAT` block, the offset of a `DAT` symbol from the start of the object |
| `@@` | add object base | takes a value and adds the object's base address (`PBASE`) to it |
| `^@` | field pointer | a packed description of a variable, register or bitfield, for use with `FIELD[]` |

**The one rule: `@` means different things in Spin2 code and in `DAT`.** In a method it is a hub address you can use straight away. In `DAT` the compiler does not yet know where the object will sit in hub memory, so it stores an offset from the start of the object. `@@` is how a program turns such a stored offset into a hub address.

## The @ Operator in a Method

### Variables and arrays

In a `PUB` or `PRI`, `@` on a variable gives its absolute hub address. The compiler emits a setup bytecode for the variable and then `bc_get_addr`, and in the interpreter `bc_get_addr` is `var_ptr`: it takes the address the setup computed (object base, variable base or stack base plus the offset) and keeps 20 bits (`zerox x,#19`). So a hub address is never above $FFFFF.

```spin2
VAR
  BYTE  myByte
  WORD  myWord
  LONG  myLong
  BYTE  buffer[256]
  LONG  values[100]

PUB Example() | ptr, n, local
  ptr := @myByte            ' hub address of myByte
  ptr := @myWord
  ptr := @myLong
  ptr := @buffer            ' address of buffer[0]
  ptr := @buffer[10]        ' address of buffer[10]
  ptr := @values[50]        ' address of values[50]
  n := 7
  ptr := @values[n]         ' the index can be a runtime value
  ptr := @local             ' a local variable lives on the stack, also in hub
```

For an indexed access the address is the base plus the index scaled by the element size: shifted left by 0 for `BYTE`, 1 for `WORD`, 2 for `LONG`.

### DAT labels

In a method, `@` on a `DAT` label is also a hub address (the setup is from the object base):

```spin2
DAT
myData      LONG    0, 1, 2, 3
myString    BYTE    "Hello", 0

PUB Example() | addr
  addr := @myData           ' hub address of myData
  addr := @myString         ' hub address of myString
  LONG[addr][2] := 99       ' use it straight away
```

Without the `@`, a `DAT` label read in a method is the data, not the address. `x := myData` reads the long stored at `myData`.

### Strings

`@"..."` puts the string in the object and gives its hub address. `@\"..."` does the same and processes escapes such as `\n`. A string holds characters 1 to 255, and at most 254 of them; a longer one stops with `@"string"/STRING/LSTRING data cannot exceed 254 bytes (m520)`.

```spin2
PUB Example() | pStr
  pStr := @"Hello, World!"      ' hub address of the string
  pStr := @\"Line1\nLine2"      ' escapes processed
```

### Methods

`@method` gives a **method pointer**, not a hub address. It is a packed value that `methodPtr()` knows how to call (`bc_mptr_sub`). The [Method Pointer Usage Guide](Method-Pointer-Usage-Guide.md) covers calling and passing them.

```spin2
OBJ
  child : "childObject"
  workers[2] : "childObject"

PUB Main() | methodPtr, i
  methodPtr := @ProcessData
  methodPtr()                        ' indirect call

  methodPtr := @child.SomeMethod     ' a method of a child object
  methodPtr := @workers[1].SomeMethod    ' a method of one element of an object array
  i := 1
  methodPtr := @workers[i].SomeMethod    ' the element can be chosen at run time

PUB ProcessData()
```

This block needs a file named `childObject.spin2` with a `PUB SomeMethod()` beside it.

## The @ Operator in a DAT Block

In `DAT`, `@label` is a constant: the offset of the symbol from the start of the object (`getCon()` keeps the low 20 bits of the symbol value). It is what you store in a table of pointers. The listing shows it. In this block `stringTable` sits at offset $08, and its two words are the offsets of `str0` and `str1`:

```spin2
DAT
stringTable WORD    @str0, @str1
str0        BYTE    "Zero", 0
str1        BYTE    "One", 0

PUB main()
```

The object bytes in the listing read `0C 00 11 00 5A 65 72 6F 00 4F 6E 65 00`, so the table holds $000C and $0011.

`@` in a `DAT` block can name only a `DAT` symbol. `LONG @State0`, where `State0` is a method, stops with `Expected a DAT symbol`. Build tables of method pointers at run time instead, see [Common Patterns](#common-patterns).

## The @@ Operator

`@@` evaluates what follows it and adds the object's base address (`bc_add_pbase`, `add x,pbase` in the interpreter). It does not take an address of anything. It converts a value you already have.

The usual input is an offset that `@` stored in `DAT`:

```spin2
DAT
stringTable WORD    @str0, @str1, @str2
str0        BYTE    "Zero", 0
str1        BYTE    "One", 0
str2        BYTE    "Two", 0

PUB GetString(index) : pStr
  pStr := @@WORD[@stringTable][index]
```

In order:

1. `@stringTable` is the hub address of the table (an `@` in a method).
2. `WORD[...][index]` reads the stored offset.
3. `@@` adds the object base and gives the hub address of the string.

The same pattern works with `LONG` entries:

```spin2
DAT
pointerTable    LONG    @buffer1, @buffer2, @buffer3
buffer1         BYTE    0[16]
buffer2         BYTE    0[16]
buffer3         BYTE    0[16]

PUB GetBuffer(index) : pBuffer
  pBuffer := @@LONG[@pointerTable][index]
```

`@@` also works on a variable that holds an offset:

```spin2
VAR
  LONG offsetFromDat

PUB Convert() : hubAddress
  hubAddress := @@offsetFromDat       ' reads offsetFromDat, adds the object base
```

Do not put `@@` in front of a `DAT` label to get its address. `@@dataTable` compiles to a long setup from the object base, `bc_read` and `bc_add_pbase`: it **reads the first long at `dataTable` and adds the object base to that**. For the address of a `DAT` label inside a method, use `@`.

## The ^@ Operator

`^@` makes a **field pointer**, a 32-bit value that describes where a field is and how wide it is. `FIELD[ptr]` reads and writes through it. `^@` accepts any variable: a `BYTE`, `WORD` or `LONG`, a cog register, or a variable with a bitfield. Without a bitfield, the whole variable is the field.

The packing, from the interpreter's `Make field` comment:

| Target | Type bits 31..30 | Size 29..25 | Bit 24..20 | Low bits |
|---|---|---|---|---|
| cog register | `00` | width - 1 | first bit | register number, 9 bits |
| byte variable | `01` | width - 1 | first bit | hub address, 20 bits |
| word variable | `10` | width - 1 | first bit | hub address, 20 bits |
| long variable | `11` | width - 1 | first bit | hub address, 20 bits |

For a variable with no bitfield, the size field holds 7 for a byte, 15 for a word and 31 for a long or a register, and the first bit is 0.

```spin2
VAR
  LONG storage

PUB Example() | fieldPtr, value
  fieldPtr := ^@storage.[3..0]      ' a 4-bit field at the bottom of storage
  FIELD[fieldPtr][0] := 5           ' write the first 4-bit slot
  value := FIELD[fieldPtr][0]       ' read it back
```

`FIELD[ptr][i]` steps `i` field-widths from the first field, and the step runs on through memory past the end of the long. A 4-bit field pointer with `i` from 0 to 7 covers the eight nibbles of one long.

| Notation | Width | Values |
|----------|-------|--------|
| `.[0]` | 1 bit | 0 to 1 |
| `.[1..0]` | 2 bits | 0 to 3 |
| `.[3..0]` | 4 bits | 0 to 15 |
| `.[7..0]` | 8 bits | 0 to 255 |
| `.[15..0]` | 16 bits | 0 to 65,535 |
| `.[31..0]` | 32 bits | a whole long |

```spin2
VAR
  LONG flagStorage          ' 32 single-bit flags
  LONG nibbleStorage        ' 8 four-bit values

PUB Example() | flagPtr, nibPtr, i
  flagPtr := ^@flagStorage.[0]
  repeat i from 0 to 31
    FIELD[flagPtr][i] := i & 1      ' alternate 0 and 1

  nibPtr := ^@nibbleStorage.[3..0]
  repeat i from 0 to 7
    FIELD[nibPtr][i] := i           ' store 0 to 7
```

A cog register is the case `@` cannot handle, so it takes `^@`:

```spin2
PUB Example() | fieldPtr
  fieldPtr := ^@DIRA.[15..0]        ' the low 16 bits of DIRA as a field
```

### Choosing between @ and ^@

| Situation | Use |
|-----------|-----|
| Hub address of a variable, array element or structure member | `@` |
| Address to pass to `BYTEMOVE`, `LONGFILL` and the like | `@` |
| A cog register | `^@` |
| A bitfield | `^@` |
| A field to step through with `FIELD[ptr][i]` | `^@` |

## Restrictions

`@` refuses a cog register and a bitfield, and each refusal names the fix:

```spin2
PUB Example() | ptr
  ptr := @DIRA
```

stops with `@register is not allowed, use ^@ to get field pointer`, and

```spin2
VAR
  LONG myVar

PUB Example() | ptr
  ptr := @myVar.[3..0]
```

stops with `@ is not allowed for bitfields, use ^@ to get field pointer`.

## Addressing with Structures

An address can point at a whole structure, a member, a member of a member, or an array element. These examples need `{Spin2_v45}` on the first line, as `STRUCT` does. A plain `LONG` holding an address cannot be used with the dot syntax (`ptr.x` stops with `Expected "["`), so reach the members through `LONG[ptr][n]`, or declare a typed pointer as shown in the [STRUCT Usage Guide](STRUCT-Usage-Guide.md).

```spin2
{Spin2_v45}
CON
  STRUCT point(x, y)
  STRUCT line(point a, point b)
  STRUCT rect(point topLeft, point bottomRight)
  NUM_POINTS = 10

VAR
  point myPoint
  line myLine
  rect myRect
  point points[NUM_POINTS]

PUB Example() | ptr, i
  ptr := @myPoint              ' address of the whole structure
  LONG[ptr][0] := 100          ' x, the first LONG
  LONG[ptr][1] := 200          ' y, the second LONG

  ptr := @myLine.a             ' point a inside the line
  ptr := @myLine.b.y           ' y inside point b
  LONG[ptr] := 5

  ptr := @myRect.topLeft.x
  LONG[ptr] := 10

  ptr := @points[5]            ' the sixth point
  i := 3
  ptr := @points[i]            ' a runtime index

  ptr := @points[0]
  repeat NUM_POINTS
    LONG[ptr][0] := 0
    LONG[ptr][1] := 0
    ptr += SIZEOF(point)       ' advance by one structure, 8 bytes
```

## Addressing and PASM2

Cog code runs in the cog, so its addresses are cog long addresses, and a hub address has to be handed in. Two practices keep that straight.

**Hand cog code a hub address from Spin2.** `@` in a method is already absolute, so it can go straight to `COGINIT` as the code address and the parameter:

```spin2
CON
  _clkfreq = 200_000_000

DAT
        org

entry   rdlong  value, ptra             ' PTRA holds the parameter
        wrlong  value, ptra
        jmp     #entry

value   long    0

mailbox long    0

PUB main()
  coginit(16, @entry, @mailbox)         ' @entry: the code, @mailbox: the parameter
```

**Know which kind of address a `DAT` operand holds.** In a `DAT` block, `#@label` and `##@label` are the object-relative offset described above. A bare label that sits in hub memory (after `ORGH`) is not the same value: `getCon()` adds the `ORGH` origin offset to it, and leaves it out of `@label`. The [ORG Directives Usage Guide](ORG-Directives-Usage-Guide.md) covers the origins. When you need a hub address at run time, take it in Spin2 with `@` and pass it in.

Cog addresses are counted in longs and hub addresses in bytes. `$10` as a cog address is register 16, and `$1000` as a hub address is byte 4,096.

## Address Arithmetic

An address is a number, so you can add, subtract and compare it. Indexes on `BYTE[ ]`, `WORD[ ]` and `LONG[ ]` are scaled by the size.

```spin2
VAR
  BYTE buffer[256]
  LONG values[10]

PUB Example() | ptr, val
  ptr := @buffer
  ptr += 10                 ' now at buffer[10]
  ptr -= 5                  ' now at buffer[5]

  ptr := @values
  val := LONG[ptr][5]       ' values[5], the byte offset is 5 * 4
  val := LONG[ptr + 20]     ' the same long
```

Subtracting two `DAT` addresses gives a size:

```spin2
DAT
startData   BYTE    0[100]
endData

PUB GetSize() : size
  size := @endData - @startData     ' 100
```

## Built-in Methods Using Addresses

`*SWAP` and `*COMP` need `{Spin2_v45}` or later. `BYTEMOVE`, `WORDMOVE` and `LONGMOVE` copy forward or backward as needed, so overlapping areas are safe.

```spin2
{Spin2_v45}
VAR
  BYTE src[100]
  BYTE dst[100]
  LONG lsrc[25]
  LONG ldst[25]

PUB Example() | result
  BYTEMOVE(@dst, @src, 100)               ' copy 100 bytes
  WORDMOVE(@dst, @src, 50)                ' copy 50 words (100 bytes)
  LONGMOVE(@ldst, @lsrc, 25)              ' copy 25 longs

  result := BYTECOMP(@dst, @src, 100)     ' -1 when all match, otherwise 0
  result := WORDCOMP(@dst, @src, 50)
  result := LONGCOMP(@ldst, @lsrc, 25)

  BYTESWAP(@dst, @src, 100)               ' exchange the two areas
  WORDSWAP(@dst, @src, 50)
  LONGSWAP(@ldst, @lsrc, 25)
```

`SETREGS` copies longs from hub to cog registers, and `GETREGS` copies them back (`getregs_` in the interpreter). The arguments are the hub address, the first cog register and the long count:

```spin2
VAR
  LONG hubBuffer[16]

PUB CogTransfer()
  SETREGS(@hubBuffer, $1E0, 4)         ' hub to cog: 4 longs into $1E0..$1E3
  GETREGS(@hubBuffer[8], $1E0, 4)      ' cog to hub: 4 longs from $1E0
```

## Common Patterns

### String table lookup

```spin2
DAT
strings     WORD    @s0, @s1, @s2, @s3
s0          BYTE    "Option A", 0
s1          BYTE    "Option B", 0
s2          BYTE    "Option C", 0
s3          BYTE    "Option D", 0

PUB GetOptionName(index) : pStr
  pStr := @@WORD[@strings][index]       ' stored offset, plus the object base
```

### Copy defaults from DAT into a variable

A plain `@` is the hub address here, so no `@@`:

```spin2
DAT
defaults    LONG    100, 200, 300, 400

VAR
  LONG settings[4]

PUB Init()
  LONGMOVE(@settings, @defaults, 4)
```

### A state machine of method pointers

`DAT` cannot hold `@method`, so fill a `VAR` table when the program starts:

```spin2
VAR
  LONG handlers[3]
  LONG currentHandler

PUB Init()
  handlers[0] := @State0
  handlers[1] := @State1
  handlers[2] := @State2
  currentHandler := handlers[0]

PUB Run()
  currentHandler()                  ' call the current state handler

PRI State0()
PRI State1()
PRI State2()
```

## Gotchas

### 1. `@@` is not "the real address"

`@@label` reads the data at the label and adds the object base to it. Use it only on a value that came from an `@` stored in `DAT`. For the address itself, `@label` in a method is already absolute.

### 2. A table of offsets must be resolved

A table built in `DAT` with `WORD @str0, ...` holds object-relative offsets. An entry passed straight to a method that expects a hub address points at the wrong place. Resolve it with `@@` when you read it:

```spin2
DAT
addrTable   LONG    @data1, @data2, @data3
data1       BYTE    1
data2       BYTE    2
data3       BYTE    3

PUB GetAddr(i) : addr
  addr := @@LONG[@addrTable][i]         ' hub address of data1, data2 or data3
```

### 3. `@` on a register or a bitfield

Both stop the compile, as described in [Restrictions](#restrictions). Use `^@`.

### 4. Cog longs against hub bytes

Cog addresses count longs and hub addresses count bytes. `rdlong value, ##$1000` reads the long at hub byte address $1000, and `mov reg, #$10` names cog register 16.

### 5. Alignment

Put `ALIGNL` or `ALIGNW` in a `DAT` block when a table must start on a long or word boundary:

```spin2
DAT
        ALIGNL
myLongs LONG    0, 0, 0, 0

        ALIGNW
myWords WORD    0, 0

PUB main()
```

## Summary Tables

### Operator quick reference

| Operator | Syntax | Returns | Where |
|----------|--------|---------|-------|
| `@` | `@variable`, `@array[i]`, `@struct.member` | absolute hub address | method |
| `@` | `@label` | absolute hub address | method |
| `@` | `@label` | offset from the start of the object | `DAT` |
| `@` | `@method`, `@obj.method`, `@obj[i].method` | method pointer | method |
| `@` | `@"string"`, `@\"string"` | hub address of the string | method |
| `@@` | `@@value` | the value plus the object base | method |
| `^@` | `^@variable`, `^@variable.[bits]` | field pointer | method |

### Result by symbol location

| Symbol | `@` in a method | `@` in `DAT` |
|--------|-----------------|--------------|
| `VAR` variable | hub address | not allowed |
| `DAT` label | hub address | offset from the object start |
| Local variable | hub address on the stack | not allowed |
| Method | method pointer | not allowed (`Expected a DAT symbol`) |
| String literal | hub address of the string | not applicable |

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
