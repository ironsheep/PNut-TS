/** @format */

// Persistent object cache for avoiding recompilation of identical child objects.
// Content-addressed storage. The key is the SHA-256 of, in order:
//   preprocessed_source + overrides + compiler_version + enable_debug
//   + cache_format_version + defSymbols (v1.54.5) + undefSymbols (-U, format 11)
//   + resolution context (v1.55.4)
// "Resolution context" is the top-level file's directory plus the ordered -I
// list, stored relative to the cache directory's parent (see scopedPath). It is
// part of the key because a `DAT ... FILE` name resolves against the top-level
// file's directory, so one library object legitimately compiles to different
// bytes for two different applications in the same project.
// computeKey() is the authority on this list — if you add an input there, update
// this comment in the same edit.
//
// On-disk layout per entry (key = SHA-256 hex):
//   <key>.bin  — compiled child binary (load-bearing)
//   <key>.sym  — serialized user symbols for map file generation (load-bearing,
//                read only when writeMapFile is enabled)
//   <key>.dbg  — serialized debug records this child references + the in-binary
//                brkCode write sites that need relocation on hit (load-bearing
//                whenever the cached .bin contains BRK opcodes; only ever
//                produced when --debug was on at store time)
//   <key>.meta — human-readable JSON diagnostic (optional, never required by
//                the hit path)
//   <key>.dep  — dependency manifest: {resolvedPath, contentHash} for EVERY
//                source file in this child's whole subtree, every file those
//                sources kept with `#include`, plus every file it embeds with
//                `DAT ... FILE` (load-bearing; read and re-validated BEFORE the
//                .bin is handed back). It is validated beside the key, never
//                hashed into it. This is what makes a cache hit safe to prune
//                the recursion with: the entry vouches for its descendants,
//                which are never visited on a hit.
//                Since format 11 it also declares the entry's own sidecars:
//                `sidecars: { bin, sym?, dbg? }`, the SHA-256 of the exact
//                bytes set() wrote. A hit whose .bin, .sym or .dbg does not
//                match that declaration -- or a .sym/.dbg present but not
//                declared -- is CORRUPTION and fails loudly; it is never served
//                and never silently recompiled. .meta is not declared.
//
// Why .dbg exists: each debug() call bakes a brkCode (an index into the
// compile's shared DebugData table) into the child's binary. The actual
// records — format strings + on-device debugger commands — live only in that
// table, which is rebuilt from scratch every compile.
//
// Two failure modes the .dbg sidecar guards against:
//   1. Records assumed-but-missing. A cached child's brkCode bytes point at
//      indices that, in a fresh compile, hold whatever records the new
//      compile happened to emit. Without restoring this child's records,
//      runtime debug() reads the wrong format string.
//   2. Records present but at different indices. Even when records replay on
//      hit, the shared table state at replay time differs from the original
//      compile (different siblings preceded this child), so injectRecord
//      assigns different absolute indices than the brkCodes baked in the
//      cached .bin reference. v1.54.3 missed this — assumed indices would
//      line up because dedup walks match. They only line up when the same
//      siblings precede in the same order.
//
// .dbg therefore captures BOTH:
//   - For every unique brkCode this child references in its binary, the raw
//     record bytes from the original compile. (Includes records this child
//     dedup'd against siblings — those bytes are needed to re-derive the
//     "right" index in the new compile.)
//   - The exact byte/bit positions in the cached .bin where each brkCode
//     value was baked, so we can patch them to the new index injectRecord
//     returns at replay time.
//
// IMPORTANT: any compile option that can change a child object's bytes MUST be
// folded into computeKey(). Today that means enableDebug, defSymbols (the
// propagated `#pragma exportdef` + CLI `-D` symbol set), undefSymbols (CLI
// `-U`, which blocks an exportdef in the subtree), and the resolution context
// (top-level directory + -I list). If you add a new flag that affects
// code generation (e.g. an optimization level), add it to CacheKeyInputs and
// hash it in computeKey, AND bump CACHE_FORMAT_VERSION.
//
// Why defSymbols matters: a child's own `preprocessedLines` is post-#ifdef
// expansion, so it captures the effect of any preprocessor symbol the CHILD's
// source gates on. But the child's compiled binary also embeds its
// grandchildren's bytes (compile_obj_blocks), and those grandchildren's
// preprocessedLines depend on whatever symbols the parent exportdef'd. A
// child whose source has no #ifdef on the propagated symbols will have
// identical preprocessedLines across two different parent contexts — but
// different embedded grandchild bytes. Without defSymbols in the key, the
// cache returns one parent's binary into another parent's compile, with
// silently wrong embedded grandchildren. v1.54.4 missed this case.

'use strict';

import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { SymbolEntry, SymbolTable } from './symbolTable';
import { eElementType } from './types';
import { TextLine } from './textLine';
import { BrkSite } from './objectImage';

/**
 * Cache format version. Bump whenever:
 *  - the on-disk layout changes (new sidecar file, removed field, etc.)
 *  - the symbol serialization shape changes
 *  - a new compile option is folded into the key
 *
 * Bumping this invalidates every existing cache entry by changing every key.
 * Old <key>.bin files become unreachable and are cleaned by --cache-clear.
 */
