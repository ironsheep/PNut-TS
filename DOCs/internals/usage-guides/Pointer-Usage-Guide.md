# PNut-TS - Pointer Usage Guide
A joint project between Chip Gracey and Stephen M Moraco.

![Project Maintenance][maintenance-shield]

[![License][license-shield]](../../../LICENSE)

[![Release][Release-shield]](https://github.com/ironsheep/PNut-TS/releases)

[![GitHub issues][Issues-shield]](https://github.com/ironsheep/PNut-TS/issues)

On this page you'll learn how typed pointers (`^BYTE`, `^WORD`, `^LONG`) and structure pointers (`^structName`) work in Spin2: how to declare them, point them at data, read and write through them, and step them along an array. One rule carries most of the page, so it comes first. Every example compiles as written; the ones that compile only as part of a larger file say so.

## Table of Contents

On this Page:

- [Language Version Requirement](#language-version-requirement) - typed pointers need Spin2 v45 or later
- [The One Rule](#the-one-rule) - a pointer named alone is the thing it points to
- [Overview](#overview) - the four pointer types
- [Declaring Pointers](#declaring-pointers) - VAR, locals, parameters, return values
- [Getting Addresses: The @ Operator](#getting-addresses-the--operator) - pointing a pointer at data
- [Dereferencing Pointers](#dereferencing-pointers) - reading, writing, indexing, structure members
- [Pointer Arithmetic](#pointer-arithmetic) - stepping a pointer along memory
- [Modify-and-Assign Through Pointers](#modify-and-assign-through-pointers) - `+=`, `|=` and friends
- [Common Pointer Patterns](#common-pointer-patterns) - traversal, buffers, strings, structure arrays
- [Pointer Safety and Best Practices](#pointer-safety-and-best-practices) - initialization, bounds, null, alignment
- [Summary Table](#summary-table) - the syntax at a glance
- [Comparison with BYTE[]/WORD[]/LONG[] Memory Access](#comparison-with-bytewordlong-memory-access) - when to use which
- [How to Contribute](#how-to-contribute)

Additional pages:

- [STRUCT Usage Guide](STRUCT-Usage-Guide.md) - structures and their members
- [Method Pointer Usage Guide](Method-Pointer-Usage-Guide.md) - pointers to methods, which are a different thing
- [Addressing Usage Guide](Addressing-Usage-Guide.md) - the `@`, `@@` and `^@` operators
- [BYTE, WORD and LONG Usage Guide](BYTE-WORD-LONG-Usage-Guide.md) - `BYTE[]`, `WORD[]` and `LONG[]` memory access
- [PNut-TS documentation index](../../README.md) - the rest of the documentation

## Language Version Requirement

**Typed pointers arrived with Spin2 version 45, so write `{Spin2_v45}` or later.**

Put the language version directive in a comment ahead of the first line of code (`getVersionFromHeader()` in `src/classes/spinDocument.ts` reads only the header comments):

```spin2
{Spin2_v45}
CON
  _clkfreq = 200_000_000

VAR
  ^BYTE  byteDataPtr
  ^WORD  wordDataPtr
  ^LONG  longDataPtr

PUB main()
  repeat
```

`{Spin2_v44}` is refused outright, with `{Spin2_v44} is no longer supported due to changes in data structures beginning in v45`. That message is where the v45 date comes from.

The directive does not gate the `^` syntax, though. Neither PNut (`REF-V52A/p2com.asm`, `check_ptr`) nor PNut-TS tests the language version before it accepts `^`. The `VAR ^BYTE byteDataPtr` block above also compiles with `{Spin2_v41}`, `{Spin2_v43}` and with no directive at all. Write the v45 directive anyway: it records the level the code was written for, and it is what the other language-level features you are likely to use alongside pointers (STRUCT, for one) need.

**NOTE:** *`@` (address-of) and `BYTE[]`/`WORD[]`/`LONG[]` memory access are part of the base Spin2 language and need no version directive.*

The examples below that start without a directive are fragments. Read them as living in a file that starts with `{Spin2_v45}` or later.

## The One Rule

**A pointer variable named alone is the variable it points to. The pointer itself is written in brackets: `[ptr]`.**

| You write | You get |
|-----------|---------|
| `ptr` | the value that `ptr` points to (`v := ptr` reads it, `ptr := v` writes it) |
| `[ptr]` | the pointer itself, a plain 32-bit address (`[ptr] := @buffer` points it) |
| `ptr[i]` | the element `i` places along from the one `ptr` points to |
| `[ptr]++` | the pointer, stepped by the element size |
| `ptr++` | the pointed-to value, incremented |

The compiler proves this itself. For a `^LONG` named `ptr`, `v := ptr` compiles to the same bytecode as `v := LONG[ptr]` (where `ptr` is a plain LONG holding the address). `[ptr] := 4` and `v := [ptr]` compile to the same bytecode as for a plain LONG. The grammar sits in the comment above `checkVariable()` in `src/classes/spinResolver.ts`: `hubptr {.BYTE/WORD/LONG} {[index]}` reads the pointed-to element, and `[hubptr]` is the pointer.

Everything else on this page follows from it.

## Overview

A pointer is a 32-bit value holding a memory address, with the type of the data at that address attached. That gives you:
- direct access to memory at any address,
- array traversal without index arithmetic,
- pass-by-reference method parameters,
- structures linked by address.

Spin2 has four kinds of typed pointer:

| Pointer Type | Syntax | Points To | Step Size |
|--------------|--------|-----------|-----------|
| Byte pointer | `^BYTE` | 8-bit data | 1 byte |
| Word pointer | `^WORD` | 16-bit data | 2 bytes |
| Long pointer | `^LONG` | 32-bit data | 4 bytes |
| Struct pointer | `^structName` | Structure data | Structure size |

---

## Declaring Pointers

### VAR Block Declarations

```spin2
CON
  _clkfreq = 200_000_000
  STRUCT myStruct(a, b)

VAR
  ^BYTE  byteDataPtr          ' Pointer to byte data
  ^WORD  wordDataPtr          ' Pointer to word data
  ^LONG  longDataPtr          ' Pointer to long data
  ^myStruct structDataPtr     ' Pointer to structure data

PUB main()
  repeat
```

### Names to avoid

A pointer name that spells a cog register, in any capitalization, is rejected. `pB` is the register `PB`, so `PUB main() | ^BYTE pB` stops with `Expected a unique variable name, STRUCT name, BYTE, WORD, LONG, "^", ALIGNW, or ALIGNL (m241)`. Use descriptive names (`bytePtr`, `bufferPtr`) and you will not trip over `PA`, `PB`, `PR0` and the other register names.

### Local Variable Declarations

Declare pointer locals after `|` in the method signature:

```spin2
CON
  _clkfreq = 200_000_000
  STRUCT point(x, y)

PUB Process() | ^BYTE bytePtr, ^LONG dataPtr, ^point pointPtr
  ' bytePtr, dataPtr, and pointPtr are local pointers
```

### Parameter Declarations

A pointer can be a method parameter. Every name in a parameter list is a plain LONG unless it carries `^BYTE`, `^WORD`, `^LONG` or `^structName`. Writing `LONG length` in the list is an error (`Expected a unique parameter name (m220)`), so just write `length`:

```spin2
CON
  _clkfreq = 200_000_000
  STRUCT point(x, y)

PUB ProcessBuffer(^BYTE bufferPtr, length)
  ' bufferPtr points to byte data, length is a plain LONG

PUB ModifyValue(^LONG valuePtr)
  ' valuePtr points to a long

PUB UpdatePoint(^point pointPtr)
  ' pointPtr points to a point structure
```

### Return Value Declarations

A method can return a pointer. A return pointer is a pointer variable like any other, so you set it with `[name] := ...` or return an address with `return`:

```spin2
CON
  _clkfreq = 200_000_000
  STRUCT point(x, y)

VAR
  BYTE  myBuffer[32]
  LONG  items[8]
  point origin

PUB GetBuffer() : ^BYTE result
  [result] := @myBuffer

PUB FindItem() : ^LONG itemPtr
  return @items[3]

PUB GetOrigin() : ^point originPtr
  [originPtr] := @origin
```

### Pointer Arrays

Pointers themselves cannot be arrays. The next block fails to compile, with `Pointers cannot be arrays (m480)`:

```spin2
{Spin2_v45}
CON
  _clkfreq = 200_000_000

VAR
  ^BYTE pointerArray[10]    ' ERROR: Pointers cannot be arrays

PUB main()
  repeat
```

A local in a method's `|` list gives the same error with `(m481)`. A pointer can point at an array of data, and a LONG array can hold raw addresses that you load into a pointer with `[ptr] := addressTable[0]`.

---

## Getting Addresses: The `@` Operator

`@` returns the address of a variable, array element or structure member. To point a pointer at it, assign to `[ptr]`.

### Basic Address-Of

```spin2
CON
  _clkfreq = 200_000_000

VAR
  BYTE  myByte
  WORD  myWord
  LONG  myLong
  BYTE  buffer[256]

PUB Example() | ^BYTE bytePtr, ^WORD wordPtr, ^LONG longPtr
  [bytePtr] := @myByte      ' Point at myByte
  [wordPtr] := @myWord      ' Point at myWord
  [longPtr] := @myLong      ' Point at myLong
  [bytePtr] := @buffer      ' Point at buffer[0]
```

### Array Element Addresses

```spin2
CON
  _clkfreq = 200_000_000

VAR
  LONG values[100]

PUB Example() | ^LONG longPtr
  [longPtr] := @values      ' Address of values[0]
  [longPtr] := @values[0]   ' Same as above
  [longPtr] := @values[50]  ' Address of values[50]
```

### Structure Member Addresses

```spin2
CON
  _clkfreq = 200_000_000
  STRUCT point(x, y)
  STRUCT line(point a, point b)

VAR
  line myLine

PUB Example() | ^LONG xPtr, ^point pointPtr
  [xPtr] := @myLine.a.x     ' Address of the x member
  [pointPtr] := @myLine.a   ' Address of point a
```

### Method Pointers

A pointer to a method is a different mechanism from a typed data pointer. The [Method Pointer Usage Guide](Method-Pointer-Usage-Guide.md) covers it.

### String Addresses

```spin2
CON
  _clkfreq = 200_000_000

PUB Example() | ^BYTE strPtr
  [strPtr] := @"Hello, World!"  ' Address of an inline string
  [strPtr] := string("Test")    ' Address of a string constant
```

---

## Dereferencing Pointers

### Reading Through Pointers

Name the pointer, and you read what it points to:

```spin2
CON
  _clkfreq = 200_000_000

VAR
  ^BYTE bytePtr
  ^WORD wordPtr
  ^LONG longPtr

PUB Example() | value
  value := bytePtr          ' Read the byte at bytePtr
  value := wordPtr          ' Read the word at wordPtr
  value := longPtr          ' Read the long at longPtr
```

### Writing Through Pointers

```spin2
CON
  _clkfreq = 200_000_000

VAR
  ^BYTE bytePtr
  ^WORD wordPtr
  ^LONG longPtr

PUB Example()
  bytePtr := $FF            ' Write a byte at bytePtr
  wordPtr := $1234          ' Write a word at wordPtr
  longPtr := $DEADBEEF      ' Write a long at longPtr
```

### Indexed Access Through Pointers

Index with brackets. The index counts elements of the pointer's type:

```spin2
CON
  _clkfreq = 200_000_000

PUB Example() | ^BYTE dataPtr, value, i
  value := dataPtr[0]       ' Same as dataPtr
  value := dataPtr[5]       ' The element 5 bytes from dataPtr

  repeat i from 0 to 99
    dataPtr[i] := 0         ' Clear 100 bytes
```

`v := longPtr[3]` compiles to the same bytecode as `v := LONG[address][3]`, so the index is scaled by 4 for a `^LONG`.

### Overriding the Access Size

Add `.byte`, `.word` or `.long` after the pointer name to read or write a different size at the same address:

```spin2
CON
  _clkfreq = 200_000_000

PUB Example() | ^LONG longPtr, value
  value := longPtr.byte[2]  ' Byte 2 of the long
  longPtr.word[1] := 3      ' The upper word of the long
  value := longPtr.long[1]  ' The next long
```

### Structure Pointer Access

For structure pointers, use dot notation directly on the pointer:

```spin2
CON
  _clkfreq = 200_000_000
  STRUCT point(x, y)

VAR
  ^point pointPtr

PUB Example() | value
  pointPtr.x := 100         ' Write to the x member
  pointPtr.y := 200         ' Write to the y member
  value := pointPtr.x       ' Read the x member
```

### Whole-Structure Access

Named alone, a structure pointer is the whole structure it points to, so a plain assignment copies the structure. The pointer itself is still `[ptr]`:

```spin2
CON
  _clkfreq = 200_000_000
  STRUCT point(x, y)

VAR
  ^point pointPtr
  point storage

PUB Example() | point temp
  [pointPtr] := @storage    ' Point at storage

  temp := pointPtr          ' Copy the whole structure out
  pointPtr := temp          ' Copy the whole structure in
```

---

## Pointer Arithmetic

### Stepping the Pointer

`++` and `--` applied to the pointer, `[ptr]++`, step it by the size of what it points to:

| Pointer Type | `[ptr]++` / `[ptr]--` Steps By |
|--------------|-------------------------------|
| `^BYTE` | 1 byte |
| `^WORD` | 2 bytes |
| `^LONG` | 4 bytes |
| `^structName` | Structure size (bytes) |

```spin2
CON
  _clkfreq = 200_000_000

VAR
  ^BYTE bytePtr
  ^LONG longPtr

PUB Example()
  [bytePtr]++               ' Advance by 1 byte
  [bytePtr]--               ' Go back 1 byte

  [longPtr]++               ' Advance by 4 bytes
  [longPtr]--               ' Go back 4 bytes
```

Without the brackets, `ptr++` changes the pointed-to value instead. The compiler gives `longPtr++` the same bytecode as `LONG[address]++`.

### Pre-Increment and Post-Increment

Combine the step with an access. The bracket sits on the side where the step happens:

| Form | What happens |
|------|--------------|
| `ptr[++]` | Use the pointed-to value, then step the pointer forward |
| `ptr[--]` | Use the pointed-to value, then step the pointer back |
| `[++]ptr` | Step the pointer forward, then use the pointed-to value |
| `[--]ptr` | Step the pointer back, then use the pointed-to value |

```spin2
CON
  _clkfreq = 200_000_000

VAR
  BYTE buffer[16]

PUB Example() | ^BYTE bytePtr, value
  [bytePtr] := @buffer
  value := bytePtr[++]      ' Read buffer[0], then advance to buffer[1]
  value := [++]bytePtr      ' Advance to buffer[2], then read it
  value := bytePtr[--]      ' Read buffer[2], then go back to buffer[1]
  value := [--]bytePtr      ' Go back to buffer[0], then read it
  bytePtr[++] := 0          ' Clear buffer[0], then advance
```

### Structure Pointers with Stepping

```spin2
CON
  _clkfreq = 200_000_000
  STRUCT point(x, y)

VAR
  point points[10]
  ^point pointPtr

PUB Example() | value
  [pointPtr] := @points[0]

  value := pointPtr[++].x   ' Read x from the current point, then advance
  value := [++]pointPtr.x   ' Advance, then read x
```

### Plain Arithmetic on the Pointer

`[ptr]` is an ordinary LONG, so `+=`, `-=` and `:=` on it work in bytes, not elements. `[longPtr] += 4` moves a `^LONG` by one long. Only `++` and `--` scale by the type.

```spin2
CON
  _clkfreq = 200_000_000

PUB Example() | ^LONG longPtr, nextAddress
  [longPtr] += 4            ' Move the pointer 4 bytes (one long)
  nextAddress := [longPtr] + 4
```

### Clearing the Pointer

```spin2
CON
  _clkfreq = 200_000_000

PUB Example() | ^LONG longPtr
  [longPtr]~                ' Set the pointer to 0 (null)
  [longPtr]~~               ' Set the pointer to -1 (all bits set)
```

---

## Modify-and-Assign Through Pointers

Operators applied to the named pointer change the pointed-to value in place:

```spin2
CON
  _clkfreq = 200_000_000

PUB Example() | ^LONG longPtr, ^BYTE bytePtr
  longPtr += 10             ' Add 10 to the value at longPtr
  bytePtr -= 5              ' Subtract 5 from the value at bytePtr

  bytePtr |= $80            ' Set the high bit
  bytePtr &= $0F            ' Mask to the low nibble
  longPtr ^= $FF            ' XOR with $FF

  longPtr++                 ' Increment the pointed-to value
  longPtr--                 ' Decrement the pointed-to value
  longPtr~                  ' Clear the pointed-to value to 0
  longPtr~~                 ' Set all bits of the pointed-to value
```

---

## Common Pointer Patterns

### Array Traversal

```spin2
CON
  _clkfreq = 200_000_000

VAR
  BYTE buffer[256]

PUB ClearBuffer() | ^BYTE bytePtr
  [bytePtr] := @buffer
  repeat 256
    bytePtr[++] := 0        ' Clear a byte and advance

PUB ClearBuffer2() | ^BYTE bytePtr
  [bytePtr] := @buffer
  repeat 256
    bytePtr~                ' Clear the pointed-to byte
    [bytePtr]++             ' Then advance the pointer
```

### Linked List Traversal

A STRUCT member cannot itself be a typed pointer (`STRUCT node(^node next, data)` stops with `Expected ")" (m301)`). Store the next address in a plain LONG member and load it into the pointer with `[...] :=`:

```spin2
CON
  _clkfreq = 200_000_000
  STRUCT node(nextNode, data)

VAR
  ^node head
  node firstNode, secondNode

PUB TraverseList() | ^node current, total
  [head] := @firstNode
  firstNode.nextNode := @secondNode
  secondNode.nextNode := 0

  total := 0
  [current] := [head]
  repeat while [current] <> 0
    total += current.data
    [current] := current.nextNode
```

### Buffer Processing

```spin2
CON
  _clkfreq = 200_000_000

PUB ProcessPacket(^BYTE dataPtr, length) | total
  total := 0
  repeat length
    total += dataPtr[++]    ' Add each byte, advancing the pointer

PUB FillBuffer(^LONG bufferPtr, count, value)
  repeat count
    bufferPtr[++] := value
```

### String Operations

```spin2
CON
  _clkfreq = 200_000_000

PUB StringLength(^BYTE strPtr) : length
  length := 0
  repeat while strPtr[++] <> 0
    length++

PUB CopyString(^BYTE destPtr, ^BYTE srcPtr)
  repeat while srcPtr <> 0
    destPtr[++] := srcPtr[++]
  destPtr := 0              ' Null terminator
```

### Structure Array Processing

```spin2
CON
  _clkfreq = 200_000_000
  STRUCT point(x, y)

VAR
  point points[100]

PUB ScalePoints(scale) | ^point pointPtr
  [pointPtr] := @points
  repeat 100
    pointPtr.x *= scale
    pointPtr.y *= scale
    [pointPtr]++

PUB SumPoints() : totalX, totalY | ^point pointPtr
  [pointPtr] := @points
  totalX := 0
  totalY := 0
  repeat 100
    totalX += pointPtr.x
    totalY += pointPtr[++].y
```

---

## Pointer Safety and Best Practices

### Initialize Before Use

A pointer you have not pointed at anything holds whatever was in that variable, and `ptr := value` writes through it:

```spin2
CON
  _clkfreq = 200_000_000

VAR
  BYTE buffer[16]

PUB Example() | ^BYTE bytePtr
  [bytePtr] := @buffer      ' Initialize first!
  bytePtr := $5A            ' Now safe to write through it
```

### Bounds Checking

Pointers have no automatic bounds checking, so a loop must carry its own limit:

```spin2
CON
  _clkfreq = 200_000_000

PUB SafeCopy(^BYTE destPtr, ^BYTE srcPtr, maxLen) | i
  repeat i from 0 to maxLen - 1
    if srcPtr == 0
      quit
    destPtr[++] := srcPtr[++]
  destPtr := 0
```

### Null Pointer Checks

Test the pointer itself, in brackets, before you dereference it:

```spin2
CON
  _clkfreq = 200_000_000

PUB ProcessIfValid(^LONG valuePtr)
  if [valuePtr] <> 0
    valuePtr := valuePtr + 1
```

### Alignment Considerations

- `^BYTE` pointers can point anywhere.
- `^WORD` pointers work best at even addresses.
- `^LONG` pointers work best at 4-byte aligned addresses.

Spin2 does not stop you from using an unaligned address for a word or long. An aligned address is cheaper on the P2. This is general P2 hub behaviour, not something measured for this page.

### Pointer Type Consistency

Use the pointer type that matches the data. When you do want another view of the same memory, set a second pointer to the same address:

```spin2
CON
  _clkfreq = 200_000_000

VAR
  LONG values[10]

PUB Example() | ^LONG longPtr, ^BYTE bytePtr
  [longPtr] := @values      ' Correct: ^LONG for a LONG array

  [bytePtr] := @values      ' Points to the first byte of values[0]
  bytePtr := $12            ' Modifies the low byte of values[0]
```

---

## Summary Table

| Operation | Syntax | Description |
|-----------|--------|-------------|
| Declare byte ptr | `^BYTE ptr` | Pointer to byte data |
| Declare word ptr | `^WORD ptr` | Pointer to word data |
| Declare long ptr | `^LONG ptr` | Pointer to long data |
| Declare struct ptr | `^structName ptr` | Pointer to structure |
| Point at data | `[ptr] := @var` | Store the address of a variable in the pointer |
| Read through ptr | `v := ptr` | Read the pointed-to value |
| Write through ptr | `ptr := v` | Write the pointed-to value |
| Indexed access | `v := ptr[i]` | Element `i` along from the pointed-to one |
| Size override | `ptr.byte[2]` | Access the same address at another size |
| Struct member | `ptr.member` | Access a structure member |
| Whole structure | `temp := ptr` | Copy the pointed-to structure |
| Step pointer | `[ptr]++` | Advance the pointer by the element size |
| Post-step | `ptr[++]` | Use the pointed-to value, then advance |
| Pre-step | `[++]ptr` | Advance, then use the pointed-to value |
| Modify value | `ptr++` | Increment the pointed-to value |
| Modify-assign | `ptr += v` | Add `v` to the pointed-to value |
| Clear pointer | `[ptr]~` | Set the pointer to 0 |

---

## Comparison with BYTE[]/WORD[]/LONG[] Memory Access

Pointers and direct memory access are related but serve different purposes:

| Direct Access | Pointer Equivalent | Use Case |
|---------------|-------------------|----------|
| `BYTE[addr]` | `[ptr] := addr`, then `ptr` | One-time access |
| `BYTE[addr][i]` | `ptr[i]` or `ptr[++]` | Indexed access |
| `BYTE[@var]` | `[ptr] := @var`, then `ptr` | Variable address |

**Use direct access** for:
- one-time or infrequent access,
- known addresses,
- simple indexed access.

**Use pointers** for:
- repeated access to the same location,
- sequential traversal,
- pass-by-reference parameters,
- structures stored in arrays.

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
