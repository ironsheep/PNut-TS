# PNut-TS - BYTE, WORD, and LONG Usage Guide
A joint project between Chip Gracey and Stephen M Moraco.

![Project Maintenance][maintenance-shield]

[![License][license-shield]](../../../LICENSE)

[![Release][Release-shield]](https://github.com/ironsheep/PNut-TS/releases)

[![GitHub issues][Issues-shield]](https://github.com/ironsheep/PNut-TS/issues)

On this page you'll learn every place `BYTE`, `WORD` and `LONG` can appear in Spin2 and PASM2 source for the Parallax Propeller 2 (P2), which of those places accept a size and which don't, and how the size carries from one name to the next. Every claim was checked against the compiler source in `src/classes/spinResolver.ts` or the interpreter in `src/ext/Spin2_interpreter.spin2`, and every code block was compiled with PNut-TS.

## Table of Contents

On this Page:

- [Overview](#overview) - the three sizes and where they appear
- [Type Propagation Across Comma-Separated Names](#type-propagation-across-comma-separated-names) - which declarations carry a size forward
- [VAR Declarations](#var-declarations) - instance variables, arrays and alignment
- [Pointer Declarations](#pointer-declarations) - `^BYTE`, `^WORD`, `^LONG`
- [Local Variable Declarations](#local-variable-declarations) - the `|` list of a method
- [Parameters and Results](#parameters-and-results) - always LONG-sized, with two exceptions
- [DAT Declarations](#dat-declarations) - initialized data, `BYTEFIT`, repetition
- [Memory Access Operators](#memory-access-operators) - `BYTE[addr]`, `.BYTE[n]` and bitfields
- [Built-in Functions](#built-in-functions) - fill, move, swap and compare
- [Data Constructors](#data-constructors) - `BYTE(...)`, `WORD(...)`, `LONG(...)`
- [PASM2 Usage](#pasm2-usage) - data labels and hub reads and writes
- [Summary Table](#summary-table) - all contexts side by side
- [Practical Notes](#practical-notes) - what to do about the limits above
- [How to Contribute](#how-to-contribute)

Additional pages:

- [BYTEFIT and WORDFIT Usage Guide](BYTEFIT-WORDFIT-Usage-Guide.md) - the range-checked DAT forms
- [Pointer Usage Guide](Pointer-Usage-Guide.md) - typed pointers in full
- [Data Packing and Alignment Guide](Data-Packing-Alignment-Guide.md) - how DAT and VAR data are laid out
- [PNut-TS documentation index](../../README.md) - the rest of the documentation

## Overview

`BYTE`, `WORD` and `LONG` are the three data sizes of the P2. Their sizes in bytes are 1, 2 and 4 (`variableSize = 1 << sizeEncoded` in `compile_var_blocks()`).

| Type   | Size    | Value read back from hub memory (unsigned) | Notes |
|--------|---------|--------------------------------------------|-------|
| `BYTE` | 8 bits  | 0 to 255                                   | A read zero-extends (`rd_byte` is `rdbyte` in the interpreter) |
| `WORD` | 16 bits | 0 to 65,535                                | A read zero-extends (`rd_word` is `rdword`) |
| `LONG` | 32 bits | 0 to 4,294,967,295 as bits, -2,147,483,648 to 2,147,483,647 as a signed number | Expressions treat a LONG as signed |

A byte or word read never comes back negative. To get a signed value, extend it yourself with `SIGNX`, for example `value SIGNX 7` for a byte.

The three keywords appear in these places:

| Place | Takes `BYTE`/`WORD`/`LONG`? | Section |
|---|---|---|
| `VAR` block | Yes | [VAR Declarations](#var-declarations) |
| Local variables after `\|` | Yes | [Local Variable Declarations](#local-variable-declarations) |
| Method parameters and results | **No**, only `^BYTE`/`^WORD`/`^LONG` pointers and structures | [Parameters and Results](#parameters-and-results) |
| `DAT` block | Yes | [DAT Declarations](#dat-declarations) |
| Expressions: `BYTE[addr]`, `x.BYTE[n]` | Yes | [Memory Access Operators](#memory-access-operators) |
| Built-in functions: `BYTEFILL` and friends | Yes, in the function name | [Built-in Functions](#built-in-functions) |
| Data constructors: `BYTE(...)` | Yes | [Data Constructors](#data-constructors) |
| PASM2 data and `RDBYTE`/`WRLONG` and friends | Yes | [PASM2 Usage](#pasm2-usage) |

## Type Propagation Across Comma-Separated Names

A size behaves differently depending on where it appears. In some places it carries forward to the next comma-separated name, and in others every name starts again from `LONG`.

### VAR block: the size is sticky for the rest of the line

In a `VAR` block a size applies to every following name on the same line, until another size appears. The next line starts again at `LONG` (the type variable is declared inside the per-line loop of `compile_var_blocks()`).

```spin2
VAR
  BYTE a, b, c              ' a, b and c are BYTE
  WORD x, y                 ' x and y are WORD
  d, e                      ' no size on this line, so d and e are LONG

PUB main()
```

### Locals: the size is NOT sticky

In the local list of a method each name takes its own size and falls back to `LONG` when it has none. This matches the per-name loop in `compilePubPriBlocks()`.

```spin2
PUB baz() | BYTE temp, count     ' temp is BYTE, count is LONG
```

To type every name, give every name its own size:

```spin2
PUB baz() | BYTE temp, BYTE count     ' both BYTE
```

### DAT block: a line base size with per-value overrides

In a `DAT` block the size at the start of a line is the line's base size. A size written in front of one value overrides that one value only, and the next value goes back to the base size. The listing for this block shows it: `mixed` is `34 12 00 00 | 56 | BC 9A 00 00`, so `$9ABC` was written as a long.

```spin2
DAT
  myData    LONG    $1234, $5678, $9ABC          ' all three are LONG
  mixed     LONG    $1234, BYTE $56, $9ABC       ' LONG, BYTE, then back to LONG
  allBytes  BYTE    1, WORD 1000, 2              ' BYTE, WORD, then back to BYTE

PUB main()
```

### Summary

| Context | Size carries to the next name or value? | Default size |
|---------|------------------------------------------|--------------|
| `VAR` block, same line | Yes, to the end of that line | LONG |
| `DAT` block, same line | The line's base size carries; an inline override applies to one value only | None: the line needs a size to declare data |
| Method parameters and results | Not applicable, see [Parameters and Results](#parameters-and-results) | LONG |
| Local variables | No, each name resets to LONG | LONG |

## VAR Declarations

In a `VAR` block `BYTE`, `WORD` and `LONG` declare instance variables: hub memory allocated for each instance of the object.

| Form | Meaning |
|---|---|
| `BYTE name` | one byte |
| `BYTE name[count]` | `count` bytes |
| `WORD name` / `WORD name[count]` | one word / `count` words (`2 * count` bytes) |
| `LONG name` / `LONG name[count]` | one long / `count` longs (`4 * count` bytes) |
| `name` | no size on the line, so LONG |

```spin2
VAR
  BYTE status               ' 1 byte
  BYTE buffer[256]          ' 256-byte array
  WORD sensorValue          ' 2 bytes
  WORD readings[10]         ' 20-byte array (10 words)
  LONG counter              ' 4 bytes
  LONG timestamps[100]      ' 400-byte array
  myVar                     ' defaults to LONG (4 bytes)

PUB main()
```

**NOTE:** *The compiler does not align VAR variables.* `compile_var_blocks()` advances the variable pointer by exactly the size of each declaration, so a `WORD` that follows a `BYTE` starts at an odd address. Only the end of the whole VAR section is rounded up to a long. Compiling `BYTE a`, `WORD b`, `BYTE c`, `LONG d` puts them at offsets 4, 5, 7 and 8.

Use `ALIGNW` and `ALIGNL` to force alignment. Each one moves the next variable up to the next word or long boundary:

```spin2
VAR
  BYTE v1
  ALIGNW                    ' next variable starts on a word boundary
  BYTE v2
  ALIGNL                    ' next variable starts on a long boundary
  BYTE v3

PUB main()
```

## Pointer Declarations

A typed pointer is declared with `^` in front of a size. The same prefix works in a `VAR` block, in the local list, and on a parameter or result.

```spin2
VAR
  ^BYTE pBytePtr            ' pointer to byte data
  ^WORD pWordPtr            ' pointer to word data
  ^LONG pLongPtr            ' pointer to long data

PUB main() | ^BYTE ptr, ^WORD tbl
```

- Every pointer variable takes 4 bytes (`variableSize = 4` for any `^` declaration).
- The size tells the compiler how much data one pointer step covers.
- A pointer cannot be an array. `^BYTE p[3]` stops with `Pointers cannot be arrays (m480)` in a `VAR` block and `Pointers cannot be arrays (m481)` in a local list.
- In a `VAR` block the pointer type is sticky like any other size, so `^BYTE pa1, pa2` declares two byte pointers.

Using a pointer by its bare name reaches the data it points to. The pointer itself is written `[ptr]`, so that is how you aim it. Compiling `p := @x` and `[p] := @x` for a `^BYTE p` gives different bytecode, because the first one stores through the pointer. `[ptr]++` moves the pointer by the size it points to: one byte for `^BYTE`, two for `^WORD`, four for `^LONG` (`compileVariable()` picks the step from the pointer type).

```spin2
VAR
  BYTE buffer[16]

PUB main() | ^BYTE ptr
  [ptr] := @buffer          ' aim the pointer at the buffer
  ptr := $55                ' store a byte through the pointer
  [ptr]++                   ' step the pointer on by one byte
```

The [Pointer Usage Guide](Pointer-Usage-Guide.md) covers the rest of the pointer forms.

## Local Variable Declarations

Local variables are declared after a `|` in the method heading. Each name takes its own `BYTE`, `WORD`, `LONG`, `^` pointer type or structure type, and a bare name is a LONG. A local can be an array (not a pointer), and `ALIGNW` or `ALIGNL` can sit between names.

```spin2
PUB methodOne() | BYTE localByte, WORD localWord, LONG localLong
  localByte := 1
  localWord := 2
  localLong := 3

PRI methodTwo() | x, y, z                ' all three are LONG
  x := 1
  y := 2
  z := x + y

PUB methodThree() | BYTE scratch[8], WORD count
  scratch[0] := 1
  count := 2
```

## Parameters and Results

**Method parameters and results are always 4 bytes each.** Writing a size in front of one is an error. The first pass of the compiler (`compilePubPriBlocksId()`) accepts only a plain name, a structure name, or a `^` pointer followed by a name:

```spin2
PUB SetValue(BYTE channel, WORD value)
```

stops with `Expected a unique parameter name (m220)`, and a size in front of a result name:

```spin2
PUB GetStatus() : BYTE status
```

stops with `Expected a unique result name (m230)`.

What you can write:

```spin2
PUB SetValue(channel, value) : status
  status := channel + value

PUB ProcessBuffer(^BYTE pBuffer, length) : ^BYTE pNext
  [pNext] := [pBuffer] + length        ' [name] is the pointer itself
```

When a parameter must be treated as a byte or word, narrow it where you use it with a size override (see [Memory Access Operators](#memory-access-operators)):

```spin2
PUB SetChannel(channel)
  channel.BYTE[0] := channel.BYTE[0] + 1     ' works on the low byte only
```

## DAT Declarations

In a `DAT` block `BYTE`, `WORD` and `LONG` give the size of initialized data. Several values can follow one size, and a value can be an expression, a constant or an address. A string in a `BYTE` list is stored one character per byte.

```spin2
DAT
  myBytes       BYTE    $00, $FF, 128, "Hello", 0    ' 8-bit values
  myWords       WORD    1000, 2000, 3000             ' 16-bit values
  myLongs       LONG    1_000_000, -500, $DEADBEEF   ' 32-bit values

  ' lines with no label add more data after the line before
  chain         LONG    $12345678
                WORD    $ABCD
                BYTE    $EF

PUB main()
```

### Floats in DAT data

A `LONG` value can be a float, so `LONG 1.5` stores the bits of 1.5. `BYTE` and `WORD` values are integer-only. A float there stops the compile with `Floating-point not allowed in integer expression`, as it does in PNut. `TRUNC()` and `ROUND()` give integers, so they work in a `BYTE` or `WORD` list.

A size written in front of one value overrides the line's size for that value, and the value is read by the rules of the override. A `LONG` override on a `BYTE` or `WORD` line takes a float and stores four bytes, and a `BYTE` or `WORD` override on a `LONG` line does not:

```spin2
DAT
  ok1   BYTE    TRUNC(1.5), ROUND(2.5), 3   ' integers: fine
  ok2   BYTE    1, LONG 2.0, 3              ' the float is stored as four bytes between the two bytes
  bad1  BYTE    2.0                         ' stops: Floating-point not allowed in integer expression
  bad2  LONG    BYTE 2.0                    ' stops with the same error

PUB main()
```

### BYTEFIT and WORDFIT

`BYTEFIT` and `WORDFIT` make the compiler check each value instead of cutting it to the low bits. `BYTEFIT` accepts -$80 to $FF and stops with `BYTEFIT values must range from -$80 to $FF`. `WORDFIT` accepts -$8000 to $FFFF and stops with `WORDFIT values must range from -$8000 to $FFFF` (`enterData()`).

```spin2
DAT
  smallVals     BYTEFIT   100, 200, 255      ' each must fit in a byte
  medVals       WORDFIT   1000, 30000        ' each must fit in a word

PUB main()
```

### Arrays and repetition

Follow a value with `[count]` to repeat it:

```spin2
DAT
  zeros         BYTE    0[100]            ' 100 zero bytes
  pattern       WORD    $AAAA[50]         ' 50 copies of $AAAA
  longs         LONG    0[25]             ' 25 zero longs

PUB main()
```

## Memory Access Operators

In an expression `BYTE`, `WORD` and `LONG` read or write hub memory at an address.

### Direct access: `TYPE[address]`

```spin2
VAR
  BYTE buffer[32]

PUB main() | value, address
  address := @buffer
  value := BYTE[address]          ' read a byte from address
  value := WORD[address]          ' read a word from address
  value := LONG[address]          ' read a long from address

  BYTE[address] := value          ' write a byte to address
  WORD[address] := value          ' write a word to address
  LONG[address] := value          ' write a long to address
```

### Indexed access: `TYPE[base][index]`

The index counts items of that size, so a WORD index of 3 is 6 bytes from the base.

```spin2
VAR
  BYTE buffer[32]

PUB main() | value, index
  index := 2
  value := BYTE[@buffer][index]   ' the byte at buffer + index
  value := WORD[@buffer][index]   ' the word at buffer + (index * 2)
  value := LONG[@buffer][index]   ' the long at buffer + (index * 4)
```

### Size override on a variable: `variable.BYTE[n]`

Any variable can be viewed as a run of bytes, words or longs:

```spin2
VAR
  LONG myLong

PUB main()
  myLong.BYTE[0] := $12           ' byte 0 of myLong
  myLong.BYTE[1] := $34           ' byte 1 of myLong
  myLong.WORD[0] := $5678         ' low word of myLong
```

### Bitfields

A bitfield suffix reaches into the value that was read or written:

```spin2
PUB main() | value, address
  address := $4000
  value := LONG[address].[7..0]   ' bits 7 to 0 of the long at address
  LONG[address].[31..24] := $FF   ' write bits 31 to 24
```

### Example

```spin2
VAR
  BYTE packet[64]

PUB WritePacket(length) | i
  LONG[@packet][0] := $AA55AA55   ' magic number
  LONG[@packet][1] := length      ' length field
  repeat i from 0 to length - 1
    BYTE[@packet + 8][i] := i     ' payload

PUB ReadWord(address) : value
  value := WORD[address]          ' a 16-bit read, zero-extended

PUB ExtractFields(packedValue) : lowByte, highWord
  lowByte := packedValue.BYTE[0]      ' the low byte
  highWord := packedValue.WORD[1]     ' the high word
```

## Built-in Functions

Each size has four hub-memory functions. `count` is in items of that size, not in bytes.

| Function | Does |
|---|---|
| `BYTEFILL(address, value, count)` | write `value` into `count` bytes |
| `BYTEMOVE(dest, source, count)` | copy `count` bytes |
| `BYTESWAP(addr1, addr2, count)` | exchange `count` bytes between the two areas |
| `BYTECOMP(addr1, addr2, count)` | compare `count` bytes, returns -1 when all match, otherwise 0 |

`WORD...` and `LONG...` do the same on words and longs.

- `*SWAP` and `*COMP` need `{Spin2_v45}` or later. Without it the compiler stops with `"BYTESWAP" requires {Spin2_v45} or later`. `*FILL` and `*MOVE` work at any version.
- `*COMP` returns 0 when `count` is 0 (`comp_buff` in the interpreter returns before it can set the match result).
- `*MOVE` copies from the end when the source is below the destination, so an overlapping copy gives the right result either way (`move_fwd` and `move_rev` in the interpreter).

```spin2
{Spin2_v45}
PUB InitBuffer(pBuffer, size)
  BYTEFILL(pBuffer, 0, size)              ' zero the buffer

PUB CopyTable(pDest, pSrc, count)
  LONGMOVE(pDest, pSrc, count)            ' copy longs

PUB Exchange(pFirst, pSecond, count)
  WORDSWAP(pFirst, pSecond, count)        ' swap two word tables

PUB CompareBuffers(p1, p2, size) : match
  match := BYTECOMP(p1, p2, size)         ' -1 if equal, 0 if different
```

## Data Constructors

`BYTE(...)`, `WORD(...)` and `LONG(...)` build a run of constant data inside the method and **yield the hub address of that data**. The compiler emits a `bc_string` bytecode that pushes the address and skips over the data (`compileConData()`).

```spin2
PUB main() | pData
  pData := BYTE(1, 2, 3)                          ' pData holds the address of three bytes
  pData := WORD(1000, 2000)                       ' two words
  pData := LONG(5.0, $12345678)                   ' two longs, the first a float
  pData := BYTE($12, $00, $FF, WORD $1234, LONG 7)    ' mixed sizes
```

- Every value must be a constant. `BYTE(cmd, 0)` with a variable `cmd` stops with `Expected a constant, unary operator, or "("`.
- A size in front of one value overrides it for that value only. The next value is back to the constructor's own size.
- The total cannot exceed 255 bytes. A 256th byte stops with `BYTE/WORD/LONG data cannot exceed 255 bytes (m011)`.
- Only a `LONG` item may be a float. `BYTE(5.0)` stops with `Floating-point not allowed in integer expression`.

## PASM2 Usage

### Data labels

In a `DAT` block that runs as cog code (after `ORG`), a data label must sit on a long boundary. This code:

```spin2
DAT
        org     0
entry   jmp     #entry
myByte  byte    $FF
myWord  word    $1234

PUB main()
```

stops with `Cog symbol must be long-aligned` at `myWord`, because the byte before it left the cog address in the middle of a long. Keep labeled data in cog code `LONG`, or put byte and word data in hub memory with `ORGH`:

```spin2
DAT
        org     0
entry   jmp     #entry
myLong  long    $12345678

        orgh
hubByte byte    $FF
hubWord word    $1234

PUB main()
```

### Hub memory instructions

| Read | Write | Size |
|---|---|---|
| `RDBYTE dest, address` | `WRBYTE source, address` | 8 bits, a read zero-extends |
| `RDWORD dest, address` | `WRWORD source, address` | 16 bits, a read zero-extends |
| `RDLONG dest, address` | `WRLONG source, address` | 32 bits |

### Example

```spin2
DAT
        org     0

entry   mov     addr, ##hubBuf          ' hub address of the data below
        rdbyte  value, addr             ' read a byte from hub[addr]
        rdword  value, addr             ' read a word from hub[addr]
        wrlong  value, addr             ' write a long to hub[addr]
        rdlong  data, ptra++            ' read a long, then add 4 to PTRA
        jmp     #entry

addr    long    0
value   long    0
data    long    0

        orgh
hubBuf  byte    $12, $34, $56, $78

PUB main()
```

## Summary Table

| Context | BYTE | WORD | LONG | Notes |
|---------|------|------|------|-------|
| VAR declaration | `BYTE x` | `WORD x` | `LONG x` | Instance variables, not aligned |
| VAR array | `BYTE x[n]` | `WORD x[n]` | `LONG x[n]` | `n` items |
| VAR pointer | `^BYTE p` | `^WORD p` | `^LONG p` | 4 bytes, no arrays |
| Local variable | `\| BYTE x` | `\| WORD x` | `\| LONG x` | Per-name size |
| Parameter | not allowed | not allowed | not allowed | Always LONG-sized; `^` pointers and structures only |
| Result | not allowed | not allowed | not allowed | Always LONG-sized; `^` pointers and structures only |
| DAT data | `BYTE val` | `WORD val` | `LONG val` | Initialized data |
| Memory access | `BYTE[addr]` | `WORD[addr]` | `LONG[addr]` | Hub memory read and write |
| Size override | `.BYTE[n]` | `.WORD[n]` | `.LONG[n]` | Pieces of a variable |
| Fill function | `BYTEFILL()` | `WORDFILL()` | `LONGFILL()` | Memory fill |
| Move function | `BYTEMOVE()` | `WORDMOVE()` | `LONGMOVE()` | Memory copy |
| Swap function | `BYTESWAP()` | `WORDSWAP()` | `LONGSWAP()` | Needs v45 |
| Compare function | `BYTECOMP()` | `WORDCOMP()` | `LONGCOMP()` | Needs v45 |
| Data constructor | `BYTE(...)` | `WORD(...)` | `LONG(...)` | Constants only, yields an address |
| PASM2 read | `RDBYTE` | `RDWORD` | `RDLONG` | Hub read |
| PASM2 write | `WRBYTE` | `WRWORD` | `WRLONG` | Hub write |

## Practical Notes

1. **Choose the size for the data, not the parameter.** Parameters and results are LONGs whatever you do, so use `BYTE` and `WORD` for arrays, buffers and tables, where the saving is real.
2. **Align on purpose.** VAR variables are packed. Put `ALIGNW` or `ALIGNL` in front of a word or long that must sit on its boundary.
3. **Use the built-ins for blocks.** The interpreter moves and fills in bursts of up to 16 longs (`move_fwd_loop`), which a Spin2 `repeat` loop does not.
4. **Check pointer arithmetic against the pointer type.** `[ptr]++` steps by the size the pointer was declared with.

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
