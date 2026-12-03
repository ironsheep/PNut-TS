# PNut-TS - Spin2 Object Patterns Guide
A joint project between Chip Gracey and Stephen M Moraco.

![Project Maintenance][maintenance-shield]

[![License][license-shield]](../../../LICENSE)

[![Release][Release-shield]](https://github.com/ironsheep/PNut-TS/releases)

[![GitHub issues][Issues-shield]](https://github.com/ironsheep/PNut-TS/issues)

On this page you'll learn how a Spin2 object is put together and the nine shapes that most objects take: application, driver, library, singleton, configurable, buffer, state machine, a Spin2 front end on a PASM cog, and PASM only. The rules about what is shared and what is per-instance come from the compiler source (`src/classes/spinResolver.ts`, `src/classes/compiler.ts`), the interpreter (`src/ext/Spin2_interpreter.spin2`) and the map-file documentation. Every code block was compiled with PNut-TS, and the objects that other examples name (`serial_driver`, `configurable_timer`, `fast_crc`) were compiled as the files the examples expect. We have not run any of this on a P2.

## Table of Contents

On this Page:

- [Object Structure](#object-structure) - sections, instances, and what each section shares
- [Public and Private Methods](#public-and-private-methods) - what a parent can reach
- [Object Archetypes](#object-archetypes) - the nine shapes
- [Data Sharing Patterns](#data-sharing-patterns) - pointers, shared DAT, parameter blocks, locks
- [Common Mistakes](#common-mistakes) - what goes wrong and what to write instead
- [Summary Tables](#summary-tables) - archetypes, sections, patterns
- [Error Messages](#error-messages) - the exact text
- [How to Contribute](#how-to-contribute)

Additional pages:

- [Control Flow Usage Guide](Control-Flow-Usage-Guide.md) - `CASE` for state machines
- [Multi-Cog Usage Guide](Multi-Cog-Usage-Guide.md) - cog management and locks
- [Error-Handling Usage Guide](Error-Handling-Usage-Guide.md) - `ABORT` patterns
- [Clock Configuration Usage Guide](Clock-Configuration-Usage-Guide.md) - top-level clock setup
- [Pin Operations Usage Guide](Pin-Operations-Usage-Guide.md) - hardware access from a driver
- [MAP File Format](../MAP-File-Format.md) - how instances and images are laid out
- [Porting Guide](../../../Porting.md) - what PNut-TS accepts that PNut does not
- [PNut-TS documentation index](../../README.md) - the rest of the documentation

## Object Structure

A `.spin2` file is one object. It can hold six kinds of section, in any order and repeated as you like:

| Section | Holds |
|---------|-------|
| `CON` | named constants and enumerations |
| `VAR` | variables, one set for each instance of the object |
| `OBJ` | the child objects this object uses |
| `PUB` | public methods, callable by a parent object |
| `PRI` | private methods, callable only inside the object |
| `DAT` | data and PASM code, shared by every instance that compiles to the same image |

```spin2
CON                         ' constants, enumerations
  MAX_SIZE    = 100
  BUFFER_MASK = MAX_SIZE - 1

VAR                         ' variables, one set per object instance
  long count
  byte buffer[MAX_SIZE]

OBJ                         ' child objects
  serial : "serial_driver"

PUB method_name()           ' public: a parent can call it
  count++

PRI helper_method()         ' private: only this object can call it
  count := 0

DAT                         ' shared data and PASM code
  table   long  1, 2, 3, 4
```

**Key design principle:** give each object one clear job, and build bigger things by putting objects inside objects.

### Instances and images

Each `OBJ` declaration is an instance. Two instances that compile to the same bytes share one **image**: one copy of the code and one copy of the `DAT`. Each instance has its own `VAR`. The [MAP File Format](../MAP-File-Format.md#images) page has the rules. In short:

| Situation | Result |
|-----------|--------|
| The same object declared twice, with no overrides or identical overrides | one image, two instances |
| A constant override that changes a byte of the object | a separate image with its own code and its own `DAT` |
| An override that changes only the size of the `VAR` | one image, instances with different `VAR` sizes |

### VAR and DAT

| Aspect | `VAR` | `DAT` |
|--------|-------|-------|
| Shared | no, one set per instance | yes, by every instance of one image |
| Starts as | zero. The interpreter clears the whole program's `VAR` space when it starts | the values you wrote, set at compile time |
| Good for | state that belongs to one instance | tables, PASM code, singletons |
| Can change at run time | yes | yes, it lives in hub memory |

```spin2
VAR
  long instance_id             ' a copy for each instance

DAT
  shared_table    long  1, 2, 3, 4    ' one copy, every instance of the image sees it
  instance_count  long  0             ' shared, so it works as a singleton counter
```

### Names

The object's constants, variables and `DAT` labels share one namespace with every method's parameters, results and locals. A parameter that reuses one of those names stops the compile with `Expected a unique parameter name (m220)`, or `m221` when the clash is a `DAT` label. This bites PASM drivers most: label your cog registers so they cannot collide with the names of the Spin2 methods around them.

## Public and Private Methods

`PUB` methods are the object's API. Keep that surface small and stable, document the parameters and results, and handle error cases. `PRI` methods are the implementation: they can change freely, because a parent cannot call them. A parent that tries gets `Expected an object constant, structure, or method`.

```spin2
PUB start(pin, rate) : ok
  '' Public: set up the hardware and start the driver
  ok := TRUE

PUB stop()
  '' Public: shut down cleanly

PUB tx(char)
  '' Public: send one character

PUB rx() : char
  '' Public: wait for and return one character

PRI configure_hardware(pin, rate)
  '' Private: an implementation detail

PRI handle_overrun()
  '' Private: internal handler
```

## Object Archetypes

### 1. Top-level application

The top-level object is the one you compile by name. It sets the clock and starts the other objects.

```spin2
'' ===========================================================================
''  Application: LED Blinker with Serial Output
'' ===========================================================================

CON { system configuration }

  _clkfreq = 200_000_000               ' 200 MHz system clock

CON { pin assignments }

  LED_PIN    = 56                      ' P2 Edge board LED
  SERIAL_TX  = 62                      ' programming port TX
  SERIAL_RX  = 63                      ' programming port RX
  BAUD_RATE  = 115_200

CON { application constants }

  BLINK_MS   = 500                     ' LED blink rate

OBJ

  serial : "serial_driver"

VAR

  long blink_count

PUB main() | ok
  '' Application entry point

  ok := serial.start(SERIAL_TX, SERIAL_RX, BAUD_RATE)
  if not ok
    repeat                             ' stop here when the driver did not start

  serial.str(@"LED Blinker Started")
  serial.tx(13)

  pinlow(LED_PIN)

  repeat
    pintoggle(LED_PIN)
    blink_count++
    serial.str(@"Blink #")
    serial.dec(blink_count)
    serial.tx(13)
    waitms(BLINK_MS)

DAT

  app_name    byte  "LED Blinker v1.0", 0
```

Key characteristics:

- It carries `_clkfreq` (or `_clkmode` and `_xtlfreq`) for the clock.
- The **first `PUB` in the file** runs when the program starts. The name `main` is only a convention. The compiler records the index of the first public method as the start-up method (see `P2InsertInterpreter()` in the [Theory of Operations](../Theory-of-Operations.md)).
- It declares the child objects in `OBJ` and does not appear in anyone else's `OBJ`.

### 2. Driver object

A driver wraps hardware, has a `start` and a `stop`, and usually runs a cog of its own. It is saved as `serial_driver.spin2` for the application above.

```spin2
'' ===========================================================================
''  Serial Driver - UART communication with buffering, run by its own cog
'' ===========================================================================

CON { driver constants }

  NO_COG      = -1
  BUFFER_SIZE = 256                    ' a power of two
  BUFFER_MASK = BUFFER_SIZE - 1

VAR { instance state }

  long cog_id
  long rx_pin, tx_pin, baud
  long rx_head, rx_tail
  long tx_head, tx_tail
  byte rx_buffer[BUFFER_SIZE]
  byte tx_buffer[BUFFER_SIZE]
  long stack[100]

PUB start(txp, rxp, baudrate) : ok
  '' Initialize and start the serial driver
  '' Returns TRUE if the driver cog started

  stop()                               ' stop first if already running

  tx_pin := txp
  rx_pin := rxp
  baud := baudrate

  rx_head := rx_tail := 0
  tx_head := tx_tail := 0

  cog_id := cogspin(NEWCOG, driver_loop(), @stack)
  ok := (cog_id >= 0)

PUB stop()
  '' Stop the driver and release its cog

  if cog_id >= 0
    cogstop(cog_id)
    cog_id := NO_COG

PUB tx(char)
  '' Queue one character (waits while the buffer is full)

  repeat while ((tx_head + 1) & BUFFER_MASK) == tx_tail
  tx_buffer[tx_head] := char
  tx_head := (tx_head + 1) & BUFFER_MASK

PUB rx() : char
  '' Receive one character (waits until one is available)

  repeat while rx_head == rx_tail
  char := rx_buffer[rx_tail]
  rx_tail := (rx_tail + 1) & BUFFER_MASK

PUB rxcheck() : char
  '' Receive one character, or -1 when none is waiting

  if rx_head == rx_tail
    return -1
  char := rx_buffer[rx_tail]
  rx_tail := (rx_tail + 1) & BUFFER_MASK

PUB str(ptr)
  '' Send a zero-terminated string

  repeat while byte[ptr]
    tx(byte[ptr++])

PUB dec(value) | d, started
  '' Send a signed decimal value. The unsigned operators let -2147483648 print

  if value < 0
    tx("-")
    value := -value
  d := 1_000_000_000
  started := FALSE
  repeat 10
    if value +>= d OR started OR d == 1
      tx(value +/ d + "0")
      value := value +// d
      started := TRUE
    d := d +/ 10

PRI driver_loop() | bitmode, char
  '' The driver cog: configure the smart pins, then move bytes between
  '' the buffers and the pins

  bitmode := muldiv64(clkfreq, $1_0000, baud) & $FFFFFC00 | 7   ' bit timing, 8 data bits

  pinfloat(rx_pin)
  wrpin(rx_pin, P_ASYNC_RX)
  wxpin(rx_pin, bitmode)
  pinlow(rx_pin)

  pinfloat(tx_pin)
  wrpin(tx_pin, P_ASYNC_TX | P_OE)
  wxpin(tx_pin, bitmode)
  pinlow(tx_pin)

  repeat
    if pinread(rx_pin)                              ' a byte has arrived
      char := rdpin(rx_pin) >> 24
      if ((rx_head + 1) & BUFFER_MASK) <> rx_tail   ' drop it when the buffer is full
        rx_buffer[rx_head] := char
        rx_head := (rx_head + 1) & BUFFER_MASK

    if tx_head <> tx_tail
      if pinread(tx_pin)                            ' the transmitter is ready
        wypin(tx_pin, tx_buffer[tx_tail])
        tx_tail := (tx_tail + 1) & BUFFER_MASK
```

Key characteristics:

- `start()` and `stop()` give the object a lifecycle, and `start()` calls `stop()` first so a second `start()` cannot leak a cog.
- It keeps the cog number so it can stop the cog.
- The two buffers have one writer each for every index (the caller writes `tx_head` and `rx_tail`, the cog writes `tx_tail` and `rx_head`), so they need no lock.
- The pin setup follows the same pattern as the working `jm_serial.spin2` driver in `TEST/LARGE-tests/PnlLtMeas`: `pinfloat`, `wrpin`, `wxpin`, `pinlow`, then `rdpin(pin) >> 24` for a received byte, `wypin` to send, and `pinread` as the ready test. Only the compile was checked here.
- Callers never see pin numbers or timing.

### 3. Library object

A library has no state and needs no start-up. Every method takes what it needs and returns what it computes.

```spin2
'' ===========================================================================
''  Math Library - stateless mathematical utilities
'' ===========================================================================

PUB min(a, b) : result
  '' Return the smaller of two values

  result := a < b ? a : b

PUB max(a, b) : result
  '' Return the larger of two values

  result := a > b ? a : b

PUB clamp(value, low, high) : result
  '' Constrain value to low through high

  result := value #> low <# high

PUB abs_val(value) : result
  '' Return the absolute value

  result := abs value

PUB map(value, in_min, in_max, out_min, out_max) : result
  '' Map value from one range to another

  result := (value - in_min) * (out_max - out_min) / (in_max - in_min) + out_min

PUB is_power_of_two(n) : result
  '' Check whether n is a power of 2

  result := (n > 0) AND (ones n == 1)

PUB gcd(a, b) : result
  '' Greatest common divisor, Euclid's algorithm

  if b == 0
    return abs a
  repeat while b
    result := b
    b := a // b
    a := result

PUB crc8(ptr, length) : crc | i, byte_val
  '' CRC-8 with polynomial $07, starting at 0

  crc := 0
  repeat i from 0 to length - 1
    byte_val := byte[ptr][i]
    crc ^= byte_val
    repeat 8
      if crc & $80
        crc := (crc << 1) ^ $07
      else
        crc <<= 1
      crc &= $FF
```

Key characteristics:

- There is no `VAR`, so an instance holds nothing.
- Nothing needs initializing before the first call.
- Every method returns a value computed from its parameters alone.

### 4. Singleton and shared-state object

State that lives in `DAT` is shared by every instance of the same image, so it works for a system-wide resource such as a log.

```spin2
'' ===========================================================================
''  Logger - singleton pattern, shared state in DAT
'' ===========================================================================

CON

  MAX_LOG_ENTRIES = 100
  ENTRY_SIZE      = 64

CON { log levels }

  LOG_DEBUG   = 0
  LOG_INFO    = 1
  LOG_WARNING = 2
  LOG_ERROR   = 3

DAT { shared state - every instance sees the same log }

  log_lock      long  -1               ' lock for multi-cog safety
  log_head      long  0                ' next write position
  log_count     long  0                ' entries written
  log_level     long  LOG_INFO         ' minimum level to record
  log_buffer    byte  0[MAX_LOG_ENTRIES * ENTRY_SIZE]

PUB init() : ok
  '' Initialize the logger (call once at startup)

  if log_lock == -1
    log_lock := locknew()
  ok := (log_lock >= 0)

PUB shutdown()
  '' Release the logger's lock

  if log_lock >= 0
    lockret(log_lock)
    log_lock := -1

PUB set_level(level)
  '' Set the minimum level to record

  log_level := level

PUB record(level, msg_ptr)
  '' Record a message when level is at or above the threshold

  if level < log_level
    return

  repeat until locktry(log_lock)

  copy_entry(@log_buffer + (log_head * ENTRY_SIZE), msg_ptr, level)
  log_head := (log_head + 1) // MAX_LOG_ENTRIES
  log_count++

  lockrel(log_lock)

PUB get_entry(index, dest_ptr) : level
  '' Copy a log entry to dest_ptr and return its level, or -1

  repeat until locktry(log_lock)

  if index < log_count AND index < MAX_LOG_ENTRIES
    level := retrieve_entry(@log_buffer + (index * ENTRY_SIZE), dest_ptr)
  else
    level := -1

  lockrel(log_lock)

PUB get_count() : count
  '' Return the number of entries written

  count := log_count

PRI copy_entry(dest, src, level) | i
  byte[dest][0] := level
  repeat i from 0 to ENTRY_SIZE - 2
    if byte[src][i] == 0
      quit
    byte[dest][i + 1] := byte[src][i]
  byte[dest][i + 1] := 0

PRI retrieve_entry(src, dest) : level | i
  level := byte[src][0]
  repeat i from 0 to ENTRY_SIZE - 2
    byte[dest][i] := byte[src][i + 1]
    if byte[src][i + 1] == 0
      quit
```

Key characteristics:

- The state is in `DAT`, so all instances of the image share it.
- A lock guards the log against several cogs.
- `init()` is called once, and the other methods assume it ran.
- The method is called `record` and not `log` on purpose: with `{Spin2_v51}` or later `LOG` is an operator, and a method of that name no longer compiles.

**NOTE:** *Sharing needs the same image. If a parent declares this object twice with an override that changes a byte of its code, the two copies are different images, and each has its own `DAT`. Only identical declarations share it.*

### 5. Configurable object

Constants declared in the child's `CON` act as defaults, and the parent can replace them in the `OBJ` declaration with `| NAME = value`. Separate several overrides with commas.

```spin2
'' ===========================================================================
''  Configurable Timer - constants a parent can override
'' ===========================================================================

CON { default configuration - a parent can override these }

  DEFAULT_PERIOD_MS = 1000             ' one second
  DEFAULT_COUNT     = 0                ' 0 means run forever
  LED_PIN           = 56               ' P2 Edge board LED

VAR

  long period_ms
  long remaining
  long running

PUB start()
  '' Start the timer with the default or overridden values

  period_ms := DEFAULT_PERIOD_MS
  remaining := DEFAULT_COUNT
  running := TRUE

  pinlow(LED_PIN)

PUB stop()
  '' Stop the timer

  running := FALSE
  pinfloat(LED_PIN)

PUB tick() : done
  '' Call repeatedly. Toggles the LED, waits one period, and
  '' returns TRUE when a limited count runs out

  if not running
    return FALSE

  pintoggle(LED_PIN)
  waitms(period_ms)

  if DEFAULT_COUNT > 0                 ' count only when a limit is set
    remaining--
    if remaining == 0
      running := FALSE
      done := TRUE

PUB is_running() : status
  '' TRUE while the timer is running

  status := running
```

The parent, which saves the object above as `configurable_timer.spin2`:

```spin2
CON

  _clkfreq = 200_000_000

OBJ

  fast_timer : "configurable_timer" | DEFAULT_PERIOD_MS = 100, LED_PIN = 56
  slow_timer : "configurable_timer" | DEFAULT_PERIOD_MS = 2000, LED_PIN = 57
  limited    : "configurable_timer" | DEFAULT_PERIOD_MS = 500, DEFAULT_COUNT = 10, LED_PIN = 58

PUB main()
  fast_timer.start()
  slow_timer.start()
  limited.start()

  repeat until limited.tick()          ' ten ticks of 500 ms
    waitms(1)

  fast_timer.stop()
  slow_timer.stop()
```

Key characteristics:

- The `CON` values are defaults, and a parent replaces them one declaration at a time.
- An override that changes a byte of the compiled object makes a separate image, so these three timers each have their own code and constants. Compiled with `-m`, the map for this parent says `The top object and 3 OBJ declarations became 4 instances, built from 4 images; no image is shared.`
- A name in an override that the child does not declare is ignored with no message. PNut-TS compiled `| NOSUCH = 3` without complaint, so check the spelling.
- It configures the object at compile time and needs no preprocessor directives.
- The parent can also read the child's constants as `fast_timer.DEFAULT_PERIOD_MS`.

### 6. Buffered I/O object

A circular buffer for producer and consumer.

```spin2
'' ===========================================================================
''  Ring Buffer - circular buffer for streaming data
'' ===========================================================================

CON { default size - a parent can override it }

  BUFFER_SIZE = 512                    ' must be a power of 2
  BUFFER_MASK = BUFFER_SIZE - 1

VAR

  long head                            ' write position
  long tail                            ' read position
  long buffer[BUFFER_SIZE]

PUB init()
  '' Empty the buffer

  head := tail := 0

PUB put(value) : ok
  '' Add a value. Returns TRUE if it fit, FALSE if the buffer is full

  if ((head + 1) & BUFFER_MASK) == tail
    return FALSE

  buffer[head] := value
  head := (head + 1) & BUFFER_MASK
  ok := TRUE

PUB get() : value
  '' Remove and return a value. Waits while the buffer is empty

  repeat while head == tail
  value := buffer[tail]
  tail := (tail + 1) & BUFFER_MASK

PUB try_get() : value, ok
  '' Remove a value without waiting. ok is FALSE when the buffer is empty

  if head == tail
    ok := FALSE
    return

  value := buffer[tail]
  tail := (tail + 1) & BUFFER_MASK
  ok := TRUE

PUB peek() : value, ok
  '' Look at the next value without removing it

  if head == tail
    ok := FALSE
    return

  value := buffer[tail]
  ok := TRUE

PUB available() : count
  '' Number of values waiting

  count := (head - tail) & BUFFER_MASK

PUB space() : count
  '' Room left. The buffer holds BUFFER_SIZE - 1 values at most

  count := (BUFFER_SIZE - 1) - available()

PUB is_empty() : empty
  '' TRUE when nothing is waiting

  empty := (head == tail)

PUB is_full() : full
  '' TRUE when no more fits

  full := (((head + 1) & BUFFER_MASK) == tail)

PUB flush()
  '' Discard everything

  tail := head
```

Key characteristics:

- The size is a power of two, so the wrap is a mask and not a division.
- One cog writing `head` and one cog reading `tail` need no lock. `flush()` from the producer's side is the exception, because it moves `tail`.
- It can hold `BUFFER_SIZE - 1` values, because "full" is `head + 1 == tail`.
- It is a good way to pass data between cogs.

### 7. State machine object

```spin2
'' ===========================================================================
''  Connection State Machine - connection lifecycle
'' ===========================================================================

CON { states }

  STATE_IDLE       = 0
  STATE_CONNECTING = 1
  STATE_CONNECTED  = 2
  STATE_CLOSING    = 3
  STATE_ERROR      = 4

CON { events }

  EVT_CONNECT      = 0
  EVT_CONNECTED    = 1
  EVT_SEND         = 2
  EVT_RECEIVE      = 3
  EVT_CLOSE        = 4
  EVT_TIMEOUT      = 5
  EVT_ERROR        = 6

CON { error codes }

  ERR_NONE            = 0
  ERR_TIMEOUT         = -1
  ERR_CONNECT_FAILED  = -2
  ERR_CONNECTION_LOST = -3
  ERR_INVALID_STATE   = -4

VAR

  long current_state
  long error_code
  long retry_count

PUB init()
  '' Start in the idle state

  current_state := STATE_IDLE
  error_code := 0
  retry_count := 0

PUB process_event(event) : new_state
  '' Handle an event and move to the next state

  case current_state
    STATE_IDLE:
      new_state := handle_idle(event)
    STATE_CONNECTING:
      new_state := handle_connecting(event)
    STATE_CONNECTED:
      new_state := handle_connected(event)
    STATE_CLOSING:
      new_state := handle_closing(event)
    STATE_ERROR:
      new_state := handle_error(event)
    OTHER:
      new_state := enter_error(ERR_INVALID_STATE)

  current_state := new_state

PUB get_state() : state
  state := current_state

PUB get_error() : code
  code := error_code

PRI handle_idle(event) : next_state
  case event
    EVT_CONNECT:
      retry_count := 0
      do_connect()
      next_state := STATE_CONNECTING
    OTHER:
      next_state := STATE_IDLE         ' ignore other events

PRI handle_connecting(event) : next_state
  case event
    EVT_CONNECTED:
      next_state := STATE_CONNECTED
    EVT_TIMEOUT:
      retry_count++
      if retry_count < 3
        do_connect()
        next_state := STATE_CONNECTING
      else
        next_state := enter_error(ERR_TIMEOUT)
    EVT_ERROR:
      next_state := enter_error(ERR_CONNECT_FAILED)
    OTHER:
      next_state := STATE_CONNECTING

PRI handle_connected(event) : next_state
  case event
    EVT_SEND:
      do_send()
      next_state := STATE_CONNECTED
    EVT_RECEIVE:
      do_receive()
      next_state := STATE_CONNECTED
    EVT_CLOSE:
      do_close()
      next_state := STATE_CLOSING
    EVT_ERROR:
      next_state := enter_error(ERR_CONNECTION_LOST)
    OTHER:
      next_state := STATE_CONNECTED

PRI handle_closing(event) : next_state
  case event
    EVT_CONNECTED:                     ' the close was acknowledged
      do_cleanup()
      next_state := STATE_IDLE
    EVT_TIMEOUT:
      do_cleanup()
      next_state := STATE_IDLE         ' force the close
    OTHER:
      next_state := STATE_CLOSING

PRI handle_error(event) : next_state
  case event
    EVT_CONNECT:                       ' retry after an error
      error_code := 0
      retry_count := 0
      do_connect()
      next_state := STATE_CONNECTING
    OTHER:
      next_state := STATE_ERROR        ' stay in the error state

PRI enter_error(code) : state
  error_code := code
  do_cleanup()
  state := STATE_ERROR

PRI do_connect()
  ' implementation: start the connection

PRI do_send()
  ' implementation: send data

PRI do_receive()
  ' implementation: receive data

PRI do_close()
  ' implementation: start the close

PRI do_cleanup()
  ' implementation: release resources
```

Key characteristics:

- States and events are named constants.
- Every change of state goes through `process_event`.
- One error state, with one way out.
- A new state or event is a new constant and a new `CASE` clause.

### 8. Dual-cog object: a Spin2 front end on a PASM cog

The Spin2 methods are the API. A PASM cog does the timing-critical work, and the two share a block of longs.

```spin2
'' ===========================================================================
''  PWM Driver - Spin2 API with a PASM background cog
'' ===========================================================================

CON { driver constants }

  NO_COG = -1

VAR { instance state }

  long cog_id
  long params[4]                       ' [0] pin, [1] period, [2] duty, [3] running flag

PUB start(pin, frequency) : ok
  '' Start PWM on a pin at a frequency

  stop()                               ' stop first if already running

  params[0] := pin
  params[1] := clkfreq / frequency     ' period in clock ticks
  params[2] := params[1] / 2           ' 50% duty to begin with
  params[3] := TRUE                    ' running flag

  cog_id := coginit(COGEXEC_NEW, @pwm_driver, @params)
  ok := (cog_id >= 0)

PUB stop()
  '' Stop the PWM driver

  if cog_id >= 0
    params[3] := FALSE                 ' ask the PASM to finish
    waitms(1)                          ' give it time
    cogstop(cog_id)
    cog_id := NO_COG

PUB set_duty(percent)
  '' Set the duty cycle, 0 to 100 percent

  percent := percent #> 0 <# 100
  params[2] := params[1] * percent / 100

PUB set_frequency(frequency)
  '' Change the frequency while running

  params[1] := clkfreq / frequency
  if params[2] > params[1]
    params[2] := params[1] / 2         ' duty cannot exceed the period

PUB get_duty() : percent
  '' The current duty cycle in percent

  if params[1] > 0
    percent := params[2] * 100 / params[1]
  else
    percent := 0

DAT { PASM PWM driver }

        org     0

pwm_driver
        rdlong  pwm_pin, ptra[0]            ' PTRA is @params
.loop
        rdlong  running, ptra[3]
        tjz     running, #.stop

        rdlong  period, ptra[1]             ' re-read, so changes take effect
        rdlong  duty, ptra[2]

        drvh    pwm_pin                     ' high for the duty
        waitx   duty

        drvl    pwm_pin                     ' low for the rest of the period
        mov     low_time, period
        sub     low_time, duty
        waitx   low_time

        jmp     #.loop

.stop
        drvl    pwm_pin
        cogid   low_time
        cogstop low_time                    ' stop this cog

pwm_pin   res   1
period    res   1
duty      res   1
running   res   1
low_time  res   1
```

Key characteristics:

- Callers use plain Spin2 methods.
- The PASM cog does the timing. The hub reads of the parameter block add some clocks to every period, so the real frequency is a little under the one requested.
- The parameter block is how the two sides talk. The PASM re-reads it every pass, so changes apply while it runs.
- The cog registers are named `pwm_pin`, `period`, `duty` and the rest so they do not collide with `pin`, `frequency` and `percent` in the methods above them.

### 9. PASM-only object

An object whose work is all PASM in a `DAT`, loaded by its parent with `COGINIT`. It is saved as `fast_crc.spin2`.

A file whose only sections are `CON` and `DAT` is a **PASM program**, and PNut-TS will not let a parent use it in `OBJ`. It stops with `fast_crc.spin2 is a PASM file and cannot be used as a Spin2 object`. Any `PUB`, `PRI`, `VAR` or `OBJ` section makes the file an ordinary object. A parent also cannot reach a child's `DAT` label directly: `@crc_pasm.crc_calc` stops with `Expected an object constant, structure, or method`. So a PASM-only object carries one small method that hands out the address of its code.

```spin2
'' ===========================================================================
''  Fast CRC Calculator - PASM only, for speed
'' ===========================================================================

PUB code_address() : addr
  '' The address of the PASM, for the parent's COGINIT

  addr := @crc_calc

DAT { PASM CRC calculator - the parent starts it with COGINIT }

              org     0

' Entry: PTRA points at the parameter block
' param[0] = data pointer
' param[1] = data length
' param[2] = result pointer (output)

crc_calc
              mov     ptrb, ptra              ' keep the parameter pointer

              rdlong  data_ptr, ptrb[0]       ' data pointer
              rdlong  data_len, ptrb[1]       ' length
              rdlong  result_ptr, ptrb[2]     ' result pointer

              mov     crc, #$FF               ' initial CRC

.byte_loop
              tjz     data_len, #.done        ' no more bytes

              rdbyte  byte_val, data_ptr      ' next byte
              add     data_ptr, #1
              sub     data_len, #1

              xor     crc, byte_val           ' fold the byte into the CRC

              ' process 8 bits
              rep     @.bit_end, #8
              shr     crc, #1         wc
        if_c  xor     crc, #$8C               ' $8C is the reflected form of polynomial $31
.bit_end

              jmp     #.byte_loop

.done
              wrlong  crc, result_ptr         ' write the result

              cogid   temp
              cogstop temp                    ' stop this cog

' variables
data_ptr      res     1
data_len      res     1
result_ptr    res     1
crc           res     1
byte_val      res     1
temp          res     1
```

The parent:

```spin2
OBJ
  crc_pasm : "fast_crc"

VAR
  long params[3]
  long result

PUB calculate_crc(data_ptr, length) : crc_value | cog
  params[0] := data_ptr
  params[1] := length
  params[2] := @result

  cog := coginit(COGEXEC_NEW, crc_pasm.code_address(), @params)
  if cog >= 0
    repeat while cogchk(cog)           ' wait for the cog to finish
    crc_value := result
  else
    crc_value := -1                    ' no cog was free
```

Key characteristics:

- Its only Spin2 method is `code_address()`, and everything else is `DAT`.
- The parent starts it with `COGINIT`, using the address the child hands out: `crc_pasm.code_address()`.
- All communication goes through the parameter block.
- It is the most direct way to run a compute-heavy loop at full speed.

## Data Sharing Patterns

### Pointer passing

Pass an address for large data, or when the callee has to change the caller's data.

```spin2
VAR
  long local_buffer[2]

PUB process_buffer(buf_ptr, length) : sum | i
  '' Add up a buffer passed by pointer

  repeat i from 0 to length - 1
    sum += long[buf_ptr][i]

PUB caller() : total
  local_buffer[0] := 10
  local_buffer[1] := 20
  total := process_buffer(@local_buffer, 2)
```

### Shared DAT

```spin2
DAT
  shared_config   long  0              ' every instance of the image shares this

PUB set_config(value)
  shared_config := value               ' every instance sees the change

PUB get_config() : value
  value := shared_config
```

### Parameter block

For cog to cog communication, write the arguments first and the command last, then signal:

```spin2
VAR
  long cmd_block[8]
  long worker_cog

PUB send_command(cmd, arg1, arg2)
  cmd_block[1] := arg1
  cmd_block[2] := arg2
  cmd_block[0] := cmd                  ' the command goes last
  cogatn(1 << worker_cog)              ' signal the worker

PRI worker_read(block_ptr) : cmd, arg1
  cmd := long[block_ptr][0]
  arg1 := long[block_ptr][1]
```

### Lock-protected resources

```spin2
VAR
  long data_lock
  long shared_data[100]

PUB init()
  data_lock := locknew()

PUB safe_read(index) : value
  repeat until locktry(data_lock)
  value := shared_data[index]
  lockrel(data_lock)

PUB safe_write(index, value)
  repeat until locktry(data_lock)
  shared_data[index] := value
  lockrel(data_lock)
```

## Common Mistakes

### No cleanup

A `start()` that takes a cog or a lock needs a `stop()` that gives both back:

```spin2
VAR
  long cog
  long lock
  long stack[100]

PUB start()
  cog := cogspin(NEWCOG, worker(), @stack)
  lock := locknew()

PUB stop()
  if cog >= 0
    cogstop(cog)
    cog := -1
  if lock >= 0
    lockret(lock)
    lock := -1

PRI worker()
  repeat
```

### A public interface that shows the plumbing

An object whose parent has to call `init()`, `setup_hardware()` and `start_interrupts()` in the right order exposes things it should hide:

```spin2
PUB init()
PUB setup_hardware()
PUB configure_registers()
PUB start_interrupts()
PUB internal_state()
```

Make the steps private and offer one call:

```spin2
PUB start() : ok
  setup_hardware()
  configure_registers()
  start_interrupts()
  ok := TRUE

PRI setup_hardware()
PRI configure_registers()
PRI start_interrupts()
```

### VAR for data that should be shared

`VAR` gives each instance its own copy. If every instance has to see one value, put it in `DAT`:

```spin2
VAR
  long shared_counter                  ' each instance has its own copy: not shared
```

```spin2
DAT
  shared_counter  long  0              ' one copy for the image
```

### Ignoring a failed start

```spin2
VAR
  long cog
  long stack[100]

PUB start_unchecked()
  cogspin(NEWCOG, worker(), @stack)    ' what if no cog was free?

PUB start() : ok
  cog := cogspin(NEWCOG, worker(), @stack)
  ok := (cog >= 0)                     ' a failed start is negative

PRI worker()
  repeat
```

### State changes with no checks

```spin2
CON
  STATE_IDLE    = 0
  STATE_RUNNING = 1
  STATE_ERROR   = 2

VAR
  long state

PUB set_state_unchecked(s)
  state := s                           ' any value gets in

PUB set_state(new_state) : ok
  case new_state
    STATE_IDLE, STATE_RUNNING, STATE_ERROR:
      state := new_state
      ok := TRUE
    OTHER:
      ok := FALSE
```

## Summary Tables

### Archetypes

| Archetype | Key feature | Use |
|-----------|-------------|-----|
| Top-level application | clock constants, first `PUB` is the entry | the program you compile |
| Driver | `start` and `stop`, a cog, buffers | hardware abstraction |
| Library | no `VAR`, no state | utility functions |
| Singleton | state in `DAT` | system-wide resources |
| Configurable | constants overridden by the parent | compile-time variants |
| Buffered I/O | circular buffer | producer and consumer |
| State machine | named states and events | protocols |
| Dual-cog | Spin2 API over a PASM cog | speed with a friendly API |
| PASM-only | a `DAT` and nothing else | maximum speed |

### Sections

| Section | Purpose | Scope |
|---------|---------|-------|
| `CON` | constants, enumerations | compile time only |
| `VAR` | variables | one set per instance |
| `OBJ` | child objects | each declaration is an instance |
| `PUB` | public methods | one copy of the code per image |
| `PRI` | private methods | one copy of the code per image |
| `DAT` | data and PASM | one copy per image |

### Patterns

| Pattern | Use |
|---------|-----|
| Pointer passing | large data, or changing the caller's data |
| Shared `DAT` | singleton state, lookup tables |
| Parameter block | cog to cog communication |
| Lock protection | several cogs changing shared data |
| Constant override | compile-time configuration |
| Circular buffer | streaming data and I/O buffering |

## Error Messages

| Text | Cause |
|------|-------|
| `Cannot find serial_driver.spin2` | an `OBJ` names a file that is not in the search path (the file name is the one you wrote, with `.spin2` added) |
| `Expected an object constant, structure, or method` | a parent calling a `PRI` method of a child, reaching for a child's `DAT` label, or using any name the child does not have |
| `Expected a unique parameter name (m220)` | a parameter named like a `CON` constant or `VAR` variable (`m221` for a `DAT` label) |
| `Expected end of line (m280)` | `return value` in a method that declares no result |
| `No PUB method or DAT block found` | an object with no `PUB` and no `DAT` |
| `fast_crc.spin2 is a PASM file and cannot be used as a Spin2 object` | an `OBJ` names a file whose only sections are `CON` and `DAT` (the file name in the message is the file that was named) |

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