export const CACHE_FORMAT_VERSION = 11;
// v11 (2026-12-03), one bump for four changes:
//  - the .dep manifest lists every file a source in the subtree kept with
//    `#include`. Before, editing a grandchild's include changed only the
//    grandchild's key; the child above it hit and served the old bytes.
//  - `-U` symbols are hashed into the key (`U:`). A -U that blocks a
//    grandchild's `#pragma exportdef` changes what its siblings compile to,
//    but a warm -U build hit the entry stored without it.
//  - the .dep declares the entry's own sidecars (hash of .bin, .sym, .dbg).
//    A .sym or .dbg swapped in from another entry, or damaged, was served.
//  - the .dbg payload carries `removedBytes` (the distiller's share).
// The bump is load-bearing: a format-10 entry has no include list and no
// sidecar declaration, so under its old key it would be served stale or
// refused as corrupt. A new key makes it unreachable instead.
// v10 (2026-09-16): the .sym sidecar carries every compiled variant in the
// subtree — raw symbols, VAR symbol sizes and own VAR size — attached to the
// instance that compiled it, replacing per-source-file descendant symbols; each
// cached instance gains its element count and whether it was declared as an
// array. The sidecar is now required and replayed on EVERY hit. Before, a hit
// replayed instances and symbols only when a map was being written, so a parent
// stored above a hit in a build without -m recorded an instance subtree missing
// the hit's descendants, and a later -m build that hit that parent wrote an
// incomplete map. Override `isFloat` was also always false. The bump is
// load-bearing: those entries are keyed identically to good ones.
// v9 (2026-08-30): the .dbg record set is now folded up from descendants rather
// than derived from a debugRawData count delta. The delta could not see a
// record an earlier sibling had already contributed — injectRecord dedups and
// does not grow the table — so an entry's payload depended on compile ORDER
// while its key depended only on content. Two compiles produced two different
// payloads under one key (measured: 45 records vs 50, same key), and a build
// that hit the short one emitted a binary a clean compile never produces.
// The bump is load-bearing: poisoned v8 entries are keyed identically to good
// ones, so nothing but a format change can evict them from a user's cache.

export interface CacheStats {
  hits: number;
  misses: number;
}

export interface CacheMetadata {
  source: string;
  overrides: string;
  compilerVersion: string;
  enableDebug: boolean;
  cacheFormatVersion: number;
  timestamp: number;
  binarySize: number;
  symbolCount: number;
}

export interface CacheKeyInputs {
  preprocessedLines: TextLine[];
  overrides: SymbolTable | undefined;
  compilerVersion: string;
  enableDebug: boolean;
  /**
   * Snapshot of `context.preProcessorOptions.defSymbols` at the moment this
   * child's cache lookup happens. Captures CLI `-D` flags AND any symbols
   * propagated to descendants via the parent's `#pragma exportdef`. Hashed
   * sorted+deduped so order/duplication doesn't perturb the key.
   */
  defSymbols: string[];
  /**
   * The CLI `-U` symbols. A `-U` stops a `#pragma exportdef` anywhere in the
   * compile, so it changes what a subtree hands to its siblings and what its
   * own descendants compile to -- while this child's own preprocessed text,
   * and `defSymbols` at the moment of its lookup, can be identical with and
   * without it. Hashed sorted and deduplicated, like `defSymbols`. Absent is
   * the same as empty.
   */
  undefSymbols?: string[];
  /**
   * Absolute directory of the TOP-LEVEL source file — the root every logical
   * name resolves against. Not this object's own directory.
   */
  resolutionRoot: string;
  /**
   * The `-I` search list, in the order given. Order is significant: it decides
   * which of two same-named files wins, so this is hashed as given, never
   * sorted.
   */
  includeFolders: string[];
}

/**
 * One input file a cached subtree was built from, and what it contained at
 * store time.
 *
 * `path` is the resolved absolute path; `hash` is SHA-256 of the raw bytes.
 * Content rather than mtime: a fresh checkout, a CI job and a container
 * bind-mount all rewrite mtimes without changing a byte, and a false MATCH
 * here is a silently wrong binary — the exact failure this mechanism exists
 * to end.
 */
export interface ManifestEntry {
  path: string;
  hash: string;
}

/**
 * The sidecars an entry was stored with: SHA-256 hex of the exact bytes set()
 * wrote for each. `bin` is always declared; `sym` and `dbg` are declared
 * exactly when set() wrote them (the compiler always writes both; a direct
 * set() may omit either). `.meta` is diagnostic only and never declared.
 */
interface SidecarDeclaration {
  bin: string;
  sym?: string;
  dbg?: string;
}

interface SerializedDepFile {
  cacheFormatVersion: number;
  entries: ManifestEntry[];
  /** Required in format 11; a .dep without it can only have been hand-edited. */
  sidecars?: SidecarDeclaration;
}

/** A cache file whose bytes are checked against the entry's declaration. */
export type CacheSidecar = '.bin' | '.sym' | '.dbg' | '.dep';

/**
 * What a hit-path lookup found.
 *  - `{ binary }`: the entry is current and every sidecar matches its
 *    declaration. Counted as a hit.
 *  - `{ corrupt }`: the entry's inputs are current, but the named file does
 *    not match the declaration (or `.dep` declares nothing). Counted as
 *    neither; the caller must refuse the build.
 * A miss -- a changed input, or no `.bin` -- is `undefined`, not a result.
 */
export type CacheLookup = { binary: Uint8Array; corrupt?: undefined } | { corrupt: CacheSidecar; binary?: undefined };

