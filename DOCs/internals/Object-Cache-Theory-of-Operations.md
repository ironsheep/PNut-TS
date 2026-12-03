# PNut-TS - Object Cache Theory of Operations
A joint project between Chip Gracey and Stephen M Moraco.

![Project Maintenance][maintenance-shield]

[![License][license-shield]](../../LICENSE)

[![Release][Release-shield]](https://github.com/ironsheep/PNut-TS/releases)

[![GitHub issues][Issues-shield]](https://github.com/ironsheep/PNut-TS/issues)

On this page you'll learn how the persistent object cache keys, stores, validates and replays a compiled child object, and why a hit is safe to use in place of a compile. Every claim names the routine it comes from; this page cites symbols rather than line numbers, because line numbers drift.

## Table of Contents

On this Page:

- [Overview](#overview) - what the cache is and when it runs
- [Command-line surface](#command-line-surface) - the four options
- [Content addressing: what the key hashes](#content-addressing-what-the-key-hashes) - the inputs, in hashed order
- [The on-disk entry](#the-on-disk-entry) - the five files and their shapes
- [`CACHE_FORMAT_VERSION`](#cache_format_version) - the version, the bump table, and why every sidecar is subtree-scoped
- [The dependency manifest](#the-dependency-manifest) - what a hit is validated against
- [The hit path](#the-hit-path) - validation, the lookup contract, and what a hit replays
- [`--cache-verify`](#--cache-verify) - proving a cached build matches an uncached one
- [Known boundary](#known-boundary) - what validation does not catch
- [Known limit: capacity errors](#known-limit-capacity-errors) - where a warm build and a cold build report differently
- [How to Contribute](#how-to-contribute)

Additional pages:

- [Theory of Operations](Theory-of-Operations.md) - the compile flow the cache short-circuits
- [Object Distiller Theory of Operations](Distiller-Theory-of-Operations.md) - the removed-byte total a hit carries
- [MAP file format](MAP-File-Format.md) - what a hit's replayed instances rebuild
- [PNut-TS documentation index](../README.md) - the rest of the documentation

## Overview

The object cache is a persistent, content-addressed store of compiled child
objects. When a build re-compiles an object tree whose lower levels have not
changed, the cache returns each unchanged child's compiled binary, plus the
side effects that child's compile would have had on shared compiler state,
instead of compiling it again.

The cache is **opt-in**. Nothing is read from or written to it unless `-C` /
`--cache` (or `--cache-verify`, which implies it) is on the command line. A
build without those flags behaves exactly as it did before the cache existed:
`ObjectCache` is constructed with `enabled = false` (the `Compiler`
constructor, `src/classes/compiler.ts`), and every `ObjectCache` entry point
returns early on that flag (`src/classes/objectCache.ts`: `get()`,
`getIfValid()`, `getLayoutPayload()`, `getDebugInfo()`, `getManifest()`,
`set()`).

Only child objects are cacheable. The top-level object is never keyed and never
stored; the recursion gate in `Compiler.compileRecursively()` is `depth > 0`.

This document describes the mechanism with `CACHE_FORMAT_VERSION` 11.

## Command-line surface

Four options, declared together in `runCompile()` in `src/pnut-ts.ts`:

| Option | Effect |
|---|---|
| `-C`, `--cache` | Enable the object compilation cache |
| `--cache-dir <dir>` | Use `<dir>` instead of the default |
| `--cache-clear` | Remove the cache directory before compiling |
| `--cache-verify` | Also compile without the cache and fail if the results differ (implies `--cache`) |

The default directory is `.pnut-cache` (`compileOptions.cacheDir` in the
`Context` constructor, `src/utils/context.ts`), resolved against the process
working directory: `ObjectCache` calls `path.resolve()` on whatever it is
handed and creates the directory when enabled (the `ObjectCache` constructor).
So the default places the cache in the directory the compile was launched from,
not next to the source. A directory that cannot be created, cleared or written
is reported as `Unable to create|clear|write cache directory [path]: <code>`
with exit 1 (`CacheDirectoryError`), not as a stack trace.

`--cache-verify` sets `cache` as well as `cacheVerify`, because verifying a
build that was not cached would compare a build to itself (`runCompile()`).

`--cache-clear` runs at CLI-parse time, not at compile time (`runCompile()`,
through `ObjectCache.clearCacheDir()`). It therefore works when no source file
is given at all. Clearing reports `Cleared object cache: <dir>` when a
directory was removed, and a verbose-only `Cache directory not present, nothing
to clear: <dir>` when there was none.

At the end of a cached compile the counters are reported as
`Object cache: N hit(s), M miss(es) (<path>)` (`Compiler.logCacheStats()`).

## Content addressing: what the key hashes

A cache key is the hex SHA-256 digest of a fixed sequence of inputs
(`ObjectCache.computeKey()`, `src/classes/objectCache.ts`). The inputs are
declared as `CacheKeyInputs` and are supplied at the one call site in the
compiler (`Compiler.compileRecursively()`).

Everything hashed, in the order it is hashed:

1. **The child's preprocessed source lines.** Each line's text followed by a
   newline. These are post-preprocessor, so the content of every `#include` the
   child itself kept and the outcome of every `#ifdef` is already folded in.
2. **The OBJ parameter overrides**, sorted by name, as
   `name:type:value`. Sorting removes declaration order from the
   key; the values themselves stay significant.
3. **The compiler version** as `v:<version>`, taken from
   `context.compilerVersion`, which is the CLI's own version string.
4. **`--debug`** as `d:0` or `d:1`.
5. **The cache format version** as `f:<n>`.
6. **The active preprocessor symbol set** as `D:<SYMBOL>` per symbol,
   upper-cased, deduplicated and sorted. This is
   `context.preProcessorOptions.defSymbols` at the moment of lookup, which
   carries both CLI `-D` definitions and anything an ancestor propagated with
   `#pragma exportdef`.
7. **The CLI `-U` symbols** as `U:<SYMBOL>` per symbol, upper-cased,
   deduplicated and sorted (`context.preProcessorOptions.undefSymbols`). A `-U`
   stops a `#pragma exportdef` anywhere in the compile, so it changes what a
   subtree hands to its siblings while the child's own text, and the `D:` set
   at its lookup, can be identical with and without it. Before format 11 a
   warm `-U` build hit an entry stored without it.
8. **The resolution root** as `r:<scoped path>`.
9. **The `-I` include folders** as `I:<scoped path>` each, **in the order
   given** and never sorted, because that order decides which of
   two same-named files wins.

### Why the resolution root is part of identity

The resolution root is the **top-level** file's directory, not the directory of
the object being keyed. The compiler passes `this.srcFile.dirName`
(`Compiler.compileRecursively()`), where `this.srcFile` is the top file
(`Compiler.Compile()`).

That is the root because it is what name resolution actually uses.
`context.currentFolder` is set to the top-level document's directory
(`runCompile()`), and both kinds of logical name resolve from there:

- an `OBJ` name goes through `locateSpin2File()`, which tries
  `currentFolder` first, then the built-in library directory, then the `-I`
  folders in order (`src/utils/files.ts`), called from
  `SpinFiles.addObjFile()` (`src/classes/spinFiles.ts`);
- a `DAT ... FILE` name goes through `locateDataFile()` with the same
  `currentFolder` as its working directory, then the library directory, then the
  `-I` folders in order (`src/utils/files.ts`), called from the `DatFile`
  constructor (`src/classes/spinFiles.ts`).

(An `#include` name resolves differently: `locateIncludeFile()` tries the `-I`
folders first, then the including file's own folder. See
[Theory-of-Operations.md](Theory-of-Operations.md) Phase 2.4.)

So the same library object, with byte-identical source and identical overrides,
legitimately compiles to *different bytes* for two different applications: each
application's `DAT ... FILE "defaults.dat"` resolves under that application's
own directory, and those blob bytes are written into the object's binary.
Without the resolution root in the key, the second application is served the
first application's binary.

### `scopedPath()` - why keys are relative

Both the resolution root and each include folder are passed through
`scopedPath()` before hashing (`src/classes/objectCache.ts`):

```ts
private scopedPath(absPath: string): string {
  const scopeRoot = path.dirname(this.cacheDir);
  const rel = path.relative(scopeRoot, path.resolve(absPath));
  return rel.split(path.sep).join('/');
}
```

The path is expressed **relative to the cache directory's parent**, with
separators normalized to `/`. The cache directory is the sharing scope, so its
parent is the root the members of that scope are measured against: with the
default `.pnut-cache`, that parent is the project root, and `proj/appA` hashes
as `appA`.

Hashing the absolute path instead would bake the checkout location into every
key, so the same tree built at two locations - or on two machines sharing a
cache directory - would share nothing. Normalizing the separator lets a key
computed on Windows match one computed on Linux.

### The rule for adding a compile option

Any option that can change a child object's bytes must be folded into
`computeKey()` **and** the format version must be bumped. That rule is recorded
at the head of the source (the comment at the top of
`src/classes/objectCache.ts`); today the options it covers are `enableDebug`,
`defSymbols`, `undefSymbols` and the resolution context.

## The on-disk entry

One entry is five files in the cache directory, all named for the key
(`ObjectCache.set()` and the `*Path()` helpers in
`src/classes/objectCache.ts`):

| File | Contents | Required on a hit |
|---|---|---|
| `<key>.bin` | The compiled child binary, raw | Yes - its presence is the hit gate |
| `<key>.sym` | The layout payload: the child's own compiled variant, its descendants' compiled variants, and its instance subtree | Yes, on every hit |
| `<key>.dbg` | The hit-replay payload: debug records, `brkCode` write sites, subtree `exportdef` contributions, and the subtree's removed bytes | Yes, on every hit |
| `<key>.dep` | The dependency manifest, and the declaration of the entry's own sidecars | Yes - validation reads it first |
| `<key>.meta` | Human-readable JSON diagnostic | No, never read by the hit path, never declared |

They are written sidecars-first and **binary last** (`ObjectCache.set()`
writes `.sym`, `.dbg`, `.dep`, `.meta`, then `.bin`), so an interrupted run
cannot leave a `.bin` without its companions. Every payload is serialized before
anything is written, so the `.dep` can declare the hash of the exact bytes each
sidecar receives while the write order stays as it was.

### Serialized shapes

Every sidecar but `.bin` is JSON and every one of them carries
`cacheFormatVersion`; a reader that finds a different value returns `undefined`
and the entry is treated as absent (`getLayoutPayload()`, `getDebugInfo()`,
`readDepFile()`).

**`.dep`** - `SerializedDepFile`:

```ts
interface SerializedDepFile {
  cacheFormatVersion: number;
  entries: ManifestEntry[];        // { path: string; hash: string }
  sidecars?: SidecarDeclaration;   // { bin: string; sym?: string; dbg?: string }
}
```

`ManifestEntry` is a resolved **absolute** path and the SHA-256 of that file's
raw bytes, hex. `sidecars` is the SHA-256 of the exact bytes `set()` wrote for
the `.bin`, and for the `.sym` and `.dbg` when it wrote them (the compiler
always writes both). `sidecars` is required in format 11: a `.dep` without a
well-formed declaration is reported as corrupt, because it can only have been
edited by hand. `.meta` is diagnostic and is never declared.

**`.sym`** - `SerializedSymFile` (`src/classes/objectCache.ts`):

```ts
interface SerializedSymFile {
  cacheFormatVersion: number;
  symbols: SerializedSymbol[];                     // this child's own user symbols
  own?: { f: string; z: [string, number][]; w: number };  // this child's own VAR facts
  variants?: SerializedVariant[];                  // its DESCENDANTS' compiled variants
  instances?: CachedInstance[];                    // its instance subtree
}

interface SerializedVariant {
  f: string;                  // source file name
  s: SerializedSymbol[];      // user symbols
  z: [string, number][];      // VAR symbol name -> bytes occupied
  w: number;                  // own VAR block size
}
```

A **variant** is what one compile of one object produced: its user symbols, the
size of each VAR symbol, and its own VAR block size. The last two are not
recoverable from the symbols - a VAR symbol's value holds only its offset - so
they are captured where the compile computes them. Variants are stored per
compile, not per source file: two declarations of one file with different
overrides can place the same label at different offsets, and each instance has
to keep the offsets its own compile produced. The `variants` list is
deduplicated by content, so identical compiles of one object store one copy.
`own` and `symbols` together are the child's own variant.

`SerializedSymbol` is deliberately terse: `n` name, `t` type
(`eElementType`), `v` value, `i` present only when the symbol is inline. A
`bigint` value is tagged as `{ $b: "<decimal>" }` so the round trip is lossless.

`CachedInstance` (`src/classes/objectCache.ts`) records one object
instance inside the subtree:

```ts
interface CachedInstance {
  relativeParent: number;      // -1 = a direct child of the subtree root
  childPosition: number;       // position in the parent's OBJ block
  sourceFileName: string;
  overrides: CachedOverride[];
  elementCount: number;        // header slots the declaration takes: [count], or 1
  isArray: boolean;            // declared with brackets
  variant: number;             // index into the entry's variants
}
```

It is self-contained rather than index-based on purpose: a source **name**
rather than a source-file index (indices are registration order and need not
match on a later run), and a parent counted **from the subtree root** rather
than an absolute instance id (the subtree lands at a different offset in every
compile that reuses it). An array declaration `d[3]` compiles its object once,
so it is one `CachedInstance` with `elementCount` 3.

`CachedOverride` is `{ name, value: string, isFloat }`. The value
is a string because the sidecar is JSON and JSON has no `bigint`; it holds the
override's unsigned 32-bit pattern (a float's IEEE-754 bits), and `isFloat` says
which it is.

**`.dbg`** - `SerializedDbgFile`:

```ts
interface SerializedDbgFile {
  cacheFormatVersion: number;
  records: SerializedDbgRecord[];   // { i: origIndex, b: base64 record bytes }
  brkSites: SerializedBrkSite[];    // { o: offset, k: 0 spin | 1 pasm, i: origIndex }
  subtreeExports: string[];
  removedBytes?: number;            // the subtree's share of the distiller's removed bytes
}
```

`removedBytes` is the difference in the distiller's running total across this
child's compile, descendants included (`Compiler.compileRecursively()` marks
`spin2Parser.removedBytes` on the way in and subtracts on the way out). It is
what keeps the listing's `Redundant OBJ bytes removed:` line the same warm as
cold: a hit adds the stored share back with `Spin2Parser.addRemovedBytes()`.
`getDebugInfo()` reads an absent or non-positive value as 0. See
[Distiller-Theory-of-Operations.md](Distiller-Theory-of-Operations.md).

**`.meta`** - `CacheMetadata`, written pretty-printed:
source file name, serialized overrides, compiler version, `enableDebug`, format
version, a `Date.now()` timestamp, binary size and symbol count. It exists to be
read by a human staring at a cache directory.

## `CACHE_FORMAT_VERSION`

```ts
export const CACHE_FORMAT_VERSION = 11;
```

`src/classes/objectCache.ts`.

It is hashed into every key (`computeKey()`, `f:<n>`) *and* stamped into every JSON sidecar.
Bumping it therefore changes every key, which makes every existing entry
unreachable rather than merely suspect: an entry written by an older format is
never found, never validated and never served. Old `.bin` files linger until
`--cache-clear` removes the directory, but they cannot be hit.

That is the property to reach for when a defect is found in what the cache
stores or how it keys. Entries poisoned by the old behavior self-invalidate on
upgrade; users do not have to be told to run `--cache-clear`.

The most recent bumps:

| Version | What it was for |
|---|---|
| 6 | The `.dbg` sidecar gained `subtreeExports`, so a hit replays the `#pragma exportdef` symbols its skipped subtree would have pushed. |
| 7 | The `.dep` dependency manifest was added, so a hit revalidates every file its subtree was built from. |
| 8 | The resolution root and the `-I` list joined the key, and `CachedInstance` gained `overrides`. |
| 9 | The `.dbg` sidecar became subtree-scoped in both halves - its record set is folded up from descendants rather than derived from a `debugRawData` count delta, and its `brkSites` now cover the descendants embedded in the stored `.bin` as well as the object's own region. |
| 10 | The `.sym` sidecar carries compiled variants per instance instead of symbols per source file, `CachedInstance` gained `elementCount`, `isArray` and `variant`, and the sidecar became required and replayed on every hit. Before, a hit replayed its instances and symbols only when a `.map` was being written, so a parent compiled above that hit in a build without `-m` stored an instance subtree missing the hit's descendants, and a later `-m` build that hit the parent wrote an incomplete map. Override `isFloat` was also always recorded false. |
| 11 | One bump for four changes. The `.dep` manifest lists every file a source in the subtree kept with `#include` (before, editing a grandchild's include changed only the grandchild's key, and the child above it hit and served the old bytes). `-U` symbols joined the key as `U:`. The `.dep` declares the SHA-256 of the entry's own `.bin`, `.sym` and `.dbg`, so a sidecar swapped in from another entry or damaged is refused instead of served. The `.dbg` payload carries `removedBytes`. A format-10 entry has no include list and no declaration, so under its old key it would be served stale or refused as corrupt; a new key makes it unreachable instead. |

### Every sidecar is subtree-scoped

An entry's `.bin` holds the object's own image **and its descendants'**, so
every sidecar beside it has to describe the same span. As of format 9 they all
do: `.dep`, `.sym` (the instance list and every variant in it), the `.dbg`
record set and the `.dbg` brkSites. Format 11 keeps that for the two things it
added. The `.dep` manifest lists the `#include` files of the whole subtree, not
only the object's own, and the `.dbg` `removedBytes` is the whole subtree's
share, not the object's alone. The **declaration** the `.dep` carries is
subtree-scoped by construction: it hashes the very bytes of the sidecars that
describe that subtree. A new sidecar must be built that way, and declared in
the `.dep`, or it re-opens a defect class that has now cost two releases.

Both members of that class shipped in v1.55.5 and were the same mistake wearing
different clothes:

- **A delta over shared mutable state that other subtrees also write.** The
  record set was captured as a `debugRawData` count delta. `injectRecord`
  deduplicates - it returns the existing index without growing the table - so a
  record an earlier *sibling* had already contributed was invisible to the
  capture. The stored payload became a function of compile ORDER while the key
  stayed a function of content: one key, two payloads, and whichever compile ran
  first won.
- **A payload captured at own-object scope.** `brkSites` covered only the
  object's own region while the `.bin` carried its descendants' relocated code,
  so on a hit the descendants' `brkCode` bytes were never re-patched and a
  nested `debug()` pointed at another object's record. This one keeps the
  binary's SIZE intact, so only byte comparison against an uncached build
  catches it.

The instrument for both is `npm run cache-fuzz` (`scripts/cache-order-fuzz.sh`):
it primes a cache with program A, compiles B, and compares B against its
uncached reference for every ordered pair. It needs no model of the cache, which
is why it found the second defect unaided. **Run it after any change here.**

## The dependency manifest

This is the heart of the correctness story, and it is the part that is *not*
in the key.

A child's cache key covers its own preprocessed source and nothing below it.
The bytes of its `OBJ` descendants are embedded in its binary but appear
nowhere in that key, and on a hit the whole subtree is skipped - so a
descendant never gets the chance to report that it changed. The manifest is
what closes that gap.

### What one manifest holds

Every input file the cached subtree was built from: the object's own source,
every file that source kept with `#include` (nested includes too), its
`DAT ... FILE` blobs, and, recursively, everything its `OBJ` children were
built from. Each entry is a resolved absolute path and the SHA-256 of that
file's raw bytes (`manifestEntryFor()` and `hashBytes()`,
`src/classes/objectCache.ts`).

The `#include` files are listed because an object's own key already contains
the text of its own includes (the key hashes the post-preprocessor lines) but
no parent's key contains a child's. Before format 11, editing a grandchild's
include left the child above it hitting with the old bytes.
`SpinDocument.includedFileSpecs` lists the resolved path of every include the
document kept, nested ones included, in the order read; an include inside an
inactive `#ifdef` branch is not listed, and a file included twice is listed
twice and hashed once.

### Content hash, not mtime

The fingerprint is the file's contents, not its modification time or size. A
fresh checkout, a CI job and a container bind-mount all rewrite mtimes without
changing a byte - so an mtime comparison produces spurious misses. Worse, the
opposite error is possible too, and a false *match* here is a silently wrong
binary, which is the exact failure this mechanism exists to end. The reasoning
is recorded on the `ManifestEntry` type itself (`src/classes/objectCache.ts`).

### How the manifest composes

On a **miss**, after the object has compiled (`Compiler.compileRecursively()`):

```ts
const descendantManifests = this.subtreeManifests.splice(manifestMarkAtKey);
const blobEntries: ManifestEntry[] = datFileList.map((datFile) => manifestEntryFor(datFile.fileSpec));
const includeEntries: ManifestEntry[] = [...new Set(srcFile.includedFileSpecs)].map(manifestEntryFor);
const subtreeManifest: ManifestEntry[] = mergeManifests(...descendantManifests, [manifestEntryFor(srcFile.fileSpec)], includeEntries, blobEntries);
```

That is `{self} + the file's #include files + embedded DAT FILE blobs + the union
of every child's manifest`. `subtreeManifests` is a shared accumulator: a child
marks its length on the way in, its descendants push onto it on the way out, and
the child splices exactly its own subtree's contribution back off.
`mergeManifests()` (`src/classes/objectCache.ts`) keeps one entry per resolved
path and sorts by path, so a diamond that reaches one file through two
parents costs one entry, not two.

The fold runs whether or not the object is cacheable, so a depth-0 top level
still consumes its children's entries instead of leaving them dangling on the
accumulator; only `depth > 0` pushes its own result upward.

A `DAT ... FILE` blob that has since been deleted is deliberately **not**
tolerated: `manifestEntryFor` throws on an unreadable file, and that propagates
as a compile error. Silently omitting it would produce an entry that later
validates clean against an input that no longer exists.

On a **hit**, the manifest is read from the `.dep` sidecar and pushed upward
unchanged (`Compiler.compileRecursively()`):

```ts
const cachedManifest = this.objectCache.getManifest(cacheKey);
this.subtreeManifests.push(cachedManifest ?? []);
```

It does not need rechecking: it was validated as the *condition* of this hit, so
it is current by construction. Skipping this step would make the parent's
manifest cover only the children that compiled fresh, reintroducing the same
blind spot one level up.

### The manifest is validated, not hashed

The manifest is **not** an input to `computeKey()`. Folding it into the key
would mean the key changes whenever any file in the subtree changes - which
sounds equivalent but is not: the key would then have to be computed *after*
the subtree was walked, which is the walk the cache exists to avoid. Instead the
key identifies the entry and the manifest is checked beside it, at the moment
of lookup.

## The hit path

`ObjectCache.getIfValid()` is the only way a binary leaves the cache during a
compile. It answers two different questions, and gives each its own result
(`CacheLookup`, `src/classes/objectCache.ts`):

| Result | Meaning | What the compiler does |
|---|---|---|
| `undefined` | A **miss**: the entry's inputs changed, or there is no `.bin` | Counted a miss; compiles the child from source |
| `{ corrupt: <file> }` | The inputs are current but a file does not match what the `.dep` declares | Counted as neither; the build stops |
| `{ binary }` | The entry is current **and** intact | Counted a hit; the compiler replays it |

**Are the inputs current?** `getIfValid()` reads the `.dep` and, for every
recorded entry, re-reads that path and re-hashes its bytes
(`manifestIsCurrent()`). Validation runs **before** the lookup so an entry whose
inputs have changed is accounted a miss, which is what it is, since the caller
is about to compile. Keeping the counting here rather than in the compiler
keeps the hit/miss statistics truthful without the compiler touching the
counters. It is a miss when:

- the `.dep` is absent, malformed, or stamped with another format version
  (`readDepFile()`);
- any recorded path is gone or unreadable;
- any recorded hash differs from what the file holds now;
- the `.bin` cannot be read (an interrupted first store: `set()` writes the
  `.dep` before the `.bin`).

Each of those is a case where the entry cannot be *proved* still right, and an
unprovable entry is not one to serve.

**Is the entry intact?** Only after the inputs check out. The `.bin` is read
once and its bytes hashed against the `.dep`'s `sidecars.bin`; then
`checkDeclaredSidecars()` does the same for the `.sym` and `.dbg`. A declared
sidecar that is missing or whose bytes differ fails, and so does a `.sym` or
`.dbg` that is present but **not** declared (it was not written by the `set()`
that wrote this entry). A `.dep` with no well-formed declaration fails as
`.dep`. That is not a changed input: it is a damaged or spliced cache, and
recompiling over it would hide the damage, so the compiler refuses the build:

```
Object cache: <.bin|.sym|.dbg|.dep> sidecar does not match its manifest for [<file>] (key=...). Run with --cache-clear to rebuild.
```

`ObjectCache.verifySidecars()` runs the same sidecar check on its own.

### Why validating at the point of hit covers the whole subtree

Because a parent's manifest spans its entire subtree, re-hashing it at the
parent revalidates every descendant without visiting any of them. Editing a file
three levels down invalidates the entry of every ancestor above it in the same
pass, in one flat loop over one list - there is no separate recursive descent,
and no recursive descent is possible at that moment, because the whole point of
the hit is that the subtree is not being walked.

### What a hit replays instead of compiling

A hit returns before the child-object loop in `compileRecursively`, so
everything the skipped compile would have done to shared state has to be put
back from the sidecars. The part that can cross a capacity limit runs first, in
`Compiler.prepareHitReplay()`, before the hit changes anything else:

1. **The `.dbg` sidecar is mandatory.** It is read by `getDebugInfo()`. If it
   cannot be parsed, or carries another format version, the build stops with
   `Object cache: missing or invalid .dbg sidecar for [<file>] (key=...). Run
   with --cache-clear to rebuild.` It is load-bearing on every hit, `--debug`
   or not, because of step 3. A `.dbg` that is missing or whose bytes differ
   from the `.dep`'s declaration never gets this far: `getIfValid()` has
   already refused it with the `sidecar does not match its manifest` message
   above, so that message is the one a missing or damaged sidecar produces.
2. **The `.sym` sidecar is mandatory too**, read by `getLayoutPayload()` before
   anything is replayed. A `.sym` that parses wrongly stops the build with
   `Object cache: missing or invalid .sym sidecar for [<file>] (key=...). Run
   with --cache-clear to rebuild.` (a missing or damaged one is refused first,
   as in step 1). It is load-bearing on every hit, `-m` or not: a parent
   compiling above this hit stores its own entry from what is replayed here.
3. **Debug records and `brkCode` sites**, only when `--debug` is on. Each
   recorded record's bytes are re-injected into the freshly built `DebugData`
   table, which returns a *new* index; every recorded `brkSite` in the cached
   binary is then patched from its original index to the new one
   (`patchBrkSite()`, `src/classes/objectCache.ts`). A `brkSite` whose
   `origIndex` has no record throws with the same `--cache-clear` guidance. If
   any patch changed a byte, the Spin object checksum is recomputed
   (`recomputeChildChecksum()`), because the loader rejects an image whose byte
   sum is non-zero.
4. **A hit that would cross a capacity limit is not served.** If injecting the
   records overflows the DEBUG table, or the image would not fit in the OBJ data
   (`objectFileOffset + length + 62 > obj_limit`, the cold path's `m691` or
   `m490` check, for an image that is not a duplicate of one already placed),
   `prepareHitReplay()` puts the DEBUG table back and returns `undefined`, and
   the child is compiled from source instead. That compile reports the error
   with the file, line and code an uncached build reports; raised from the
   replay it named whichever file had compiled last.

Then, with the hit accepted (`Compiler.compileRecursively()`):

5. **Subtree `exportdef` symbols replay** onto
   `context.preProcessorOptions.defSymbols`, so later siblings preprocess
   against the same symbol set a cold compile would have given them.
6. **The removed-byte share is added back** with `addRemovedBytes()`
   (`removedBytes` from the `.dbg`, 0 for an entry that lacks it).
7. **The binary is spliced into `childImages`**, after being offered to
   `findDuplicateChild()`, so a cached image dedupes against an already-placed
   identical one exactly as a freshly compiled image would.
8. **The child's own variant and its instance subtree are replayed**: each
   replayed instance carries its element count, array flag, overrides and the
   variant its compile produced, with relative parents re-based onto the
   current recursion point. Without this a hit would silently flatten the
   hierarchy in the `.map` and lose every descendant's symbols.
9. **The manifest is handed upward**, as described above.

The store side is the mirror image (`compileRecursively()`, before
`objectCache.set()`): the subtree's debug records, `brkSite` list, `defSymbols`
slice, `removedBytes` share and instance slice are captured from the same
accumulators, each instance with the variant its own compile or replay attached.
A variant is captured at the compile that produced it, never read back by source
file, so a stored payload does not depend on which other objects compiled first.

## `--cache-verify`

Verification compiles the same source twice - once with the cache, once
without - and compares what the two builds produced.

Two structural decisions make the comparison meaningful, and both are in
`src/utils/cacheVerify.ts`.

**The reference compile runs in a child process** (`captureReference()`):

```ts
const args = referenceArgs(process.argv.slice(2));
const result = spawnSync(process.execPath, [process.argv[1], ...args], { encoding: 'utf8' });
```

The reason the cache is hard in the first place is that compilation reads and
writes process-global state: the preprocessor symbol set, the debug record
table, the object image. A reference compile run inside this process would
inherit that state and then perturb it, so it could differ from a real compile
for reasons having nothing to do with the cache. A separate process starts from
nothing.

`referenceArgs()` strips exactly the cache flags - `-C`,
`--cache`, `--cache-clear`, `--cache-verify`, and `--cache-dir` with its value
in either spelling - and carries everything else through untouched. A reference
built under different include paths, defines or debug settings would differ for
reasons that are not the cache's fault.

**The reference compile runs first** (`runCompile()` in `src/pnut-ts.ts`). `-o`
renames only the binary; the listing, map and object file keep their derived
names (`outputFilespecs()`, `src/utils/outputFilespecs.ts`). A reference compile therefore cannot be
redirected somewhere harmless - it necessarily writes over the same paths. So it
runs first, its outputs are read into memory as a `VerifySnapshot`, and the real
cached compile then overwrites them normally. What is compared is that snapshot
against what the cached build finally left on disk.

The snapshot holds the binary and, when `-m` is on, the map text with the
`Generated:` line filtered out - the one line two identical compiles may
legitimately differ on (`readMapWithoutStamp()`).

### Messages and exit behavior

If the reference compile itself fails, nothing is compared:

```
--cache-verify: the uncached reference compile failed, so nothing could be verified.
```

followed by the child's stderr (`captureReference()`). `pnut-ts` returns exit
code 1 without running the cached compile at all (`runCompile()`).

On agreement (`verifyAgainstReference()`):

```
Object cache verified: output matches an uncached build
```

emitted as a progress message, and the build finishes normally.

On disagreement:

```
Object cache VERIFICATION FAILED — a cached build did not reproduce the uncached result:
  - <problem>
  Rebuild with --cache-clear to recover, and please report this: a cache hit served content a fresh compile would not have produced.
```

Each `<problem>` names the artifact that disagreed and, for the binary, what
differs: `binary differs — same size (N bytes), first difference at byte K`
(1-based, as `cmp` counts), `binary differs — cached N bytes, uncached M bytes`,
`the cached build produced no binary, the uncached one produced N bytes`,
`map differs from the uncached build`, or `the cached build produced no map, the
uncached one did`. The compile's own outputs are left in place; `pnut-ts` returns
exit code 1 (`runCompile()`).

## Known boundary

The manifest records the file that name resolution reached **at store time**,
as a resolved absolute path, and validation re-reads exactly that path
(`manifestEntryFor()` and `manifestIsCurrent()`, `src/classes/objectCache.ts`).
Validation does not re-run name resolution.

So there is a case validation does not catch: a logical name that would resolve
to a *different file* on a later build. If a file appears at a
higher-precedence location in the search order - the top-level directory, the
library directory, or an earlier `-I` folder - while the previously resolved
file stays on disk unchanged, a fresh compile would pick up the new file, but
the recorded path still hashes clean and the entry is served. The logical names
in question are the `OBJ` names and `DAT ... FILE` names of the cached subtree,
and, since format 11, the `#include` names inside its **descendants**. An
`#include` in the cached object's *own* source is covered by the key, which
hashes the post-preprocessor text: a different file reached by that name
changes the text and so the key.

The `-I` list and the resolution root are themselves in the key
(`computeKey()`), so *changing the search list* is
covered - that changes every key. What is not covered is the search list
staying the same while its contents change such that resolution would land
somewhere new.

This case is open. Closing it would mean re-running resolution for each
recorded logical name at validation time, which the manifest's current shape
(resolved paths, with no record of the logical name that produced them) cannot
support.

## Known limit: capacity errors

Both a warm and a cold build refuse a program that cannot fit, and they refuse
it for the same reason, but which error prints can differ once the OBJ data
passes 24 MB (`OBJ_LIMIT`, `0x1800000`, `src/classes/spinResolver.ts`).

A cold compile adds every compiled child's image to `childImages` (the OBJ data
buffer), descendants included, each as it finishes. A cache hit adds only its
own image, which already embeds its descendants (`Compiler.compileRecursively()`,
the hit path). So the same tree can hold more bytes in `childImages` cold than
warm. Above 24 MB of OBJ data a cold build stops at
`OBJ data exceeds 24576k limit (m691)`, where a warm build continues and reaches
the hub-size error (`Program requirement exceeds 512KB hub RAM by N bytes`,
`ComposeRam()` in `src/classes/spin2Parser.ts`) instead. A program that cannot
fit in the 512 KB hub is refused either way; only the message differs.

`prepareHitReplay()` closes the part it can: a hit whose own image would cross
the limit is not served, and the child is compiled from source so the error is
the cold one (step 4 of "What a hit replays"). It cannot close this one, because
the number it would have to compare against is the cold build's total, which a
hit never computes. Fixing it would need a per-subtree byte bound stored in the
cache entry. It is not fixed.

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

