# PNut-TS - FIELD Operator Usage Guide
A joint project between Chip Gracey and Stephen M Moraco.

![Project Maintenance][maintenance-shield]

[![License][license-shield]](../../../LICENSE)

[![Release][Release-shield]](https://github.com/ironsheep/PNut-TS/releases)

[![GitHub issues][Issues-shield]](https://github.com/ironsheep/PNut-TS/issues)

On this page you'll learn how to pack small values (1-bit flags, 2-bit states, 12-bit IDs) into ordinary byte, word or long storage with `^@` field pointers and the `FIELD` operator, and which storage size each field width needs. The syntax and the compiler's behavior were checked by compiling (`ct_upat()` in `src/classes/spinResolver.ts`). What the P2 does with a field pointer at run time comes from the Spin2 interpreter source (`src/ext/Spin2_interpreter.spin2`: `mfieldh`, `fieldih`, `fieldh`, `rdf`, `wrf`). We have not run these examples on hardware.

## Table of Contents

On this Page:

- [Overview](#overview) - what `FIELD` does and the version it needs
- [Field Pointers](#field-pointers) - making one with `^@`, and what it holds
- [Reading and Writing Fields](#reading-and-writing-fields) - `FIELD[ptr][index]`
- [Choosing the Storage](#choosing-the-storage) - which width fits which container
- [A Worked Example: Flash Block Table](#a-worked-example-flash-block-table) - three arrays in one object
- [Fields in Registers and Variables](#fields-in-registers-and-variables) - `^@` on a register or a VAR
- [FIELD versus Direct Bitfield Access](#field-versus-direct-bitfield-access) - which to use
- [Things to Know](#things-to-know) - cost, alignment, and the read-modify-write
- [Summary](#summary)
- [How to Contribute](#how-to-contribute)

Additional pages:

- [Data Packing and Alignment Guide](Data-Packing-Alignment-Guide.md) - how `BYTE`, `WORD` and `LONG` storage is laid out
- [Pointer Usage Guide](Pointer-Usage-Guide.md) - typed pointers
- [STRUCT Usage Guide](STRUCT-Usage-Guide.md) - structures with bitfield members
- [PNut-TS documentation index](../../README.md) - the rest of the documentation

## Overview

`FIELD` reads and writes a packed field through a field pointer. With it you can:

- keep an array of values that are narrower than a byte, word or long
- read and write one element without writing the shifts and masks yourself
- pick the element at run time, with an index

`FIELD` and `^@` are part of the base Spin2 language. No version directive is needed. (If the same file uses `STRUCT`, that needs `{Spin2_v45}` on its own.)

## Field Pointers

A **field pointer** is one long that holds four things (`mfieldh` in the interpreter):

| Bits | Holds |
|------|-------|
| 31:30 | The container: 0 for a register, 1 for a byte, 2 for a word, 3 for a long |
| 29:25 | The field width, as width minus 1 |
| 24:20 | The bit position of the first field inside its container |
| 19:0 | The address of the container. For a register this is the register number, in 8:0 |

You make one with `^@` and a variable that carries a bitfield. This is the general form, with placeholder names:

```text
fieldPointer := ^@variable.[highBit..lowBit]
```

The field is `highBit - lowBit + 1` bits wide and the pointer starts at `lowBit`. The container is the size of the variable: a `BYTE` makes a byte container, a `WORD` a word container, a `LONG` a long container. `^@variable` with no bitfield makes a pointer to the whole variable. A single bit is `.[n]`.

```spin2
DAT
  flagStorage   BYTE    0[100]        ' 800 bits for 1-bit flags
  stateStorage  BYTE    0[50]         ' 400 bits for 2-bit states
  idStorage     WORD    0[150]        ' 2400 bits for 12-bit IDs

VAR
  LONG  flagField                     ' pointer to 1-bit flags
  LONG  stateField                    ' pointer to 2-bit states
  LONG  idField                       ' pointer to 12-bit IDs

PUB Initialize()
  flagField  := ^@flagStorage.[0]           ' 1-bit fields
  stateField := ^@stateStorage.[1..0]       ' 2-bit fields
  idField    := ^@idStorage.[11..0]         ' 12-bit fields
```

The interpreter builds the pointer each time `^@` runs, so make it once and keep it, as above.

## Reading and Writing Fields

The general form, with placeholder names:

```text
value := FIELD[fieldPointer][index]         ' read the field at index
FIELD[fieldPointer][index] := value         ' write it
```

With no `[index]`, `FIELD[fieldPointer]` is the first field. The index counts fields from the one the pointer names: element `n` starts `n * width` bits later, so fields pack back to back with no gaps.

```spin2
VAR
  LONG  flagField, stateField, idField

PUB GetFlag(index) : flagValue
  flagValue := FIELD[flagField][index]      ' 0 or 1

PUB GetState(index) : stateValue
  stateValue := FIELD[stateField][index]    ' 0 to 3

PUB GetID(index) : idValue
  idValue := FIELD[idField][index]          ' 0 to 4095

PUB SetFlag(index, value)
  FIELD[flagField][index] := value

PUB SetState(index, value)
  FIELD[stateField][index] := value

PUB SetID(index, value)
  FIELD[idField][index] := value
```

A read returns the field as an unsigned number. A write keeps only the low bits that fit the width, so `FIELD[stateField][i] := 5` stores 1.

A field element takes the usual modify-and-assign forms:

```spin2
VAR
  LONG  fieldPointer

PUB Modify(index, value)
  FIELD[fieldPointer][index]++              ' increment
  FIELD[fieldPointer][index]--              ' decrement
  FIELD[fieldPointer][index] += value
  FIELD[fieldPointer][index] -= value
  FIELD[fieldPointer][index] &= value
  FIELD[fieldPointer][index] |= value
  FIELD[fieldPointer][index] ^= value
  FIELD[fieldPointer][index]~               ' set to 0
  FIELD[fieldPointer][index]~~              ' set every bit of the field to 1
```

```spin2
VAR
  LONG  flagField

PUB ToggleFlag(index)
  FIELD[flagField][index] ^= 1

PUB ClearFlag(index)
  FIELD[flagField][index]~

PUB SetFlagTrue(index)
  FIELD[flagField][index]~~                 ' every bit of a 1-bit field is bit 0
```

## Choosing the Storage

The interpreter finds a field by computing its bit address, then reading one container (one byte, word or long, whichever the pointer names) starting at the byte that holds the field's first bit, and pulling the field out of it. That works only when the field, counted from its bit position inside that first byte (0 to 7), fits inside the container.

So there is one rule: **the position inside the byte plus the width must not exceed the container size** for any element you use. For a pointer that starts at bit 0 (`.[w-1..0]`), the position inside the byte takes every multiple of `gcd(width, 8)` from 0 up as the index runs, so the worst case is `8 - gcd(width, 8)`. If the pointer starts above bit 0, work out the positions the same way from that start bit.

| Width | Worst position in a byte | Smallest container |
|-------|--------------------------|--------------------|
| 1 | 7 | byte |
| 2 | 6 | byte |
| 3 | 7 | word |
| 4 | 4 | byte |
| 5 to 7 | up to 7 | word |
| 8 | 0 | byte |
| 9 | 7 | word |
| 10 | 6 | word |
| 11 | 7 | long |
| 12 | 4 | word |
| 13 to 15 | up to 7 | long |
| 16 | 0 | word |

Widths 1, 2, 4 and 8 work in a `BYTE` array, and the usual flag, state and nibble arrays use those. A 12-bit field works in a `WORD` array because it can start only at bit 0 or bit 4 of a byte. A 3-bit field does not work in a `BYTE` array: element 2 starts at bit 6 and needs bits 6 to 8, and a byte read has no bit 8. Use a `WORD` array for it.

The container is also what a write puts back. A write reads the whole container, changes the field's bits, and writes the whole container again, so leave room after the last field for one whole container. Count storage as `(count * width + 7) / 8` bytes, and add enough bytes at the end that a word or long starting at the last field's first byte still lies inside your array.

The exact numbers for a few common cases:

| Fields | Storage |
|--------|---------|
| 100 1-bit flags | `(100 * 1 + 7) / 8 = 13` bytes |
| 50 2-bit states | `(50 * 2 + 7) / 8 = 13` bytes |
| 200 12-bit IDs | `(200 * 12 + 15) / 16 = 150` words, 300 bytes |

## A Worked Example: Flash Block Table

This follows the layout of a flash file system: 256 blocks, each with a 12-bit block number per ID, a 1-bit valid flag per ID, and a 2-bit state per block.

```spin2
CON
  BLOCKS = 256                              ' number of blocks in flash

  ID_TO_BLOCKS_SZ = (BLOCKS * 12 + 15) / 16 ' 12-bit fields in WORDs
  FLAGS_SIZE      = (BLOCKS * 1 + 7) / 8    ' 1-bit fields in BYTEs
  STATES_SIZE     = (BLOCKS * 2 + 7) / 8    ' 2-bit fields in BYTEs

  B_FREE = %00                              ' block is free
  B_TEMP = %01                              ' block is temporary
  B_HEAD = %10                              ' block is a file head
  B_BODY = %11                              ' block is file body

DAT
  IDToBlocks    WORD    0[ID_TO_BLOCKS_SZ]  ' ID-to-block mapping, 12 bits each
  IDValids      BYTE    0[FLAGS_SIZE]       ' ID validity, 1 bit each
  BlockStates   BYTE    0[STATES_SIZE]      ' block states, 2 bits each

  IDToBlock     LONG    0                   ' pointer to the 12-bit fields
  IDValid       LONG    0                   ' pointer to the 1-bit fields
  BlockState    LONG    0                   ' pointer to the 2-bit fields

PUB Initialize()
  IDToBlock  := ^@IDToBlocks.[11..0]
  IDValid    := ^@IDValids.[0]
  BlockState := ^@BlockStates.[1..0]

PUB AllocateBlock() : blockAddress
  repeat blockAddress from 0 to BLOCKS - 1
    if FIELD[BlockState][blockAddress] == B_FREE
      FIELD[BlockState][blockAddress] := B_TEMP
      return blockAddress
  return -1                                 ' no free blocks

PUB SetBlockAsHead(blockID, blockAddress)
  FIELD[IDToBlock][blockID] := blockAddress
  FIELD[IDValid][blockID]~~                 ' mark the ID valid
  FIELD[BlockState][blockAddress] := B_HEAD

PUB FreeBlock(blockID) | blockAddress
  if FIELD[IDValid][blockID]
    blockAddress := FIELD[IDToBlock][blockID]
    FIELD[BlockState][blockAddress] := B_FREE
    FIELD[IDValid][blockID]~

PUB IsBlockFree(blockAddress) : isFree
  isFree := FIELD[BlockState][blockAddress] == B_FREE

PUB GetBlockAddress(blockID) : blockAddress
  if FIELD[IDValid][blockID]
    blockAddress := FIELD[IDToBlock][blockID]
  else
    blockAddress := -1                      ' invalid ID
```

## Fields in Registers and Variables

`^@` works on a register or a `VAR`, not only on DAT storage. A register pointer has container type 0 and holds the register number:

```spin2
PUB GetRegisterField() : value | fieldPtr
  fieldPtr := ^@DIRA.[23..21]               ' 3-bit field, DIRA bits 23 to 21
  value := FIELD[fieldPtr]                  ' read it
```

A `VAR` long works the same way:

```spin2
VAR
  LONG myValue

PUB Example() : value | bits3Field
  myValue := $12345678
  bits3Field := ^@myValue.[23..21]          ' bits 23 to 21 of myValue
  value := FIELD[bits3Field]                ' 1 for $12345678
```

## FIELD versus Direct Bitfield Access

Use a plain bitfield, `myLong.[7..0]`, for one field at a fixed position. Use `FIELD` when the position depends on an index or you pass the field around as a value.

```spin2
VAR
  LONG myLong, fieldPtr

PUB Compare(index) : same | direct, packed
  direct := myLong.[7..0]                   ' fixed position, read directly
  packed := FIELD[fieldPtr][index]          ' one of an array of packed fields
  same := direct == packed
```

## Things to Know

1. **Cost.** A `FIELD` access runs more interpreter code than a plain array access, and a write runs a read, a mask-and-merge and a write. You pay that for the memory you save.
2. **Fields are contiguous.** Nothing is aligned or padded between fields, and a field can straddle a byte boundary as long as the container rule above holds.
3. **Interrupts.** The interpreter wraps a field write in a `REP` block so that an interrupt in your own cog cannot split the read-modify-write (`wrf`). Another cog can still change a neighboring field in the same container between your read and your write, so two cogs should not update fields that share a container without a lock.

## Summary

| Operation | Syntax | Description |
|-----------|--------|-------------|
| Make a pointer | `ptr := ^@var.[h..l]` | Field pointer to a bitfield of `var` |
| Read | `v := FIELD[ptr][i]` | Field `i`, unsigned |
| Write | `FIELD[ptr][i] := v` | Low bits of `v` that fit the width |
| Increment | `FIELD[ptr][i]++` | Add 1 to the field |
| Clear | `FIELD[ptr][i]~` | Set the field to 0 |
| Set | `FIELD[ptr][i]~~` | Set every bit of the field |
| Modify | `FIELD[ptr][i] op= v` | Any modify-and-assign operator |

A last pair of examples, a flag array and a state array:

```spin2
CON
  COUNT = 100

DAT
  flags     BYTE    0[(COUNT + 7) / 8]
  flagPtr   LONG    0

PUB InitFlags()
  flagPtr := ^@flags.[0]

PUB SetFlag(n)
  FIELD[flagPtr][n]~~

PUB ClearFlag(n)
  FIELD[flagPtr][n]~

PUB TestFlag(n) : isSet
  isSet := FIELD[flagPtr][n]
```

```spin2
CON
  COUNT = 100
  STATE_IDLE    = 0
  STATE_RUNNING = 1
  STATE_PAUSED  = 2
  STATE_ERROR   = 3

DAT
  states    BYTE    0[(COUNT * 2 + 7) / 8]
  statePtr  LONG    0

PUB InitStates()
  statePtr := ^@states.[1..0]

PUB SetState(n, state)
  FIELD[statePtr][n] := state

PUB GetState(n) : state
  state := FIELD[statePtr][n]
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