export interface CacheStoreOptions {
  metadata?: CacheMetadata;
  symbols?: SymbolEntry[];
  /**
   * Debug-record/brkSite payload for the .dbg sidecar. Pass `undefined` to
   * skip writing .dbg (e.g. non-debug compiles). Pass an empty `records` and
   * empty `brkSites` to write a sidecar that records "this child has no debug
   * footprint" — that's the unambiguous-not-corrupted signal on later hits.
   */
  debugInfo?: DebugInfo;
  /**
   * Every source input in this child's subtree — its own file, its
   * `DAT ... FILE` blobs, and, recursively, everything its OBJ children were
   * built from. Written to the `.dep` sidecar and re-checked on every hit.
   */
  manifest?: ManifestEntry[];
  /**
   * The instance subtree this child's compile produced. Replayed on a hit so
   * the .map keeps every level — without it a hit silently flattens the
   * hierarchy, which is the same short-circuit that caused the staleness this
   * cache format exists to fix, one axis over.
   */
  instances?: CachedInstance[];
  /** This object's own VAR facts, stored beside `symbols`. */
  ownVar?: CachedVarFacts & { sourceFileName: string };
  /**
   * Distinct compiled variants of the DESCENDANTS in this subtree, referenced
   * by `CachedInstance.variant`. A hit never compiles these objects, so what
   * each compile produced has to be captured when it ran.
   */
  variants?: CachedVariant[];
}

/**
 * Hit-replay payload for one cached child object — everything we need to
 * restore the world-state mutations the child's compile would have produced
 * if it weren't cache-hit. Three pieces, all in one sidecar (.dbg) because
 * they share the same lifecycle: written at store, read at hit, replayed
 * onto shared global state before the cached binary is spliced in.
 *
 * 1. `records` — every DebugData record the child's binary references (its
 *    own contributions PLUS records it dedup'd against earlier siblings in
 *    the original compile). Each entry pairs the original index baked in
 *    the binary with the raw record bytes; on hit the bytes re-inject into
 *    the shared table and the original index becomes the lookup key in the
 *    brkCode remap.
 *
 * 2. `brkSites` — every byte/bit position in the cached .bin where a
 *    non-zero brkCode value was baked. On hit, each site's brkCode field
 *    is patched to the new index injectRecord returned for that origIndex.
 *
 * 3. `subtreeExports` — symbols this child's *subtree* (its descendants'
 *    preprocesses) pushed onto `context.preProcessorOptions.defSymbols`.
 *    Captured as the slice from "after this child's preprocess" to "after
 *    this child's full compile." On hit, replay onto defSymbols so
 *    subsequent siblings preprocess against the same world they would have
 *    seen under a fresh compile. v1.54.6's specific fix.
 *
 * Despite the type name, this payload is no longer "just debug." Renamed
 * to `HitReplayInfo` would be clearer but requires touching too many call
 * sites; keeping `DebugInfo` for now and documenting here that it covers
 * the full hit-replay surface.
 */
export interface DebugInfo {
  records: { origIndex: number; bytes: Uint8Array }[];
  brkSites: BrkSite[];
  /** Symbols this child's subtree pushed via #pragma exportdef during cold
   *  compile. Empty when the subtree had no exportdef contribution. */
  subtreeExports: string[];
  /** Bytes the object distiller removed while compiling this child and its
   *  descendants (the child's share of the listing's "Redundant OBJ bytes
   *  removed"). Added back to the running total on a hit. Absent in entries
   *  written before the field existed, and read as 0. */
  removedBytes?: number;
}

/** Compact serialized form of a SymbolEntry. Field names kept short to
 *  minimize on-disk size; bigint values are tagged so round-trip is lossless. */
interface SerializedSymbol {
  n: string; // name
  t: number; // type (eElementType)
  v: string | { $b: string }; // value: plain string OR bigint-as-decimal-string
  i?: 1; // isInline (omitted when false)
}

/**
 * One object instance inside a cached subtree, stored so the map can be
 * rebuilt after a hit skips the compile that would have recorded it.
 *
 * Deliberately self-contained rather than index-based: `sourceFileName` not a
 * source-file index (indices are registration order and need not match on a
 * later run), and `relativeParent` counted from the subtree root rather than
 * an absolute instance id (the subtree lands at a different offset in every
 * compile that reuses it).
 */
/**
 * One OBJ parameter override, as carried through the cache.
 *
 * `value` is a STRING here while `ConstantOverride.value` is `bigint | string`,
 * because the sidecar is plain JSON and JSON cannot represent a bigint. The
 * map prints these, so the round-trip only has to preserve what a reader sees.
 */
export interface CachedOverride {
  name: string;
  value: string;
  isFloat: boolean;
}

export interface CachedInstance {
  relativeParent: number; // -1 = a direct child of the subtree root
  childPosition: number;
  sourceFileName: string;
  /**
   * Overrides this instance was declared with.
   *
   * Carried because the map names them, and a hit never revisits the OBJ block
   * that declared them. Without this a warm build would print an empty
   * Overrides column where a cold build prints values — a warm/cold divergence
   * of exactly the kind this release exists to remove.
   */
  overrides: CachedOverride[];
  /** Header slots the declaration takes (the `[count]`, or 1). */
  elementCount: number;
  /** Declared with brackets. */
  isArray: boolean;
  /** Index into the entry's `variants`: what this declaration's compile produced. */
  variant: number;
}

/** VAR facts of one compile that its symbol values cannot carry. */
export interface CachedVarFacts {
  /** VAR symbol name -> bytes occupied. */
  varSizes: [string, number][];
  /** Own VAR block size. */
  ownVarBytes: number;
}

/** One compile of one object, as a cache entry carries it. */
export interface CachedVariant extends CachedVarFacts {
  sourceFileName: string;
  symbols: SymbolEntry[];
}

