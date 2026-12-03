# DOCs - PNut-TS Documentation

This folder holds the PNut-TS documentation that sits behind the top-level README: how the compiler works, how a release is made, and the language-specification package.

| Filename | Purpose | Description |
|---|---|---|
| **[internals/](internals/)** | How the compiler works | Theory-of-operations pages, format specifications, debug-window references and usage guides. Listed file by file in the next table. |
| **[language-specification/](language-specification/README.md)** | Language data for tool builders | JSON language databases and editor-integration files extracted from the compiler source in 2025. The extraction scripts no longer run, so treat the data as a snapshot. |
| **[roadmaps/](roadmaps/)** | Long-running analyses | Holds **[Object-Cache-Correctness-Analysis.md](roadmaps/Object-Cache-Correctness-Analysis.md)**, the living analysis behind the object cache's correctness work. |
| **[DEV/](DEV/README-dist.md)** | Maintainer working files | The distribution page **[README-dist.md](DEV/README-dist.md)**, plus two diagram sources (`.graffle`) and a TODO list (`.taskpaper`). |
| **[images/](images/)** | Pictures | Screenshots and the Patreon badge used by the repository's pages. |
| **[RELEASE-PROCESS.md](RELEASE-PROCESS.md)** | Release checklist | The steps and quality gates before a release is tagged, the error-code convention and the release history. |
| **[Regression-Test-Coverage-Report.md](Regression-Test-Coverage-Report.md)** | Test coverage | What the regression suite exercises, with generated fixture counts. |
| **[doc-coverage.json](doc-coverage.json)** | Documentation manifest | The list of tracked documents, the source each one covers and when it was last verified. `npm run docs-check` reads it. |

## internals

Each page below sits in **[internals/](internals/)**.

| Filename | Purpose | Description |
|---|---|---|
| **[Theory-of-Operations.md](internals/Theory-of-Operations.md)** | Compiler flow | The compilation flow from source files to binary output. |
| **[SPIN2-BIN-Format.md](internals/SPIN2-BIN-Format.md)** | Output format | The `.bin` file format and object organization. |
| **[MAP-File-Format.md](internals/MAP-File-Format.md)** | Output format | The `.map` file, including the instance model. Read it before writing a `.map` parser. |
| **[Object-Cache-Theory-of-Operations.md](internals/Object-Cache-Theory-of-Operations.md)** | Object cache | Key composition, the on-disk entry, the dependency manifest, `--cache-verify`, and why every sidecar is subtree-scoped. |
| **[Distiller-Theory-of-Operations.md](internals/Distiller-Theory-of-Operations.md)** | Object distiller | How byte-identical child objects are found and removed. |
| **[TECHNICAL-DEBT.md](internals/TECHNICAL-DEBT.md)** | Known debt | Open debt in the compiler source, what we carry to stay identical to PNut, and what is resolved. |
| **[Spin2-Interpreter-v55-Theory-of-Operations.md](internals/Spin2-Interpreter-v55-Theory-of-Operations.md)** | Runtime | How the Spin2 bytecode interpreter works. |
| **[SingleStep-Debugger-Theory-of-Operations.md](internals/SingleStep-Debugger-Theory-of-Operations.md)** | Runtime | How the single-step debugger works. |
| **[Flash-Loader-Theory-of-Operations.md](internals/Flash-Loader-Theory-of-Operations.md)** | Runtime | How the flash loader works. |
| **[PASM2-ASSEMBLY-LABELS.md](internals/PASM2-ASSEMBLY-LABELS.md)** | Language rules | Global and local label scope in a DAT block. |
| **[PLL-Clock-Mode-Selection.md](internals/PLL-Clock-Mode-Selection.md)** | Language rules | How the compiler determines and applies the clock configuration. |
| **[DEBUG-WINDOW-DIRECTIVE-MATRIX.md](internals/DEBUG-WINDOW-DIRECTIVE-MATRIX.md)** | DEBUG windows | Which directives each DEBUG display window accepts. |
| **[theory-of-operations/](internals/theory-of-operations/)** | DEBUG windows | One theory-of-operations page per window: BITMAP, FFT, LOGIC, MIDI, PLOT, SCOPE, SCOPE_XY, SPECTRO and TERM. |
| **[usage-guides/](internals/usage-guides/)** | Usage guides | Task-oriented guides for writing Spin2 and PASM2. |
| **[usage-guides-new/](internals/usage-guides-new/)** | Usage guides | The newer set of task-oriented guides. |
| **[MANUAL-FEATURE-DISTRIBUTION-GUIDE.md](internals/MANUAL-FEATURE-DISTRIBUTION-GUIDE.md)** | Planning guide | Where each language feature belongs across the different manual types. Written for manual authors, not about the compiler. |

**NOTE:** *`npm run docs-check` reports which documents cover source that has changed since they were last verified.*

- [Top README](../README.md) - Return to the top-level README for this repository
