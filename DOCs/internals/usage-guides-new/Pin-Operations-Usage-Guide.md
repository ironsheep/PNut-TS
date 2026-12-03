# PNut-TS - Pin Operations Usage Guide
A joint project between Chip Gracey and Stephen M Moraco.

![Project Maintenance][maintenance-shield]

[![License][license-shield]](../../../LICENSE)

[![Release][Release-shield]](https://github.com/ironsheep/PNut-TS/releases)

[![GitHub issues][Issues-shield]](https://github.com/ironsheep/PNut-TS/issues)

On this page you'll learn the Spin2 methods that drive and read pins (`PINHIGH`, `PINLOW`, `PINREAD` and friends), how to name several pins at once, and the smart pin methods (`PINSTART`, `WRPIN`, `WXPIN`, `WYPIN`, `RDPIN`). The Spin2 side was checked against the interpreter source (`src/ext/Spin2_interpreter.spin2`) and the compiler (`src/classes/spinResolver.ts`, `src/classes/parseUtils.ts`): which argument comes first, how a pin field is encoded, what each method does. Every example was compiled. What a smart pin mode does in hardware (what its X, Y and Z registers mean, and what a pin reads back) comes from the P2 smart pin documentation, and we have not run these examples on a P2.

## Table of Contents

On this Page:

- [Overview](#overview) - the pins and the two levels of control
- [Basic Usage](#basic-usage) - output, input, pin groups
- [Naming Several Pins at Once](#naming-several-pins-at-once) - `ADDPINS`, `..` and how they are encoded
- [Basic Pin Control](#basic-pin-control) - `PINLOW`, `PINHIGH`, `PINTOGGLE`, `PINFLOAT`, `PINREAD`, `PINWRITE`
- [Smart Pin Operations](#smart-pin-operations) - `PINSTART`, `PINCLEAR`, `WRPIN`, `WXPIN`, `WYPIN`, `RDPIN`, `RQPIN`, `AKPIN`
- [Pin Mode Constants](#pin-mode-constants) - the `P_` constants and their values
- [Smart Pin Modes](#smart-pin-modes) - PWM, serial, ADC, DAC, counters
- [Patterns](#patterns) - LED brightness, button input, open-drain, frequency, ports
- [Anti-Patterns](#anti-patterns) - what to avoid
- [Summary Tables](#summary-tables) - methods and argument order
- [How to Contribute](#how-to-contribute)

Additional pages:

- [Multi-Cog Usage Guide](Multi-Cog-Usage-Guide.md) - pin access from multiple cogs
- [Timing Operations Usage Guide](Timing-Operations-Usage-Guide.md) - timing for pin operations
- [Spin2 Object Patterns Guide](Spin2-Object-Patterns-Guide.md) - driver object patterns
- [PNut-TS documentation index](../../README.md) - the rest of the documentation

## Overview

The P2 has 64 general-purpose I/O pins (P0-P63). Each pin can be:

- a digital input or output with configurable drive strength
- a smart pin, which does a function by itself in hardware: PWM, serial, quadrature, ADC and DAC, and more

Spin2 gives you two levels of pin control:

- **Basic operations** - simple digital I/O: `PINLOW`, `PINHIGH`, `PINREAD` and so on
- **Smart pin operations** - `PINSTART`, `WRPIN`, `WXPIN`, `WYPIN`, `RDPIN` and the rest

## Basic Usage

### Digital Output

```spin2
CON
  LED_PIN = 56

PUB blink()
  repeat
    pinhigh(LED_PIN)         ' Drive pin high
    waitms(500)
    pinlow(LED_PIN)          ' Drive pin low
    waitms(500)
```

### Digital Input

```spin2
CON
  BUTTON_PIN = 57

PUB wait_for_button()
  pinfloat(BUTTON_PIN)       ' Set as input (high-impedance)
  repeat until pinread(BUTTON_PIN) == 0
  waitms(50)                 ' Debounce
```

### Pin Range Operations

```spin2
PUB set_port_high()
  pinhigh(0 ADDPINS 7)       ' Set pins 0-7 high simultaneously
  ' Alternative syntax:
  pinhigh(7..0)              ' Same effect (top pin first)
```

## Naming Several Pins at Once

A pin argument can be one pin, a base pin with more pins added, or a range. All three are the same kind of value, a **pin field**:

| Form | Meaning |
|------|---------|
| `16` | pin 16 |
| `16 ADDPINS 3` | pin 16 and the 3 pins after it: pins 16 to 19 |
| `19..16` | pins 16 to 19, written **top pin first** |

**Write a range as `top..bottom`.** `7..0` is pins 0 to 7 and gives exactly the same bytes as `0 ADDPINS 7`. `0..7` is not pins 0 to 7. The compiler reads the second number as the base and works the count out as `(first - second) AND 31`, so `0..7` becomes base pin 7 with 25 more pins, which runs up to pin 31 and wraps round to pin 0. In a range of constants the two pins must be in the same half of the chip (P0-P31 or P32-P63), or the line stops with `Pins must belong to the same port`.

A pin field is one number: the base pin in bits 5:0 and the count of additional pins in bits 10:6, so the count runs 0 to 31. `PINREAD` takes the field apart in the interpreter (`pinread_`: bit 5 picks `INA` or `INB`, then it rotates by the base pin and masks to the count plus one bits). The count wraps within the 32-pin half. For example `8 ADDPINS 7` is pins 8 to 15 and `40 ADDPINS 3` is pins 40 to 43.

## Basic Pin Control

The methods in this section take a pin field wherever they take `pin`. The long and short names are the same method.

### PINLOW / PINL - Drive Pin Low

```text
PINLOW(pin)
PINL(pin)
```

Drives the pin low and turns its output on.

```spin2
PUB pinlow_demo()
  pinlow(LED_PIN)              ' Single pin
  pinlow(0 ADDPINS 3)          ' Pins 0-3
  pinlow(15..8)                ' Pins 8-15

CON
  LED_PIN = 56
```

### PINHIGH / PINH - Drive Pin High

```text
PINHIGH(pin)
PINH(pin)
```

Drives the pin high and turns its output on.

```spin2
PUB pinhigh_demo()
  pinhigh(MOTOR_EN)            ' Enable motor
  pinhigh(16 ADDPINS 7)        ' Set 8 pins high

CON
  MOTOR_EN = 20
```

### PINTOGGLE / PINT - Toggle Pin State

```text
PINTOGGLE(pin)
PINT(pin)
```

Inverts the output and turns the output on. If it was low it becomes high, and the other way round.

```spin2
PUB flash_led(pin, count) | i
  repeat count
    pintoggle(pin)
    waitms(100)
    pintoggle(pin)
    waitms(100)
```

### PINFLOAT / PINF - Float Pin (High-Impedance)

```text
PINFLOAT(pin)
PINF(pin)
```

Turns the output off, so the pin is high-impedance and can be read as an input. The interpreter does this with a `FLTL`, which also puts a smart pin in its reset state.

```spin2
PUB pinfloat_demo() : value
  pinfloat(INPUT_PIN)          ' Configure as input
  value := pinread(INPUT_PIN)  ' Read the pin state

CON
  INPUT_PIN = 30
```

### PINREAD / PINR - Read Pin State

```text
state := PINREAD(pin)
state := PINR(pin)
```

Returns the pin's input state, 0 or 1 for one pin. For a pin field of several pins it returns their bits lined up from bit 0, lowest pin first.

```spin2
PUB is_button_pressed(pin) : pressed
  pinfloat(pin)              ' Ensure pin is input
  pressed := pinread(pin) == 0  ' Active low button
```

### PINWRITE / PINW - Write Pin State

```text
PINWRITE(pin, value)
PINW(pin, value)
```

Sets the output of the pins from the low bits of `value`, one bit per pin with bit 0 for the lowest pin, and turns their outputs on. **For a single pin only bit 0 of `value` is used**, so `pinwrite(pin, 2)` drives the pin low, because bit 0 of 2 is 0 (`pinwrite_` in the interpreter). Pass 0 or 1.

```spin2
PUB pinwrite_demo(sensor_active, byte_value)
  pinwrite(LED_PIN, sensor_active)  ' LED reflects bit 0 of sensor_active
  pinwrite(0 ADDPINS 7, byte_value) ' Write 8-bit value to pins

CON
  LED_PIN = 56
```

## Smart Pin Operations

Smart pins do their work in hardware. Each one has:

- **Mode register** - sets the pin's function (`WRPIN`)
- **X register** - the primary parameter, its meaning depends on the mode (`WXPIN`)
- **Y register** - the secondary parameter (`WYPIN`)
- **Z register** - the result, read with `RDPIN` or `RQPIN`

**In Spin2 the pin comes first in every smart pin method:** `WRPIN(pin, mode)`, `WXPIN(pin, x)`, `WYPIN(pin, y)`. That is the reverse of the PASM2 instructions, which take the data first. The interpreter's own comments give the order as `WRPIN(pins,val)`, `WXPIN(pins,val)` and `WYPIN(pins,val)`.

### PINSTART - Configure and Start Smart Pin

```text
PINSTART(pin, mode, x_value, y_value)
```

Does the whole start-up in one call. The interpreter floats the pin to reset the smart pin, then writes the mode, X and Y, then turns the pin on (`pinstart_`: `fltl`, `wrpin`, `wxpin`, `wypin`, `drvl`).

```spin2
PUB pinstart_demo(period, duty, baud_x)
  ' Configure PWM output
  pinstart(PWM_PIN, P_PWM_TRIANGLE | P_OE, period, duty)

  ' Configure async serial transmitter
  pinstart(TX_PIN, P_ASYNC_TX | P_OE, baud_x, 0)

CON
  PWM_PIN = 16
  TX_PIN = 62
```

### PINCLEAR - Stop Smart Pin

```text
PINCLEAR(pin)
```

Floats the pin and clears its smart pin mode to 0 (`pinclear_`: `fltl`, then `wrpin #0`). There is no `PINC` short name. The line `pinc(3)` stops with `Expected an instruction or variable`.

```spin2
PUB pinclear_demo()
  pinclear(PWM_PIN)            ' Stop PWM and float the pin

CON
  PWM_PIN = 16
```

### WRPIN - Write Mode Register

```text
WRPIN(pin, mode)
```

Sets the smart pin mode register. Mode constants can be combined with OR.

```spin2
PUB wrpin_demo()
  wrpin(PWM_PIN, P_PWM_TRIANGLE | P_OE)

CON
  PWM_PIN = 16
```

### WXPIN - Write X Register

```text
WXPIN(pin, x_value)
```

```spin2
PUB wxpin_demo(period_clocks)
  wxpin(PWM_PIN, period_clocks)

CON
  PWM_PIN = 16
```

### WYPIN - Write Y Register

```text
WYPIN(pin, y_value)
```

```spin2
PUB wypin_demo(duty_cycle)
  wypin(PWM_PIN, duty_cycle)

CON
  PWM_PIN = 16
```

### RDPIN - Read Smart Pin (and Acknowledge)

```text
value := RDPIN(pin)
```

Reads the Z register and acknowledges the smart pin. **It does not wait.** It returns what Z holds at that moment, whether or not there is a new result. To wait for a result, poll for it first (see the next section and [Blocking on RDPIN Forever](#blocking-on-rdpin-forever)).

**NOTE:** *Both `RDPIN` and `RQPIN` put the smart pin's C flag into bit 31 of the value they return (`rdpin_` and `rqpin_` in the interpreter do `RDPIN` or `RQPIN` with `WC` and then `BITC x,#31`). Bits 30:0 are the low 31 bits of Z. A mode that puts data in bit 31 of Z, such as the top bit of a serial receive, is therefore not available from these methods unmodified. We have not checked that on hardware.*

```spin2
PUB rdpin_demo() : adc_value
  adc_value := rdpin(ADC_PIN)

CON
  ADC_PIN = 40
```

### RQPIN - Request Smart Pin Value (No Acknowledge)

```text
value := RQPIN(pin)
```

Reads the Z register without acknowledging the smart pin, so the IN flag stays as it was. The same bit 31 rule applies.

```spin2
PUB rqpin_demo() : value
  if pinread(ADC_PIN)          ' Check if data ready (IN flag)
    value := rqpin(ADC_PIN)    ' Read without acknowledge

CON
  ADC_PIN = 40
```

(For a smart pin that is running, the pin's input bit is the smart pin's IN signal. This is from the P2 smart pin documentation and was not run here.)

### AKPIN - Acknowledge Smart Pin

```text
AKPIN(pin)
```

Acknowledges a smart pin without reading its value, which clears its IN flag.

```spin2
PUB akpin_demo()
  akpin(SERIAL_PIN)            ' Acknowledge without reading

CON
  SERIAL_PIN = 63
```

## Pin Mode Constants

Each table gives the value the compiler assigns to the constant, so you can check a combined mode by eye. The descriptions come from the P2 smart pin documentation.

### Drive Strength - High State

| Constant | Value | Description |
|----------|-------|-------------|
| `P_HIGH_FAST` | `$0000` | Maximum drive (the default) |
| `P_HIGH_1K5` | `$0800` | 1.5 kΩ equivalent |
| `P_HIGH_15K` | `$1000` | 15 kΩ equivalent |
| `P_HIGH_150K` | `$1800` | 150 kΩ equivalent |
| `P_HIGH_1MA` | `$2000` | 1 mA current source |
| `P_HIGH_100UA` | `$2800` | 100 µA current source |
| `P_HIGH_10UA` | `$3000` | 10 µA current source |
| `P_HIGH_FLOAT` | `$3800` | Float when high |

### Drive Strength - Low State

| Constant | Value | Description |
|----------|-------|-------------|
| `P_LOW_FAST` | `$0000` | Maximum drive (the default) |
| `P_LOW_1K5` | `$0100` | 1.5 kΩ equivalent |
| `P_LOW_15K` | `$0200` | 15 kΩ equivalent |
| `P_LOW_150K` | `$0300` | 150 kΩ equivalent |
| `P_LOW_1MA` | `$0400` | 1 mA current sink |
| `P_LOW_100UA` | `$0500` | 100 µA current sink |
| `P_LOW_10UA` | `$0600` | 10 µA current sink |
| `P_LOW_FLOAT` | `$0700` | Float when low |

### Input Configuration

| Constant | Value | Description |
|----------|-------|-------------|
| `P_SCHMITT_A` | `$0006_0000` | Schmitt trigger input A |
| `P_SCHMITT_A_FB` | `$0008_0000` | Schmitt A with feedback |
| `P_SCHMITT_B_FB` | `$000A_0000` | Schmitt B with feedback |
| `P_SYNC_IO` | `$0001_0000` | Synchronous I/O |
| `P_ASYNC_IO` | `$0000` | Asynchronous I/O (the default) |

There is no `P_TTL` constant. Using it stops with an undefined-symbol error.

### Output Enable

| Constant | Value | Description |
|----------|-------|-------------|
| `P_OE` | `$0040` | Enable output driver |
| `P_INVERT_OUTPUT` | `$4000` | Invert output signal |

## Smart Pin Modes

### PWM Modes

| Constant | Value | Description |
|----------|-------|-------------|
| `P_PWM_TRIANGLE` | `$10` | Triangle wave PWM |
| `P_PWM_SAWTOOTH` | `$12` | Sawtooth wave PWM |
| `P_PWM_SMPS` | `$14` | Switch-mode power supply PWM |
| `P_PULSE` | `$08` | Pulse output |

For `P_PWM_TRIANGLE`, X holds two fields: bits 15:0 are the **base period** in system clocks and bits 31:16 are the **frame period** in base periods. Y is the duty, from 0 to the frame period. One PWM cycle lasts twice the frame period (an up-down counter). A field of 0 counts as 65,536. This is from the P2 smart pin documentation. A single `period` number placed in X, as in `pinstart(pin, mode, clkfreq / freq_hz, duty)`, overflows into the frame field for any period above 65,535 clocks.

```spin2
CON
  PWM_PIN = 16
  BASE_CLOCKS = 4                  ' clocks per base period

VAR
  long frame                       ' frame period in base periods

PUB start_pwm(freq_hz, duty_percent) | duty
  frame := clkfreq / (2 * freq_hz * BASE_CLOCKS)   ' must fit in 16 bits
  duty := frame * duty_percent / 100

  pinstart(PWM_PIN, P_PWM_TRIANGLE | P_OE, (frame << 16) | BASE_CLOCKS, duty)

PUB set_pwm_duty(duty_percent) | duty
  duty := frame * duty_percent / 100
  wypin(PWM_PIN, duty)
```

At 200 MHz and 1 kHz, `frame` is 25,000, which fits. With `BASE_CLOCKS = 4` the lowest frequency that fits is about 381 Hz. For lower frequencies raise the base period.

### Serial Modes

| Constant | Value | Description |
|----------|-------|-------------|
| `P_SYNC_TX` | `$38` | Synchronous serial transmit |
| `P_SYNC_RX` | `$3A` | Synchronous serial receive |
| `P_ASYNC_TX` | `$3C` | Asynchronous serial transmit |
| `P_ASYNC_RX` | `$3E` | Asynchronous serial receive |

```spin2
CON
  TX_PIN = 62
  RX_PIN = 63
  BAUD = 115200

PUB start_serial() | x_val
  ' X value = (clkfreq / baud) << 16 + (bits-1)
  x_val := (clkfreq / BAUD) << 16 | 7   ' 8 data bits

  ' Configure TX
  pinstart(TX_PIN, P_ASYNC_TX | P_OE, x_val, 0)

  ' Configure RX
  pinstart(RX_PIN, P_ASYNC_RX, x_val, 0)

PUB tx_byte(char)
  wypin(TX_PIN, char)
  repeat until pinread(TX_PIN)   ' Wait for completion (IN flag)

PUB rx_byte() : char
  repeat until pinread(RX_PIN)   ' Wait for data (IN flag)
  char := rdpin(RX_PIN) >> 24    ' Data in upper byte
```

The two `pinread` waits rely on the pin's input bit being the smart pin's IN signal, and the `>> 24` relies on the receive mode leaving the byte in the top of Z. Both are from the smart pin documentation and were not run here. Mind the bit 31 note under [RDPIN](#rdpin---read-smart-pin-and-acknowledge): bit 31 of what `rdpin` returns is the C flag.

### ADC Modes

| Constant | Value | Description |
|----------|-------|-------------|
| `P_ADC` | `$30` | ADC mode, internal clock |
| `P_ADC_EXT` | `$32` | ADC mode, external clock |
| `P_ADC_SCOPE` | `$34` | ADC scope mode with trigger |
| `P_ADC_1X` | `$0011_8000` | pin input, 1x gain |
| `P_ADC_3X` | `$0012_0000` | pin input, about 3.16x gain |
| `P_ADC_10X` | `$0012_8000` | pin input, 10x gain |
| `P_ADC_30X` | `$0013_0000` | pin input, about 31.6x gain |
| `P_ADC_100X` | `$0013_8000` | pin input, 100x gain |
| `P_ADC_GIO` | `$0010_0000` | the pin group's GIO reference, a calibration source |
| `P_ADC_VIO` | `$0010_8000` | the pin group's VIO reference, a calibration source |
| `P_ADC_FLOAT` | `$0011_0000` | the ADC input floated, used to find its bias point |

For `P_ADC`, X holds the sample mode in bits 5:4 and the sample period in bits 3:0 as a power of two. `%00_0111` is SINC2 sampling over 128 clocks, an 8-bit result. To read a pin, combine `P_ADC` with one of the gain ranges (`P_ADC_1X` and so on). `P_ADC_GIO`, `P_ADC_VIO` and `P_ADC_FLOAT` read internal references and not the pin. All of this is from the smart pin documentation.

```spin2
CON
  ADC_PIN = 40

PUB read_adc() : value
  pinstart(ADC_PIN, P_ADC | P_ADC_1X, %00_0111, 0)
  waitms(1)                      ' Allow settling
  value := rdpin(ADC_PIN) & $FFFF  ' Drop the C flag that rdpin puts in bit 31
  pinclear(ADC_PIN)
```

### DAC Modes

| Constant | Value | Description |
|----------|-------|-------------|
| `P_DAC_990R_3V` | `$0014_0000` | 990 Ω, 3.3 V range |
| `P_DAC_600R_2V` | `$0015_0000` | 600 Ω, 2 V range |
| `P_DAC_124R_3V` | `$0016_0000` | 124 Ω, 3.3 V range |
| `P_DAC_75R_2V` | `$0017_0000` | 75 Ω, 2 V range |
| `P_DAC_NOISE` | `$02` | DAC with noise |
| `P_DAC_DITHER_RND` | `$04` | 16-bit DAC, pseudo-random dither |
| `P_DAC_DITHER_PWM` | `$06` | 16-bit DAC, PWM dither |

For the 16-bit dithered DAC, X is the sample period in clocks, a multiple of 256, and Y is the 16-bit output value, captured at the start of each sample period. Y values above `$FF00` are clipped to `$FF00`. The documentation combines a dither mode with a DAC range and `P_OE`:

```spin2
CON
  DAC_PIN = 41
  SAMPLE_PERIOD = $100             ' 256 clocks

PUB set_dac(value16)
  pinstart(DAC_PIN, P_DAC_DITHER_PWM | P_DAC_990R_3V | P_OE, SAMPLE_PERIOD, value16)

PUB update_dac(value16)
  wypin(DAC_PIN, value16)          ' captured at the next sample period
```

### Counter/Encoder Modes

| Constant | Value | Description |
|----------|-------|-------------|
| `P_QUADRATURE` | `$16` | Quadrature encoder input |
| `P_REG_UP` | `$18` | Register count up |
| `P_REG_UP_DOWN` | `$1A` | Register count up/down |
| `P_COUNT_RISES` | `$1C` | Count rising edges |
| `P_COUNT_HIGHS` | `$1E` | Count clocks while the input is high |
| `P_COUNTER_TICKS` | `$2A` | Count clock ticks in X clocks |
| `P_COUNTER_HIGHS` | `$2C` | Count highs in X clocks |
| `P_COUNTER_PERIODS` | `$2E` | Count periods in X clocks |

```spin2
CON
  ENCODER_A = 20

PUB start_quadrature()
  ' Configure the encoder on pin ENCODER_A; X and Y keep their reset value
  pinstart(ENCODER_A, P_QUADRATURE, 0, 0)

PUB read_encoder() : count
  count := rdpin(ENCODER_A)
```

How a quadrature pin chooses its B input, and what X must hold, is in the smart pin documentation. We have not run this example. Take X from there before you rely on it.

## Patterns

### LED with Configurable Brightness (PWM)

```spin2
CON
  LED_PIN = 56
  PWM_FREQ = 1000            ' 1 kHz
  BASE_CLOCKS = 4

VAR
  long brightness            ' 0-100%
  long frame

PUB start()
  brightness := 50
  start_pwm()

PUB start_pwm()
  frame := clkfreq / (2 * PWM_FREQ * BASE_CLOCKS)
  pinstart(LED_PIN, P_PWM_TRIANGLE | P_OE, (frame << 16) | BASE_CLOCKS, frame * brightness / 100)

PUB set_brightness(percent)
  brightness := percent #> 0 <# 100
  wypin(LED_PIN, frame * brightness / 100)
```

### Debounced Button Input

```spin2
CON
  BUTTON_PIN = 57
  DEBOUNCE_MS = 50

PUB read_button() : pressed | sample1, sample2
  pinfloat(BUTTON_PIN)

  sample1 := pinread(BUTTON_PIN)
  waitms(DEBOUNCE_MS)
  sample2 := pinread(BUTTON_PIN)

  ' Only report pressed if both samples agree
  pressed := (sample1 == 0) AND (sample2 == 0)
```

### Pin as Open-Drain Output

```spin2
CON
  I2C_SDA = 28

PUB i2c_drive_low()
  pinlow(I2C_SDA)            ' Drive low

PUB i2c_release()
  pinfloat(I2C_SDA)          ' Float high (external pull-up)

PUB i2c_read_bit() : bit
  pinfloat(I2C_SDA)          ' Release
  waitus(1)                  ' Setup time
  bit := pinread(I2C_SDA)
```

There is no Spin2 `WAITNS`. The shortest wait is `WAITUS(1)`. For a delay of nanoseconds use inline PASM2 `WAITX`.

### Simple Frequency Measurement

```spin2
CON
  FREQ_PIN = 30

PUB measure_frequency() : freq_hz | start_count, end_count
  ' Use counter mode to count rising edges
  pinstart(FREQ_PIN, P_COUNT_RISES, 0, 0)

  start_count := rdpin(FREQ_PIN) & $7FFF_FFFF
  waitms(1000)               ' Measure for 1 second
  end_count := rdpin(FREQ_PIN) & $7FFF_FFFF

  freq_hz := end_count - start_count
  pinclear(FREQ_PIN)
```

The `& $7FFF_FFFF` removes the C flag in bit 31 that `rdpin` returns.

### Multi-Pin Port Operations

```spin2
CON
  DATA_BASE = 0
  DATA_WIDTH = 8

PUB write_port(value)
  pinwrite(DATA_BASE ADDPINS (DATA_WIDTH-1), value)

PUB read_port() : value | i
  value := 0
  repeat i from 0 to DATA_WIDTH-1
    pinfloat(DATA_BASE + i)
  repeat i from 0 to DATA_WIDTH-1
    if pinread(DATA_BASE + i)
      value |= (1 << i)
```

`pinread(DATA_BASE ADDPINS (DATA_WIDTH-1))` returns the same eight bits in one call, so the loop in `read_port` is for illustration.

## Anti-Patterns

The fragments below are statements. Each one compiled with the names it uses defined around it.

### Forgetting to Enable Output

```spin2
' WRONG: Output not enabled
wrpin(PWM_PIN, P_PWM_TRIANGLE)    ' Missing P_OE - the pin driver stays off

' CORRECT: Include P_OE for output
wrpin(PWM_PIN, P_PWM_TRIANGLE | P_OE)
pinstart(PWM_PIN, P_PWM_TRIANGLE | P_OE, period, duty)
```

### Writing a Pin Range Bottom-First

```spin2
' WRONG: 0..7 is not pins 0 to 7
pinhigh(0..7)                     ' Base pin 7 with 25 more: pins 7 to 31, wrapping to 0

' CORRECT: write top..bottom, or use ADDPINS
pinhigh(7..0)
pinhigh(0 ADDPINS 7)
```

### Not Clearing Smart Pin

```spin2
' WRONG: Smart pin still running after use
pinstart(ADC_PIN, P_ADC | P_ADC_1X, %00_0111, 0)
value := rdpin(ADC_PIN)
' ADC keeps running

' CORRECT: Clear when done
pinstart(ADC_PIN, P_ADC | P_ADC_1X, %00_0111, 0)
value := rdpin(ADC_PIN)
pinclear(ADC_PIN)
pinfloat(ADC_PIN)
```

### Blocking on RDPIN Forever

`RDPIN` never waits, so the mistake in this one is the other way round: reading before there is a result.

```spin2
' WRONG: rdpin returns at once, with whatever Z holds, even if nothing has arrived
value := rdpin(SERIAL_RX)

' CORRECT: Check the IN flag first, and give up after a timeout
repeat until pinread(SERIAL_RX) or timeout_reached()
if pinread(SERIAL_RX)
  value := rdpin(SERIAL_RX)
```

### Wrong Parameter Order

```spin2
' WRONG: the pin must come first in Spin2
wrpin(P_ASYNC_TX | P_OE, TX_PIN)   ' Mode and pin swapped!

' CORRECT: Pin first, then the value
wrpin(TX_PIN, P_ASYNC_TX | P_OE)

' PINSTART is also (pin, mode, x, y)
pinstart(TX_PIN, P_ASYNC_TX | P_OE, x_val, y_val)
```

PASM2 `WRPIN`, `WXPIN` and `WYPIN` take the data first (`WRPIN D, S`). The Spin2 methods take the pin first. Do not carry the PASM2 order into Spin2.

## Summary Tables

### Basic Pin Operations

| Function | Short | Parameters | Returns | Description |
|----------|-------|------------|---------|-------------|
| `PINLOW` | `PINL` | pin | - | Drive low |
| `PINHIGH` | `PINH` | pin | - | Drive high |
| `PINTOGGLE` | `PINT` | pin | - | Toggle state |
| `PINFLOAT` | `PINF` | pin | - | Float (input) |
| `PINREAD` | `PINR` | pin | 0/1 for one pin | Read state |
| `PINWRITE` | `PINW` | pin, value | - | Write state, one bit per pin |

### Smart Pin Operations

| Function | Parameters | Returns | Description |
|----------|------------|---------|-------------|
| `PINSTART` | pin, mode, x, y | - | Reset, configure and start |
| `PINCLEAR` | pin | - | Float and clear the mode |
| `WRPIN` | pin, mode | - | Set mode register |
| `WXPIN` | pin, value | - | Set X register |
| `WYPIN` | pin, value | - | Set Y register |
| `RDPIN` | pin | value | Read Z and acknowledge (does not wait); C flag in bit 31 |
| `RQPIN` | pin | value | Read Z, no acknowledge; C flag in bit 31 |
| `AKPIN` | pin | - | Acknowledge |

### Common Smart Pin Modes

| Mode | X Register | Y Register | Description |
|------|------------|------------|-------------|
| `P_PWM_TRIANGLE` | frame period << 16 \| base period | Duty | Triangle PWM |
| `P_ASYNC_TX` | (clkfreq/baud)<<16 + bits-1 | Byte to send | Serial TX |
| `P_ASYNC_RX` | (clkfreq/baud)<<16 + bits-1 | - | Serial RX |
| `P_ADC` | Sample mode and period | - | ADC input |
| `P_DAC_DITHER_PWM` | Sample period (multiple of 256) | 16-bit output value | 16-bit DAC |
| `P_COUNT_RISES` | - | - | Edge counter |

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
