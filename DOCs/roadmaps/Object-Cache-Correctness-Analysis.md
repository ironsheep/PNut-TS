# PNut-TS - Object Cache Correctness Analysis
A joint project between Chip Gracey and Stephen M Moraco.

![Project Maintenance][maintenance-shield]

[![License][license-shield]](../../LICENSE)

[![Release][Release-shield]](https://github.com/ironsheep/PNut-TS/releases)

[![GitHub issues][Issues-shield]](https://github.com/ironsheep/PNut-TS/issues)

On this page you'll learn what a cached child object's compiled bytes depend on, which of those inputs the cache accounts for, which it validates beside the key, and what is still open. The mechanism itself (key, entry layout, hit path) is described in [Object Cache Theory of Operations](../internals/Object-Cache-Theory-of-Operations.md); this page does not repeat it. It is the audit we should have done before v1.53.3 shipped, and we amend it with every cache sprint.

Last updated: 2026-12-03, against `CACHE_FORMAT_VERSION` 11 (1.55.13 development; `package.json` still reads 1.55.12). Every row below was re-read against `src/classes/objectCache.ts` and `src/classes/compiler.ts` for that update.

**NOTE:** *This page describes how the cache behaves today and is amended by every cache sprint, so it is a governed document rather than a record of what we once believed. Where an earlier draft was wrong, the correction stays in the text, because the shape of the mistake is part of the analysis.*

## Table of Contents

On this Page:

- [Scope and ground truth](#scope-and-ground-truth) - what "correct" means here
- [1. How we got here](#1-how-we-got-here) - the release-by-release history of the gap
- [2. What affects a child binary's bytes](#2-what-affects-a-child-binarys-bytes) - the input and side-effect catalog
- [3. Is the on-disk shape right?](#3-is-the-on-disk-shape-right) - the sidecar layout, and the manifest (M3)
- [4. Why "correct by construction" is hard](#4-why-correct-by-construction-is-hard---and-the-precise-boundary) - the boundary and the mitigation stack
- [5. Open questions, researched](#5-open-questions-researched) - idempotence, false misses, recursion, resolution context
- [6. Where to next](#6-where-to-next) - remaining work, and the gap that is still open
- [7. Known limit: capacity errors](#7-known-limit-capacity-errors) - warm and cold builds can print different errors
- [How to Contribute](#how-to-contribute)

Additional pages:

- [Object Cache Theory of Operations](../internals/Object-Cache-Theory-of-Operations.md) - the mechanism this analysis audits
- [PNut-TS documentation index](../README.md) - the rest of the documentation

## Scope and ground truth

- **Scope:** correctness of the persistent object cache (`--cache`), not performance, eviction, or sharing policy.
- **Ground truth:** "byte-identical to a fresh uncached compile, on every test in the suite, including the SD FAT32 driver suite that exposed v1.54.2 → v1.54.5."

The purpose is to (a) catalog every input that affects a cached child object's compiled bytes, (b) catalog every observable side effect of a child compile, (c) evaluate whether the on-disk shape (`.bin`, `.sym`, `.dbg`, `.dep`, `.meta`) is the right vessel for that catalog, and (d) draw a precise line between what can be made correct-by-construction and what can't, with the remediations for each.

Identifiers in the catalog (A1 to A16, B1 to B4, N1) are this page's own. The A-rows past A10 and the N-row come from the cache-staleness plan; the numbers it skips (A11 to A13, A15) are not catalogued here. The plan also has an item named R3 (the `#define` redefinition rule, [§5.1](#51-order-independence-and-idempotence-of-defsymbols-replay---resolved-safe-on-the-replay-path)); it is unrelated to the R3 of [§4.2](#42-the-structural-reasons-we-cant-fully-prevent-c1c2c3-today), which keeps its number.

---

## 1. How we got here

The plan in `completed/Persistent-Object-Cache-Plan.md` modeled a child compile as:

```text
binary = pure_function(preprocessed_source, overrides, compiler_version)
```

Reality is:

```text
binary, world_delta = stateful_function(declared_inputs, world_at_compile_time)
```

Each release fixed one piece of the gap between those two models. The cache format number is in brackets where a release bumped it.

| Release | What was missing | Fix |
|---|---|---|
| v1.54.2 | config flag | `enableDebug` added to the key |
| v1.54.3 | write-side state | `.dbg` sidecar replays DebugData records on a hit |
| v1.54.4 | read-side state: baked indices reference replayed records | brkSite remap and checksum recompute |
| v1.54.5 | read-side state: the propagated `#pragma exportdef` set | `defSymbols` snapshot added to the key |
| v1.54.6 | write-side state: the skipped subtree's `#pragma exportdef` pushes | replay the subtree's `defSymbols` mutations on a hit |
| v1.55.4 [7] | read-side state: **the descendants' source content itself**, plus DAT FILE blobs | `.dep` manifest revalidated on every hit; instance subtree and descendant symbols replayed so `--map` survives a hit |
| v1.55.4 [8] | read-side state: **which file a logical name reaches**, so one library object shared by two apps embedded the wrong `FILE` blob | resolution context added to the key: the top-level file's directory and the `-I` list |
| v1.55.5 [9] | a payload that depended on compile order, and a `brkSites` list that covered only the object's own region | every sidecar made subtree-scoped; `npm run cache-fuzz` added |
| v1.55.8 [10] | the `.sym` sidecar was read only for `--map`, so a parent compiled above a hit in a build without `-m` stored an incomplete instance subtree | `.sym` carries compiled variants per instance and is replayed on every hit |
| 1.55.13 [11] | **kept `#include` files of descendants (A14), `-U` (N1), the entry's own sidecars (M3), the removed-byte count (A16)** | see §2 and §3 |

The format-9 and format-10 rows are mechanism history, written up in the theory page's bump table; the release numbers come from `git tag --contains` on the commits that bumped them (`fb07fc3`, `02c17fb`).

Most of these are one abstract bug: **a piece of process-global mutable state participates in the compile and the cache contract didn't account for it.**

The resolution-context fix is the exception, and worth separating. Nothing mutable was involved: the missing input was **the question the compiler asks the filesystem**. `OBJ k : "kid"` and `FILE "blob.dat"` are logical names, and the same name reaches different files from different roots. That is not state leaking across a boundary; it is an input that was never modelled as one. It is also the only entry here closed *by construction* rather than by remembering to replay something: two compiles whose resolution context differs can no longer collide.

The 1.55.13 changes (format 11) repeat the earlier shapes. A14 is the A8 mistake again, one level over: an include's text is in its includer's key and in no ancestor's. N1 is the resolution-context mistake again: an input (`-U`) that was set at startup, never mutated, and assumed to be captured elsewhere. A16 is a side effect (a running total) that a skipped compile could not report.

---

## 2. What affects a child binary's bytes

The earlier audit lumped together state that affects compile output with state that affects only `--map` output and state that doesn't cross the child-compile boundary at all. Here is the narrowed list, restricted to **what affects a cached child's compiled bytes** (correctness, not map fidelity).

### 2.1 Inputs the child binary depends on

"In key" means hashed into `computeKey()`. "Validated" means checked beside the key, by the `.dep` manifest, on every hit.

| # | Input | Accounted for today? | Notes |
|---|---|---|---|
| A1 | `srcFile.allPreprocessedLines` (post-`#ifdef`, post-`#include` expansion) | in key | Captures local `#define`/`#undef`/`#ifdef`/`#ifndef`/`#else`/`#elseifdef`/`#elseifndef`/`#endif`/`#error`/`#warn`/`#include` effects via the expanded text. This includes a `#define` redefinition, because the substituted values are already in the text. |
| A2 | OBJ parameter overrides (`OBJ x : "f" \| CONST = N`) | in key | Sorted name:type:value triples |
| A3 | Compiler version | in key | `v:<version>` |
| A4 | `enableDebug` flag | in key | `d:0` or `d:1`; changes bytecode emission |
| A5 | `CACHE_FORMAT_VERSION` | in key | `f:<n>`; force-invalidates on layout change |
| A6 | `context.preProcessorOptions.defSymbols` at the lookup | in key (v1.54.5) | `D:<SYM>`, upper-cased, de-duplicated, sorted. Captures CLI `-D` plus propagated `#pragma exportdef` from any ancestor's preprocess. |
| A7 | DAT FILE bytes (`DAT data byte FILE "blob.bin"`) | validated (v1.55.4) | Loaded from disk at compile time, written into the binary. Not in the key; hashed into the `.dep` manifest and revalidated on every hit (§3). Before v1.55.4 this was unaccounted for, and editing a blob alone served a binary carrying the old bytes with no diagnostic. |
| A8 | Each grandchild's compiled binary | validated (v1.55.4) | See the correction below. This row was wrong from the first draft until v1.55.4. |
| A9 | Shared `DebugData` table state at the moment each `debug()` is compiled | not in key | Affects which `brkCode` index gets baked. Handled on the *output* side via `.dbg` replay and brkSite remap, not the *input* side. |
| A10 | Resolution context: the top-level file's directory and the `-I` search list | in key (v1.55.4) | Decides which file a *logical* name reaches (`OBJ k : "kid"`, `FILE "blob.dat"`), so a child's bytes depend on it even when its own source and overrides are identical. Hashed relative to the cache directory's parent, never as an absolute path. Before v1.55.4 this was unaccounted for: two apps in one project sharing a library object collided in the default cache and the second was served the first's binary. See §5.4. |
| A14 | Files a descendant kept with `#include` | validated (format 11) | An object's own includes are in its key through A1. A *descendant's* are in no ancestor's key, so before format 11 editing a grandchild's include changed only the grandchild's key and the child above it hit with the old bytes. Now `SpinDocument.includedFileSpecs` feeds the `.dep` manifest at the store site (`compileRecursively()`), so editing any include in the subtree is a miss for every ancestor. An include inside an inactive `#ifdef` branch is not listed. Test: `src/tests/CACHE-tests/cacheManifestIntegrity.test.ts`, "A14". |
| N1 | CLI `-U` symbols (`context.preProcessorOptions.undefSymbols`) | in key (format 11) | `U:<SYM>`, upper-cased, de-duplicated, sorted. See the correction below. Test: `cacheManifestIntegrity.test.ts`, "N1". |

#### Correction to the `-U` claim in the old §2.3 (N1)

The old catalog excluded `undefSymbols` with this reasoning: *CLI-only (`-U`), set at startup, never mutated during compile; affects `defSymbols` only by gating which `exportdef` actually pushes, so its effect is fully captured in the resulting `defSymbols`.*

**That is false.** `-U` blocks a `#pragma exportdef` anywhere in the compile (`SpinDocument`, the `exportdef` handling checks `undefSymbols` before pushing). The block happens *inside* the subtree. The key hashes `defSymbols` as it stands at the lookup, which is before the subtree's own exports have been pushed, and the child's own text is the same with and without `-U`. So a warm `-U` build could hit an entry stored without `-U`, and the hit would replay the blocked export onto later siblings through the `.dbg` `subtreeExports` list. The result was a binary a fresh `-U` compile would not produce.

The reasoning looked checked for the same reason A8 did: each half is true (`-U` is never mutated; it does gate pushes) and the conclusion ("fully captured") quietly assumes the gate is visible in a value the key already holds. It is not, so `-U` is now an input in its own right.

#### Correction to row A8 - the assumption that cost four releases

Row A8 read, from the first draft until v1.55.4:

> *Each grandchild's compiled binary | recursive | Captured indirectly: each
> grandchild has its own cache key; correct iff grandchild's own key inputs are
> complete.*

**That is false, and it is the sentence that hid the defect.** The indirection holds only while the grandchild is *visited*, and a grandchild is visited only when its parent **misses**, which is precisely what caching exists to prevent. On a hit the cached binary is spliced in and the whole subtree is skipped, so the grandchild's key is never computed and its change is never noticed.

The invariant the row assumed:

> a parent's key changes when any descendant's bytes change

The invariant that actually existed:

> each object's key covers its own source

**What makes this worth writing down at length:** the row is not a typo. It is a plausible piece of reasoning that is locally true (each grandchild really does have its own key, and that key really is complete) and globally wrong, because it quietly assumes the grandchild gets evaluated. A catalog is exactly where that kind of error becomes invisible: it reads as a checked entry.

**How it is closed (v1.55.4).** Each entry carries a `.dep` manifest listing every file its subtree was built from with a SHA-256 of the contents. A hit re-hashes that list before the entry may be used and misses on any change. The manifest composes recursively: a parent's list spans its whole subtree, so revalidating a parent revalidates everything beneath it without visiting any of it. The manifest is validated *beside* the key, not hashed *into* it. Since format 11 the list also holds every `#include` file the subtree kept (row A14).

**Note the shape of the mistake, because it recurred.** Row B1 below records the v1.54.6 gap: subtree pushes from descendants are not replayed when the subtree is skipped. That is the same short-circuit, one axis over: a skipped subtree cannot report what it contains. It was fixed for `defSymbols` **effects flowing out** and never generalized to **inputs flowing in**. §5.3's conclusion, *capture once at the boundary, replay covers everything below*, is right for effects leaving a subtree and wrong for inputs entering it, and reading it as a general principle is part of how A8 survived review. In v1.55.4 the same short-circuit surfaced twice again, in the `--map` path (row B4). A14 is the same short-circuit again, for `#include` text.

### 2.2 Side effects of a child compile that other compiles read

| # | Side effect | Captured in cache entry today? |
|---|---|---|
| B1 | Pushes onto `context.preProcessorOptions.defSymbols` (from the child's own `#pragma exportdef`) | yes (v1.54.6). The child's own pushes happen when its `SpinDocument` preprocesses, on every hit. The *subtree's* pushes from descendants are stored as `subtreeExports` in the `.dbg` and replayed on a hit; before v1.54.6 they were not, which is the gap that release closed. |
| B2 | Records added to `spin2Parser.debugRawData` (DebugData table) | yes (v1.54.3): the `.dbg` records list, subtree-scoped since format 9 |
| B3 | Symbols stored in `context.objectSymbolStore` | yes (v1.54.2): the `.sym` sidecar. Since format 10 it is read and replayed on every hit, not only when `--map` is requested. |
| B4 | Object hierarchy and per-object symbols consumed by `--map` | yes (v1.55.4): instance subtree and descendant symbols ride in `.sym` and replay on a hit. Previously unaccounted for, and described here as "latent, not correctness-critical"; that was wrong. A hit returned before the child loop, so a hit child's own children were never recorded and its grandchildren's symbols never restored, and the warm `.map` silently lost a level and a set of method listings. Wrong output is not latent. |
| A16 | The subtree's removed-byte count (the listing's `Redundant OBJ bytes removed:` total) | yes (format 11): `removedBytes` in the `.dbg` payload. The total is a running sum over every compiled object. A hit skips the compile, so the store site takes the difference across the child's compile (`compileRecursively()`, `removedBytesMarkAtKey`) and a hit adds it back with `Spin2Parser.addRemovedBytes()` (commit `195ce22`). An entry that lacks the field reads as 0. Tests: `src/tests/OBJ-tests/redundantBytes.test.ts` (uncached, cold and warm listings equal, including a share removed inside a cached child). |

### 2.3 Things explicitly *not* on this list and why

| Considered | Why not on the list |
|---|---|
| `clkMode`, `debugBaud`, `debugPin*` (set in `determine_clock` / `determine_bauds_pins`) | Written into the *top-level* binary only. Children don't include these. Top-level isn't cached. |
| `context.preProcessorOptions.includeFolders` | CLI-only (`-I`), set at startup, never mutated during compile. It affects name resolution, so it **is** in the key (row A10, `I:<path>` in order given). An `#include` is resolved at preprocess time and its content lands in the preprocessed lines (A1), so what the list reaches for an object's own includes is captured twice over. |
| `context.sourceFiles` registry | Mutated by every SpinDocument construction; reads are consistent because SpinDocument is *always* constructed before cache lookup (regardless of hit/miss). |
| Per-compile state: `mainSymbols`, `localSymbols`, `pubConList`, `objImage`, `spinFiles` | Reset at the start of every `compile1`. Doesn't cross compile boundaries. |
| `objImage.brkSites` (added v1.54.4) | Per-compile state; cleared on `objImage.reset()`. Captured into the cache entry at store time, replayed on hit. |
| `--regression`, `--coverage`, pass options (`afterPreprocess`, `afterElementize`, `afterConBlock`) | Today they don't change generated bytecode. Adding any flag that does must add it to the key (A1 to A6, A10, N1). The risk is "adding a flag without adding it to the key"; not a current bug. |

`-U` used to be a row in this table. It moved to §2.1 as N1; see the correction there.

### 2.4 Preprocessor directives that *don't* affect cross-file state

For completeness, the directives that matter only locally and are already captured by A1:

`#define`, `#undef`, `#ifdef`, `#ifndef`, `#elseifdef`, `#elseifndef`, `#else`, `#endif`, `#error`, `#warn`, `#include`. None of these mutate any `context.preProcessorOptions` field. Only `#pragma exportdef` does. (A kept `#include` is local to the preprocess, but its file is an input to every ancestor; that is row A14.)

---

## 3. Is the on-disk shape right?

Today's on-disk shape per cache entry, keyed by SHA-256 hex. The theory page has the full table and the serialized shapes; the roles are:

```text
<key>.bin    the compiled binary; its presence is the last write, and the hit gate
<key>.dep    load-bearing ALWAYS - {path, sha256} for every file the subtree was
             built from, PLUS (format 11) sidecars: the SHA-256 of the exact bytes
             of the .bin, .sym and .dbg. Read BEFORE .bin; the gate on whether the
             entry may be used at all
<key>.sym    load-bearing on every hit (format 10) - the child's own variant, its
             descendants' variants and its instance subtree
<key>.dbg    load-bearing on every hit (since v1.54.6) - DebugData records, brkSites,
             subtree exportdef contributions, and (format 11) removedBytes
<key>.meta   diagnostic JSON, never read by the hit path, never declared
```

### 3.1 What the shape gets right

- **Atomic write order:** sidecars first, `.bin` last. `set()` writes `.sym`, `.dbg`, `.dep`, `.meta`, then `.bin`. The `.bin`'s presence is the hit gate, so a partial write from a `Ctrl-C` mid-suite leaves orphans that don't trigger a hit.
- **Every sidecar is read on a hit.** Earlier drafts listed `.sym` as read only for `--map` and `.dbg` only for `--debug`; both are mandatory on every hit now (a parent stores its own entry from what a hit replays).
- **Per-sidecar format version:** each JSON sidecar carries `cacheFormatVersion` and is rejected on mismatch.
- **Inspectable:** a developer can `cat <key>.meta` to see what's in an entry. The `.sym`, `.dbg` and `.dep` are JSON. The `.bin` is the raw binary.
- **A structural integrity check (M3, format 11).** The `.dep` declares the entry's own sidecars by SHA-256, and `getIfValid()` verifies them (below).

### 3.2 What the shape still gets wrong or makes risky

- **"Remember to declare it" is still a discipline.** A new sidecar has to be written by `set()` and declared in the `.dep`; nothing forces a contributor to do either. `checkDeclaredSidecars()` does fail a `.sym` or `.dbg` that is present but not declared, which catches a stray file but not a forgotten new one, because a new extension is not in the list it checks. The mitigation is still `CACHE_FORMAT_VERSION` plus the rule recorded at the head of `objectCache.ts`.
- **The declaration is not tamper-proofing.** The `.dep` and the sidecars sit in the same directory. An edit that rewrites a sidecar *and* its declaration is accepted. The check catches accident (a swapped or truncated file), not intent.
- **`.meta` is decorative:** it carries useful diagnostic info but the hit path never reads it, so it cannot validate the entry. It is deliberately not declared.
- **No format-version negotiation:** a single number that invalidates everything. Fine for now; ugly if we ever want a per-feature version.

Items earlier drafts listed here and that are now closed: *no manifest says which sidecars an entry consists of*, *a hit path that forgets `.dbg` produces a wrong binary without erroring* (a missing or damaged `.dbg` or `.sym` is now refused), and *no internal cross-checks, so a swap of two entries' `.bin`s fires nothing* (the `.dep` declares the `.bin` hash).

### 3.3 The manifest (M3, punch-list 5d) - done in format 11

Two alternative shapes were considered when this section was first written. **Shape A** was a single-file bundle with internal CRCs; **Shape B** kept the multi-file layout and added a manifest of the entry's sidecars with their content hashes. Shape B shipped, with one difference from the plan: it is not a separate `<key>.json`. The declaration lives in the `.dep` that already existed (`SerializedDepFile.sidecars`), so a hit reads one file to learn both what the entry was built from and what it consists of.

How a hit uses it (`ObjectCache.getIfValid()`, `src/classes/objectCache.ts`):

| Result | Meaning |
|---|---|
| `undefined` (a miss) | the `.dep` is absent, malformed or from another format, any recorded input changed or vanished, or the `.bin` cannot be read |
| `{ corrupt: <file> }` | the inputs are current, but the `.bin`, `.sym` or `.dbg` does not match the declaration (missing, different bytes, or present but not declared), or the `.dep` carries no well-formed declaration |
| `{ binary }` | the entry is current and intact; counted a hit |

A `corrupt` result stops the build, deliberately: recompiling over a damaged cache would hide the damage. The compiler's message is:

```text
Object cache: <sidecar> sidecar does not match its manifest for [<file>] (key=...). Run with --cache-clear to rebuild.
```

Tests: `src/tests/CACHE-tests/cacheManifestIntegrity.test.ts`, "5d". Its cases swap the `.sym` and `.bin` between two entries, damage a `.dbg`'s final field, delete a `.sym` and a `.dbg`, add a `.dbg` the `.dep` does not declare, and remove the `.dep`'s declaration; each expects the message above naming the right sidecar and a recovery by `--cache-clear`.

**What the manifest does not do.** It does not tell you which of two valid entries to prefer, and it does not close the search-order gap of §6. It also does not make format-10 entries usable: a format change moves every key, so older entries become unreachable instead of failing.

An earlier note here said `.dep` "is NOT Shape B" and that adding it did not discharge M3. That was right at v1.55.4, when `.dep` listed inputs only. Format 11 added the second half, and M3 is done. The v1.55.4 observation still holds as history: that release added one sidecar *and* extended the meaning of another, which is the invisible-coupling case §3.2 warns about.

---

## 4. Why "correct by construction" is hard - and the precise boundary

An earlier draft claimed the cache cannot be made correct by construction. That was imprecise. The boundary is drawn exactly below.

### 4.1 What "correct by construction" requires

A system is correct-by-construction with respect to a class of bugs if **incorrect code in that class fails to compile or fails a test that runs unconditionally**. Vigilance, code review, and "remember to update the cache when you add state" do *not* count as correct-by-construction; they're vigilance-by-construction.

For the cache, the class of bugs is:

> **C1.** A new piece of process-global state participates in compilation but isn't accounted for by the cache (input not in the key, side effect not replayed, or both).

> **C2.** An existing piece of state changes meaning (e.g., `subObjectIds` adds a new flag bit) without bumping `CACHE_FORMAT_VERSION`.

> **C3.** A new emission path bakes data into the binary that depends on a shared mutable structure, but the v1.54.4-style remap+patch logic isn't extended to cover it.

### 4.2 The structural reasons we can't fully prevent C1/C2/C3 today

**R1. Compilation has implicit shared mutable state.** `context.preProcessorOptions.defSymbols`, `spin2Parser.debugRawData`, `context.objectSymbolStore`, `objectDistiller.records` are *globals* in the compile world. Any function in the resolver, parser, or preprocessor can read or write them without any type-system or test-system tracking. Adding a new global doesn't require the cache to know about it.

**R2. Implicit dependencies aren't tracked.** A compile reads from `defSymbols` at preprocess time. Nothing in the type system says "this read must contribute to a cache key"; nothing says "you read this, so the cache must invalidate when it changes." This is a *static-analysis* limitation: TypeScript can't see across the read of a mutable global.

**R3. Implicit side effects aren't tracked.** A compile pushes to `defSymbols`. Nothing in the type system says "this push must be captured into the cache entry." Same limitation, from the other direction.

**R4. The cache contract is informal.** There's no `interface CacheContract<T>` that says "if you mutate or read `T`, you must implement these methods to define your cache participation." The contract lives in `objectCache.ts`'s comments and in our heads.

**R5. End-to-end verification exists, but it only sees what a fixture exercises.** An earlier draft said the plan's step 9 (byte-compare the full suite with and without `--cache`) "was never built." It is built now (§4.5): the byte-equivalence regression in `src/tests/CACHE-tests/objectCache.test.ts`, the mutation sweep, the order fuzz and `--cache-verify`. What remains true is the limit of any of them: an input category nobody imagined has no fixture that varies it.
### 4.3 The precise boundary

| Bug class | Can we prevent it by construction *today*? | What it would take |
|---|---|---|
| C1 (new shared state added without cache contract) | **No.** No type-system hook; TypeScript doesn't track mutation of `Context` fields. | Either (a) refactor to eliminate shared mutable state (Option III, multi-quarter) or (b) add a runtime registry + test that asserts every mutable container in `Context` is registered with a cache contract or explicitly opted out (Option II, weeks). Option (b) catches the bug at PR-time test runs, not at compile-time, so it's "correct by test" not "correct by type", but it *is* by-construction in the sense that incorrect code can't merge. |
| C2 (semantic change to a state without format bump) | **No** by type system. **Yes** by test if every consumer's serialization shape is covered by a round-trip test that includes a hash assertion. | Round-trip golden tests. Hash the serialized form of each sidecar's representative inputs; a semantic change shifts the hash and forces a bump. |
| C3 (new emission path bakes shared-table data) | **No** by type system. **Partially** by test: the `--cache-verify` harness catches every C3 it is run against (because the byte-compare differs). | Verification harness is the catch-all here. |
| C4 (cache returns wrong content for any reason: collisions, format drift, instruction changes) | **No** by static analysis. **Yes** by `--cache-verify`: byte-compare every hit against a fresh compile in a CI lane. | Verification harness on every PR. |

**The boundary is at R1.** *Any* mitigation that doesn't eliminate shared mutable state is "vigilance enforced by tests" rather than "correctness enforced by types." That's still very different from "vigilance enforced by humans," which is what we had.

### 4.4 The mitigations, mapped precisely

| Mitigation | Status | Catches | Prevents at test level? | Cost |
|---|---|---|---|---|
| **M1: `--cache-verify` mode + CI lane.** Every cached build is compared against an uncached build; mismatch errors. | **Built** (v1.55.4), in a corrected form (§4.5) | C1, C2, C3, C4: anything that produces a different binary | **Yes**, *if* the suite has coverage for the broken pattern | Small. |
| **M2: Typed `CacheContract<T>` registry.** Every mutable `Context` field implements the interface or is explicitly marked cache-irrelevant. A test asserts the registry covers every such field. | Not started (punch-list 5c) | C1, partial C2 | Yes: the registry test fails on PR if a new field is added without a contract | Medium. ~400 LOC refactor of the four existing contracts + ~50 LOC registry test. |
| **M3: Shape B manifest-per-entry.** The manifest lists the sidecars + content hashes; the hit path validates. | **Done** (format 11, punch-list 5d) | Partial C2, C4 (filesystem corruption, a sidecar swapped between entries, partial writes after recovery) | Yes (a corrupt entry fails the hit) | Small, as estimated. |
| **M4: Round-trip golden tests for every sidecar.** Hash the serialized form for representative inputs; semantic changes shift the hash. | Not started | C2 | Yes | Small. ~50 LOC per sidecar. |
| **M5: Eliminate shared mutable state.** Refactor `defSymbols`, `DebugData`, etc. into per-compile parameters returning explicit deltas. Compile becomes pure. | Not started (punch-list 5g) | C1, C2, C3 (eliminates the entire class) | Yes, and **at type level** | Large. Multi-quarter resolver/parser refactor. |

### 4.5 Recommended mitigation stack

> **Status, v1.55.4: M1 is built, in a corrected form, and its original
> justification did not survive checking.**
>
> The claim this row carried, that M1 "would have caught all five bugs at
> PR-time", was tested and could not be confirmed, on two counts. First,
> coverage: the pre-sprint fixtures reached depth 2 at most, so no harness could
> have exercised the depth-3 tree; someone still had to build that fixture.
> Second, and more fundamental: passive hit-verification compares a hit against
> a fresh compile *of the same source state*, while the staleness class only
> diverges when an un-keyed input changes *between* store and hit. A CI run that
> compiles cold then warm with nothing edited gets a hit that agrees, and passes
> clean while the bug sits there.
>
> What shipped instead, in three parts:
>
> - **`--cache-verify`** (`src/utils/cacheVerify.ts`) is a user-facing flag that
>   compiles once cached and once not, and fails on any difference. The
>   reference compile runs in a **child process**: compilation reads and writes
>   process-global state, so an in-process reference would inherit and perturb
>   the very state the cache is suspected of corrupting.
> - **The mutation sweep** (`src/tests/CACHE-SWEEP-tests/`, `npm run
>   test-cache-sweep`) mutates every input of every fixture tree one at a
>   time and requires byte equality of `.bin` and `.map` against an uncached
>   build. This is the part that makes the staleness class visible, because
>   mutation is what creates the divergence.
> - **`.map` comparison** folded into the existing byte-equivalence harness, so
>   all ten fixtures now compare both artifacts rather than the binary alone.
>
> A measured note on value: run against 1.55.4, the sweep found **nothing**:
> 38 mutation checks across eight configurations, all clean, with the harness
> proven able to fail (disabling the resolution-root fix produced 5/5 detections).
> That is the honest scope of this instrument. It is insurance against the next
> change to cache code, not evidence about this one, and it is structurally
> incapable of finding an input category nobody imagined, which is precisely
> the class that has bitten this project repeatedly. (Those counts are as
> measured at 1.55.4; they were not re-run for the format-11 update.)

**Tier 1 (done in v1.55.4):** M1, in the corrected form described above. Treat its value as regression insurance for the next cache change rather than as validation of the current one; see the measured note. Since v1.55.5 `npm run cache-fuzz` adds the order-independence check (every ordered pair of fixture programs: prime with A, compile B, compare B with its uncached reference).

**Tier 2 (next release window):** M2 + M4. After the next bug we don't catch via the SD suite, the question won't be "what did we miss?"; the registry will tell us. Plus golden tests catch semantic drift in serializers.

**Tier 3 (done in format 11):** M3. It was the cheap one to do while touching the on-disk layout, and format 11 was that occasion.

**Tier 4 (open question):** M5. The right long-term answer if PNut-TS keeps growing. Not justified for short-term correctness.

The combination M1 + M2 + M4 turns the cache from "correct if we remember everything" into "incorrect code can't merge." It's not "correct by types" (R1 prevents that without M5), but it *is* correct-by-CI, which is the strongest practical guarantee for a system with mutable globals.

---

## 5. Open questions, researched

The questions raised after the first pass have been investigated. Findings below. Code is cited by symbol, because line numbers in this page went stale once already.

### 5.1 Order independence and idempotence of `defSymbols` replay - **resolved, safe on the replay path**

**What the code does (`SpinDocument.defineSymbol()`, `src/classes/spinDocument.ts`).** `defineSymbol` takes an optional `lineIdx`. It has two behaviors:

- **Without `lineIdx`** (the `-D` symbols, the exports in `defSymbols`, the built-in preload): a symbol that already exists in the local `preProcSymbols` table is left as it is, with `symbol already exists, add skipped` in the log. This is a set-add, and it is idempotent.
- **With `lineIdx`** (a `#define` written in the source): a symbol that already exists is **redefined**, by GCC's rule (commit `19c414c`; plan item R3). A built-in keeps its value and warns. A presence-only symbol, from `-D` or an export, takes the source value silently. A different value replaces the old one from that line on, with `#define [X] redefined: [old] replaced by [new]` as a warning. The same value is silent.

**The earlier claim was wrong.** This section used to say that `defineSymbol` "is unconditionally idempotent" and that any already-present symbol is "silently skipped". That held until R3. As a statement about `defineSymbol` in general it is false now: a `#define` redefinition with a different value takes the new value and warns, so repeated calls with different values do not collapse into one.

**Why the conclusion survives.** Replay never goes through the `lineIdx` path. A cache hit pushes names onto `defSymbols`; the next `SpinDocument` iterates that list and calls `defineSymbol(name, 1, SA_NUMBER_NO)` with no line index, which is the idempotent form. The names are a set, the values are all `1`, and:

- **Order independence:** the resulting set depends only on the *names* in `defSymbols`, not their order. The key sorts and de-duplicates them (`computeKey()`).
- **Duplicates are harmless:** pushing a name that is already present (a CLI `-D`, a sibling's push) changes nothing.
- **A redefinition is not a cache input of its own.** A `#define` in an object's source changes that object's preprocessed text, which is in the key (A1). A `#define` redefining an *exported* symbol is applied after the export, in the text, and the substituted result is what gets hashed.

**Implication:** the hit path may push the stored `subtreeExports` in any order, with duplicates, and defer de-duplication to the consumers: `for (const sym of subtreeExports) defSymbols.push(sym)` in `compileRecursively()`. The comment there says `defineSymbol is idempotent (verified §5.1 ...)`. Read it as the replay-path form above; it predates R3 and is stale as a general statement.

### 5.2 The "false miss" concern - **not a correctness issue, minor perf issue**

After tracing the constructor → preprocess sequence in `compileRecursively`:

1. Parent SpinDocument constructed → its full preprocess runs to completion → all the parent's `#pragma exportdef`s have pushed before *any* child SpinDocument is created.
2. `compileRecursively(0, parent)` starts → `compile1` parses OBJ blocks → for each child fileSpec, the child loop calls `new SpinDocument(...)`, which runs the child's preprocess (after `sourceFiles.getFile(fileSpec)` finds no existing document).
3. Recursive `compileRecursively(1, child)` runs → cache key computed.

By step 3, `defSymbols` always contains the *complete* parent preprocess result + this child's own preprocess pushes. Source-position of the OBJ block within the parent doesn't matter; OBJ blocks aren't preprocessor directives, so the parent's preprocess is linear and unaffected by where OBJ blocks appear.

**The only corner where the key is over-specified:** a single parent referencing the same child file *twice* with `#pragma exportdef`s between the two references. The child's SpinDocument is deduped via `sourceFiles.getFile(fileSpec)` so its preprocess runs only once (with the first-reference defSymbols state). But by the time `compileRecursively` hits the second reference, the parent's full defSymbols (including post-second-reference pushes) is in scope. The cache key uses that fuller set.

**Consequence:** the same child can produce two cache entries with identical content if a parent's exportdef sequence varies after the OBJ reference. This is a *false miss*: it wastes a compile and a cache slot, and never returns wrong content. **Safe to ignore for correctness; address as a perf optimization later if profiling shows it matters.**

### 5.3 Recursive cache hits and transitive state mutations - **design works, fixture built, conclusion narrowed**

Traced the recursive replay logic on paper:

- At cache STORE for child X: snapshot `defSymbols.length` at cache-key-time (call it `L_X`). After X's full compile (or X's cache-hit replay if X is itself a transitive hit), final length is `L_X_end`. **Stored subtree contribution = `defSymbols.slice(L_X, L_X_end)`.**
- This slice contains:
  - X's children's own `#pragma exportdef` pushes (their preprocesses ran during X's compile1)
  - For any X-grandchild that cache-hit during X's cold compile: that grandchild's *replayed* subtree, which itself transitively includes great-grandchildren's contributions. Because replay pushes onto the same shared `defSymbols`, those pushes are in the slice.
- At cache HIT for X: replay pushes the stored slice. The slice already encodes the full transitive contribution; one push-loop covers all depths.

> **v1.55.4: fixture built, conclusion narrowed.** `TEST/CACHE-fixtures/sgl_*`
> is that fixture and more: depth 3, a DAT singleton reached both directly and
> through two different parents, one object declared twice, a DAT FILE blob, and
> an `#pragma exportdef` whose symbol reaches a depth-2 object and changes its
> bytes (verified by control: the tag is present with the export and absent
> under `-U`).
>
> The conclusion above holds **for effects flowing out of a subtree** and does
> not generalize. Read as a principle it says a boundary capture covers
> everything below it, which is false for **inputs flowing in**, and that
> reading is part of how row A8 survived. Effects out: capture at the boundary.
> Inputs in: revalidate the whole subtree, which is what `.dep` does.

The `-U` control in that fixture note is the same fact as N1: under `-U` the export is blocked and the bytes differ. Before format 11 that difference was visible to an uncached compile and invisible to a warm one.

### 5.4 Resolution context for OBJ children and FILE blobs - **CLOSED in v1.55.4 by keying on it**

`OBJ k : "kid"` and `DAT ... FILE "blob.dat"` are *logical* names. Which file each reaches is decided by the **top-level file's directory** and the `-I` search list, measured, not assumed: a `FILE` name resolves against the top-level file's directory, beating both the process CWD and the directory of the file that contains the directive. (The `locateSpin2File()` and `locateDataFile()` order is in the theory page.)

So a child object's compiled bytes are a function of **(its source, its overrides, the resolution context)**. Through v1.55.3 the cache key carried only the first two.

**The trigger is narrower to describe and far broader to hit than earlier drafts of this section claimed.** This section previously framed it as "same `kid` content at *different paths*," reachable only via deliberate cross-project `--cache-dir` sharing. Both halves were wrong. The real shape is one shared library object at **one** path, reached by two top-level apps:

```text
proj/
  lib/kid.spin2        DAT blob FILE "blob.dat"
  appA/top.spin2  +  appA/blob.dat
  appB/top.spin2  +  appB/blob.dat
```

Built from the project root, both apps share the **default** `.pnut-cache`. `lib/kid.spin2` keys identically for both, so the second app was served the first app's binary, silently, with no flag beyond `-C`. Uncached, each app correctly embeds its own blob; only the cache cross-contaminated.

**How it is closed (v1.55.4).** `computeKey` hashes the resolution context: the top-level file's directory plus the `-I` list, in the order given, since `-I` order decides which of two same-named files wins. Both are expressed **relative to the cache directory's parent**, not as absolute paths. The cache directory is the sharing scope, so that parent is the natural root to measure against, and with the default `.pnut-cache` it *is* the project root. Keying on absolute paths would bake the checkout location into every entry, so the same tree built at two locations or on two machines would share nothing. `CACHE_FORMAT_VERSION` 7 → 8.

This is correct by construction rather than by vigilance: two compiles whose resolution context differs cannot collide, and two whose context matches resolve every logical name identically, so sharing between them is sound.

Regression coverage: `src/tests/CACHE-tests/objectCacheResolutionRoot.test.ts`, four cases: two apps under the default cache dir, the same pair in reverse build order, two roots sharing one explicit `--cache-dir`, and a single-app warm rebuild as the control. Verified red without the fix (the first three fail; the control correctly does not move).

**Residual, honestly stated.** The `FILE` half is reproduced and test-covered. The nested-`OBJ`-under-different-`-I` half is covered by the same mechanism (the `-I` list is in the key) but no reproducer was built for it, so it is covered by construction rather than demonstrated.

**Superseded recommendation.** This section previously recommended documenting cross-directory sharing as "at user discretion" and not fixing in code. That rested on the belief that the trigger required a deliberate non-default setup. It did not, and a documented hazard was the wrong disposition for a silent wrong binary reachable with `-C` alone.

### 5.5 `--regression` / `--coverage` flag effects on bytecode - **currently no impact, future risk**

Verified by code reading: `--regression` (`reportOptions.regressionTesting`) and `--coverage` (`reportOptions.coverageTesting`) gate diagnostic output and logging only. Neither path modifies `objImage` or `objectData` bytes today, so they don't need to be in the cache key.

**Future risk:** if `--coverage` is ever wired to actually emit instrumentation into the binary (an instruction-counting opcode, a trace marker, etc.), it must be added to the cache key. A fixture that compiles with that flag under `--cache-verify` would catch the divergence; the typed-contract registry (M2, not started) would force the contributor to think about it. As §4.5 records, the harness only catches what a fixture varies, so the flag has to be varied by one.

Tracking this here as a written reminder so any future PR touching `reportOptions` triggers a re-read of this section.

### 5.6 Are there inputs we still haven't catalogued? - **walked again at format 11; one addition (N1) and one correction**

Re-walked the whole compile path looking for state reads not in §2.1's list:

| Read site | Source of read | In §2.1? |
|---|---|---|
| `srcFile.allPreprocessedLines` | A1 | yes |
| `overrideSymbolTable` (parameters from parent's OBJ block) | A2 | yes |
| `context.compilerVersion` | A3 | yes |
| `context.compileOptions.enableDebug` | A4 | yes |
| `context.preProcessorOptions.defSymbols` (at SpinDocument construction) | A6 | yes |
| `context.preProcessorOptions.undefSymbols` (checked by `#pragma exportdef`) | N1 | yes (added in format 11; the earlier table omitted it) |
| `loadFileAsUint8Array` (DAT FILE) | A7 | yes |
| `SpinDocument.includedFileSpecs` (each kept `#include`) | A14 | yes |
| Each child file's `getOffsetAndLengthForFile` (via childImages) | A8 | yes (recursive) |
| `debugRawData.injectRecord` (debug records) | A9 | yes (replay) |
| `context.runEnvironment.developerModeEnabled` | none | audited, safe |
| `context.libraryFolder`, `extensionFolder` | none | audited, safe |
| `libraryDir()` (`src/utils/files.ts`) | resolution | audited; see below |

**`developerModeEnabled` audit:** one read in `spinResolver.ts`, on the block-memo record (`isVerified`). It decides whether a memoized block is re-verified, not what bytes it holds. Safe.

**`libraryFolder` / `extensionFolder` audit:** `libraryFolder` is set in `context.ts` and has no reader under `src/classes`. `extensionFolder` is read in `externalFiles.ts` to load the interpreter, debugger, clock-setter and flash-loader objects, which are used only at top-level binary assembly. Children don't touch them. Safe, because the top level isn't cached. (An earlier draft pointed at `spin2Parser.ts:637-640`; that location no longer holds this code.)

**`libraryDir()` audit:** the built-in library directory *is* part of name resolution: `locateSpin2File()` and `locateDataFile()` search it after the current directory and before the `-I` folders. It is not in the key and does not need to be, because a file reached through it is hashed into the manifest like any other. It does belong to the open gap in §6: a file that later appears in an earlier location in the search order is not detected.

Catalog stands, with N1 and A14 added.

---

## 6. Where to next

> **Format 11 status.** The mitigation stack is largely spent. **M1 is built**
> (§4.5): the byte-equivalence harness that compares every fixture's cached
> output against an uncached compile (`.bin` *and* `.map`), the user-facing
> `--cache-verify` flag, the mutation sweep (`npm run test-cache-sweep`) and the
> order fuzz (`npm run cache-fuzz`). **M3 is built in full** (§3.3): the `.dep`
> manifest lists the subtree's source inputs, and since format 11 it also declares
> and hashes the entry's own sidecars. **M2 (typed contracts) and M4 (golden
> serializer tests) remain unstarted.**
>
> The lesson this document records still stands and should not be softened: every
> defect catalogued here, including v1.55.4's, reached a release, and each
> was found by a user's project rather than by our own tests. What changed in 1.55.4
> is that the lane which would have caught them now exists. It has not yet caught
> anything, because it was built after the fact: run against 1.55.4 the sweep
> found zero defects across 38 checks and 8 configurations. That is insurance for
> the *next* cache change, not validation of this one, and it was proved able to
> fail before it was trusted (disabling the resolution-root fix produces 5/5
> detections).

Remaining work, in recommended order:

1. **M2: typed `CacheContract<T>` registry.** Punch-list item 5c.
2. **M4: golden serializer tests** for each sidecar's on-disk form.
3. **The search-order gap**, below.

M3, the sidecar-integrity manifest, used to be the third item. It shipped in format 11 (punch-list 5d).

### The residual gap, stated narrowly

§5.4 is closed for the case it was written about: the resolution root and the `-I` list are now in the key, so *changing* either produces a different entry. What remains open is narrower, and it is worth naming precisely rather than restating the closed case. The manifest records the absolute path each input **resolved to at store time** and re-validates by re-reading that path. So if the search list is unchanged but a file later appears at a *higher-precedence location within it*, the same logical name now resolves to a different file, while the recorded path still exists, still hashes the same, and still validates clean. The key is unchanged because the search list is unchanged. Resolution is not re-run at hit time.

**Since format 11 the gap also covers `#include`.** The manifest now lists the kept `#include` files of a descendant, again as resolved absolute paths. A file that appears earlier in the `-I` list (or in the including file's folder, in the order `locateIncludeFile()` tries them) than the one a descendant's include resolved to at store time is not noticed by an ancestor's hit. The descendant's *own* key does not help, because the descendant is skipped. An `#include` in the cached object's *own* source is not part of the gap: the key hashes the post-preprocessor text, so a different file reached by that name changes the key.

Closing it means re-running name resolution during validation and comparing the result against the recorded path, not merely re-hashing that path. The manifest's current shape (resolved paths, with no record of the logical name that produced them) cannot support that, so the fix is a manifest change and a format bump. It is **not fixed**.

---

## 7. Known limit: capacity errors

*(Arbiter ruling, 2026-12-03: documented, not fixed.)*

A cache hit adds only its own image to `childImages` (the OBJ data buffer). A cold compile adds every compiled child's image, descendants included, each as it finishes. A hit's image already embeds its descendants, so the same tree can hold more bytes in `childImages` cold than warm.

The consequence is at the 24 MB OBJ data limit (`OBJ_LIMIT`, `0x1800000`, `src/classes/spinResolver.ts`). Above it, a cold build stops at `OBJ data exceeds 24576k limit (m691)`, where a warm build continues and reaches the hub-size error (`Program requirement exceeds 512KB hub RAM by N bytes`, `ComposeRam()` in `src/classes/spin2Parser.ts`) instead. **Both refuse a program that cannot fit in the 512 KB hub; only which error prints differs.** No wrong binary results.

`prepareHitReplay()` closes the part it can: a hit whose own image would cross the limit is not served, and the child is compiled from source so the error is the cold one. It cannot close this case, because the number it would have to compare against is the cold build's running total, which a hit never computes. Closing it would need a per-subtree byte bound stored in the cache entry. It is not fixed. The same limit, from the mechanism side, is in the theory page's [Known limit: capacity errors](../internals/Object-Cache-Theory-of-Operations.md#known-limit-capacity-errors).

---

This document gets updated as we research more, particularly section 5.

## How to Contribute

This is a project supporting our P2 Development Community. Please feel free to contribute to this project. You can contribute in the following ways:

- File **Feature Requests** or **Issues** (describing things you are seeing while using our code) at the [Project Issue Tracking Page](https://github.com/ironsheep/PNut-TS/issues)
- Fork this repo and then add your code to it. Finally, create a Pull Request to contribute your code back to this repository for inclusion with the projects code. See [Preparing a pull request](../../BUILD-RUN.md#preparing-a-pull-request)

---

> If you find this kind of written explanation useful, helpful I would be honored by your helping me out for a couple of :coffee:'s or :pizza: slices -or- you can support my efforts by contributing at my Patreon site!
>
> [![coffee](https://www.buymeacoffee.com/assets/img/custom_images/black_img.png)](https://www.buymeacoffee.com/ironsheep) &nbsp;&nbsp; -OR- &nbsp;&nbsp; [![Patreon](../images/patreon.png)](https://www.patreon.com/IronSheep?fan_landing=true)[Patreon.com/IronSheep](https://www.patreon.com/IronSheep?fan_landing=true)

---

## Disclaimer and Legal

Parallax, Propeller Spin, and the Parallax and Propeller Hat logos are trademarks of Parallax Inc., dba Parallax Semiconductor

---

## License

Licensed under the MIT License.

Follow these links for more information:

### [Copyright](../../copyright) | [License](../../LICENSE)

[maintenance-shield]: https://img.shields.io/badge/maintainer-stephen%40ironsheep%2ebiz-blue.svg?style=for-the-badge

[license-shield]: https://img.shields.io/badge/License-MIT-yellow.svg

[Release-shield]: https://img.shields.io/github/release/ironsheep/PNut-TS/all.svg

[Issues-shield]: https://img.shields.io/github/issues/ironsheep/PNut-TS.svg
