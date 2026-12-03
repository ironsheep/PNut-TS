# PNut-TS - Multi-Cog Usage Guide
A joint project between Chip Gracey and Stephen M Moraco.

![Project Maintenance][maintenance-shield]

[![License][license-shield]](../../../LICENSE)

[![Release][Release-shield]](https://github.com/ironsheep/PNut-TS/releases)

[![GitHub issues][Issues-shield]](https://github.com/ironsheep/PNut-TS/issues)

On this page you'll learn how a Spin2 program starts and stops cogs, runs several tasks inside one cog, shares data safely with locks, signals between cogs with the attention flag, and redirects `SEND` and `RECV`. Compiler behavior was checked against `src/classes/spinResolver.ts` and `src/classes/parseUtils.ts`, and every code block was compiled with PNut-TS. What the P2 does at run time comes from reading the Spin2 interpreter (`src/ext/Spin2_interpreter.spin2`) and, for the hardware instructions, from the P2KB entries for them. We have not run these examples on a P2, and the text says so where it matters.

## Table of Contents

On this Page:

- [Overview](#overview) - what the language gives you
- [Starting a Spin2 Method in a Cog](#starting-a-spin2-method-in-a-cog) - `COGSPIN`, parameters, stacks
- [Starting PASM Code in a Cog](#starting-pasm-code-in-a-cog) - `COGINIT`, the mode values, `PTRA` and `PTRB`
- [Stopping and Checking Cogs](#stopping-and-checking-cogs) - `COGSTOP`, `COGID`, `COGCHK`
- [Tasks Inside One Cog](#tasks-inside-one-cog) - `TASKSPIN` and the task methods
- [Locks](#locks) - `LOCKNEW`, `LOCKTRY`, `LOCKREL`, `LOCKRET`, `LOCKCHK`
- [Attention Signals](#attention-signals) - `COGATN`, `POLLATN`, `WAITATN`
- [SEND and RECV](#send-and-recv) - redirecting data to a method of your choosing
- [Patterns](#patterns) - parameters, parameter blocks, command and status, shared data, ring buffer
- [Common Mistakes](#common-mistakes) - what goes wrong and what to write instead
- [Summary Tables](#summary-tables) - methods and mode values
- [Error Messages](#error-messages) - the exact text
- [How to Contribute](#how-to-contribute)

Additional pages:

- [Spin2 Object Patterns Guide](Spin2-Object-Patterns-Guide.md) - driver objects that own a cog
- [Pin Operations Usage Guide](Pin-Operations-Usage-Guide.md) - pin control from several cogs
- [Timing Operations Usage Guide](Timing-Operations-Usage-Guide.md) - timing coordination between cogs
- [Porting Guide](../../../Porting.md) - what PNut-TS accepts that PNut does not
- [PNut-TS documentation index](../../README.md) - the rest of the documentation

## Overview

The P2 has eight cogs, numbered 0 to 7. Each runs its own code on its own registers, and they share hub memory. The program starts in cog 0. The Spin2 methods below start and stop the others.

| Group | Methods |
|-------|---------|
| Cog lifecycle | `COGSPIN`, `COGINIT`, `COGSTOP`, `COGID`, `COGCHK` |
| Tasks in one cog | `TASKSPIN`, `TASKNEXT`, `TASKSTOP`, `TASKHALT`, `TASKCONT`, `TASKCHK`, `TASKID` |
| Locks | `LOCKNEW`, `LOCKTRY`, `LOCKREL`, `LOCKRET`, `LOCKCHK` |
| Attention | `COGATN`, `POLLATN`, `WAITATN` |
| Data redirect | `SEND`, `RECV` |

Each one is written with its parentheses, even with no arguments: `cogid()`, `locknew()`. Without them the compiler stops with `Expected "("`.

## Starting a Spin2 Method in a Cog

`COGSPIN` runs a Spin2 method in another cog. Its form, with placeholder names that you replace:

```text
cog_id := COGSPIN(cog, method(parameters), stack_address)
```

| Part | Meaning |
|------|---------|
| `cog` | a cog number 0 to 7, or `NEWCOG` to take any free cog |
| `method(parameters)` | the method to run, called as you would call it here, parentheses and all |
| `stack_address` | the address of an array of longs that becomes the new cog's stack |

```spin2
VAR
  long cog_id
  long stack[100]              ' the new cog's stack

PUB start()
  cog_id := cogspin(NEWCOG, worker_method(), @stack)
  if cog_id < 0
    handle_no_cog_available()

PUB stop()
  if cog_id >= 0
    cogstop(cog_id)
    cog_id := -1

PRI worker_method()
  repeat
    do_work()
```

**The result.** `COGSPIN` gives back the number of the cog it started. When `NEWCOG` finds no free cog the result is negative: the interpreter takes the cog number that `COGINIT` reports and sets bit 31 when the start failed, so the value is not exactly -1. Test it with `< 0`. Used as a statement, the result is thrown away.

**The parameters.** They are worked out in the starting cog and copied into the new stack before the cog starts, so they are safe to pass and cannot change under the worker.

```spin2
VAR
  long worker_stack[200]
  long cog

PUB start_worker(param1, param2)
  cog := cogspin(NEWCOG, process_data(param1, param2), @worker_stack)

PUB start_in_cog_3()
  cog := cogspin(3, worker_task(), @worker_stack)    ' cog 3 specifically

PRI process_data(a, b) | sum
  repeat
    sum := a + b

PRI worker_task()
  repeat
```

**The stack.** The array holds everything the new cog's Spin2 needs: a six-long start-up frame first (the interpreter writes `pbase`, `vbase`, `dbase`, the SEND and RECV pointers and a return address there), then the parameters, then the locals and call frames of every method that cog calls. We found no stack-bounds check in the interpreter, so an array that is too small is overrun silently. Size it for the deepest call chain the worker makes and test with room to spare.

**When the method returns.** The cog stops itself. The interpreter points the method's return at its `task_return` code, which stops the cog when no other task is left.

## Starting PASM Code in a Cog

`COGINIT` starts PASM2 code, in a new cog or in a named one:

```text
cog_id := COGINIT(mode + cog, code_address, parameter_address)
```

The first argument is a mode value, and for a named cog you add the cog number to it. The mode symbols are constants in the language:

| Symbol | Value | Starts |
|--------|-------|--------|
| `COGEXEC` | `%00_0000` | cog number you add, code loaded into cog RAM from hub |
| `HUBEXEC` | `%10_0000` | cog number you add, nothing loaded, execution begins at the hub address |
| `COGEXEC_NEW` | `%01_0000` | any free cog, code loaded into cog RAM |
| `HUBEXEC_NEW` | `%11_0000` | any free cog, execution begins at the hub address |
| `COGEXEC_NEW_PAIR` | `%01_0001` | a free pair of cogs (they can share LUT memory), code loaded |
| `HUBEXEC_NEW_PAIR` | `%11_0001` | a free pair of cogs, execution begins at the hub address |
| `NEWCOG` | `%01_0000` | the same value as `COGEXEC_NEW`, the name `COGSPIN` uses |

**NOTE:** *`COGEXEC` by itself is cog 0, loaded from hub. It is not "the current cog". Write `COGEXEC + cogid()` to restart the cog you are running in. The mode meanings come from the P2KB COGINIT entry and the symbol values from `src/classes/parseUtils.ts`.*

The second argument is the code address. It reaches the new cog in `PTRB`. The third is a parameter address, and it reaches the cog in `PTRA`: the interpreter issues `SETQ` with it just before the `COGINIT` instruction. The result is the cog number, or a negative value when no cog was free.

```spin2
VAR
  long params[3]

PUB start_blinker(pin, hz) : id
  params[0] := pin
  params[1] := clkfreq / hz / 2        ' half a period in clock ticks
  params[2] := 0
  id := coginit(COGEXEC_NEW, @blinker, @params)

DAT
        org     0
blinker
        rdlong  led_pin, ptra[0]       ' PTRA is @params
        rdlong  half_ticks, ptra[1]
.loop   drvnot  led_pin
        waitx   half_ticks
        jmp     #.loop

led_pin     res 1
half_ticks  res 1
```

Names in the `DAT` share a namespace with the method's parameters, locals and the object's constants and variables. The cog registers above are called `led_pin` and `half_ticks` because the method's parameter is `pin`. A `DAT` label spelled `pin` stops the compile with `Expected a unique parameter name (m221)`, and a clash with a `CON` or `VAR` name gives `m220`.

## Stopping and Checking Cogs

| Method | Does | Result |
|--------|------|--------|
| `COGSTOP(cog)` | stops that cog and frees it for reuse | none |
| `COGID()` | the number of the cog running this code | 0 to 7 |
| `COGCHK(cog)` | is that cog running? | -1 if it is, 0 if not |

```spin2
PUB stop_all_workers() | i
  repeat i from 1 to 7         ' leave cog 0, which runs the main program
    cogstop(i)

PUB identify()
  debug("Running on cog ", udec(cogid()))

PUB wait_for_cog_to_finish(cog)
  repeat while cogchk(cog)
    waitms(1)
```

`cogstop(cogid())` stops the cog that calls it. Locks held by a cog that stops are released (P2KB, the `LOCKREL` entry).

## Tasks Inside One Cog

A task is a second or third Spin2 method sharing one cog. Tasks never run at the same time. One runs until it asks to switch, and then another takes over. The task statements need `{Spin2_v47}` or later.

```text
task := TASKSPIN(task_number, method(parameters), stack_address)
```

`task_number` is 0 to 31, or `NEWTASK` to take a free one. As a value, `TASKSPIN` gives the task number it used, or -1 when all 32 are in use. Two things come from the interpreter source (`taskspin_`):

- The new task **starts running immediately**. The interpreter saves the caller's context and launches the new method, and the caller continues when the task calls `TASKNEXT()`.
- A task switch happens in `TASKNEXT()`, when a task stops or halts itself, and when `TASKSPIN` launches a task. Nothing else in the interpreter switches tasks, so a task that never calls `TASKNEXT()` keeps the cog to itself.

```spin2
{Spin2_v47}
VAR
  long task_stack[50]

PUB run_two_tasks() | t, i
  t := taskspin(NEWTASK, ticker(5), @task_stack)    ' runs until its first tasknext()
  if t < 0
    return                                          ' all 32 tasks in use
  repeat i from 1 to 5
    do_main_work()
    tasknext()                                      ' let the ticker run
  taskstop(t)

PRI ticker(count)
  repeat count
    do_tick()
    tasknext()
```

| Method | Does |
|--------|------|
| `TASKNEXT()` | switch to the next task that is enabled and not halted |
| `TASKSTOP(task)` | end that task |
| `TASKHALT(task)` | pause that task |
| `TASKCONT(task)` | resume a halted task |
| `TASKCHK(task)` | 0 if the task is not running, 1 if it is, 2 if it is halted |
| `TASKID()` | the number of the calling task |

`THISTASK` (also -1, like `NEWTASK`) means the calling task in `TASKSTOP`, `TASKHALT`, `TASKCONT` and `TASKCHK`.

## Locks

The P2 has 16 hardware locks, numbered 0 to 15, that cogs use to take turns at a shared resource. A lock is taken with `LOCKTRY`, which never waits. If it is not yours, you try again.

| Method | Does | Result |
|--------|------|--------|
| `LOCKNEW()` | allocate a lock | its number 0 to 15, or negative when none is free |
| `LOCKRET(lock)` | give the lock back to the pool | none |
| `LOCKTRY(lock)` | take the lock if it is free | -1 if you took it, 0 if not |
| `LOCKREL(lock)` | release a lock you hold | none |
| `LOCKCHK(lock)` | read the lock's state | bit 31 set if taken, low bits the owner cog |

`LOCKNEW` reports failure the same way `COGSPIN` does, so test `< 0`.

```spin2
VAR
  long lock_id

PUB init_shared_resource()
  lock_id := locknew()
  if lock_id < 0
    handle_no_locks()

PUB access_shared_resource()
  repeat until locktry(lock_id)
    waitms(1)                  ' do other work here if you have any
  modify_shared_data()         ' critical section
  lockrel(lock_id)

PUB cleanup()
  lockret(lock_id)
```

Nothing queues and nothing is blocked. `LOCKRET` returns the lock to the pool and does not wake anyone. Per the P2KB `LOCKREL` entry only the cog that took a lock can release it, so take and release in the same cog.

**LOCKCHK is not a harmless peek in every case.** The interpreter builds `LOCKCHK` on the `LOCKREL` instruction with the `WC` effect (`lockchk_` in the interpreter), and the P2KB `LOCKREL` entry says that when the cog running it holds the lock, the lock is released. We have not run `LOCKCHK` on hardware. Until we have, do not call it from the cog that owns the lock and expect the lock to stay taken.

## Attention Signals

Each cog has one attention flag. `COGATN` sets the flag of every cog named in a bit mask, and the target reads it with `POLLATN` or waits for it with `WAITATN`. The flag carries no data, and it is a flag and not a count: two `COGATN` calls before the target looks are seen as one.

| Method | Does | Result |
|--------|------|--------|
| `COGATN(mask)` | set the flag of each cog whose bit is set: bit 0 is cog 0 ... bit 7 is cog 7 | none |
| `POLLATN()` | read this cog's flag and clear it | -1 if it was set, 0 if not |
| `WAITATN()` | wait until the flag is set, then clear it | none |

```spin2
PUB signal_cog(cog)
  cogatn(1 << cog)             ' one cog

PUB signal_all_workers()
  cogatn(%1111_1110)           ' cogs 1 to 7

PRI worker_loop()
  repeat
    if pollatn()
      handle_attention()
    else
      do_normal_work()
```

`WAITATN` is not a low-power sleep. The interpreter implements it as a loop on `POLLATN` (`waitatn_`), so the cog stays busy while it waits. Use it when the method has nothing else to do, and `POLLATN` when it does.

```spin2
CON
  CMD_IDLE = 0
  CMD_START = 1
  CMD_STOP = 2
  CMD_EXIT = 3

VAR
  long worker_cog
  long command
  long worker_stack[100]

PUB start()
  command := CMD_IDLE
  worker_cog := cogspin(NEWCOG, worker_task(), @worker_stack)

PUB send_command(cmd)
  command := cmd               ' write the data first
  cogatn(1 << worker_cog)      ' then signal

PRI worker_task()
  repeat
    waitatn()
    case command
      CMD_START: do_start()
      CMD_STOP:  do_stop()
      CMD_EXIT:  return
```

The flag stays set until the worker polls it, so a signal sent before the worker reaches `waitatn()` is not lost. Write the data before you signal. When `worker_task()` returns, its cog stops.

## SEND and RECV

`SEND` and `RECV` are not a mailbox. Each cog has two method pointers, set with `SEND := @method` and `RECV := @method`. After that, `SEND(value)` calls your send method with the value, and `RECV()` calls your receive method and returns what it returns. It is how code that only says `SEND(...)` is pointed at a serial driver, a buffer, or a debug console.

```spin2
VAR
  byte out_buf[64]
  long out_len

PUB capture_demo() | c
  send := @capture             ' from here on SEND(x) calls capture(x), in this cog
  send("O", "K", 13)           ' three calls
  send(65 + 1)                 ' a computed value
  recv := @next_char
  c := recv()                  ' calls next_char() and gives back its result

PRI capture(ch)
  if out_len < 64
    out_buf[out_len++] := ch

PRI next_char() : ch
  ch := 0
```

Rules the compiler and interpreter enforce:

- `SEND` is an instruction only, and `RECV` is a term only. `\SEND(1)` stops with `SEND() can be used only as an instruction and \SEND() is not allowed`, and `RECV()` as a statement stops with `RECV() can be used only as a term and \RECV() is not allowed`.
- `SEND()` with nothing inside stops with `Expected SEND data (m140)`.
- `SEND(a, b, c)` calls the send method once per value. Two or more constants from 0 to 255 in a row are stored as one byte list.
- If the pointer is not set, `SEND` does nothing and `RECV()` gives 0.
- The pointers belong to one cog. A cog started with `COGSPIN` begins with both cleared, so set them again in the new cog.

## Patterns

### Hand a worker its configuration

For a few values, pass them as parameters. They are copied onto the worker's stack when it starts:

```spin2
VAR
  long worker_stack[200]
  long worker_cog

PUB start_worker(pin, rate, buffer_ptr, buffer_size)
  worker_cog := cogspin(NEWCOG, worker_loop(pin, rate, buffer_ptr, buffer_size), @worker_stack)

PRI worker_loop(pin, rate, buf_ptr, buf_size)
  repeat
    use_configuration(pin, rate, buf_ptr, buf_size)
```

### A parameter block for a PASM cog

For data the cog reads or changes while it runs, pass the address of a block of longs. The PASM sees it in `PTRA`.

```spin2
VAR
  long pasm_params[4]
  long pasm_cog
  byte rx_buffer[64]

PUB start_driver(tx, rx, baud_rate)
  pasm_params[0] := tx
  pasm_params[1] := rx
  pasm_params[2] := baud_rate
  pasm_params[3] := @rx_buffer
  pasm_cog := coginit(COGEXEC_NEW, @uart_driver, @pasm_params)

DAT
        org     0
uart_driver
        rdlong  tx_pin, ptra[0]        ' PTRA holds @pasm_params
        rdlong  rx_pin, ptra[1]
        rdlong  baud_div, ptra[2]
        rdlong  buffer_addr, ptra[3]
        ' ... driver code using these values

tx_pin       res 1
rx_pin       res 1
baud_div     res 1
buffer_addr  res 1
```

### A command and status block

```spin2
CON
  CMD_COMMAND = 0
  CMD_PARAM1  = 1
  CMD_PARAM2  = 2
  CMD_STATUS  = 3
  CMD_RESULT  = 4

  CMD_IDLE    = 0
  CMD_START   = 1
  CMD_STOP    = 2
  CMD_READ    = 3

  STAT_IDLE   = 0
  STAT_BUSY   = 1
  STAT_DONE   = 2

VAR
  long cmd_block[5]
  long worker_stack[200]
  long worker_cog

PUB start()
  cmd_block[CMD_COMMAND] := CMD_IDLE
  cmd_block[CMD_STATUS] := STAT_IDLE
  worker_cog := cogspin(NEWCOG, worker_main(@cmd_block), @worker_stack)

PUB send_command(cmd, p1, p2) : result
  repeat while cmd_block[CMD_STATUS] == STAT_BUSY    ' wait for the worker to be free

  cmd_block[CMD_PARAM1] := p1
  cmd_block[CMD_PARAM2] := p2
  cmd_block[CMD_STATUS] := STAT_BUSY
  cmd_block[CMD_COMMAND] := cmd
  cogatn(1 << worker_cog)

  repeat while cmd_block[CMD_STATUS] == STAT_BUSY    ' wait for completion
  result := cmd_block[CMD_RESULT]

PRI worker_main(block_ptr) | cmd
  repeat
    waitatn()
    cmd := long[block_ptr][CMD_COMMAND]
    case cmd
      CMD_START:
        do_start(long[block_ptr][CMD_PARAM1])
        long[block_ptr][CMD_STATUS] := STAT_DONE
      CMD_READ:
        long[block_ptr][CMD_RESULT] := do_read()
        long[block_ptr][CMD_STATUS] := STAT_DONE
      CMD_STOP:
        long[block_ptr][CMD_STATUS] := STAT_IDLE
        return
```

### Lock-protected shared data

```spin2
VAR
  long data_lock
  long shared_data[100]

PUB init()
  data_lock := locknew()

PUB read_data(index) : value
  repeat until locktry(data_lock)
  value := shared_data[index]
  lockrel(data_lock)

PUB write_data(index, value)
  repeat until locktry(data_lock)
  shared_data[index] := value
  lockrel(data_lock)

PUB atomic_increment(index) : old_value
  repeat until locktry(data_lock)
  old_value := shared_data[index]
  shared_data[index] := old_value + 1
  lockrel(data_lock)
```

### Ring buffer with one producer and one consumer

Each index has exactly one writer, so the two cogs need no lock. The buffer size has to be a power of two for the mask to work.

```spin2
CON
  BUFFER_SIZE = 256
  BUFFER_MASK = BUFFER_SIZE - 1

VAR
  long head, tail
  long buffer[BUFFER_SIZE]
  long producer_cog, consumer_cog
  long prod_stack[100], cons_stack[100]

PUB start()
  head := tail := 0
  producer_cog := cogspin(NEWCOG, producer(), @prod_stack)
  consumer_cog := cogspin(NEWCOG, consumer(), @cons_stack)

PRI producer() | item
  repeat
    item := generate_item()
    repeat while ((head + 1) & BUFFER_MASK) == tail   ' wait for space
    buffer[head] := item
    head := (head + 1) & BUFFER_MASK

PRI consumer() | item
  repeat
    repeat while head == tail                         ' wait for an item
    item := buffer[tail]
    tail := (tail + 1) & BUFFER_MASK
    process_item(item)
```

## Common Mistakes

### Too small a stack

```spin2
VAR
  long tiny_stack[10]          ' too small for anything that calls other methods
  long adequate_stack[200]     ' size it for the deepest chain the worker runs

PUB start()
  cogspin(NEWCOG, complex_method(), @adequate_stack)
```

### Throwing away the cog number

Without it you cannot stop the cog later. Keep it in a variable:

```spin2
VAR
  long worker_cog
  long stack[100]

PUB start()
  worker_cog := cogspin(NEWCOG, worker(), @stack)

PUB stop()
  if worker_cog >= 0
    cogstop(worker_cog)
    worker_cog := -1

PRI worker()
  repeat
```

### Shared data with no lock

Two cogs doing `counter++` on the same long can both read the old value and both write the new one, losing an increment. Take a lock around the read-modify-write:

```spin2
VAR
  long counter
  long counter_lock

PUB init()
  counter_lock := locknew()

PRI worker1()
  repeat
    repeat until locktry(counter_lock)
    counter++
    lockrel(counter_lock)
```

### Taking two locks in different orders

If one cog takes A and then B while another takes B and then A, each can end up waiting for the other forever. Take locks in one agreed order everywhere:

```spin2
VAR
  long lock_a, lock_b

PUB init()
  lock_a := locknew()
  lock_b := locknew()

PRI cog1()
  repeat until locktry(lock_a)         ' always A first
  repeat until locktry(lock_b)
  update_both()
  lockrel(lock_b)
  lockrel(lock_a)

PRI cog2()
  repeat until locktry(lock_a)         ' the same order as cog1
  repeat until locktry(lock_b)
  update_both()
  lockrel(lock_b)
  lockrel(lock_a)
```

### Forgetting to return a lock

The P2 has 16. Return each one you allocate:

```spin2
VAR
  long my_lock

PUB start()
  my_lock := locknew()

PUB stop()
  if my_lock >= 0
    lockret(my_lock)
    my_lock := -1
```

### Assuming WAITATN saves power

`WAITATN()` loops in the interpreter. If the method has other work, use `POLLATN()` and do it between checks, as in `worker_loop` above.

## Summary Tables

### Cog lifecycle

| Method | Parameters | Result |
|--------|------------|--------|
| `COGSPIN` | cog, method(), stack address | cog number, negative on failure |
| `COGINIT` | mode + cog, code address, parameter address | cog number, negative on failure |
| `COGSTOP` | cog | none |
| `COGID` | none | 0 to 7 |
| `COGCHK` | cog | -1 if running, 0 if not |

### Locks

| Method | Parameters | Result |
|--------|------------|--------|
| `LOCKNEW` | none | 0 to 15, negative when none is free |
| `LOCKRET` | lock | none |
| `LOCKTRY` | lock | -1 if taken, 0 if not |
| `LOCKREL` | lock | none |
| `LOCKCHK` | lock | bit 31 if taken, low bits the owner cog |

### Attention

| Method | Parameters | Result |
|--------|------------|--------|
| `COGATN` | cog mask | none |
| `POLLATN` | none | -1 if set, 0 if not; clears the flag |
| `WAITATN` | none | none; waits for the flag |

## Error Messages

| Text | Cause |
|------|-------|
| `Expected "("` | `cogid`, `locknew` and the other methods written without parentheses |
| `Expected an expression term (m172)` | `TASKSPIN`, `NEWTASK` and the other task names used without `{Spin2_v47}`, or any undefined name |
| `Expected a unique parameter name (m220)` | a parameter named like a `CON` constant or `VAR` variable (`m221` for a `DAT` label) |
| `Expected SEND data (m140)` | `SEND()` with nothing inside |
| `SEND() can be used only as an instruction and \SEND() is not allowed` | `SEND` used as a value or with the `\` trap |
| `RECV() can be used only as a term and \RECV() is not allowed` | `RECV()` used as a statement or with the `\` trap |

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