/** Everything a hit replays for the object layout. */
export interface CachedLayoutPayload {
  own: CachedVariant;
  variants: CachedVariant[];
  instances: CachedInstance[];
}

interface SerializedVariant {
  f: string;
  s: SerializedSymbol[];
  z: [string, number][];
  w: number;
}

interface SerializedSymFile {
  cacheFormatVersion: number;
  /** This object's own user symbols. */
  symbols: SerializedSymbol[];
  /** This object's own VAR facts. */
  own?: { f: string; z: [string, number][]; w: number };
  /**
   * Compiled variants of every DESCENDANT, deduplicated by content. These are
   * objects a hit never visits; same short-circuit as the bytes and the
   * structure — a skipped subtree cannot report what it contains, so it has to
   * be captured when it is compiled.
   */
  variants?: SerializedVariant[];
  /** Instance subtree; each entry names its variant. */
  instances?: CachedInstance[];
}

interface SerializedDbgRecord {
  i: number; // origIndex (1-based DebugData entry index from original compile)
  b: string; // base64-encoded record bytes (including trailing 0 terminator)
}

interface SerializedBrkSite {
  o: number; // offset in the cached .bin
  k: 0 | 1; // 0 = spin (1 byte), 1 = pasm (9-bit field at bits 9-16 of long)
  i: number; // origIndex baked into the binary
}

interface SerializedDbgFile {
  cacheFormatVersion: number;
  records: SerializedDbgRecord[];
  brkSites: SerializedBrkSite[];
  /** Symbols the child's subtree pushed via #pragma exportdef during cold
   *  compile (v1.54.6+). Replayed onto `context.preProcessorOptions.defSymbols`
   *  on cache hit. Always present in v1.54.6+ entries (may be empty array). */
  subtreeExports: string[];
  /** The child subtree's share of the distiller's removed bytes. Absent in
   *  hand-written or older files; read as 0. */
  removedBytes?: number;
}

/**
 * The cache directory could not be created, cleared or written. The message is
 * complete as it stands -- it names the directory and the system error code --
 * so the command line reports it as is, with no source position in front.
 */
export class CacheDirectoryError extends Error {
  constructor(action: 'create' | 'clear' | 'write', directory: string, cause: unknown) {
    super(`Unable to ${action} cache directory [${directory}]: ${CacheDirectoryError.reason(cause)}`);
    this.name = 'CacheDirectoryError';
  }

  private static reason(cause: unknown): string {
    const code: unknown = (cause as NodeJS.ErrnoException | undefined)?.code;
    if (typeof code === 'string' && code.length > 0) {
      return code;
    }
    return cause instanceof Error ? cause.message : String(cause);
  }
}

export class ObjectCache {
  private cacheDir: string;
  private enabled: boolean;
  private _hits: number = 0;
  private _misses: number = 0;

  constructor(enabled: boolean, cacheDir: string = '.pnut-cache') {
    this.enabled = enabled;
    this.cacheDir = path.resolve(cacheDir);
    if (enabled && !fs.existsSync(this.cacheDir)) {
      this.makeCacheDir();
    }
  }

