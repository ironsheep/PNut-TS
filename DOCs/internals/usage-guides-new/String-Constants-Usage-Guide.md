# PNut-TS - String Constants Usage Guide
A joint project between Chip Gracey and Stephen M Moraco.

![Project Maintenance][maintenance-shield]

[![License][license-shield]](../../../LICENSE)

[![Release][Release-shield]](https://github.com/ironsheep/PNut-TS/releases)

[![GitHub issues][Issues-shield]](https://github.com/ironsheep/PNut-TS/issues)

On this page you'll learn how to make string constants with `@"..."`, `STRING()`, `LSTRING()` and `DAT` data, how escapes work (they work in one form only), how to build tables of strings with `@` and `@@`, and what the compiler does with characters outside ASCII. The behaviour here was checked against the compiler source (`src/classes/spinResolver.ts`, `src/classes/parseUtils.ts`) and the interpreter source (`src/ext/Spin2_interpreter.spin2`). Every example was compiled, and the byte counts were read from compiler listings.

## Table of Contents

On this Page:

- [Overview](#overview) - the ways to make a string
- [Basic Usage](#basic-usage) - `@"..."`, `STRING()`, `DAT` strings, printing
- [String Storage](#string-storage) - zero-terminated strings, non-ASCII characters, `LSTRING()`, escapes
- [String Tables](#string-tables) - arrays of string pointers and the `@@` operator
- [Patterns](#patterns) - formatting, menus, messages, localization, building strings
- [String Utility Functions](#string-utility-functions) - `STRSIZE`, `STRCOMP`, `STRCOPY` and what to write yourself
- [Memory Considerations](#memory-considerations) - where strings live, duplicates, alignment
- [Anti-Patterns](#anti-patterns) - what to avoid
- [Summary Tables](#summary-tables) - creation methods, address operators, escapes
- [How to Contribute](#how-to-contribute)

Additional pages:

- [Operators Usage Guide](Operators-Usage-Guide.md) - the `@` and `@@` operators
- [Lookup Table Usage Guide](Lookup-Table-Usage-Guide.md) - string table patterns
- [Spin2 Object Patterns Guide](Spin2-Object-Patterns-Guide.md) - `DAT` section usage
- [Addressing Usage Guide](../usage-guides/Addressing-Usage-Guide.md) - what `@` and `@@` return in methods and in `DAT`
- [PNut-TS documentation index](../../README.md) - the rest of the documentation

## Overview

Spin2 gives you these ways to hold string data:

- **Inline strings** - `@"text"` puts a zero-terminated string in the object and gives its address.
- **STRING()** - the same result, built from a comma-separated list of characters and strings.
- **LSTRING()** - a length-prefixed string. It needs the `{Spin2_v43}` version directive or later.
- **DAT strings** - bytes in a `DAT` block, with a label you can point at.
- **@@** - turns an offset stored in `DAT` into a hub address.

A string is a run of bytes. Spin2 strings are normally zero-terminated, so the C-style string habits carry over.

## Basic Usage

### Inline Strings with @""

```spin2
PUB show_message()
  debug("Hello, World!")

PUB get_name() : ptr
  ptr := @"Propeller 2"
```

The `@""` form:

- creates a string constant in the object
- adds the zero terminator for you
- gives the hub address of the string

**NOTE:** *To print text with `debug`, write the text itself, as in `debug("Hello, World!")`. `debug(@"Hello")` compiles, but the compiler treats any unprefixed item that is not quoted text as a single character to print (it emits `dc_chr`), so this prints one character whose code is the address and not the string. To print a string held at an address, write `debug(zstr(ptr))`.*

### STRING() Function

`STRING()` gives the same layout as `@""` (the bytes, then a zero). It takes a comma-separated list, so you can mix quoted text and character codes:

```spin2
PUB show_multiline()
  debug(zstr(string("Line 1", 13, 10, "Line 2")))

PUB build_message() : ptr
  ptr := string("Error: ", "Invalid parameter")
```

`STRING()` joins everything in its list into one zero-terminated string. Each code must be 1 to 255, and the string can hold at most 254 characters. Anything else stops the compile:

| Problem | Error |
|---------|-------|
| a code of 0 or above 255 in `STRING()` | `STRING characters must range from 1 to 255 (m512)` |
| more than 254 characters | `@"string"/STRING/LSTRING data cannot exceed 254 bytes (m521)` |

### DAT Section Strings

For named strings you point at from several places:

```spin2
DAT
  app_name    byte  "My Application", 0
  version     byte  "v1.2.3", 0
  copyright   byte  "(c) 2024", 0

PUB show_info()
  print_string(@app_name)
  print_string(@version)

PRI print_string(ptr)
  debug(zstr(ptr))
```

## String Storage

### Zero-Terminated Strings

The standard format is a sequence of bytes that ends with 0:

```spin2
DAT
  greeting    byte  "Hello", 0           ' 6 bytes total
  message     byte  "Test", 13, 10, 0    ' With CR/LF: 7 bytes
```

Memory layout of "Hello":

```text
Offset:  0    1    2    3    4    5
Value:   'H'  'e'  'l'  'l'  'o'  0
Hex:     $48  $65  $6C  $6C  $6F  $00
```

### Characters Outside ASCII

A string literal stores the **bytes your source file holds**. The compiler does not re-encode them, and the P2 has no notion of a character set, so what you save is what the byte array contains.

This matters the moment you type anything outside plain ASCII. Your editor almost certainly saves it as UTF-8, where one visible character takes more than one byte:

```spin2
DAT
  ascii       byte  "180 deg", 0         ' 8 bytes: 7 characters + terminator
  degrees     byte  "180°", 0            ' 6 bytes, not 5: the degree sign is two bytes
```

Memory layout of `"180°"` in a UTF-8 file:

```text
Offset:  0    1    2    3    4    5
Value:   '1'  '8'  '0'  <-- ° -->  0
Hex:     $31  $38  $30  $C2  $B0  $00
```

The same literal saved in a Latin-1 file holds the single byte `$B0` for the sign, which is one byte shorter. The compiler passes either through unchanged.

Three consequences to know before you rely on this:

- **`strsize()` counts bytes, not characters.** `strsize(@degrees)` returns 5.
- **Fixed-width fields need the byte count.** A label sized for eight characters holds fewer than eight if any of them are non-ASCII.
- **A terminal or display driver prints bytes.** Unless it decodes UTF-8 itself, `°` arrives as two bytes and may show as two characters.

When a string must be exactly N bytes wide, such as a fixed-width screen title or a protocol field, either keep it ASCII or count the bytes and not the characters.

### LSTRING() - Length-Prefixed Strings

`LSTRING()` makes a string with a leading length byte and no terminator. It needs `{Spin2_v43}` or later at the top of the file; without it `lstring` is not a known symbol and the line stops with `Expected an expression term (m172)`:

```spin2
{Spin2_v43}

PUB process_data()
  send_lstring(lstring("Data packet"))

PRI send_lstring(ptr) | len, i
  len := byte[ptr]                       ' First byte is length
  repeat i from 1 to len
    tx(byte[ptr][i])

PRI tx(ch)
```

LSTRING format:

```text
Offset:  0      1    2    3    ...  N
Value:   len    'D'  'a'  't'  ...  'a'
```

Compared with a zero-terminated string:

- The length is known without scanning.
- The content can hold zero bytes. `LSTRING()` accepts codes 0 to 255, where `STRING()` accepts 1 to 255. A code above 255 stops with `LSTRING characters must range from 0 to 255`.
- The most you can hold is 254 characters, as with `STRING()`.

### Escape Sequences

**Escapes work in one form only: `@\"..."`.** The backslash goes between the `@` and the opening quote. A plain `@"..."` keeps every backslash as a literal character, and so do `STRING()` and the strings in `DAT` data. The sequences are:

| Escape | Character | Value |
|--------|-----------|-------|
| `\a` | Bell | 7 |
| `\b` | Backspace | 8 |
| `\t` | Tab | 9 |
| `\n` | Newline (LF) | 10 |
| `\f` | Form feed | 12 |
| `\r` | Carriage return | 13 |
| `\\` | Backslash | 92 |
| `\xHH` | Any byte `$01` to `$FF` | the hex value |

`\x00` stops with `STRING characters must range from 1 to 255 (m513)`, because a 0 would end the string. A backslash followed by any other character, such as `\q`, passes the backslash through and keeps the next character as it is. There is no `\"` and no `\0`. A quote always ends the string.

```spin2
PUB format_output() | p
  p := @\"Line 1\nLine 2"                ' Two lines
  p := @\"Column1\tColumn2"              ' Tab-separated
  p := @"Line 1\nLine 2"                 ' No escapes here: the backslash and n are stored as typed
```

For a quote, a zero or any other code, give the number in `STRING()` or in `DAT` data:

```spin2
PUB quoted() : p
  p := string("She said ", 34, "Hello", 34)

DAT
  newline     byte  "Line 1", 13, 10, "Line 2", 0
  path        byte  "C:\Users", 0        ' DAT strings take no escapes: one backslash stored
```

## String Tables

### Array of String Pointers

Create a table of string addresses. The `@str_sun` entries in a `DAT` table are offsets from the start of the object, not hub addresses. See [The @@ Operator](#the--operator) below, which turns one into the other:

```spin2
DAT
  ' String data
  str_sun     byte  "Sunday", 0
  str_mon     byte  "Monday", 0
  str_tue     byte  "Tuesday", 0
  str_wed     byte  "Wednesday", 0
  str_thu     byte  "Thursday", 0
  str_fri     byte  "Friday", 0
  str_sat     byte  "Saturday", 0

  ' Pointer table (word-sized for space efficiency)
  day_names   word  @str_sun, @str_mon, @str_tue, @str_wed
              word  @str_thu, @str_fri, @str_sat

PUB get_day_name(day) : ptr
  '' Return pointer to day name (0=Sunday, 6=Saturday)

  if day >= 0 AND day <= 6
    ptr := @@WORD[@day_names][day]       ' read the stored offset, add the object base
  else
    ptr := @"Invalid"
```

### The @@ Operator

In a `DAT` block, `@symbol` gives the offset of the symbol from the start of the object. In a method, `@symbol` gives the hub address. The `@@` operator takes a value, which is normally an offset that `@` stored in `DAT`, and adds the object's base address to it. The full account is in the [Addressing Usage Guide](../usage-guides/Addressing-Usage-Guide.md).

```spin2
DAT
  ' These @ values are offsets from the start of the object
  string_table  word  @str1, @str2, @str3
  str1          byte  "First", 0
  str2          byte  "Second", 0
  str3          byte  "Third", 0

PUB get_string(index) : ptr
  ' @@ turns the stored offset into a hub address
  ptr := @@WORD[@string_table][index]
```

Why two operators?

- `@` in `DAT` is a constant the compiler can work out: the symbol's offset in the object. It does not know where the object will sit in hub memory.
- `@@` adds the object's base at run time, when that is known.

### Compact String Table Pattern

For memory efficiency, pack the strings one after another and keep a table of offsets:

```spin2
DAT
  error_strings
    byte  "OK", 0
    byte  "Timeout", 0
    byte  "Overflow", 0
    byte  "Invalid", 0
    byte  "Not found", 0

  error_offsets   byte  0, 3, 11, 20, 28    ' Cumulative offsets

PUB get_error_string(code) : ptr
  if code >= 0 AND code < 5
    ptr := @error_strings + error_offsets[code]
  else
    ptr := @"Unknown"
```

## Patterns

### Message Formatting

```spin2
PUB print_status(name_ptr, value)
  '' Print "name = value" format

  print_string(name_ptr)
  print_string(@" = ")
  print_dec(value)
  print_string(@\"\r\n")

PRI print_string(ptr)
  debug(zstr(ptr))

PRI print_dec(value)
  debug(sdec(value))
```

### Menu System

```spin2
CON
  MENU_ITEM_COUNT = 5

DAT
  menu_items
    word  @menu_0, @menu_1, @menu_2, @menu_3, @menu_4
  menu_0    byte  "1. Start System", 0
  menu_1    byte  "2. Stop System", 0
  menu_2    byte  "3. Configure", 0
  menu_3    byte  "4. Status", 0
  menu_4    byte  "5. Exit", 0

PUB show_menu() | i
  print_string(@"=== Main Menu ===")
  repeat i from 0 to MENU_ITEM_COUNT - 1
    print_string(@@WORD[@menu_items][i])

PRI print_string(ptr)
  debug(zstr(ptr))
```

### Debug Output

`zstr()` prints the zero-terminated string at an address, so a label can travel in as a pointer:

```spin2
VAR
  long count, status, error_code

PUB debug_value(label_ptr, value)
  debug(zstr(label_ptr), ": ", udec(value))

PUB show_state()
  debug_value(@"Count", count)
  debug_value(@"Status", status)
  debug_value(@"Error", error_code)
```

### Configuration Messages

```spin2
DAT
  cfg_msgs
    word  @cfg_ok, @cfg_warn, @cfg_err
  cfg_ok    byte  "[OK] ", 0
  cfg_warn  byte  "[WARN] ", 0
  cfg_err   byte  "[ERROR] ", 0

PUB config_message(level, msg_ptr)
  '' Print configuration message with prefix

  level := level #> 0 <# 2
  print_string(@@WORD[@cfg_msgs][level])
  print_string(msg_ptr)
  print_string(@\"\r\n")

PRI print_string(ptr)
  debug(zstr(ptr))
```

### Localization-Ready Structure

```spin2
CON
  LANG_EN = 0
  LANG_ES = 1
  LANG_DE = 2

DAT
  ' English strings
  en_hello    byte  "Hello", 0
  en_goodbye  byte  "Goodbye", 0
  en_error    byte  "Error", 0

  ' Spanish strings
  es_hello    byte  "Hola", 0
  es_goodbye  byte  "Adios", 0
  es_error    byte  "Error", 0

  ' German strings
  de_hello    byte  "Hallo", 0
  de_goodbye  byte  "Auf Wiedersehen", 0
  de_error    byte  "Fehler", 0

  ' String tables per language
  strings_en  word  @en_hello, @en_goodbye, @en_error
  strings_es  word  @es_hello, @es_goodbye, @es_error
  strings_de  word  @de_hello, @de_goodbye, @de_error

  ' Language table
  lang_tables word  @strings_en, @strings_es, @strings_de

VAR
  long current_lang

PUB set_language(lang)
  current_lang := lang #> 0 <# 2

PUB get_string(string_id) : ptr | table_ptr
  table_ptr := @@WORD[@lang_tables][current_lang]
  ptr := @@WORD[table_ptr][string_id]
```

### String Building

For dynamic string construction:

```spin2
VAR
  byte buffer[100]
  long buf_pos

PUB clear_buffer()
  buf_pos := 0
  buffer[0] := 0

PUB append_string(str_ptr) | char
  repeat
    char := byte[str_ptr++]
    if char == 0
      quit
    if buf_pos < 99
      buffer[buf_pos++] := char
  buffer[buf_pos] := 0

PUB append_char(char)
  if buf_pos < 99
    buffer[buf_pos++] := char
    buffer[buf_pos] := 0

PUB get_buffer() : ptr
  ptr := @buffer
```

## String Utility Functions

Spin2 has three string built-ins, so you do not need to write these:

| Built-in | What it does |
|----------|--------------|
| `STRSIZE(ptr)` | the number of bytes before the zero terminator |
| `STRCOMP(ptr_a, ptr_b)` | TRUE (-1) if the two strings match exactly, otherwise 0 |
| `STRCOPY(dest, src, max)` | copies the string, at most `max` characters, and always writes a zero terminator after the last character copied |

These are the names the interpreter provides (`strsize_`, `strcomp_` and `strcopy_` in `Spin2_interpreter.spin2`). They are built-in symbols, so a method of your own cannot be called `strcopy` or `strsize`.

`STRCOMP` only tells you equal or not. For an ordering, as `strcmp` gives in C, write it yourself. Keep your own method names clear of the built-ins:

```spin2
PUB str_compare(str1_ptr, str2_ptr) : result
  '' Compare two strings
  '' Returns: 0 if equal, <0 if str1 < str2, >0 if str1 > str2

  repeat
    result := byte[str1_ptr] - byte[str2_ptr]
    if result OR byte[str1_ptr] == 0
      return
    str1_ptr++
    str2_ptr++
```

To append, copy onto the end of the destination:

```spin2
PUB str_append(dest_ptr, src_ptr, room)
  '' Append source string to destination; room is how many characters may be added

  strcopy(dest_ptr + strsize(dest_ptr), src_ptr, room)
```

## Memory Considerations

### String Memory Location

| Syntax | Location | Lifetime |
|--------|----------|----------|
| `@"text"` | the method's bytecode, in the object code | Program duration |
| `string("text")` | the method's bytecode, in the object code | Program duration |
| `DAT byte "text", 0` | the `DAT` section | Program duration |
| `VAR byte str[N]` | the `VAR` section | Instance duration |

Nothing in the compiler or on the P2 marks hub RAM read-only, so a write to any of them is accepted. Only the `DAT` and `VAR` forms are data you own. An inline string sits inside the program's own bytecode.

### Avoiding String Duplication

Each `@"..."` in the source is a separate copy. Two methods that use the same literal store it twice. The listing of two methods that both use `@"Status: OK"` holds the whole 12 bytes (a length byte, 10 characters and the zero) once per method.

```spin2
' Creates duplicate strings
PUB method1()
  debug("Status: OK")

PUB method2()
  debug("Status: OK")                    ' Same text stored twice
```

```spin2
' Share common strings
DAT
  status_ok   byte  "Status: OK", 0

PUB method1()
  debug(zstr(@status_ok))

PUB method2()
  debug(zstr(@status_ok))                ' Same string, single storage
```

### String Alignment

Strings are read a byte at a time, so they need no alignment. Align only data that you read as words or longs, for example a pointer table. `ALIGNL` and `ALIGNW` are covered in the [Data Packing Alignment Guide](../usage-guides/Data-Packing-Alignment-Guide.md):

```spin2
DAT
              alignl                     ' Align to long boundary
  long_table  long  1, 2, 3
  freq_string byte  "Frequency", 0       ' No alignment needed
```

## Anti-Patterns

### Sizing a Fixed-Width Field by Eye

```spin2
DAT
  ' WRONG: counting characters. "180°" is 4 characters but 5 bytes in a UTF-8 file,
  ' so reading takes 6 bytes with the terminator and next_field moves with it
  reading     byte  "180°", 0
  next_field  byte  "OK", 0

  ' CORRECT: keep fixed-width fields ASCII
  reading_a   byte  "180 deg", 0         ' 8 bytes, one per character
  next_a      byte  "OK", 0
```

The `°` is stored as the two bytes your editor saved it as (`$C2 $B0` in a UTF-8 file), so a literal that looks four characters wide takes five. Everything the compiler places after it moves accordingly. When a field has to be an exact width, count bytes, or stay in ASCII where the two counts agree.

### Forgetting Zero Terminator

```spin2
DAT
  ' WRONG: Missing zero terminator
  my_string   byte  "Hello"              ' Not terminated!
  other_data  long  12345

  ' CORRECT: Always terminate
  good_string byte  "Hello", 0
  good_data   long  12345
```

### Modifying an Inline String

```spin2
' WRONG: this changes the program's own bytecode
PUB bad_idea() | ptr
  ptr := @"Hello"
  byte[ptr][0] := "J"

' CORRECT: Use a VAR buffer for modifiable strings
VAR
  byte buffer[10]

PUB good_idea()
  strcopy(@buffer, @"Hello", 9)
  buffer[0] := "J"                       ' OK - buffer is yours
```

### Confusing @ and @@

```spin2
DAT
  str_table   word  @str1, @str2
  str1        byte  "First", 0
  str2        byte  "Second", 0

' WRONG: Using @ alone
PUB bad_get(index) : ptr
  ptr := @str_table[index]               ' Returns the address of the table entry, not the string

' CORRECT: Read the entry, then use @@ to resolve it
PUB good_get(index) : ptr
  ptr := @@WORD[@str_table][index]       ' Returns the address of the string
```

### Buffer Overflow

```spin2
VAR
  byte buffer[20]

' WRONG: No bounds checking
PUB copy_name(src)
  strcopy(@buffer, src, 1000)            ' Overflows if src is longer than 19 characters

' CORRECT: Pass the real limit
PUB safe_copy_name(src)
  strcopy(@buffer, src, 19)              ' At most 19 characters, then the terminator
```

### Duplicate String Data

```spin2
VAR
  long status

CON
  OK = 0

' WRONG: Same string in multiple places
PUB show_status()
  if status == OK
    debug("Operation completed successfully")

PUB log_result()
  if status == OK
    debug("Operation completed successfully")  ' Duplicate storage!

' CORRECT: Centralize strings
DAT
  msg_success   byte  "Operation completed successfully", 0

PUB show_status_a()
  if status == OK
    debug(zstr(@msg_success))

PUB log_result_a()
  if status == OK
    debug(zstr(@msg_success))
```

## Summary Tables

### String Creation Methods

| Method | Syntax | Result |
|--------|--------|--------|
| Inline | `@"text"` | Address of "text" and a zero |
| Inline with escapes | `@\"text\n"` | The same, with escapes processed |
| STRING | `string("text", 13, 10)` | Address of "text", CR, LF and a zero |
| LSTRING | `lstring("text")` | Address of the length byte, then "text" (needs `{Spin2_v43}`) |
| DAT | `byte "text", 0` | Named string in DAT |

### Address Operators

| Operator | Context | Returns |
|----------|---------|---------|
| `@` | In a method | Absolute hub address |
| `@` | In `DAT` | Offset from the start of the object |
| `@@` | In a method | The value that follows it, plus the object's base address |

### Escape Sequences

These work only inside `@\"..."`. In `STRING()` and `DAT` data, give the code as a number.

| Sequence | In `STRING()` or `DAT` | Decimal |
|----------|------------------------|---------|
| `\a` | `7` | 7 |
| `\b` | `8` | 8 |
| `\t` | `9` | 9 |
| `\n` | `10` | 10 |
| `\f` | `12` | 12 |
| `\r` | `13` | 13 |
| `\\` | `92` | 92 |
| `\xHH` | the number | `$01` to `$FF` |
| no escape for a quote | `34` | 34 |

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
