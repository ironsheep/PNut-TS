# PNut-TS - Debug Pin Piggybacking Guide
A joint project between Chip Gracey and Stephen M Moraco.

![Project Maintenance][maintenance-shield]

[![License][license-shield]](../../../LICENSE)

[![Release][Release-shield]](https://github.com/ironsheep/PNut-TS/releases)

[![GitHub issues][Issues-shield]](https://github.com/ironsheep/PNut-TS/issues)

On this page you'll learn exactly how the P2 debugger uses its TX and RX pins, what state those pins are in between debug events, and which ways of sharing them with your own serial I/O work. Every claim about the debugger comes from `src/ext/Spin2_debugger.spin2` (v51) and `src/ext/Spin2_interpreter.spin2` (v55). The short answer: three of the four approaches work (one of them risks corrupted output), one cannot work at all, and the simplest is to use different pins.

## Table of Contents

On this Page:

- [The Question](#the-question) - what we are trying to do
- [How the Debugger Uses the Pins](#how-the-debugger-uses-the-pins) - the four phases of the pin lifecycle
- [The Deadlock Problem](#the-deadlock-problem) - why lock[15] is the hard constraint
- [Piggybacking Approaches](#piggybacking-approaches) - four approaches, one of which cannot work
- [Comparison Table](#comparison-table) - the approaches side by side
- [The RX Pin Repository: What You Must Preserve](#the-rx-pin-repository-what-you-must-preserve) - the restore sequence
- [Recommendations](#recommendations) - which approach to pick
- [Key Takeaways](#key-takeaways) - the five facts to keep
- [How to Contribute](#how-to-contribute)

Additional pages:

- [DEBUG-MASK Usage Guide](DEBUG-MASK-Usage-Guide.md) - debug configuration reference
- [Debug Strategy Guide](Debug-Strategy-Guide.md) - debug strategy and the 255-record limit
- [Single-Step Debugger Theory of Operations](../SingleStep-Debugger-Theory-of-Operations.md) - the debugger in depth
- [PNut-TS documentation index](../../README.md) - the rest of the documentation

## The Question

When you compile with `-d` (debug enabled), the debugger uses two pins (default TX=62, RX=63) to talk to the host. Between debug events those pins sit idle. Can your code transmit or receive on the same pins during the idle windows?

You can move the debugger to other pins with the `DEBUG_PIN_TX` and `DEBUG_PIN_RX` constants (`determine_bauds_pins()` in `src/classes/spinResolver.ts`; `DEBUG_PIN` is a second name for the TX one). Both are masked to 0-63.

---

## How the Debugger Uses the Pins

The pin usage follows a strict lifecycle with four phases. Each excerpt below is quoted from `src/ext/Spin2_debugger.spin2` or `src/ext/Spin2_interpreter.spin2` for reading. The names (`_txpin_`, `_rxpin_`, `t`, `freq`) are the debugger's own registers, so the excerpts are not standalone programs. The programs further down are complete and compile.

### Phase 1: Initial Setup (Before the App Launches)

The debugger setup code runs once on cog 0 at boot, before the application starts.

**TX pin** - only the smart pin mode is written. DIR is not raised, so setup does not drive the pin. The source comments this step "so that it stays high":

```text
wrpin   #%01_11110_0, @_txpin_/4   ' Async serial TX smart pin mode
```

**RX pin** - this is the surprise: it is **not** configured as serial RX. It becomes a **storage register** for the clock frequency, using the smart pin "long repository" mode (`%00001`). In that mode `WXPIN` is ignored while DIR is low, so the code raises DIR first:

```text
wrpin   #%00_00001_0, @_rxpin_/4  ' "Repository" smart pin mode (mode 1)
dirh    @_rxpin_/4                ' Enable the smart pin
wxpin   _clkfreq_, @_rxpin_/4     ' Store clock frequency in the pin's X register
```

The debugger keeps `clkfreq` there so it can read it back from any cog without a fixed hub address. Setup never lowers DIR on the RX pin, so the RX pin stays enabled until the first debug event completes.

**Lock[15]** is reserved by the debugger for good. Setup allocates all sixteen locks and returns the lower fifteen:

```text
rep     #1, #16          ' Allocate locks 0-15
locknew t
mov     t, #14           ' Return locks 14 down to 0, keeping lock[15]
.return lockret t
djnf    t, #.return
```

Lock[15] is the **mutex that protects both the register save buffer and the TX/RX pins**. Every debug ISR acquires it before touching the pins. Setup ends with `coginit #0, #$00000`, which relaunches cog 0 to start the application.

### Phase 2: Debug Interrupt Entry

When a `debug()` statement executes, the interpreter runs a `brk` instruction (`debug_` in `Spin2_interpreter.spin2` ends in `brk pa`) and the debug ISR fires on that cog. The ISR does the following.

**1. Acquire lock[15].** The ISR **spin-waits** until it has exclusive access:

```text
.wait   locktry #15     wc    ' wait for lock[15] so that we own the save buffer and tx/rx pins
if_nc   jmp     #.wait
```

That serializes debug access across all eight cogs. Only one cog at a time uses the debug pins.

**2. Read clkfreq from the RX pin repository:**

```text
freq    rqpin   freq, _rxpin_      ' get clock frequency from rx pin in repository mode
```

**3. Compute the baud divisor from scratch.** The debugger does a full long division of `clkfreq / baud` to get the clocks per bit for the smart pin UART.

**4. Configure the TX pin for serial output:**

```text
fltl    _txpin_               ' reset and configure tx pin
wrpin   #%01_11110_0, _txpin_
wxpin   txrx, _txpin_
drvl    _txpin_
```

**5. Configure the RX pin for serial input**, which destroys the repository mode:

```text
fltl    _rxpin_               ' reset and configure rx pin
wrpin   #%00_11111_0, _rxpin_
wxpin   txrx, _rxpin_
drvl    _rxpin_
```

**6. Talk to the host.** A `debug()` message goes out on TX. The messages that ask the host for something (`PC_KEY`, `PC_MOUSE`) read the answer from RX during the message. At a breakpoint the debugger stalls and takes host commands (register reads, breakpoint settings) on RX.

### Phase 3: Debug Done (Teardown)

When the output is complete the debugger tears down the serial link:

```text
debug_done  rdpin   t1, _txpin_   wc   ' wait for tx not busy
    if_c    jmp     #debug_done

            wrpin   #%00_00001_0, _rxpin_  ' set rx pin back to repository mode
            wxpin   freq, _rxpin_          ' write freq back to rx pin repository

            fltl    _txpin_                ' disable tx pin
            fltl    _rxpin_                ' disable rx pin
```

It restores the cog's registers and **releases lock[15]** in `debug_exit`:

```text
debug_exit  setq    #$1F7-$010   ' restore registers $010..$1F7 to free the save buffer
            rdlong  $010, regh

            lockrel #15          ' release lock[15] so other cogs can own the save buffer and tx/rx pins
```

### Phase 4: Between Debug Events (Normal App Execution)

This is the idle window where piggybacking would happen. Once the first debug event has completed, the pins look like this:

| Pin | Smart Pin Mode | DIR | State | Stored Data |
|-----|----------------|-----|-------|-------------|
| TX | `%01_11110_0` (async serial TX) | Cleared | **Floating** (high-Z) | None needed |
| RX | `%00_00001_0` (repository) | Cleared | **Floating** (high-Z) | clkfreq, readable with `rqpin` |

**Before the first debug event** the RX pin is still enabled (DIR high), because setup never lowered it. The TX pin has its mode set and DIR low.

**Lock[15]** is released and available.

**Key detail:** `fltl` clears DIR and OUT but does **not** clear the smart pin mode register or the repository value. That is what lets the debugger read `clkfreq` with `rqpin` on the next interrupt even though DIR is low.

### Additional: clkfreq Maintenance

The Spin2 interpreter has three instructions that update the RX pin repository whenever `CLKSET` changes the clock:

```text
_debugnop1_  dirh    #63-63      ' write clkfreq to rx pin long repository
_debugnop2_  wxpin   z,#63-63
_debugnop3_  dirl    #63-63      ' (these 3 are NOP'd by compiler if not DEBUG, else fixed with debug_pin_rx)
```

The compiler NOPs them out in a non-debug build (`P2InsertInterpreter()` in `src/classes/spin2Parser.ts`). In a debug build it patches the RX pin number into them. The repository therefore holds the current `clkfreq` even when the application changes the clock at run time. Debug also needs a crystal or external clock of at least 10 MHz (`DEBUG requires at least 10 MHz of crystal/external clocking`), so the examples on this page set `_xtlfreq` and `_clkfreq`.

---

## The Deadlock Problem

Any approach that uses lock[15] has to deal with one fundamental deadlock risk.

The debug ISR spin-waits on lock[15] **inside an interrupt handler**:

```text
.wait   locktry #15     wc
if_nc   jmp     #.wait          ' loops until the lock is acquired
```

Say your code on cog N holds lock[15], and a `debug()` statement triggers a `brk` on **the same cog N**. Then:

1. Your code is suspended mid-execution by the `brk`.
2. The ISR runs and tries `locktry #15`. It fails, because your suspended code holds the lock.
3. The ISR loops forever waiting.
4. Your code can never resume to release the lock.
5. **Cog N is deadlocked for good.**

All cogs share lock[15], so the deadlock spreads. Any other cog that hits a `debug()` stalls on the lock that is never released. This is the central constraint for every approach below.

---

## Piggybacking Approaches

### Approach 1: Dedicated Non-Debug Cog (Recommended)

This approach **removes the deadlock** by running your serial I/O on a cog that cannot take debug interrupts.

#### How it works

Clear one cog's bit in `DEBUG_COGS`. The low byte of that constant goes into the debug-enable bits of the `HUBSET` the debugger issues (`_hubset_` in `Spin2_debugger.spin2`, patched by `P2InsertDebugger()`). Bit N is cog N, so `%01111111` leaves cog 7 with no debug capability. Cog 7 can then take lock[15] without any risk of a `brk`.

The program below starts such a cog, has it send one byte on the debug TX pin under lock[15], and lets the main cog keep using `debug()`. It compiles with `-d`:

```spin2
CON
  _clkfreq     = 200_000_000
  _xtlfreq     = 20_000_000
  DEBUG_COGS   = %01111111           ' cog 7 has no debug capability
  DEBUG_PIN_TX = 62                  ' the defaults, written out so the PASM can use them
  DEBUG_PIN_RX = 63
  UserBaud     = 115_200

PUB main()
  coginit(7, @serial_cog, 0)         ' the cog we excluded from debug
  repeat
    debug("alive")
    waitms(500)

DAT
        org     0

serial_cog
' acquire exclusive access to the debug pins
.lock   locktry #15       wc
 if_nc  jmp     #.lock            ' safe: no debug interrupt can reach this cog

' configure the TX pin for our baud rate (the debugger waits for TX to drain before it floats the pin)
        fltl    #DEBUG_PIN_TX
        wrpin   #%01_11110_0, #DEBUG_PIN_TX
        wxpin   baud_cfg, #DEBUG_PIN_TX
        drvl    #DEBUG_PIN_TX

' transmit one byte
        wypin   #"A", #DEBUG_PIN_TX
.txwait rdpin   t, #DEBUG_PIN_TX  wc
 if_c   jmp     #.txwait

' float TX again, as the debugger leaves it
        fltl    #DEBUG_PIN_TX

' release the lock so the other cogs' debug ISRs can proceed
        lockrel #15
        cogid   t
        cogstop t

baud_cfg long   ((CLKFREQ_ / UserBaud) << 16) | 7     ' clocks per bit, 8 data bits
t       res     1
```

The program only touches TX, so it leaves the RX repository alone. If your code also uses the RX pin, add the restore sequence from [The RX Pin Repository](#the-rx-pin-repository-what-you-must-preserve).

#### Impact on debug

While cog 7 holds lock[15], any debug ISR on cogs 0-6 stalls at `locktry #15`. **The cog that took the interrupt does nothing else until the lock is free**, so a stalled cog runs late. Debug messages are **delayed, not lost**. Keep the window short (microseconds for a few bytes).

#### Strengths

- No deadlock risk, because cog 7 cannot be interrupted by a debug ISR.
- Debug messages on other cogs are deferred, not lost.
- It synchronizes through the same lock the debugger uses.

#### Limitations

- It costs one cog dedicated to serial I/O, or at least one cog excluded from debug.
- You must keep the lock window short, or you stall debug (and the stalled cogs) elsewhere.
- You must restore the RX repository if you used the RX pin.

---

### Approach 2: BRK Suppression (does not work)

The idea is to disable debug interrupts on your own cog, do the I/O under the lock, then re-enable them. It cannot be done from user code, so there is no program to show.

The `BRK` instruction behaves two ways, depending on where it runs. Inside a debug ISR it sets the *next* interrupt conditions. That is what `brk cond` does at the end of `debug_exit`. Outside the ISR, in normal code, `BRK #n` **triggers a debug interrupt** with code `n`. It never clears a condition. A `brk #0` in your code would therefore enter the debug ISR on your cog, and code 0 takes the breakpoint path, where the debugger stalls (`getbyte ptr,brkcz,#3 / tjnz ptr,#debug_message` falls through to `.breakpoint` for code 0). Writing the saved copy of the condition in hub RAM (the debugger's memory map puts it at `long[$C]` of the cog's debug ISR area, and the debugger reads it back with `rdlong cond,ptrb[$1C]`) does not change what the hardware has already latched either.

Use Approach 1 or Approach 4 instead.

---

### Approach 3: TX Output Without Lock (Fire and Forget)

If you only need TX output and can tolerate a collision with a debug event, skip the lock and use the TX pin directly. This compiles with `-d`, with the same `CON` setup as Approach 1:

```spin2
CON
  _clkfreq     = 200_000_000
  _xtlfreq     = 20_000_000
  DEBUG_PIN_TX = 62
  DEBUG_PIN_RX = 63
  UserBaud     = 115_200

PUB main()
  coginit(7, @serial_cog, 0)
  repeat
    debug("alive")
    waitms(500)

DAT
        org     0

serial_cog
' configure the TX pin
        fltl    #DEBUG_PIN_TX
        wrpin   #%01_11110_0, #DEBUG_PIN_TX
        wxpin   baud_cfg, #DEBUG_PIN_TX
        drvl    #DEBUG_PIN_TX

' transmit
        wypin   #"B", #DEBUG_PIN_TX
.wait   rdpin   t, #DEBUG_PIN_TX  wc
 if_c   jmp     #.wait

' float TX when done
        fltl    #DEBUG_PIN_TX
        cogid   t
        cogstop t

baud_cfg long   ((CLKFREQ_ / UserBaud) << 16) | 7
t       res     1
```

#### Impact on debug

If a debug event fires mid-transmission, the debugger ISR does `fltl` on the TX pin (which aborts your byte), reconfigures it, sends its message, and floats it again. Your in-flight byte is corrupted. The debugger's own output is fine, since it reconfigures from scratch.

#### Strengths

- It is the simplest approach: no lock, no BRK handling.
- No deadlock risk, because you never hold lock[15].
- It works if debug events are rare or corrupted output is acceptable.

#### Limitations

- **No synchronization.** Debug events corrupt your output.
- Your reconfiguration can also corrupt a debug message if it overlaps the ISR.
- Only practical for TX. RX would be unreliable without synchronization.

---

### Approach 4: Use Separate Pins (Simplest and Safest)

Use a different pair of pins for your serial I/O, and the debug system never sees it.

```spin2
CON
  _clkfreq  = 200_000_000
  MY_TX_PIN = 56
  MY_RX_PIN = 57
  MY_BAUD   = 115_200

PUB main()
  pinhigh(MY_TX_PIN)
  repeat
```

If pins 62 and 63 are the ones you need for something else, go the other way: set `DEBUG_PIN_TX` and `DEBUG_PIN_RX` in your `CON` block and the debugger moves to those pins.

#### Strengths

- Zero risk: no interaction with debug.
- No lock contention, no deadlock, no lost messages.
- It works on any cog.
- It is the simplest code.

#### Limitations

- It consumes two more pins.
- It is no help if 62 and 63 are the only pins you can spare.

---

## Comparison Table

| | Approach 1: Non-Debug Cog | Approach 2: BRK Suppression | Approach 3: No Lock | Approach 4: Separate Pins |
|---|---|---|---|---|
| **Works** | Yes | **No** (user code cannot suppress BRK) | Yes, with risk | Yes |
| **Deadlock risk** | None | n/a | None | None |
| **Debug msg loss** | None (delayed) | n/a | Possible corruption | None |
| **Synchronization** | Lock[15] | n/a | None | N/A |
| **Pin restoration** | Restore RX repository if RX was used | n/a | TX float only | N/A |
| **Cog cost** | 1 cog excluded from debug | n/a | None | None |
| **Pin cost** | 0 (shares debug pins) | n/a | 0 (shares debug pins) | 2 additional pins |
| **Complexity** | Medium | n/a | Low | **Trivial** |
| **Reliability** | High | n/a | Low | **Highest** |
| **TX and RX?** | Both feasible | n/a | TX only practical | Both |

---

## The RX Pin Repository: What You Must Preserve

Any approach that shares the debug pins and **uses the RX pin** must put the RX pin back into repository mode, holding the correct clkfreq, before it releases lock[15]. If that is wrong, the next debug event computes a wrong baud rate and sends garbage.

Where to get clkfreq:

| Source | Method |
|--------|--------|
| Read it from the RX pin before you reconfigure anything | `rqpin saved_freq, #DEBUG_PIN_RX` |
| Read it from hub (the interpreter keeps it at `clkfreq_hub`, offset `$44`) | `rdlong saved_freq, #$44` |
| Use the compile-time value | `mov saved_freq, ##CLKFREQ_` |

The safest source is the RX pin itself, read at the start of your I/O window. The restore sequence is below. It compiles in a debug build:

```spin2
CON
  _clkfreq     = 200_000_000
  _xtlfreq     = 20_000_000
  DEBUG_PIN_TX = 62
  DEBUG_PIN_RX = 63

PUB main()
  coginit(7, @restore_demo, 0)
  repeat

DAT
        org     0

restore_demo
        rqpin   saved_freq, #DEBUG_PIN_RX     ' read it before touching the pin
        ' ... use the RX pin for your own serial input here ...
        wrpin   #%00_00001_0, #DEBUG_PIN_RX   ' repository mode (smart pin mode 1)
        dirh    #DEBUG_PIN_RX                 ' enable the smart pin: WXPIN is ignored while DIR is low
        wxpin   saved_freq, #DEBUG_PIN_RX     ' write clkfreq back
        dirl    #DEBUG_PIN_RX                 ' disable it again; the debugger reads it with rqpin
        cogid   saved_freq
        cogstop saved_freq

saved_freq res  1
```

---

## Recommendations

**If you have two spare pins:** use Approach 4. It is the simplest, safest and most reliable option, and the P2 has 64 pins.

**If you are truly pin-constrained:** use Approach 1. Dedicate one cog to serial I/O with its bit cleared in `DEBUG_COGS`. That removes the deadlock and shares the debug pins through lock[15].

**If you cannot spare a cog either:** there is no safe way to share lock[15] on a cog that takes debug interrupts (Approach 2 does not work). Choose Approach 3 and accept the collisions, or move the debugger's own pins.

**Avoid Approach 3** outside prototyping, where corrupted output is acceptable.

---

## Key Takeaways

1. **The pins are idle between debug events.** After the first event both are floated (high-Z). The debugger reconfigures them from scratch on every interrupt, so it does not care what happens to them in between.
2. **Lock[15] is the synchronization mechanism.** The debugger already uses it to serialize multi-cog access, and your code can join the same protocol.
3. **The RX pin is a storage register between events.** It holds clkfreq, and any piggybacking that touches RX must put it back.
4. **The deadlock is the hard constraint.** The ISR spin-waits on lock[15] inside an interrupt handler. If you hold the lock on a cog that takes debug interrupts, you risk a permanent deadlock.
5. **User code cannot switch off its own cog's debug interrupts.** The only cog that is safe to hold lock[15] is one with its `DEBUG_COGS` bit cleared.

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