  /**
   * Create the cache directory and any missing parents, one level at a time.
   *
   * Not `mkdirSync(dir, { recursive: true })`: under a filesystem such as
   * /proc, where mkdir fails with ENOENT on a parent that exists, Node's
   * recursive mkdir retries forever and the compile hangs. Creating each
   * missing level ourselves turns that into the ordinary create error.
   */
  private makeCacheDir(): void {
    const missing: string[] = [];
    let dir = this.cacheDir;
    while (!fs.existsSync(dir)) {
      missing.unshift(dir);
      const parent = path.dirname(dir);
      if (parent === dir) {
        break;
      }
      dir = parent;
    }
    try {
      for (const level of missing) {
        try {
          fs.mkdirSync(level);
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== 'EEXIST') {
            throw error;
          }
        }
      }
    } catch (error) {
      throw new CacheDirectoryError('create', this.cacheDir, error);
    }
  }

  private writeCacheFile(filespec: string, content: string | Uint8Array): void {
    try {
      fs.writeFileSync(filespec, content);
    } catch (error) {
      throw new CacheDirectoryError('write', this.cacheDir, error);
    }
  }

  /** Compute cache key from all inputs that affect the compiled binary. */
  /**
   * A path expressed relative to the cache directory's parent.
   *
   * The cache directory IS the sharing scope, so that parent is the natural
   * root to measure against — with the default `.pnut-cache` it is the project
   * root, and `proj/appA` hashes as `appA`. Deliberately NOT the absolute
   * path: that would bake the checkout location into every key, so the same
   * tree built at two locations, or on two machines, would share nothing.
   * Separators are normalized so a key computed on Windows matches one
   * computed on Linux.
   */
  private scopedPath(absPath: string): string {
    const scopeRoot = path.dirname(this.cacheDir);
    const rel = path.relative(scopeRoot, path.resolve(absPath));
    return rel.split(path.sep).join('/');
  }

  computeKey(inputs: CacheKeyInputs): string {
    const hash = crypto.createHash('sha256');
    // Preprocessed source lines (transitively captures all #include content)
    for (const line of inputs.preprocessedLines) {
      hash.update(line.text);
      hash.update('\n');
    }
    // Sorted parameter overrides
    if (inputs.overrides) {
      const entries = inputs.overrides.allSymbols.slice().sort((a, b) => a.name.localeCompare(b.name));
      for (const sym of entries) {
        hash.update(`${sym.name}:${sym.type}:${sym.value}`);
      }
    }
    // Compile inputs that change generated bytecode
    hash.update(`v:${inputs.compilerVersion}`);
    hash.update(`d:${inputs.enableDebug ? 1 : 0}`);
    hash.update(`f:${CACHE_FORMAT_VERSION}`);
    // Active preprocessor symbol set. Sorted+deduped: order in defSymbols is
    // an artifact of insertion sequence and shouldn't perturb the key, but
    // membership absolutely must. Without this, a child whose own source has
    // no #ifdef on a propagated symbol would key-collide across parents that
    // exportdef different symbols, even though the child's grandchildren may
    // have compiled to different bytes under those propagated symbols and
    // gotten embedded into the cached child binary.
    const sortedDefs = [...new Set(inputs.defSymbols.map((s) => s.toUpperCase()))].sort();
    for (const sym of sortedDefs) {
      hash.update(`D:${sym}`);
    }
    // CLI -U symbols, the same way. A -U blocks an exportdef anywhere in the
    // subtree, so a warm -U build that hit an entry stored without it replayed
    // the blocked export onto the siblings (N1).
    const sortedUndefs = [...new Set((inputs.undefSymbols ?? []).map((s) => s.toUpperCase()))].sort();
    for (const sym of sortedUndefs) {
      hash.update(`U:${sym}`);
    }
    // Resolution context. Which file a logical name reaches — `OBJ k : "kid"`,
    // or the `"blob.dat"` of a `DAT ... FILE` — is decided by the TOP-LEVEL
    // file's directory and the -I search list, not by this object's own
    // source. So two apps in one project can share a library object whose
    // source AND overrides are identical while legitimately needing different
    // embedded bytes, because each app's FILE blob resolves under its own
    // directory. Without this, the second app is served the first app's
    // binary, silently. Reproduced with plain `-C` and the default cache dir.
    hash.update(`r:${this.scopedPath(inputs.resolutionRoot)}`);
    for (const folder of inputs.includeFolders) {
      hash.update(`I:${this.scopedPath(folder)}`);
    }
    return hash.digest('hex');
  }

  /** Retrieve a cached binary by key. Returns undefined on miss. */
  get(key: string): Uint8Array | undefined {
    if (!this.enabled) return undefined;
    const binPath = this.binPath(key);
    if (fs.existsSync(binPath)) {
      this._hits++;
      return new Uint8Array(fs.readFileSync(binPath));
    }
    this._misses++;
    return undefined;
  }

  /**
   * The object-layout payload recorded with this entry: this object's own
   * variant, its descendants' variants and its instance subtree. Replayed on
   * every hit. Returns undefined when the sidecar is absent, malformed or from
   * another format version — which the hit path treats as a corrupt entry.
   */
  getLayoutPayload(key: string): CachedLayoutPayload | undefined {
    if (!this.enabled) return undefined;
    const symPath = this.symPath(key);
    if (!fs.existsSync(symPath)) return undefined;
    try {
      const parsed = JSON.parse(fs.readFileSync(symPath, 'utf8')) as SerializedSymFile;
      if (parsed.cacheFormatVersion !== CACHE_FORMAT_VERSION) return undefined;
      if (!Array.isArray(parsed.symbols) || parsed.own === undefined || !Array.isArray(parsed.variants) || !Array.isArray(parsed.instances)) {
        return undefined;
      }
      const variants = parsed.variants.map(deserializeVariant);
      for (const instance of parsed.instances) {
        if (!Number.isInteger(instance.variant) || instance.variant < 0 || instance.variant >= variants.length) return undefined;
      }
      return {
        own: deserializeVariant({ f: parsed.own.f, s: parsed.symbols, z: parsed.own.z, w: parsed.own.w }),
        variants,
        instances: parsed.instances
      };
    } catch {
      return undefined;
    }
  }

  /**
   * The hit path: return the cached binary only if the entry is still valid
   * and is the entry it claims to be.
   *
   * Two different questions, with two different answers:
   *  - Are the entry's INPUTS current? Every file in the `.dep` manifest is
   *    re-hashed. A change, or an absent `.bin` (an interrupted first store:
   *    set() writes `.dep` before `.bin`), is a MISS -- `undefined`, counted
   *    as a miss -- because the caller is about to compile, which is the
   *    right response. Keeping that here means hit/miss statistics stay
   *    truthful without the compiler touching the counters.
   *  - Is the entry INTACT? The `.bin` is read once and its bytes hashed
   *    against the `.dep`'s sidecar declaration, then `.sym` and `.dbg` are
   *    checked by {@link verifySidecars}. A mismatch is not a changed input;
   *    it is a damaged or spliced cache, and recompiling over it would hide
   *    that. It returns `{ corrupt }`, counted as neither, and the caller
   *    refuses the build.
   */
  getIfValid(key: string): CacheLookup | undefined {
    if (!this.enabled) return undefined;
    const dep = this.readDepFile(key);
    if (dep === undefined || !this.manifestIsCurrent(dep.entries)) {
      this._misses++;
      return undefined;
    }
    let binary: Buffer;
    try {
      binary = fs.readFileSync(this.binPath(key));
    } catch {
      this._misses++;
      return undefined;
    }
    const declared = sidecarDeclarationOf(dep);
    if (declared === undefined) return { corrupt: '.dep' };
    if (hashBytes(binary) !== declared.bin) return { corrupt: '.bin' };
    const corrupt = this.checkDeclaredSidecars(key, declared);
    if (corrupt !== undefined) return { corrupt };
    this._hits++;
    return { binary: new Uint8Array(binary) };
  }

  /**
   * Does every `.sym` and `.dbg` for this key match the entry's declaration?
   *
   * Returns the first file that does not, or undefined when all do. A
   * declared sidecar that is missing or whose bytes differ fails; so does a
   * `.sym` or `.dbg` present for the key but not declared (it was not written
   * by the set() that wrote this entry). A `.dep` that is missing, unreadable
   * or declares nothing fails as `.dep`. The `.bin` is checked by getIfValid,
   * which has its bytes in hand.
   */
  verifySidecars(key: string): CacheSidecar | undefined {
    if (!this.enabled) return undefined;
    const dep = this.readDepFile(key);
    const declared = dep === undefined ? undefined : sidecarDeclarationOf(dep);
    if (declared === undefined) return '.dep';
    return this.checkDeclaredSidecars(key, declared);
  }

  private checkDeclaredSidecars(key: string, declared: SidecarDeclaration): CacheSidecar | undefined {
    const checks: [CacheSidecar, string, string | undefined][] = [
      ['.sym', this.symPath(key), declared.sym],
      ['.dbg', this.dbgPath(key), declared.dbg]
    ];
    for (const [name, filePath, expected] of checks) {
      let bytes: Buffer | undefined;
      try {
        bytes = fs.readFileSync(filePath);
      } catch {
        bytes = undefined;
      }
      if (expected === undefined ? bytes !== undefined : bytes === undefined || hashBytes(bytes) !== expected) {
        return name;
      }
    }
    return undefined;
  }

  /** Retrieve cached hit-replay info for a key. Returns undefined if the .dbg
   *  sidecar is missing, malformed, or has a mismatched format version.
   *  Returns a `DebugInfo` with empty `records` / `brkSites` / `subtreeExports`
   *  when the child had no world-state contribution to replay. */
  getDebugInfo(key: string): DebugInfo | undefined {
    if (!this.enabled) return undefined;
    const dbgPath = this.dbgPath(key);
    if (!fs.existsSync(dbgPath)) return undefined;
    try {
      const raw = fs.readFileSync(dbgPath, 'utf8');
      const parsed = JSON.parse(raw) as SerializedDbgFile;
      if (parsed.cacheFormatVersion !== CACHE_FORMAT_VERSION) return undefined;
      if (!Array.isArray(parsed.records) || !Array.isArray(parsed.brkSites) || !Array.isArray(parsed.subtreeExports)) {
        return undefined;
      }
      const records = parsed.records.map((r) => ({
        origIndex: r.i,
        bytes: new Uint8Array(Buffer.from(r.b, 'base64'))
      }));
      const brkSites: BrkSite[] = parsed.brkSites.map((s) => ({
        offset: s.o,
        kind: s.k === 1 ? 'pasm' : 'spin',
        origIndex: s.i
      }));
      const removedBytes = typeof parsed.removedBytes === 'number' && parsed.removedBytes > 0 ? parsed.removedBytes : 0;
      return { records, brkSites, subtreeExports: parsed.subtreeExports, removedBytes };
    } catch {
      return undefined;
    }
  }

  /**
   * Read the dependency manifest for a key, or undefined when the `.dep`
   * sidecar is missing, malformed, or from another cache format version.
   */
  getManifest(key: string): ManifestEntry[] | undefined {
    if (!this.enabled) return undefined;
    return this.readDepFile(key)?.entries;
  }

  /** The parsed `.dep`, or undefined when missing, malformed or another format. */
  private readDepFile(key: string): SerializedDepFile | undefined {
    const depPath = this.depPath(key);
    if (!fs.existsSync(depPath)) return undefined;
    try {
      const parsed = JSON.parse(fs.readFileSync(depPath, 'utf8')) as SerializedDepFile;
      if (parsed.cacheFormatVersion !== CACHE_FORMAT_VERSION) return undefined;
      if (!Array.isArray(parsed.entries)) return undefined;
      return parsed;
    } catch {
      return undefined;
    }
  }

  /**
   * Is this entry still valid — does every file it was built from still hold
   * the bytes it held at store time?
   *
   * THIS IS THE FIX for transitive staleness. A child's cache key covers only
   * its own source; the bytes of its OBJ descendants are embedded in its
   * binary but appear nowhere in the key. On a hit the whole subtree is
   * skipped, so those descendants are never visited and never get a chance to
   * report that they changed. Re-hashing the recorded manifest is what closes
   * that gap: a parent's manifest spans its entire subtree, so validating here
   * covers every descendant without walking them.
   *
   * Returns false — treat as a miss and compile — when the sidecar is absent
   * (an entry from before manifests, or a partial write), when a recorded file
   * is gone, or when any hash differs. Every one of those is a case where we
   * cannot prove the entry is still right, and an unprovable entry is not one
   * to serve.
   */
  isEntryValid(key: string): boolean {
    if (!this.enabled) return false;
    const manifest = this.getManifest(key);
    if (manifest === undefined) return false;
    return this.manifestIsCurrent(manifest);
  }

  /** Does every recorded file still hold the bytes it held at store time? */
  private manifestIsCurrent(manifest: ManifestEntry[]): boolean {
    for (const entry of manifest) {
      let bytes: Buffer;
      try {
        bytes = fs.readFileSync(entry.path);
      } catch {
        return false; // recorded input is gone or unreadable
      }
      if (hashBytes(bytes) !== entry.hash) return false;
    }
    return true;
  }

  /** Store a compiled object in the cache. Writes sidecars first, binary
   *  last, so an interrupted run never leaves a `.bin` without companions.
   *  Every payload is serialized before anything is written, so the `.dep`
   *  can declare the hash of the exact bytes each sidecar receives while the
   *  write order stays as it was. */
  set(key: string, binary: Uint8Array, options: CacheStoreOptions = {}): void {
    if (!this.enabled) return;
    if (!fs.existsSync(this.cacheDir)) {
      this.makeCacheDir();
    }
    let symBytes: Buffer | undefined;
    if (options.symbols !== undefined) {
      const payload: SerializedSymFile = {
        cacheFormatVersion: CACHE_FORMAT_VERSION,
        symbols: serializeSymbols(options.symbols),
        own:
          options.ownVar !== undefined ? { f: options.ownVar.sourceFileName, z: options.ownVar.varSizes, w: options.ownVar.ownVarBytes } : undefined,
        variants: (options.variants ?? []).map(serializeVariant),
        instances: options.instances ?? []
      };
      symBytes = Buffer.from(JSON.stringify(payload), 'utf8');
    }
    let dbgBytes: Buffer | undefined;
    if (options.debugInfo !== undefined) {
      const payload: SerializedDbgFile = {
        cacheFormatVersion: CACHE_FORMAT_VERSION,
        records: options.debugInfo.records.map((r) => ({
          i: r.origIndex,
          b: Buffer.from(r.bytes).toString('base64')
        })),
        brkSites: options.debugInfo.brkSites.map((s) => ({
          o: s.offset,
          k: s.kind === 'pasm' ? 1 : 0,
          i: s.origIndex
        })),
        subtreeExports: options.debugInfo.subtreeExports,
        removedBytes: options.debugInfo.removedBytes ?? 0
      };
      dbgBytes = Buffer.from(JSON.stringify(payload), 'utf8');
    }
    if (symBytes !== undefined) {
      this.writeCacheFile(this.symPath(key), symBytes);
    }
    if (dbgBytes !== undefined) {
      this.writeCacheFile(this.dbgPath(key), dbgBytes);
    }
    if (options.manifest !== undefined) {
      const sidecars: SidecarDeclaration = { bin: hashBytes(binary) };
      if (symBytes !== undefined) sidecars.sym = hashBytes(symBytes);
      if (dbgBytes !== undefined) sidecars.dbg = hashBytes(dbgBytes);
      const payload: SerializedDepFile = {
        cacheFormatVersion: CACHE_FORMAT_VERSION,
        entries: options.manifest,
        sidecars
      };
      this.writeCacheFile(this.depPath(key), JSON.stringify(payload));
    }
    if (options.metadata !== undefined) {
      this.writeCacheFile(this.metaPath(key), JSON.stringify(options.metadata, null, 2));
    }
    // Binary last — its presence is the cache-hit gate.
    this.writeCacheFile(this.binPath(key), binary);
  }

  /** Remove all cache entries for this directory. */
  clear(): void {
    ObjectCache.clearCacheDir(this.cacheDir);
  }

  /** Remove a given cache directory if it exists. Returns true when removed. */
  static clearCacheDir(cacheDir: string): boolean {
    const resolved = path.resolve(cacheDir);
    if (fs.existsSync(resolved)) {
      try {
        fs.rmSync(resolved, { recursive: true });
      } catch (error) {
        throw new CacheDirectoryError('clear', resolved, error);
      }
      return true;
    }
    return false;
  }

  get stats(): CacheStats {
    return { hits: this._hits, misses: this._misses };
  }

  get isEnabled(): boolean {
    return this.enabled;
  }

  get cachePath(): string {
    return this.cacheDir;
  }

  private binPath(key: string): string {
    return path.join(this.cacheDir, `${key}.bin`);
  }

  private symPath(key: string): string {
    return path.join(this.cacheDir, `${key}.sym`);
  }

  private dbgPath(key: string): string {
    return path.join(this.cacheDir, `${key}.dbg`);
  }

  private metaPath(key: string): string {
    return path.join(this.cacheDir, `${key}.meta`);
  }

  private depPath(key: string): string {
    return path.join(this.cacheDir, `${key}.dep`);
  }
}

