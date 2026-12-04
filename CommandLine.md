# PNut-TS - Command Line
A joint project between Chip Gracey and Stephen M Moraco.

![Project Maintenance][maintenance-shield]

[![License][license-shield]](LICENSE)

![NodeJS][node-badge]

[![Release][Release-shield]](https://github.com/ironsheep/PNut-TS/releases)

[![GitHub issues][Issues-shield]](https://github.com/ironsheep/PNut-TS/issues)

On this page you'll learn every option the PNut-TS compiler takes, what the banner and the help text look like, how the object cache behaves, and which messages stop a build. This page ships with the compiler and describes the release it ships with.

## Table of Contents

On this Page:

- [Everyday Use of PNut-TS](#everyday-use-of-pnut-ts) - the help text and what each option does
- [Notes on the object cache](#notes-on-the-object-cache) - sharing, moving, duplicates, format changes
- [For PNut-TS - Developer use](#for-pnut-ts---developer-use) - the options we use to test the compiler
- [How to Contribute](#how-to-contribute)

Additional pages:

- [PNut-TS README](README.md) - what PNut-TS is and how to install it
- [PNut-TS Preprocessor](Preprocessor.md) - `-D`, `-U`, `-I` and the directives they feed
- [PNut-TS Porting Guide](Porting.md) - what PNut-TS accepts that PNut does not
- [PNut-TS ChangeLog](CHANGELOG.md) - history of releases

## Everyday Use of PNut-TS

Our new PNut-TS compiler will show you the following when you specify `-h` or `--help`:

```text
PNut-TS: Usage: pnut-ts [options] filename

Propeller Spin2 compiler - v1.55.12

Options:
  -V, --version               Output the version number
  -d, --debug                 Compile with DEBUG
  -l, --list                  Generate listing files (.lst) from compilation
  -m, --map                   Generate memory map file (.map) from compilation
  -v, --verbose               Output verbose messages
  -a, --altbin                Use alternate .binary name vs. .bin
  -o, --output <name>         Specify output file basename
  -i, --intermediate          Generate *__pre.spin2 after preprocessing
  -q, --quiet                 Quiet mode (suppress banner and non-error text)
  -F, --flashfile             Generate FLASH image file (.flash) suitable for
                              writing to flash chip
  -O, --obj                   Generate object files (.obj) from compilation
  -D, --Define <symbol...>    Define (add) preprocessor symbol(s)
  -U, --Undefine <symbol...>  Undefine (remove) preprocessor symbol(s)
  -I, --Include <dir...>      Add preprocessor include directories
  -C, --cache                 Enable object compilation cache
  --cache-dir <dir>           Set object cache directory (default: .pnut-cache
                              in current directory)
  --cache-clear               Clear object cache before compiling
  --cache-verify              Prove the cache is honest: also compile without
                              it and fail if the results differ (implies
                              --cache)
  --log <objectName...>       objectName (choices: "all", "outline",
                              "compiler", "elementizer", "parser", "distiller",
                              "preproc", "resolver")
  --regression <testName...>  testName (choices: "element", "resolver",
                              "preproc")
  --pass <passName...>        Stop after passName (choices: "preprocess",
                              "elementize", "con-block")
  -h, --help                  display help for command

      Example:
         $ pnut-ts my-top-level.spin2         # compile leaving .bin file
         $ pnut-ts -l my-top-level.spin2      # compile file leaving .bin and .lst files
         
```

A normal compile (not `--help`) starts by printing a sign-on banner, unless `-q`/`--quiet` is given:

```text
pnut-ts: * Propeller Spin2/PASM2 Compiler 'pnut_ts' (c) 2024-2026 Iron Sheep Productions, LLC., Parallax Inc.
pnut-ts: * Version 1.55.12, {buildDateHere}
```

`{buildDateHere}` is a placeholder substituted with the real build date only when a release is packaged; a plain `npm run build` leaves it literal, as shown here.

These options should already make sense but here's a light-weight recap:

| Option forms | Description |
| --- | --- |
| <pre>-d, --debug</pre> | enables generation of code for debug() statements |
| <pre>-O, --obj,<br>-l, --list</pre> | control the generation of the additional (.lst) listing and (.obj) object files |
| <pre>-V, --version</pre> | shows the compiler version information |
| <pre>-o {filename}, --output {filename}</pre> | names the binary output file outright. The name is a **full filename**: nothing is added to it (no `.bin`), and `-a` does not apply. A relative name is placed beside the source file, not in the current directory; an absolute name is used as written. Only the binary takes the name: the `.lst`, `.map`, `.flash` and `.obj` files still take their names from the source. A name that resolves to the source file itself is refused with `Output file [name] would overwrite the source`, and nothing is written |
| <pre>-i, --intermediate</pre> | Generate `*__pre.spin2` file after preprocessing your source file |
| <pre>-F, --flashfile</pre> | control the generation of the additional (.flash) flash-image file |
| <pre>-a, --altbin</pre> | use alternate `.binary` suffix vs. `.bin` |
| <pre>-m, --map</pre> | generate a memory map file (.map) naming each compiled *image* (the code and DAT one or more objects compile to) and each *instance* (the top object, or one `OBJ` declaration or array element beneath it), with the address range, size and VAR block of every instance and every image. The format has changed between releases, so check the CHANGELOG if you parse these files. A map that cannot be built or written is reported as `WARNING: memory map not written: <reason>`, and the compile goes on to write the listing and the binary |
| <pre>-C, --cache,<br>--cache-dir \<dir\>,<br>--cache-clear</pre> | control the persistent object cache, which skips recompiling child objects whose inputs have not changed. "Inputs" covers the whole subtree: an object used by an object you use, every file kept with `#include`, and any file embedded with `DAT ... FILE`, so editing a file several levels down invalidates everything above it. `--cache-dir` places the cache somewhere other than `.pnut-cache` in the current directory. `--cache-clear` empties it first, and works even when no source file is given. A cached object is also tied to the directory of the top-level file it was built for and the `-I` and `-U` lists in force, so two applications in one project each build their own copy of a shared library object. If the cache directory cannot be created, cleared or written, the compile stops with `Unable to create cache directory [<dir>]: <code>` (or `clear` or `write`, in place of `create`) and a non-zero exit; `<code>` is the system's error code, such as `EACCES`, `EPERM` or `ENOTDIR` |
| <pre>--cache-verify</pre> | compile the project twice, once using the cache and once ignoring it, and fail the build if the two results differ. Implies `-C`. The uncached reference compile runs first, as a separate process, so nothing about the cached build can influence it. On success the compiler reports `Object cache verified: output matches an uncached build`; on failure it names the artifact that disagreed and exits non-zero, leaving no binary on disk. When the two binaries are the **same size** it reports the shared size and the first differing byte, counted from 1 so it matches `cmp`: an equal-size mismatch is a real case, not a rounding error. Use it when you suspect a cached build, or in CI on a project layout your own tests do not cover. |
| <pre>-q, --quiet,<br>-v, --verbose</pre> | control how little or how much extra messaging is output from the compiler |
| <pre>-I \<dir...\>, --Include \<dir...\>,<br>-U \<symbol...\>, --Undefine \<symbol...\>,<br>-D \<symbol...\>, --Define \<symbol...\> | Are all **preprocessor directives** where:<br> -I adds search directories containing files to be included (using `#include "filename(.spin2)"` statements, or as `files mentioned in the OBJ or DAT sections of your code`). A relative directory is taken from the current directory, wherever the source file is.<br> -D defines one or more symbols on the command line (*Equivalent to #define SYMBOL but affects all files in the compilation effort.*) A `#define SYMBOL value` in your source gives that symbol a value, and the source value applies.<br> -U prevents a `#pragma exportdef` of the named symbol from taking effect, keeping that symbol private to the file that defined it.<BR>&nbsp;&nbsp;(**NOTE:** *The -U option does not remove a symbol defined with -D or #define - it only blocks the export.*)<BR>&nbsp;&nbsp;(**NOTE:** *Both `-D` and `-U` take a **presence-only** symbol name - there is no command-line equivalent of `#define SYMBOL value`. `-D SYMBOL=value`, a symbol name that is not a legal identifier (e.g. starting with a digit, or containing a character other than a letter, digit or underscore), or an empty name are all rejected with an error and a non-zero exit.*) |

### Notes on the object cache

**Moving or renaming a source tree empties its cache.** A cache entry records the resolved path of every file it was built from, so after a move those paths no longer match and the affected objects recompile. This costs one rebuild and is deliberate: the alternative is accepting an entry we can no longer prove is right.

**Sharing one `--cache-dir` across different source trees is at your discretion.** It maximizes reuse when the trees are genuinely the same code. A cached object is identified partly by the directory of the top-level file it was built for and the `-I` list in force, so two applications do not collide on one entry for a library object they share. That matters because a `DAT ... FILE` name resolves against the top-level file's directory, and the same library object therefore embeds different data for each application that uses it. What a shared cache directory still cannot distinguish is two unrelated projects holding *different* files under the same name in the same relative position. If your trees are unrelated, give each its own cache directory.

**The compiler warns when one build reaches the same source twice.** Two files are told apart by their resolved path, so a link to a file is that file, while two different paths that hold byte-identical source are two files, whatever their names. When a build compiles both, the compiler reports it and names both paths, the later one first:

```text
pnut-ts: WARNING: Duplicate source: [/proj/libB/utilb.spin2] is byte-identical to [/proj/libA/utila.spin2]. Both were compiled as separate objects. Consider referencing one copy, via -I, so edits cannot drift between them.
```

The build still succeeds and its output is still correct. This is a structural warning, not an error: two copies compile to two objects, and an edit to one of them silently diverges from the other. Declaring the *same* object several times is ordinary Spin2 and does not warn. Only two distinct paths holding identical bytes do, and each such pair is reported once.

**A release that changes the cache format discards any existing cache.** The first compile after such an upgrade recompiles everything. This is intended: entries written by earlier versions could be stale in ways those versions could not detect. The releases that changed the format are v1.55.4, v1.55.5, v1.55.8 and v1.55.13, so upgrading across any of those boundaries rebuilds once.

**An unrecognized option aborts the build.** A mistyped or unknown option such as `--bogus` does not print a warning and compile anyway. It exits non-zero and writes no output files:

```text
PNut-TS: error: unknown option '--bogus'

  (See --help for available options)
```

`--help` and `--version` are unaffected.

And of course `-h` or `--help` produces the output as shown above.

**NOTE:** *The `-i, or --intermediate` Option causes the post-preprocessed source file to be saved in case you want to inspect what was passed on to the compiler. This output file has a `__pre` suffix inserted before the .spin2 extension but otherwise has the same name as your compiled file. E.G., If you compiled `blink.spin2` your intermediate output file would be `blink__pre.spin2`.*

## For PNut-TS - Developer use

There are a couple of additional options we use when testing or validating PNut_TS:

```text
  --log <objectName...>       objectName (choices: "all", "outline", "compiler", "elementizer", "parser", "distiller", "preproc", "resolver")
  --regression <testName...>  testName (choices: "element", "resolver", "preproc")
  --pass <passName...>        Stop after passName (choices: "preprocess", "elementize", "con-block")

```

The `--log {option(s)}` produce very detailed output from different sections of the compiler.

The `--regression {option(s)}` produce additional reports we use for testing/verifying the compiler.

and

The `--pass {option(s)}` are how we instruct the compiler to end after a given pass.

## How to Contribute

This is a project supporting our P2 Development Community. Please feel free to contribute to this project. You can contribute in the following ways:

- File **Feature Requests** or **Issues** (describing things you are seeing while using our code) at the [Project Issue Tracking Page](https://github.com/ironsheep/PNut-TS/issues)
- Fork this repo and then add your code to it. Finally, create a Pull Request to contribute your code back to this repository for inclusion with the projects code. See the repository on [GitHub](https://github.com/ironsheep/PNut-TS)

---

> If you like my work and/or this has helped you in some way then feel free to help me out for a couple of :coffee:'s or :pizza: slices!
>
> [![coffee](https://www.buymeacoffee.com/assets/img/custom_images/black_img.png)](https://www.buymeacoffee.com/ironsheep) &nbsp;&nbsp; -OR- &nbsp;&nbsp; [Patreon.com/IronSheep](https://www.patreon.com/IronSheep?fan_landing=true)

---

## Disclaimer and Legal

Parallax, Propeller Spin, and the Parallax and Propeller Hat logos are trademarks of Parallax Inc., dba Parallax Semiconductor

---

## License

Licensed under the MIT License.

Follow these links for more information:

### [Copyright](copyright) | [License](LICENSE)

[maintenance-shield]: https://img.shields.io/badge/maintainer-stephen%40ironsheep%2ebiz-blue.svg?style=for-the-badge

[license-shield]: https://img.shields.io/badge/License-MIT-yellow.svg

[Release-shield]: https://img.shields.io/github/release/ironsheep/PNut-TS/all.svg

[Issues-shield]: https://img.shields.io/github/issues/ironsheep/PNut-TS.svg

[node-badge]: https://img.shields.io/badge/node.js-6DA55F?style=for-the-badge&logo=node.js&logoColor=white
