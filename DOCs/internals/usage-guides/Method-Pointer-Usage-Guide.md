# PNut-TS - Method Pointer Usage Guide
A joint project between Chip Gracey and Stephen M Moraco.

![Project Maintenance][maintenance-shield]

[![License][license-shield]](../../../LICENSE)

[![Release][Release-shield]](https://github.com/ironsheep/PNut-TS/releases)

[![GitHub issues][Issues-shield]](https://github.com/ironsheep/PNut-TS/issues)

On this page you'll learn how to take a method pointer with `@`, keep it in a LONG, call through it with and without results, use the `SEND` and `RECV` hooks, and build callbacks and dispatch tables. Every claim was checked against the compiler source (`ct_at()`, `ct_method_ptr()`, `getMethodPointerVariable()` in `src/classes/spinResolver.ts`) and the interpreter (`src/ext/Spin2_interpreter.spin2`), and every code block was compiled with PNut-TS.

## Table of Contents

On this Page:

- [Overview](#overview) - what a method pointer holds
- [Declaring Method Pointer Variables](#declaring-method-pointer-variables) - LONGs only
- [Getting Method Pointers](#getting-method-pointers) - `@method`, `@obj.method`, `@obj[i].method`
- [Calling Through Method Pointers](#calling-through-method-pointers) - statements, terms and the `: N` count
- [SEND and RECV](#send-and-recv) - the two built-in hooks
- [Dispatch Tables](#dispatch-tables) - arrays of pointers
- [Callback Patterns](#callback-patterns) - events, completion, progress, transforms
- [Comparison Callbacks](#comparison-callbacks) - sorting and searching
- [Object Method Pointer Patterns](#object-method-pointer-patterns) - choosing a child at run time
- [Parameter Count Considerations](#parameter-count-considerations) - what the compiler cannot check
- [Restrictions](#restrictions) - what is refused and the messages
- [Practical Notes](#practical-notes) - habits that keep calls safe
- [Summary Table](#summary-table) - the syntax at a glance
- [How to Contribute](#how-to-contribute)

Additional pages:

- [Addressing Usage Guide](Addressing-Usage-Guide.md) - the `@` operator in general
- [Pointer Usage Guide](Pointer-Usage-Guide.md) - typed pointers (`^BYTE`, `^WORD`, `^LONG`)
- [STRUCT Usage Guide](STRUCT-Usage-Guide.md) - structure definitions and member access
- [PNut-TS documentation index](../../README.md) - the rest of the documentation

## Overview

A method pointer is a 32-bit value you get from `@` and call through with parentheses. It is **not** the hub address of the method's code. The interpreter builds it from two things: the method's index in bits 31 to 20 and the hub address of the object instance's `VAR` space in the low 20 bits (`makeptr`). Because the pointer carries the instance, `@child.Method` and `@children[1].Method` give different pointers even though the code is shared.

What a method pointer gives you:

- **Callbacks**: hand a method to code that calls it later.
- **Dispatch tables**: pick a method at run time from an array.
- **Interchangeable parts**: call `tx` on whichever child object is currently selected.

There are three forms:

| Form | Syntax | Points to |
|------|--------|-----------|
| Local method | `@MethodName` | a method of the current object |
| Object method | `@obj.MethodName` | a method of a child object |
| Indexed object method | `@obj[i].MethodName` | a method of one element of a child object array |

The child objects used below are these small files. Each one is a complete compile unit:

`serial_driver.spin2`:

```spin2
PUB tx(ch)

PUB rx() : ch
  ch := 0

PUB str(pStr)
```

`lcd_driver.spin2`:

```spin2
PUB Char(ch)

PUB Str(pStr)
```

`sensor_driver.spin2`:

```spin2
PUB Read() : value
  value := 0
```

`algorithm_fast.spin2` (and `algorithm_safe.spin2` the same):

```spin2
PUB Process(data) : result
  result := data
```

## Declaring Method Pointer Variables

**A method pointer lives in a LONG variable without a bitfield.** That means a `LONG` in `VAR`, a local, a parameter name, or an element of a `LONG` array. A bare name in any of those places is a LONG already.

```spin2
VAR
  LONG callback             ' a method pointer
  LONG handlers[4]          ' an array of method pointers
  LONG onComplete

PUB Process() | handler
  handler := @DoWork
  handler()

PUB RegisterCallback(newHandler)
  callback := newHandler

PUB CallWithHandler(processFunc, data)
  processFunc(data)

PRI DoWork()
```

Calling through a `BYTE`, a `WORD`, or a bitfield stops with `Method pointers must be long variables without bitfields`:

```spin2
VAR
  BYTE badPtr

PUB Example()
  badPtr()
```

A size cannot go in front of a parameter name either. `PUB CallWithHandler(LONG processFunc, data)` stops with `Expected a unique parameter name (m220)`, because parameters are always LONGs (see the [BYTE, WORD, and LONG Usage Guide](BYTE-WORD-LONG-Usage-Guide.md)).

## Getting Method Pointers

Use `@` in front of a method name. The [Addressing Usage Guide](Addressing-Usage-Guide.md) covers the rest of `@`.

### A local method

```spin2
VAR
  LONG handler

PUB Setup()
  handler := @ProcessData       ' pointer to a method of this object

PUB Run()
  handler()                     ' call through the pointer

PRI ProcessData()
```

### A method of a child object

```spin2
OBJ
  serial : "serial_driver"
  lcd    : "lcd_driver"

VAR
  LONG outputMethod

PUB Setup()
  outputMethod := @serial.tx            ' a method of one child
  outputMethod := @lcd.Char             ' a method of another child
```

### A method of an object array element

```spin2
OBJ
  sensors[4] : "sensor_driver"

VAR
  LONG readMethod

PUB SelectSensor(index)
  readMethod := @sensors[index].Read    ' the element can be chosen at run time

PUB GetReading() : value
  value := readMethod() : 1
```

### In expressions

`@method` is a term, so it can be an argument, go into an array, or be chosen with `?:`:

```spin2
VAR
  LONG handlers[3]
  LONG callback

PUB Example(condition)
  RegisterHandler(@OnButtonPress)             ' pass it straight to another method
  handlers[0] := @State0                      ' store it in an array
  handlers[1] := @State1
  handlers[2] := @State0
  callback := condition ? @HandlerA : @HandlerB    ' choose between two

PRI RegisterHandler(newHandler)
  callback := newHandler

PRI OnButtonPress()
PRI State0()
PRI State1()
PRI HandlerA()
PRI HandlerB()
```

## Calling Through Method Pointers

Write the pointer name and parentheses. There are two cases, and **the difference is the result count.**

| Where the call is | What to write | Result count |
|---|---|---|
| A statement, results thrown away | `ptr(a, b)` | none needed |
| A term, you want the value | `ptr(a, b) : 1` | **`: N` is required** |

The compiler cannot look inside a pointer, so it does not know how many longs the target returns. You tell it with `: N` after the parentheses. Without it the call counts as returning nothing, and using it as a value stops with `This method returns no results`.

### A call as a statement

```spin2
VAR
  LONG handler

PUB Example()
  handler := @DoWork
  handler()                         ' runs DoWork

PRI DoWork()
```

### With parameters

```spin2
VAR
  LONG processor

PUB Example() | result
  processor := @Calculate
  processor(10, 20, 30)                      ' as a statement
  result := processor(10, 20, 30) : 1        ' as a term, one result

PRI Calculate(a, b, c) : total
  total := a + b + c
```

### With results

One result:

```spin2
VAR
  LONG calculator

PUB Example() | result
  calculator := @Sum
  result := calculator(5, 3) : 1            ' 8

PRI Sum(a, b) : total
  total := a + b
```

Several results go to a multiple assignment with the matching count:

```spin2
VAR
  LONG coordGetter
  LONG currentX, currentY, currentZ

PUB Example() | x, y, z
  coordGetter := @GetPosition
  x, y, z := coordGetter() : 3             ' three results

PRI GetPosition() : px, py, pz
  px := currentX
  py := currentY
  pz := currentZ
```

`N` runs from 1 to 15 (`Limit of 15 results exceeded (m441)` above that), and the count must agree with the assignment: `v := ptr() : 2` stops with `Expected number of parameters exceeded`, since one variable cannot take two results. The compiler cannot compare `N` with what the target really returns, so make it match.

### Checking before you call

The interpreter does no check at the call (`callptrh` reads the method header at once), and a pointer that is 0 or stale runs whatever it points at. Test it first:

```spin2
VAR
  LONG callback

PUB TriggerEvent(data)
  if callback <> 0
    callback(data)
```

A bare `if callback` does the same test.

## SEND and RECV

`SEND` and `RECV` are two method-pointer registers that every cog context keeps. They hold the method to call for a `SEND(...)` or a `RECV()`. They are **not** inter-cog mailboxes. Nothing is stored in them until you assign a method:

```spin2
PUB Demo() | ch
  SEND := @MyTx                 ' SEND(...) now calls MyTx
  RECV := @MyRx                 ' RECV() now calls MyRx
  SEND(65)                      ' calls MyTx(65)
  ch := RECV()                  ' calls MyRx() and returns its result
  Report()                      ' methods called from here see the same hooks

PRI Report()
  SEND(66)

PRI MyTx(ch)

PRI MyRx() : ch
  ch := 65
```

Their rules, from `ci_send()`, `ct_method_ptr()` and the interpreter's `callsendh` and `callrecvh`:

- `SEND(a, b, ...)` is an instruction. It calls the SEND method once for each value, and it returns nothing. As a term it stops with `SEND() can be used only as an instruction and \SEND() is not allowed`.
- `RECV()` takes no parameters and gives back one value. As an instruction it stops with `RECV() can be used only as a term and \RECV() is not allowed`.
- If the register holds 0, the call does nothing and a `RECV()` returns 0 (`callrecvh`, `callsendh`).
- The try form is not available: `\SEND(1)` and `\RECV()` stop with `Expected a method, object, or variable`.
- **A hook assignment lasts only until the method that made it returns.** A call pushes the caller's `RECV` and `SEND` with the rest of the frame, and the return pops them back (`drop`/`drophot` and `returnh` in the interpreter). Methods called from the one that assigned see the new value, so set the hooks in the method that does the work or in one above it, never in a setup method you return from. A new cog starts with both at 0.

You can read them into a variable and call that, like any pointer. The call is a term, so it needs `: 1`:

```spin2
VAR
  LONG inputMethod
  LONG outputMethod

PUB ProcessIO() | char
  SEND := @MyTx
  RECV := @MyRx
  inputMethod := RECV           ' copy the current hooks
  outputMethod := SEND
  char := inputMethod() : 1
  outputMethod(char + 1)

PRI MyTx(ch)

PRI MyRx() : ch
  ch := 0
```

## Dispatch Tables

A `LONG` array of method pointers lets one line choose among methods.

### State handlers

```spin2
CON
  STATE_IDLE    = 0
  STATE_RUNNING = 1
  STATE_PAUSED  = 2
  STATE_ERROR   = 3
  NUM_STATES    = 4

VAR
  LONG stateHandlers[NUM_STATES]
  LONG currentState

PUB Init()
  stateHandlers[STATE_IDLE] := @HandleIdle
  stateHandlers[STATE_RUNNING] := @HandleRunning
  stateHandlers[STATE_PAUSED] := @HandlePaused
  stateHandlers[STATE_ERROR] := @HandleError
  currentState := STATE_IDLE

PUB Update() | nextState
  if currentState >= 0 and currentState < NUM_STATES
    nextState := stateHandlers[currentState]() : 1
    currentState := nextState

PRI HandleIdle() : newState
  newState := STATE_RUNNING

PRI HandleRunning() : newState
  newState := STATE_RUNNING

PRI HandlePaused() : newState
  newState := STATE_IDLE

PRI HandleError() : newState
  newState := STATE_IDLE
```

### Command dispatch

```spin2
CON
  CMD_READ  = 0
  CMD_WRITE = 1
  CMD_ERASE = 2
  CMD_RESET = 3
  NUM_CMDS  = 4

VAR
  LONG cmdHandlers[NUM_CMDS]

PUB Init()
  cmdHandlers[CMD_READ] := @DoRead
  cmdHandlers[CMD_WRITE] := @DoWrite
  cmdHandlers[CMD_ERASE] := @DoErase
  cmdHandlers[CMD_RESET] := @DoReset

PUB ExecuteCommand(cmd, param) : result
  if cmd >= 0 and cmd < NUM_CMDS
    result := cmdHandlers[cmd](param) : 1
  else
    result := -1                              ' invalid command

PRI DoRead(param) : status
  status := param

PRI DoWrite(param) : status
  status := param

PRI DoErase(param) : status
  status := param

PRI DoReset(param) : status
  status := param
```

### Menu actions

```spin2
CON
  MENU_ITEMS = 5

VAR
  LONG menuActions[MENU_ITEMS]

PUB InitMenu()
  menuActions[0] := @ActionNew
  menuActions[1] := @ActionOpen
  menuActions[2] := @ActionSave
  menuActions[3] := @ActionSettings
  menuActions[4] := @ActionQuit

PUB HandleMenuSelection(selection)
  if selection >= 0 and selection < MENU_ITEMS
    menuActions[selection]()

PRI ActionNew()
PRI ActionOpen()
PRI ActionSave()
PRI ActionSettings()
PRI ActionQuit()
```

## Callback Patterns

### Event handlers

```spin2
VAR
  LONG onButtonPress
  LONG onButtonRelease
  LONG onTimeout

PUB RegisterButtonHandler(pressHandler, releaseHandler)
  onButtonPress := pressHandler
  onButtonRelease := releaseHandler

PUB RegisterTimeoutHandler(handler)
  onTimeout := handler

PUB CheckEvents()
  if ButtonPressed()
    if onButtonPress
      onButtonPress()
  if ButtonReleased()
    if onButtonRelease
      onButtonRelease()
  if TimedOut()
    if onTimeout
      onTimeout()

PRI ButtonPressed() : yes
  yes := false

PRI ButtonReleased() : yes
  yes := false

PRI TimedOut() : yes
  yes := false
```

### Completion callback

```spin2
VAR
  LONG completionCallback

PUB StartAsyncOperation(onComplete)
  completionCallback := onComplete
  ' start the operation here

PRI OperationFinished(result)
  if completionCallback
    completionCallback(result)
```

### Progress callback

```spin2
PUB ProcessWithProgress(data, size, progressCallback) | i, percent
  repeat i from 0 to size - 1
    ProcessItem(data, i)
    if progressCallback
      percent := (i * 100) / size
      progressCallback(percent)
  if progressCallback
    progressCallback(100)

PRI ProcessItem(data, i)
```

### Transform callback

```spin2
VAR
  LONG values[10]

PUB TransformArray(pArray, count, transformFunc) | i, value
  repeat i from 0 to count - 1
    value := LONG[pArray][i]
    LONG[pArray][i] := transformFunc(value) : 1

PUB Example()
  TransformArray(@values, 10, @DoubleValue)
  TransformArray(@values, 10, @SquareValue)

PRI DoubleValue(x) : result
  result := x * 2

PRI SquareValue(x) : result
  result := x * x
```

## Comparison Callbacks

### Custom sort comparator

```spin2
VAR
  LONG numbers[20]

PUB SortArray(pArray, count, compareFunc) | i, j, temp, order
  repeat i from 0 to count - 2
    repeat j from i + 1 to count - 1
      order := compareFunc(LONG[pArray][i], LONG[pArray][j]) : 1
      if order > 0
        temp := LONG[pArray][i]
        LONG[pArray][i] := LONG[pArray][j]
        LONG[pArray][j] := temp

PUB Example()
  SortArray(@numbers, 20, @CompareAscending)
  SortArray(@numbers, 20, @CompareDescending)

PRI CompareAscending(a, b) : result
  result := a - b

PRI CompareDescending(a, b) : result
  result := b - a
```

### Custom search predicate

```spin2
VAR
  LONG values[100]

PUB FindFirst(pArray, count, predicateFunc) : index | i
  repeat i from 0 to count - 1
    if predicateFunc(LONG[pArray][i]) : 1
      return i
  return -1

PUB Example() | idx
  idx := FindFirst(@values, 100, @IsEven)
  idx := FindFirst(@values, 100, @IsPositive)

PRI IsEven(x) : result
  result := (x & 1) == 0

PRI IsPositive(x) : result
  result := x > 0
```

## Object Method Pointer Patterns

### Pluggable components

```spin2
OBJ
  lcd    : "lcd_driver"
  serial : "serial_driver"

VAR
  LONG printChar
  LONG printStr

PUB UseDisplay()
  printChar := @lcd.Char
  printStr := @lcd.Str

PUB UseSerial()
  printChar := @serial.tx
  printStr := @serial.str

PUB Print(pStr) | c
  repeat while (c := BYTE[pStr++]) <> 0
    printChar(c)
```

### Strategy pattern

```spin2
OBJ
  fastAlgo : "algorithm_fast"
  safeAlgo : "algorithm_safe"

VAR
  LONG processMethod

PUB SetFastMode()
  processMethod := @fastAlgo.Process

PUB SetSafeMode()
  processMethod := @safeAlgo.Process

PUB DoProcess(data) : result
  result := processMethod(data) : 1
```

### Several output targets

```spin2
OBJ
  lcd    : "lcd_driver"
  serial : "serial_driver"

VAR
  LONG outputs[3]
  BYTE outputCount

PUB AddDisplayOutput()
  outputs[outputCount++] := @lcd.Str

PUB AddSerialOutput()
  outputs[outputCount++] := @serial.str

PUB Broadcast(pMessage) | i
  repeat i from 0 to outputCount - 1
    outputs[i](pMessage)
```

## Parameter Count Considerations

The compiler does not compare a pointer call with the target's signature. `calc(1)` compiles when `calc` points at a method that takes two parameters. The interpreter lays out the call frame from the **target's** method header, not from your call (`callhot`), so the target sees the values you pushed and stale stack content for any it expected and did not get.

Make each call site match the method it will reach:

```spin2
VAR
  LONG processor

PUB Example()
  processor := @TwoParams
  processor(1, 2)         ' two parameters, matches

  processor := @ThreeParams
  processor(1, 2, 3)      ' three parameters, matches

PRI TwoParams(a, b)

PRI ThreeParams(a, b, c)
```

When a table holds methods with different parameter counts, give every one the same signature and let each forward what it needs:

```spin2
VAR
  LONG handlers[4]

PUB Init()
  handlers[0] := @WrapNoParam
  handlers[1] := @WrapOneParam
  handlers[2] := @WrapTwoParams
  handlers[3] := @WrapThreeParams

PUB Dispatch(index, p1, p2, p3) : result
  result := handlers[index](p1, p2, p3) : 1

PRI WrapNoParam(p1, p2, p3) : result
  result := ActualNoParam()

PRI WrapOneParam(p1, p2, p3) : result
  result := ActualOneParam(p1)

PRI WrapTwoParams(p1, p2, p3) : result
  result := ActualTwoParams(p1, p2)

PRI WrapThreeParams(p1, p2, p3) : result
  result := ActualThreeParams(p1, p2, p3)

PRI ActualNoParam() : r
  r := 0

PRI ActualOneParam(a) : r
  r := a

PRI ActualTwoParams(a, b) : r
  r := a + b

PRI ActualThreeParams(a, b, c) : r
  r := a + b + c
```

## Restrictions

| What | Rule |
|---|---|
| The variable you call through | a LONG: a plain name, an array element, a `LONG` member of a `STRUCT` (`rec.handler()`), or the `SEND`/`RECV` registers |
| `BYTE`, `WORD` or a bitfield | `Method pointers must be long variables without bitfields` |
| A value used as a term | needs `: N` after the parentheses (`This method returns no results` without it) |
| `N` | 1 to 15 (`Limit of 15 results exceeded (m441)`) |
| A COG register with `@` | `@register is not allowed, use ^@ to get field pointer` |

`SEND` and `RECV`:

| Hook | Takes parameters | Gives a value | Allowed with `\` |
|--------|---------------------|------------------|-------------------|
| `RECV()` | no | exactly 1, as a term | no |
| `SEND(...)` | yes, one call per value | none, as an instruction | no |

## Practical Notes

1. **Set it before you use it.** A `VAR` LONG starts at 0, and a call through 0 is not checked. Test with `if callback` first.
2. **Name your dispatch indices.** `handlers[CMD_START] := @DoStart` reads better than `handlers[0]`.
3. **Write the expected signature next to the variable** in a comment, since the compiler will not check it:

```spin2
VAR
  LONG eventHandler         ' signature: handler(eventType, eventData) : handled
  LONG comparator           ' signature: compare(a, b) : result
  LONG transformer          ' signature: transform(value) : newValue

PUB main()
```

4. **Bounds-check the index** before you call through a table:

```spin2
CON
  NUM_HANDLERS = 4
  DEFAULT_RESULT = -1

VAR
  LONG handlers[NUM_HANDLERS]

PUB Dispatch(index, param) : result
  if index >= 0 and index < NUM_HANDLERS
    result := handlers[index](param) : 1
  else
    result := DEFAULT_RESULT
```

## Summary Table

| Operation | Syntax | Description |
|-----------|--------|-------------|
| Local method pointer | `ptr := @Method` | a method of this object |
| Child method pointer | `ptr := @obj.Method` | a method of a child object |
| Array element pointer | `ptr := @obj[i].Method` | a method of one array element |
| Call, no value | `ptr(a, b)` | run the method |
| Call, one value | `r := ptr(a, b) : 1` | run it and take one result |
| Call, several values | `x, y := ptr() : 2` | run it and take N results |
| Null check | `if ptr` or `if ptr <> 0` | before the call |
| Set the hooks | `SEND := @Tx`, `RECV := @Rx` | what `SEND()` and `RECV()` call |
| Use the hooks | `SEND(val)`, `val := RECV()` | call the hook |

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