/**
 * The `.dep`'s sidecar declaration when it is well formed: `bin` a string,
 * `sym` and `dbg` each absent or a string. Anything else -- including no
 * declaration at all -- is undefined, which the hit path reports as a corrupt
 * `.dep`: a format-11 `.dep` without one can only have been edited by hand.
 */
function sidecarDeclarationOf(dep: SerializedDepFile): SidecarDeclaration | undefined {
  const declared: unknown = dep.sidecars;
  if (typeof declared !== 'object' || declared === null) return undefined;
  const { bin, sym, dbg } = declared as Record<string, unknown>;
  if (typeof bin !== 'string') return undefined;
  if (sym !== undefined && typeof sym !== 'string') return undefined;
  if (dbg !== undefined && typeof dbg !== 'string') return undefined;
  return { bin, sym, dbg };
}

// --- Variant serialization helpers -------------------------------------------

function serializeVariant(variant: CachedVariant): SerializedVariant {
  return { f: variant.sourceFileName, s: serializeSymbols(variant.symbols), z: variant.varSizes, w: variant.ownVarBytes };
}

function deserializeVariant(serialized: SerializedVariant): CachedVariant {
  return { sourceFileName: serialized.f, symbols: deserializeSymbols(serialized.s), varSizes: serialized.z, ownVarBytes: serialized.w };
}

