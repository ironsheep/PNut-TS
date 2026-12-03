# scripts/gold - GOLD File Regeneration

This folder holds the tooling for regenerating PNut-TS regression-test `.GOLD` files with Windows PNut. Use it whenever a new PNut version ships (e.g. v54 → v55) and the bytecode/listing format changes, and whenever new fixtures need GOLDs.

| Filename | Purpose | Description |
|---|---|---|
| [suites.json](suites.json) | Suite table | The suite table: per Windows-regen directory, the default PNut flag, the outputs captured, per-pattern and per-file flag overrides, hand skips, header notes. The one owner of each suite's default PNut flag (**scripts/fixtures/generate.js** reads it). |
| [gen-rebuild-scripts.js](gen-rebuild-scripts.js) | Script generator | Writes every **TEST/\<suite\>/rebuild-gold.ps1** from **suites.json**, **scripts/fixtures/fixtures.json** and the suite's `.spin2` listing. `--check` reports a script that differs from what it would write. `npm run gen-rebuild-scripts`. |
| [rebuild-gold-lib.ps1](rebuild-gold-lib.ps1) | Windows engine | Shared PowerShell engine. All per-suite scripts dot-source this. |
| [rebuild-gold-all.ps1](rebuild-gold-all.ps1) | Windows driver | Top-level driver: discovers and runs every per-suite script, writes **TEST\\gold-run-summary.txt**. |
| [bundle.sh](bundle.sh) | Container side, out | Regenerates the per-suite scripts, then builds the Windows folder (**WINDOWS-RUN/** by default). `npm run gen-regold-tarball`. |
| [apply.sh](apply.sh) | Container side, back | Takes the returned folder (or a tarball of it) and copies the new or changed GOLDs and the run summary into **TEST/**. `npm run apply-regold-tarball`. |
| [investigate-errout.ps1](investigate-errout.ps1) | One-off diagnostic | Kept for reference: compiles a few error sources and prints `Error.txt` verbatim. The question it was written for is settled: `Error.txt` has the same `path:line:error:message` format as `.errout.GOLD` (Stephen, 2026-11-04; the FVARS visit's `fvars_too_big.errout.GOLD` is one). |
| [prep-jobs.sh](prep-jobs.sh) | Older, narrower flow | Builds a flat **GoldPrep/\<job\>/** folder and zip for each of four jobs (COV-tests, TOF, BLDC, and three WUMMI files), each with a `files.txt` and a copy of **win-build.ps1**. The **WINDOWS-RUN/** flow below replaces it for a full visit. |
| [win-build.ps1](win-build.ps1) | Older, narrower flow | Copied into each job folder as `build.ps1`: compiles every `<flag> <source>` line of `files.txt` and renames the outputs to `.GOLD`. |
| [jobs-README.txt](jobs-README.txt) | Older, narrower flow | The note that **prep-jobs.sh** copies into **GoldPrep/** as `README.txt`. |

The per-suite scripts themselves, **TEST/\<suite\>/rebuild-gold.ps1**, live beside each suite's sources. They are **generated - do not edit**. There is one for every Windows-regen directory. **bundle.sh**, **apply.sh** and **rebuild-gold-all.ps1** skip any directory whose name contains `-rebuild-v`.

## The short version

```bash
# Container - build the Windows folder (also regenerates every rebuild-gold.ps1)
npm run gen-regold-tarball            # writes WINDOWS-RUN/

# Windows - copy WINDOWS-RUN/ over whole, then in it:
#   powershell -ExecutionPolicy Bypass -File .\run.ps1
# and copy the whole folder back.

# Container - apply and review
npm run apply-regold-tarball -- WINDOWS-RUN
git diff --stat
```

## End-to-end workflow

### 1. Bundle (container)

```bash
npm run gen-regold-tarball
# → regenerates TEST/*/rebuild-gold.ps1, then writes WINDOWS-RUN/
#   (--out-dir DIR for another folder; -o FILE.tar.gz to also pack it)
```

**WINDOWS-RUN/** is a local folder that is never committed. It holds:

- `TEST/<suite>/` for every suite with a `rebuild-gold.ps1`: the `.spin2` sources, the files their `FILE "..."` directives pull in, any `gen_*.d/` aux folders, and the generated `rebuild-gold.ps1`
- `scripts/gold/rebuild-gold-lib.ps1` and `rebuild-gold-all.ps1`
- `run.ps1`: step 0, a timeout check against a stub compiler that never finishes (about 15 s, reported but never blocking, result in `TEST\timeout-check.txt`); step 1, a three-fixture EXCEPT-tests dry run; step 2, only if step 1 ends `VERDICT: PASS`, the full run
- `README.txt` (three lines)

It deliberately excludes existing `.GOLD` files (the run makes them fresh), intermediate output, `__pre.spin2`, legacy `<SUITE>-rebuild-v52/` scaffolding, and directories without a `rebuild-gold.ps1` (see below).

An existing non-empty output folder is only rebuilt with `--replace`, and even then not while it holds a `.GOLD` that differs from **TEST/** (a returned GOLD not yet applied).

### 2. Run on Windows

```powershell
powershell -ExecutionPolicy Bypass -File .\run.ps1
```

The script auto-finds the HEADLESS CLI `PNut_shell.bat` inside the v55 install directory: `C:\Program Files (x86)\Parallax Inc\PNut_v55\PNut_shell.bat`

The binary itself has no version suffix: version is selected by which install directory the script invokes it from. It also falls back to bare `PNut_shell.bat` on PATH if the standard path isn't present. The GUI editor (`PNut_v55.exe`) is *not* used. It's interactive and doesn't produce `.lst`/`.obj`/`.bin` from the command line.

Each compile runs through `cmd /c` under a timeout (`-CompileTimeoutSeconds`, default 60). One that overruns has its whole process tree killed (`taskkill /T /F`) and is recorded `TIMED-OUT`, and the run continues.

Per fixture:

- **expected to compile**: the outputs (`lst`, `obj`, `bin`, and `flash` in FLASH-tests) are renamed to `.GOLD`;
- **expected to fail** (`-ExpectFail` in the generated script): after the 300 ms settle, PNut's `Error.txt` is renamed to `<base>.errout.GOLD`;
- **skipped** (`-Skip`): not compiled, and its GOLDs are left in place.

Only the GOLDs of the fixtures being compiled are removed beforehand.

The run ends with a summary, written to `TEST\gold-run-summary.txt` (gitignored): one line per fixture with its outcome (`CAPTURED`, `SKIPPED`, `COMPILED-BUT-EXPECTED-TO-FAIL`, `FAILED-BUT-EXPECTED-TO-COMPILE`, `NO-ERROR-TXT`, `TIMED-OUT`, `RENAME-FAILED`, `NO-OUTPUT`), a `NOT-FOUND` line for any `-Files` name no suite had, the counts per suite, and a last line `VERDICT: PASS` only when every fixture is `CAPTURED` or `SKIPPED`. The driver exits 0 on `PASS` and 1 otherwise.

Other ways to run, from inside the folder:

```powershell
# every suite, no dry run
powershell -ExecutionPolicy Bypass -File scripts\gold\rebuild-gold-all.ps1
# a subset of suites, or of files
powershell -ExecutionPolicy Bypass -File scripts\gold\rebuild-gold-all.ps1 -Suites OBJ-tests,DBG-tests
powershell -ExecutionPolicy Bypass -File scripts\gold\rebuild-gold-all.ps1 -Suites EXCEPT-tests -Files fvars_too_big.spin2
# the timeout path, with a stub that never returns
powershell -ExecutionPolicy Bypass -File scripts\gold\rebuild-gold-all.ps1 -Suites EXCEPT-tests -Files fvars_too_big.spin2 -PNutBinary C:\stub\hang.bat -CompileTimeoutSeconds 5
```

### 3. Apply (container)

```bash
npm run apply-regold-tarball -- WINDOWS-RUN            # or a .tar.gz of it
npm run apply-regold-tarball -- WINDOWS-RUN --dry-run  # report only
```

Without `--yes`, a real apply shows the report and asks before it copies anything.

Before copying anything, every returned GOLD is checked: the `.spin2` beside it in the returned folder must be byte-identical to the tree's. If any is not, nothing is copied. Otherwise the new or changed GOLDs, and `gold-run-summary.txt`, are copied into **TEST/**, and nothing in **TEST/** is deleted. The report separates errout GOLDs that differ only in the machine path or line endings (the EXCEPT harness reads them as equal) from real changes, and lists GOLDs the tree has for a fixture the run compiled but did not return. The path-or-line-ending-only errout GOLDs are copied along with the rest.

## Checking a visit before you trust it

Two checks in `run.ps1` guard the run. Step 0 proves the per-compile timeout kills a hung compile and leaves no stub process running. Step 1 compiles three fixtures that must fail, so each leaves an `.errout.GOLD` made from PNut's `Error.txt`:

| Fixture | Why it is there |
|---|---|
| `fvars_too_big` | its committed `.errout.GOLD` came from Windows PNut, so the dry run's must compare equal to it |
| `debug_empty_str` | compiled `-cd` (the `debug_*` pattern) |
| `pperr_stray_endif` | a preprocessor error both compilers have |

After a full run, read the returned `TEST\gold-run-summary.txt`: it should end `VERDICT: PASS`. Then `npm run apply-regold-tarball -- WINDOWS-RUN --dry-run` shows what would change. For an ABI-break release a lot of GOLDs legitimately change. For any other visit, a changed GOLD you can't explain means the regen tool or the fixture needs a look before you apply.

## Per-suite rules

The rules live in **suites.json**, derived from the corresponding `src/tests/<suite>/pnut-ts-*.test.ts`. The fields are documented at the top of **gen-rebuild-scripts.js**:

- **defaultFlag**: `-c` (no debug), `-cd` (debug), or `-ci` (flash image)
- **perFileFlag**: exact filename → flag (e.g., LANG-VER's `noDebugFiles`)
- **perFilePatternFlag**: `-like` pattern → flag (e.g., COV's `debug_*`)
- **produces**: which output extensions to capture as `.GOLD` (default lst/obj/bin; FLASH adds `flash`; EXT-tests is lst+obj only)
- **skip**: files never compiled on Windows, each with a reason
- **expectFailWhenErroutGold** and **classifyDirectives**: the two rules for hand-written fixtures, below

Per file, whether it is expected to fail and whether its GOLD comes from PNut come from its **scripts/fixtures/fixtures.json** row (`kind: reject`, `goldSource: pnut-ts`) when one owns it. For hand-written EXCEPT-tests fixtures, an existing `.errout.GOLD` means "expected to fail", and a fixture using a preprocessor directive PNut does not have (`#include`, `#error`, `#warn`, `#pragma`; PNut's eight are listed in **suites.json** from the `preprocessor_symbols` table in `REF-V52A/p2com.asm`) is `pnut-ts` and skipped.

When a `.test.ts` changes its debug rules, change **suites.json** to match and run `npm run gen-rebuild-scripts`.

## Suites NOT in Windows regen scope

| Suite | Why excluded |
|---|---|
| PREPROC-tests | Every fixture's `.pre.GOLD` is PNut-TS `-i` output, which PNut cannot make; its test passes `-D`/`-U`/`-I`; its errout GOLDs come from `#warn` (**suites.json** "excluded") |
| FULL/preprocessTESTs | Its `.pre.GOLD` files are PNut-TS preprocessor output; no `rebuild-gold.ps1` |
| SHORT/resolverTESTs | Its `.resolv.GOLD` is PNut-TS `--regression resolver` output; no `rebuild-gold.ps1` |
| INCLUDE-tests (top level) | Tests `#include` / `-I` resolution, which PNut does not have; its `flattened/` twins are in scope |
| CACHE-tests (**TEST/CACHE-fixtures**) | Byte-equivalence (warm-vs-cold cache) self-test; no GOLDs |
| MAP-tests | No `.GOLD` files and no `rebuild-gold.ps1` |

## Adding a new test suite

1. Add the `.test.ts` file (the formal source of truth for debug rules).
1. Add the directory to **suites.json** with its rules and notes.
1. Run `npm run gen-rebuild-scripts`; **bundle.sh** then picks the suite up automatically via `find TEST -name rebuild-gold.ps1`.

- [Top README](../../README.md) - Return to the top-level README for this repository
