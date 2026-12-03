# PNut-TS - STRUCT Usage Guide
A joint project between Chip Gracey and Stephen M Moraco.

![Project Maintenance][maintenance-shield]

[![License][license-shield]](../../../LICENSE)

[![Release][Release-shield]](https://github.com/ironsheep/PNut-TS/releases)

[![GitHub issues][Issues-shield]](https://github.com/ironsheep/PNut-TS/issues)

On this page you'll learn how to define a `STRUCT`, declare variables, parameters, results and pointers of that type, reach members and bitfields, and size and place a structure with `SIZEOF` and `OFFSETOF`. Every claim was checked against `src/classes/spinResolver.ts`, `src/classes/objectStructures.ts` or the interpreter, and every code block was compiled with PNut-TS.

## Table of Contents

On this Page:

- [Language Version Requirements](#language-version-requirements) - which directive turns on what
- [Defining Structures](#defining-structures) - syntax, member types, arrays, nesting, aliases
- [Bitfield Members](#bitfield-members) - named bit ranges and the nameless single member
- [Declaring Structure Variables](#declaring-structure-variables) - VAR, locals, parameters and results
- [Accessing Structure Members](#accessing-structure-members) - dot notation, nesting, arrays
- [Structure Pointers](#structure-pointers) - `^name`, `[ptr]`, stepping
- [Structure Operations](#structure-operations) - copy, multi-assign, swap, clear, compare
- [SIZEOF and OFFSETOF](#sizeof-and-offsetof) - size and member offset as constants
- [DAT Block Usage](#dat-block-usage) - naming data with a structure type
- [Practical Examples](#practical-examples) - graphics, motor control, sensors
- [Structure Size Calculation](#structure-size-calculation) - how sizes add up
- [Limits](#limits) - the numbers the compiler enforces
- [Summary Table](#summary-table) - the syntax at a glance
- [How to Contribute](#how-to-contribute)

Additional pages:

- [BYTE, WORD, and LONG Usage Guide](BYTE-WORD-LONG-Usage-Guide.md) - the member sizes
- [Pointer Usage Guide](Pointer-Usage-Guide.md) - typed pointers in full
- [FIELD Operator Usage Guide](FIELD-Operator-Usage-Guide.md) - another way to reach packed data
- [Porting Guide](../../../Porting.md) - the limits PNut has and PNut-TS does not
- [PNut-TS documentation index](../../README.md) - the rest of the documentation

## Language Version Requirements

| Feature | Needs | If it is missing |
|---|---|---|
| `STRUCT` definitions and `SIZEOF` | `{Spin2_v45}` or later | `"STRUCT" requires {Spin2_v45} or later` |
| `OFFSETOF` | `{Spin2_v53}` or later | the keyword is not known, so the line stops with an expression error |
| Named bitfields and the nameless single member | nothing beyond `STRUCT` | |

Put the directive on the first line of the file:

```spin2
{Spin2_v45}
CON
  STRUCT point(x, y)

PUB main()
```

The structure bitfields arrived with PNut v54. The compiler adds no keyword for them (there is no v54 symbol table in `parseUtils.ts`), so they work under any directive that enables `STRUCT`, and `{Spin2_v54}` is accepted but gates nothing. Every example below assumes `{Spin2_v45}` on the first line, and the ones that use `OFFSETOF` say `{Spin2_v53}`.

## Defining Structures

A structure is defined in a `CON` block with `STRUCT`:

| Member form | Meaning |
|---|---|
| `name` | one LONG |
| `BYTE name`, `WORD name`, `LONG name` | one member of that size |
| `name[count]` | `count` LONGs; `BYTE name[count]` and `WORD name[count]` work the same way |
| `otherStruct name` | a member that is another structure |
| `otherStruct name[count]` | `count` of them |

Members are laid out in the order written with no padding between them, so a `BYTE` followed by a `WORD` leaves the word at an odd offset.

```spin2
{Spin2_v45}
CON
  STRUCT point(x, y)                          ' two LONGs, 8 bytes
  STRUCT tinyPoint(BYTE x, BYTE y)            ' 2 bytes
  STRUCT mediumPoint(WORD x, WORD y)          ' 4 bytes
  STRUCT colorPoint(WORD x, WORD y, BYTE color)    ' 5 bytes
  STRUCT sensor(BYTE id, WORD value, LONG timestamp)    ' 7 bytes

PUB main()
```

Arrays and nesting:

```spin2
{Spin2_v45}
CON
  STRUCT buffer(BYTE data[256])               ' 256 bytes
  STRUCT bigData(values[4])                   ' 4 LONGs, 16 bytes
  STRUCT matrix(WORD row[4], WORD col[4])     ' 16 bytes
  STRUCT point(x, y)
  STRUCT line(point a, point b)               ' two points, 16 bytes
  STRUCT triangle(point p1, point p2, point p3)    ' 24 bytes

PUB main()
```

Nesting and arrays combine:

```spin2
{Spin2_v45}
CON
  STRUCT BIG(n[4])                            ' a 128-bit value, 4 LONGs
  STRUCT MotorCmd(cycl, BIG jerk)             ' 20 bytes
  STRUCT MotorCmds(MotorCmd cmd[8])           ' 160 bytes

PUB main()
```

An alias gives an existing structure a second name, with the same layout and size:

```spin2
{Spin2_v45}
CON
  STRUCT point(x, y)
  STRUCT coordinate = point                   ' coordinate is another name for point

PUB main()
```

A definition must sit inside its parentheses on one source line. To spread a long one over several lines, end each line with `...`:

```spin2
{Spin2_v45}
CON
  STRUCT motorSystem(head[4], ...
    spare[4], ...
    flags)

PUB main()
```

The member count after `[` must be 1 or more. `name[0]` stops with `Instance count cannot be less than 1`, and a count over `$10000` stops with `Instance count cannot exceed $10000`.

## Bitfield Members

A `BYTE`, `WORD` or `LONG` member can name bit ranges. Follow the member (and its count, if any) with `.name[bit]` or `.name[upper..lower]`, as many times as you like:

```spin2
{Spin2_v45}
CON
  STRUCT control(LONG mode.enable[0].level[3..1].prescale[15..8], count)

VAR
  control c

PUB main() | v
  c.mode.enable := 1              ' bit 0 of mode
  c.mode.level := 5               ' bits 3 to 1
  v := c.mode.prescale            ' bits 15 to 8
  c.mode.level++                  ' increment the field
  c.count := 2
```

- Bit numbers run 0 to 7 for `BYTE`, 0 to 15 for `WORD` and 0 to 31 for `LONG`. A number past the top stops with `Bit number exceeds BYTE/WORD/LONG boundary (m680)`.
- Write the high bit first. `[3..5]` stops with `Lower bit number cannot exceed upper bit number`.
- A member that is itself a structure cannot carry bitfields: `Bitfields are only allowed for BYTE/WORD/LONG members`.

A structure can also be a **single nameless member** with bitfields. It acts like a plain LONG (or BYTE or WORD) that happens to have named bit ranges, so you can assign it whole and still reach the pieces. A nameless member ends the definition: it cannot be followed by another member, and a comma after it stops with `Expected ")" (m301)`.

```spin2
{Spin2_v45}
CON
  STRUCT flags(LONG.ready[0].busy[1].code[7..4])

VAR
  flags f
  flags fArray[4]

PUB main() | v
  f := $A5                        ' assign the whole thing
  f.ready := 1                    ' reach a bit range
  v := f.code
  v := f.[3..0]                   ' the ordinary bitfield suffix still works
  fArray[2].busy := 1
```

## Declaring Structure Variables

### VAR block

```spin2
{Spin2_v45}
CON
  STRUCT point(x, y)
  STRUCT line(point a, point b)

VAR
  point myPoint                               ' one instance
  point points[10]                            ' an array of 10 instances
  line myLine
  line lines[5]

PUB main()
```

### Local variables

Declare them after `|`. A structure local takes its type in front of its name, like `BYTE` does:

```spin2
{Spin2_v45}
CON
  STRUCT point(x, y)
  STRUCT line(point a, point b)

PUB Calculate() | point p1, point p2, line segment
  p1.x := 0
  p1.y := 0
  p2.x := 100
  p2.y := 100
  segment.a := p1
  segment.b := p2
```

### Parameters and results

A structure parameter or result is passed by value, and each one takes as many longs as the structure has (rounded up). **A parameter cannot be an array.** `PUB ProcessPoints(point pts[10])` stops with `Expected "," or ")"`. To hand over many structures, pass a pointer to the first one.

```spin2
{Spin2_v45}
CON
  STRUCT point(x, y)
  STRUCT line(point a, point b)

VAR
  line drawLines[10]

PUB DrawLine(line segment) | v
  v := segment.a.x                            ' read a member of the copy
  v := segment.b.y

PUB GetOrigin() : point result
  result.x := 0
  result.y := 0

PUB GetEndpoints(line seg) : point start, point finish
  start := seg.a
  finish := seg.b

PUB Caller() | point first, point last, i
  first, last := GetEndpoints(drawLines[i])   ' two structures come back
  DrawLine(drawLines[i])
```

A structure that travels on the stack, as a parameter or a result or in a multiple assignment, can be at most 15 longs (60 bytes). A bigger one stops at the call with `Structures transferred on the stack must not exceed 15 longs` (`check_struct_stack_fit()`). Declaring a method with a bigger structure parameter is fine until something calls it.

## Accessing Structure Members

### Dot notation and nesting

```spin2
{Spin2_v45}
CON
  STRUCT point(x, y)
  STRUCT line(point a, point b)

VAR
  point p
  line myLine

PUB Example() | value
  p.x := 100                                  ' write a member
  p.y := 200
  value := p.x                                ' read a member
  myLine.a.x := 0                             ' a member of a member
  myLine.b.y := 100
```

### Arrays

```spin2
{Spin2_v45}
CON
  STRUCT point(x, y)
  STRUCT buffer(BYTE data[256])

VAR
  buffer buf
  point points[10]

PUB Example()
  buf.data[0] := $FF                          ' an array member
  buf.data[255] := $00
  points[0].x := 100                          ' an array of structures
  points[9].y := 0
```

An index may be a constant or a variable. A constant index must be 0 to $FFFF (`Structure index must be from 0 to $FFFF (m671)`), and one member access can use at most three runtime indexes (`Limit of 3 runtime structure index expressions exceeded`).

## Structure Pointers

Declare a structure pointer with `^` in front of the structure name. It takes 4 bytes. It works in a `VAR` block, in a local list and on a parameter or result, and it cannot be an array.

```spin2
{Spin2_v45}
CON
  STRUCT point(x, y)
  STRUCT line(point a, point b)

VAR
  ^point pPoint
  ^line pLine
  point storage

PUB ProcessPoint(^point p)
  p.x := p.x * 2                              ' members read and write through the pointer
  p.y := p.y * 2

PUB GetPointer() : ^point result
  [result] := @storage                        ' aim the result pointer at storage
```

### Which name means what

For a structure pointer, **the bare name is the structure it points to, and `[ptr]` is the pointer itself.** The code shows it. `[ptr] := @storage` compiles to a write of the pointer variable. `ptr := @storage` stops with the unhelpful `Expected ","`, because the bare name is a whole structure and a long cannot be assigned to one. `p := ptr` copies the pointed-to structure into `p`, and `v := [ptr]` reads the pointer.

```spin2
{Spin2_v45}
CON
  STRUCT point(x, y)

VAR
  ^point ptr
  point storage

PUB Example() | value, point copy
  [ptr] := @storage                           ' aim the pointer
  ptr.x := 100                                ' write through the pointer
  ptr.y := 200
  value := ptr.x                              ' read through the pointer
  copy := ptr                                 ' copy the whole pointed-to structure
  value := [ptr]                              ' the pointer value, the address of storage
```

### Stepping a pointer

`[ptr]++` and `[ptr]--` move the pointer by the size of the structure (`compileVariable()` sets the step to the structure size). The post and pre forms move it while reaching a member:

| Form | Does |
|---|---|
| `ptr[++].x` | reach the current element, then step forward one structure |
| `ptr[--].x` | reach the current element, then step back one structure |
| `[++]ptr.x` | step forward one structure, then reach the element |
| `[--]ptr.x` | step back one structure, then reach the element |

```spin2
{Spin2_v45}
CON
  STRUCT point(x, y)                          ' 8 bytes

VAR
  point points[10]
  ^point ptr

PUB Example() | value
  [ptr] := @points[0]                         ' first element
  ptr.x := 0                                  ' the current element
  ptr[++].x := 1                              ' write x, then advance to points[1]
  [++]ptr.x := 3                              ' advance to points[2], then write x
  [ptr]--                                     ' back up one element, 8 bytes
  value := ptr[--].x                          ' read x, then go back
```

## Structure Operations

All of these work on whole structures, and the two sides of a copy, swap or compare must be the same size. A swap of different sizes stops with `Structures must be same size (m581)`.

| Operation | Syntax | Compiled as |
|---|---|---|
| Copy | `a := b` | `BYTEMOVE` of the structure size |
| Multi-value assign | `a := v1, v2, ...` | one value for each long of the structure (its size rounded up to longs), in order |
| Swap | `a :=: b` | `BYTESWAP` of the structure size |
| Clear | `a~` | `BYTEFILL` with 0 |
| Set all bits | `a~~` | `BYTEFILL` with -1 |
| Equal / not equal | `a == b` / `a <> b` | `BYTECOMP` of the structure size, so it compares every byte |

```spin2
{Spin2_v45}
CON
  STRUCT point(x, y)
  STRUCT line(point a, point b)

VAR
  point p1, p2
  line seg

PUB Example() | same
  p1.x := 100
  p1.y := 200
  p2 := p1                                    ' copy all members
  p1 := 300, 400                              ' x := 300, y := 400
  seg := 0, 0, 100, 100                       ' a.x, a.y, b.x, b.y
  p1 :=: p2                                   ' p1 is (100, 200), p2 is (300, 400)
  p1~                                         ' every byte of p1 becomes 0
  p2~~                                        ' every bit of p2 becomes 1
  same := p1 == p2                            ' 0 here, -1 when every byte matches
  if p1 <> p2
    same := 0
```

Multi-value assignment counts longs, not members. A `point` of two LONGs takes two values. A `tinyPoint(BYTE x, BYTE y)` is 2 bytes, one long, so it takes one value with both bytes packed into it, and `t := 1, 2` stops with `Expected end of line (m281)`.

Because comparison is a byte compare, two structures whose members look equal can still differ in bytes you did not set. Clear a structure with `~` before you fill it when you rely on `==`.

## SIZEOF and OFFSETOF

`SIZEOF(point)` is the size in bytes of a structure. It works in `DAT`, `VAR`, `PUB` and `PRI`, and stops in a `CON` block with `SIZEOF() is only allowed in DAT, VAR, PUB, and PRI blocks`. Two forms exist:

- In a `VAR` or `DAT` constant, or anywhere else a constant is needed at declaration time, it takes only a structure name. `SIZEOF(myPoint)` there stops with `Expected a structure name (m201)`.
- In a method it takes a structure name or a structure variable. The answer is the size of the type: `SIZEOF(points)` for `point points[10]` is 8, the size of one point, and `SIZEOF(ptr)` for a `^point` is also 8. A variable that is not a whole structure, such as a `BYTE` member, stops with `Expected a structure name (m200)`.

`OFFSETOF` needs `{Spin2_v53}`. It gives the byte offset of a member from the start of its structure, following nested members with dots and constant indexes with `[ ]`. It is allowed in the same places as `SIZEOF`:

```spin2
{Spin2_v53}
CON
  STRUCT point(x, y)
  STRUCT line(point a, point b)
  STRUCT drawing(BYTE tag, line segs[4])

VAR
  BYTE tail[SIZEOF(point)]                    ' a constant in a VAR declaration
  BYTE upTo[OFFSETOF(drawing.segs[2].b.y)]

PUB Example() | size, offset
  size := SIZEOF(point)                       ' 8
  size := SIZEOF(line)                        ' 16
  offset := OFFSETOF(point.y)                 ' 4
  offset := OFFSETOF(line.b.y)                ' 12
  offset := OFFSETOF(drawing.segs[3].b)       ' 1 + 3 * 16 + 8 = 57
```

In PASM2 both are constants:

```spin2
{Spin2_v53}
CON
  STRUCT point(x, y)
  STRUCT MotorCmd(cycl, jerk[4])

DAT
        org

cmdPtr  res     1
pts     res     SIZEOF(point) / 4             ' reserve one point worth of longs
        add     cmdPtr, #SIZEOF(MotorCmd)     ' step by one structure
        mov     cmdPtr, #OFFSETOF(MotorCmd.jerk)

PUB main()
```

## DAT Block Usage

A structure name after a label in a `DAT` block does **not** reserve any space. It gives the label a structure type, so `label.member` works in Spin2 code. The data follows on the lines below, which you write yourself with `BYTE`, `WORD` or `LONG`. The next structure label starts wherever the data you wrote ends.

```spin2
{Spin2_v45}
CON
  STRUCT point(x, y)
  STRUCT line(point a, point b)

DAT
  myLine  line                                ' typed label, no bytes
          LONG    0, 0                        ' a.x, a.y
          LONG    100, 100                    ' b.x, b.y
  second  point
          LONG    5, 6

PUB main() | v
  v := myLine.b.x                             ' 100
  myLine.a.y := 3
```

The rules (`compile_dat_blocks()`):

- The structure name must follow a label, or the line stops with `DAT structure must be preceded by a symbol`.
- It must be in hub mode (the default, or after `ORGH`). After a plain `ORG` the line stops with `DAT structures can only be declared in ORGH mode`.
- A count is not allowed: `points point[10]` stops with `Expected end of line (m281)`. Write the data for each structure yourself, or declare an array in a `VAR` block instead.
- The symbol is entered on the first pass, as every other `DAT` symbol is, so it appears in the listing in source order and a second declaration of the name in either form stops with `Symbol is already defined (m540)`.

## Practical Examples

### 2D graphics point and line

```spin2
{Spin2_v45}
CON
  STRUCT point(WORD x, WORD y)
  STRUCT line(point start, point finish)
  STRUCT rect(point topLeft, point bottomRight)

VAR
  rect screenBounds
  line drawLines[100]
  LONG lineCount

PUB Initialize()
  screenBounds.topLeft.x := 0                 ' a point of two WORDs is one long, so set members
  screenBounds.topLeft.y := 0
  screenBounds.bottomRight.x := 319
  screenBounds.bottomRight.y := 239
  lineCount := 0

PUB AddLine(x1, y1, x2, y2)
  if lineCount < 100
    drawLines[lineCount].start.x := x1
    drawLines[lineCount].start.y := y1
    drawLines[lineCount].finish.x := x2
    drawLines[lineCount].finish.y := y2
    lineCount++

PUB DrawAllLines() | i
  repeat i from 0 to lineCount - 1
    DrawLine(drawLines[i])

PRI DrawLine(line seg) | x
  x := seg.start.x                            ' draw from seg.start to seg.finish here
```

### Motor control with nested structures

```spin2
{Spin2_v45}
CON
  MotorCount = 4
  CmdQueueSize = 8

  STRUCT BIG(n[4])                            ' 128-bit value
  STRUCT MotorCmd(cycl, BIG jerk)             ' cycles and jerk
  STRUCT MotorCmds(MotorCmd cmd[CmdQueueSize])
  STRUCT MotorStat(tail, cycl, BIG jerk, BIG acel, BIG velo, BIG posi)
  STRUCT MotorSystem(head[MotorCount], ...
    MotorCmds cmds[MotorCount], ...
    MotorStat stat[MotorCount])

VAR
  MotorSystem motors

PUB SetCommand(motor, cycles, BIG jerkValue) | head
  head := motors.head[motor]
  motors.cmds[motor].cmd[head].cycl := cycles
  motors.cmds[motor].cmd[head].jerk := jerkValue
  motors.head[motor]++

PUB GetPosition(motor) : BIG position
  position := motors.stat[motor].posi
```

### Sensor data collection

```spin2
{Spin2_v45}
CON
  MAX_SENSORS = 8

  STRUCT sensor(BYTE id, BYTE type, WORD value, LONG timestamp, BYTE status)
  STRUCT sensorArray(BYTE count, sensor sensors[MAX_SENSORS])

VAR
  sensorArray allSensors

PUB AddSensor(sensorId, sensorType) : index
  if allSensors.count < MAX_SENSORS
    index := allSensors.count
    allSensors.sensors[index].id := sensorId
    allSensors.sensors[index].type := sensorType
    allSensors.sensors[index].status := 0
    allSensors.count++
  else
    index := -1

PUB UpdateSensor(index, newValue)
  allSensors.sensors[index].value := newValue
  allSensors.sensors[index].timestamp := getct()
  allSensors.sensors[index].status := 1

PUB GetSensorData(index) : sensor data
  data := allSensors.sensors[index]
```

## Structure Size Calculation

A structure's size is the sum of its members' sizes. Nothing is added for alignment.

| Member | Size |
|-------------|------|
| `BYTE name` | 1 byte |
| `WORD name` | 2 bytes |
| `LONG name`, or `name` | 4 bytes |
| `BYTE name[n]` | n bytes |
| `WORD name[n]` | n * 2 bytes |
| `LONG name[n]`, or `name[n]` | n * 4 bytes |
| `structName name` | the size of that structure |
| `structName name[n]` | n * the size of that structure |

```spin2
{Spin2_v45}
CON
  STRUCT tiny(BYTE a, BYTE b)                 ' 2 bytes
  STRUCT small(WORD x, WORD y)                ' 4 bytes
  STRUCT medium(x, y)                         ' 8 bytes
  STRUCT big(data[10])                        ' 40 bytes
  STRUCT mixed(tiny t, small s, medium m)     ' 2 + 4 + 8 = 14 bytes

PUB main()
```

## Limits

| What | Limit | Message |
|---|---|---|
| Structure definitions in one compile (the top object plus the structures it imports from child objects) | 4,096 | `Limit of 4096 data structure definitions exceeded (m622)` |
| Definition data for all of them | 128 KB | `Data structure-definitions limit exceeded` |
| Count on one member | 1 to $10000 | `Instance count cannot be less than 1`, `Instance count cannot exceed $10000` |
| Size of one element that is indexed or repeated | $FFFF bytes | `Indexed structures cannot exceed $FFFF bytes in size (m400)` |
| Total size of one structure | under $FFFFF bytes | `Structure exceeds hub range of $FFFFF (m530)` |
| Constant index | 0 to $FFFF | `Structure index must be from 0 to $FFFF (m671)` |
| Runtime indexes in one access | 3 | `Limit of 3 runtime structure index expressions exceeded` |
| A structure passed or returned by value | 15 longs | `Structures transferred on the stack must not exceed 15 longs` |

PNut stops at the same definition limits (4,096 definitions and 128 KB), so source that fits one fits the other. See the [Porting Guide](../../../Porting.md). Every structure defined in a `CON` block is also an exported symbol, and the 64 KB list of exported names fills first when a single file defines very many: 3,332 one-member structures with short names compiled, and the next stopped with `PUB/CON list overflow`.

## Summary Table

| Operation | Syntax | Description |
|-----------|--------|-------------|
| Define structure | `STRUCT name(members)` | A new structure type, in a `CON` block |
| Typed member | `BYTE x` / `WORD x` / `LONG x` | Member size; bare names are LONG |
| Array member | `data[n]` | `n` elements |
| Nested structure | `otherStruct member` | Include another structure |
| Bitfield | `LONG mode.flag[3..1]` | Named bit range of a member |
| Alias | `STRUCT new = existing` | A second name for a structure |
| Declare variable | `structName varName` | Instance of a structure |
| Declare array | `structName arr[n]` | Array of structures |
| Declare pointer | `^structName ptr` | Pointer to a structure |
| Access member | `var.member` | Read or write a member |
| Nested access | `var.nested.member` | Reach a member of a member |
| Array element | `arr[i].member` | A member of one element |
| Pointer access | `ptr.member` | Through the pointer |
| The pointer itself | `[ptr]` | Read or write the pointer value |
| Step pointer | `[ptr]++`, `ptr[++]`, `[++]ptr` | One structure at a time |
| Assign | `a := b` | Copy a structure |
| Multi-assign | `s := v1, v2, ...` | One value per member |
| Swap | `a :=: b` | Swap two structures |
| Clear / set all | `s~` / `s~~` | Fill with 0 / with all ones |
| Compare | `a == b` / `a <> b` | Byte-for-byte test |
| Size | `SIZEOF(type)` | Size in bytes |
| Member offset | `OFFSETOF(type.member)` | Byte offset, needs v53 |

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