// --- Symbol serialization helpers --------------------------------------------
// SymbolEntry.instanceNumber is a process-global counter used only for sort
// order at construction time and is intentionally NOT preserved across runs.
// MapGenerator does not consult it.

export function serializeSymbols(symbols: SymbolEntry[]): SerializedSymbol[] {
  const out: SerializedSymbol[] = new Array(symbols.length);
  for (let i = 0; i < symbols.length; i++) {
    const s = symbols[i];
    const v: SerializedSymbol['v'] = typeof s.value === 'bigint' ? { $b: s.value.toString() } : s.value;
    const entry: SerializedSymbol = { n: s.name, t: s.type, v };
    if (s.isInline) entry.i = 1;
    out[i] = entry;
  }
  return out;
}

export function deserializeSymbols(serialized: SerializedSymbol[]): SymbolEntry[] {
  const out: SymbolEntry[] = new Array(serialized.length);
  for (let i = 0; i < serialized.length; i++) {
    const s = serialized[i];
    const value: bigint | string = typeof s.v === 'string' ? s.v : BigInt(s.v.$b);
    out[i] = new SymbolEntry(s.n, s.t as eElementType, value, s.i === 1);
  }
  return out;
}

// --- brkCode patching --------------------------------------------------------

/**
 * Rewrite the brkCode value at a single site in a cached child binary.
 *
 * On a cache hit the child's records are replayed into the freshly-built
 * shared DebugData table, but injectRecord assigns indices based on whatever
 * earlier siblings have already placed — so the new index typically differs
 * from the original. The cached .bin still holds the original brkCode bytes,
 * so we patch each site in place before the binary is spliced into childImages.
 *
 * Encoding details:
 *   - kind 'spin': brkCode is a single byte at `offset` (the third byte of
 *     a `bc_debug, stack_depth, brkCode` triple emitted by enterDebug).
 *   - kind 'pasm': brkCode is a 9-bit field at bits 9-16 of the 4-byte
 *     little-endian long at `offset` (BRK instruction's S immediate). High bit
 *     of the field is always 0 because brkCode is 0-255. Bits 0-8 (cond/I/D/...)
 *     and bits 17-31 (cond, effects) are preserved.
 */
/**
 * Rewrite the 1-byte checksum of a Spin child object binary so that the sum
 * of all bytes (mod 256) is zero, which is what spinResolver validates on
 * load. Patching brkCode fields in a cached binary changes byte values, so
 * the checksum recorded at original-compile time no longer holds — without
 * this fixup the loader would reject the patched object as corrupt.
 *
 * Layout (Spin OBJ): bytes 0-3 = vsize (LE long), bytes 4-7 = psize (LE long,
 * the byte count of the code section), byte at offset 8+psize = checksum,
 * bytes (8+psize+1)..end = pubConList. We sum all bytes with the checksum
 * placeholder zeroed, then store the negation.
 */
export function recomputeChildChecksum(bin: Uint8Array): void {
  if (bin.length < 9) {
    throw new Error(`recomputeChildChecksum: binary too short (${bin.length} bytes) to contain a Spin object header`);
  }
  const psize = bin[4] | (bin[5] << 8) | (bin[6] << 16) | (bin[7] << 24);
  const checksumOffset = 8 + psize;
  if (checksumOffset >= bin.length) {
    throw new Error(`recomputeChildChecksum: checksum offset ${checksumOffset} >= binary length ${bin.length} (psize=${psize})`);
  }
  bin[checksumOffset] = 0;
  let sum = 0;
  for (let i = 0; i < bin.length; i++) {
    sum -= bin[i];
  }
  bin[checksumOffset] = sum & 0xff;
}

export function patchBrkSite(bin: Uint8Array, site: BrkSite, newBrkCode: number): void {
  if (newBrkCode < 0 || newBrkCode > 0xff) {
    throw new Error(`patchBrkSite: brkCode ${newBrkCode} out of range (0-255)`);
  }
  if (site.kind === 'spin') {
    if (site.offset >= bin.length) {
      throw new Error(`patchBrkSite: spin offset ${site.offset} >= bin length ${bin.length}`);
    }
    bin[site.offset] = newBrkCode & 0xff;
  } else {
    if (site.offset + 3 >= bin.length) {
      throw new Error(`patchBrkSite: pasm offset ${site.offset}+3 >= bin length ${bin.length}`);
    }
    // newBrkCode << 9 spans byte 1 (bits 9-15) and byte 2 (bit 16).
    bin[site.offset + 1] = (bin[site.offset + 1] & 0x01) | ((newBrkCode & 0x7f) << 1);
    bin[site.offset + 2] = (bin[site.offset + 2] & 0xfe) | ((newBrkCode >> 7) & 0x01);
  }
}

/** SHA-256 of a file's raw bytes, hex — the manifest's content fingerprint. */
export function hashBytes(bytes: Buffer | Uint8Array): string {
  return crypto.createHash('sha256').update(bytes).digest('hex');
}

/** Manifest entry for one file on disk. Throws if the file cannot be read. */
export function manifestEntryFor(filePath: string): ManifestEntry {
  return { path: path.resolve(filePath), hash: hashBytes(fs.readFileSync(filePath)) };
}

/**
 * Merge manifests, keeping one entry per resolved path.
 *
 * A diamond reaches the same file through more than one parent, so duplicates
 * are normal and not a problem to report — just wasted re-hashing on every
 * validation if left in.
 */
export function mergeManifests(...manifests: ManifestEntry[][]): ManifestEntry[] {
  const byPath = new Map<string, ManifestEntry>();
  for (const manifest of manifests) {
    for (const entry of manifest) {
      byPath.set(entry.path, entry);
    }
  }
  return [...byPath.values()].sort((a, b) => a.path.localeCompare(b.path));
}
