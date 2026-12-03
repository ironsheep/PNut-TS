/** @format */

// Cache format 11: what an entry's .dep must cover, and what it must vouch for.
//
//   A14  A kept #include is an input of every object above the one that keeps
//        it. Its text is in the includer's own key but in no ancestor's key, so
//        it has to be in the manifest the ancestors carry.
//   N1   -U is in the key. It blocks an exportdef anywhere in the subtree, which
//        changes what the subtree hands to its siblings.
//   5d   The .dep declares the entry's own .bin, .sym and .dbg by hash. A file
//        that does not match -- damaged, swapped in from another entry,
//        deleted, or present but undeclared -- is corruption: the build fails
//        loudly and names --cache-clear. A changed input, or an absent .bin,
//        stays a plain miss.
//
// Every compile runs in a staged copy of TEST/CACHE-fixtures with a private
// cache directory; the corruption cases damage only that copy.

'use strict';

import fs from 'fs';
import path from 'path';
import { spawnSync } from 'child_process';
import { CACHE_FORMAT_VERSION, ObjectCache, hashBytes } from '../../classes/objectCache';
import { SymbolEntry } from '../../classes/symbolTable';
import { eElementType } from '../../classes/types';
import {
  StagedTree,
  cleanupDir,
  compileCold,
  compileUncached,
  compileWarm,
  makeTempCacheDir,
  mutateFile,
  stageTree,
  toolPath
} from './cacheFixtures';

const COMPILE_TIMEOUT_MS = 60000;

const INC_GRAND_FILES = ['inc_grand_top.spin2', 'inc_grand_child.spin2', 'inc_grand_gc.spin2', 'inc_grand_inc.spin2'];
const INC_NEST_FILES = ['inc_nest_top.spin2', 'inc_nest_child.spin2', 'inc_nest_gc.spin2', 'inc_nest_outer.spin2', 'inc_nest_inner.spin2'];
const UNDEF_FILES = ['undef_top.spin2', 'undef_mid.spin2', 'undef_gc.spin2', 'undef_sib.spin2'];

interface DepFile {
  cacheFormatVersion: number;
  entries: { path: string; hash: string }[];
  sidecars?: { bin?: string; sym?: string; dbg?: string };
}

/** Hit and miss counts from the compiler's `Object cache:` line. */
function cacheCounts(stdout: string): { hits: number; misses: number } {
  const match = stdout.match(/Object cache: (\d+) hit\(s\), (\d+) miss\(es\)/);
  if (match === null) {
    throw new Error(`cacheCounts: no "Object cache:" line in:\n${stdout}`);
  }
  return { hits: Number(match[1]), misses: Number(match[2]) };
}

/** The key of the one entry stored for `sourceName`, found through its .meta. */
function entryKey(cacheDir: string, sourceName: string): string {
  const keys = fs
    .readdirSync(cacheDir)
    .filter((name) => name.endsWith('.meta'))
    .filter((name) => JSON.parse(fs.readFileSync(path.join(cacheDir, name), 'utf8')).source === sourceName)
    .map((name) => name.slice(0, -'.meta'.length));
  if (keys.length !== 1) {
    throw new Error(`entryKey: expected one entry for [${sourceName}], found ${keys.length}`);
  }
  return keys[0];
}

function entryFile(cacheDir: string, key: string, ext: string): string {
  return path.join(cacheDir, `${key}${ext}`);
}

function readDep(cacheDir: string, key: string): DepFile {
  return JSON.parse(fs.readFileSync(entryFile(cacheDir, key, '.dep'), 'utf8')) as DepFile;
}

function swapFiles(first: string, second: string): void {
  const firstBytes = fs.readFileSync(first);
  fs.writeFileSync(first, fs.readFileSync(second));
  fs.writeFileSync(second, firstBytes);
}

/** A warm compile run as its own process, so the exit status is visible. */
function runWarm(tree: StagedTree, entry: string, extraFlags: string[] = []): { status: number | null; output: string } {
  const result = spawnSync(process.execPath, [toolPath, ...extraFlags, '--cache', '--cache-dir', tree.cacheDir, path.join(tree.dir, entry)], {
    cwd: tree.dir,
    encoding: 'utf8'
  });
  return { status: result.status, output: `${result.stdout}${result.stderr}` };
}

describe('A14: a kept #include is in the manifest of every object above it', () => {
  test(
    "editing a grandchild's include gives a warm binary equal to uncached",
    () => {
      const tree = stageTree(INC_GRAND_FILES, 'inc-grand');
      try {
        const cold = compileCold(tree, 'inc_grand_top.spin2');
        const childDep = readDep(tree.cacheDir, entryKey(tree.cacheDir, 'inc_grand_child.spin2'));

        mutateFile(tree, 'inc_grand_inc.spin2', 'INC_VALUE = 1', 'INC_VALUE = 2');
        const warm = compileWarm(tree, 'inc_grand_top.spin2');
        const reference = compileUncached(tree, 'inc_grand_top.spin2');
        expect(warm.binary.equals(reference.binary)).toBe(true);
        // ...and the edit is visible, so the equality above proves something.
        expect(cold.binary.equals(reference.binary)).toBe(false);

        // Nothing edited since: every lookup hits and the output is unchanged.
        const again = compileWarm(tree, 'inc_grand_top.spin2');
        expect(cacheCounts(again.stdout).misses).toBe(0);
        expect(again.binary.equals(reference.binary)).toBe(true);

        // Why: the child's own text never names the include; its manifest does.
        expect(childDep.entries.some((entry) => entry.path.endsWith(`${path.sep}inc_grand_inc.spin2`))).toBe(true);
      } finally {
        tree.cleanup();
      }
    },
    COMPILE_TIMEOUT_MS
  );

  test(
    'editing a doubly nested include gives a warm binary equal to uncached',
    () => {
      const tree = stageTree(INC_NEST_FILES, 'inc-nest');
      try {
        const cold = compileCold(tree, 'inc_nest_top.spin2');
        const childDep = readDep(tree.cacheDir, entryKey(tree.cacheDir, 'inc_nest_child.spin2'));

        mutateFile(tree, 'inc_nest_inner.spin2', 'INNER_VALUE = 1', 'INNER_VALUE = 2');
        const warm = compileWarm(tree, 'inc_nest_top.spin2');
        const reference = compileUncached(tree, 'inc_nest_top.spin2');
        expect(warm.binary.equals(reference.binary)).toBe(true);
        expect(cold.binary.equals(reference.binary)).toBe(false);

        // Why: the inner file reaches the child's manifest through the outer one.
        const listed = childDep.entries.map((entry) => path.basename(entry.path));
        expect(listed).toEqual(expect.arrayContaining(['inc_nest_outer.spin2', 'inc_nest_inner.spin2']));
      } finally {
        tree.cleanup();
      }
    },
    COMPILE_TIMEOUT_MS
  );
});

describe('N1: -U is part of the cache key', () => {
  test(
    'a warm -U build over a cache filled without -U equals an uncached -U build',
    () => {
      const tree = stageTree(UNDEF_FILES, 'undef');
      try {
        const cold = compileCold(tree, 'undef_top.spin2');
        const warmU = compileWarm(tree, 'undef_top.spin2', '-U UNDEF_SYM');
        const referenceU = compileUncached(tree, 'undef_top.spin2', '-U UNDEF_SYM');
        expect(warmU.binary.equals(referenceU.binary)).toBe(true);
        // -U changes the output, so the equality above proves something.
        expect(cold.binary.equals(referenceU.binary)).toBe(false);

        // Both contexts now have entries of their own, and each hits.
        const againU = compileWarm(tree, 'undef_top.spin2', '-U UNDEF_SYM');
        expect(cacheCounts(againU.stdout).misses).toBe(0);
        expect(againU.binary.equals(referenceU.binary)).toBe(true);
        const againPlain = compileWarm(tree, 'undef_top.spin2');
        expect(cacheCounts(againPlain.stdout).misses).toBe(0);
        expect(againPlain.binary.equals(cold.binary)).toBe(true);
      } finally {
        tree.cleanup();
      }
    },
    COMPILE_TIMEOUT_MS
  );
});

describe('5d: ObjectCache declares and verifies its own sidecars', () => {
  let cacheDir: string;
  const key = 'e'.repeat(64);
  const symbols = [new SymbolEntry('COUNT', eElementType.type_con_int, 4n, false)];

  beforeEach(() => {
    cacheDir = makeTempCacheDir();
  });

  afterEach(() => {
    cleanupDir(cacheDir);
  });

  test('the format is 11', () => {
    expect(CACHE_FORMAT_VERSION).toBe(11);
  });

  test('a direct set() without debugInfo declares no .dbg, and verifies', () => {
    const cache = new ObjectCache(true, cacheDir);
    cache.set(key, new Uint8Array([1, 2, 3]), { symbols, manifest: [] });
    const dep = readDep(cacheDir, key);
    expect(dep.sidecars?.bin).toBe(hashBytes(new Uint8Array([1, 2, 3])));
    // The declared hash is of the exact bytes on disk.
    expect(dep.sidecars?.sym).toBe(hashBytes(fs.readFileSync(entryFile(cacheDir, key, '.sym'))));
    expect(dep.sidecars).not.toHaveProperty('dbg');
    expect(cache.verifySidecars(key)).toBeUndefined();
    const lookup = cache.getIfValid(key);
    expect(lookup?.binary).toEqual(new Uint8Array([1, 2, 3]));
    expect(cache.stats).toEqual({ hits: 1, misses: 0 });
  });

  test('a stray .dbg beside an entry that declared none is corruption, counted as neither', () => {
    const cache = new ObjectCache(true, cacheDir);
    cache.set(key, new Uint8Array([1]), { symbols, manifest: [] });
    fs.writeFileSync(entryFile(cacheDir, key, '.dbg'), '{}');
    expect(cache.verifySidecars(key)).toBe('.dbg');
    expect(cache.getIfValid(key)).toEqual({ corrupt: '.dbg' });
    expect(cache.stats).toEqual({ hits: 0, misses: 0 });
  });

  test('an absent .bin with its .dep intact is a miss, not corruption', () => {
    const cache = new ObjectCache(true, cacheDir);
    cache.set(key, new Uint8Array([1]), { symbols, manifest: [] });
    fs.rmSync(entryFile(cacheDir, key, '.bin'));
    expect(cache.getIfValid(key)).toBeUndefined();
    expect(cache.stats).toEqual({ hits: 0, misses: 1 });
  });

  test('a changed input is a miss, not corruption', () => {
    const cache = new ObjectCache(true, cacheDir);
    const input = path.join(cacheDir, 'input.spin2');
    fs.writeFileSync(input, 'PUB a()\n');
    cache.set(key, new Uint8Array([1]), { symbols, manifest: [{ path: input, hash: hashBytes(fs.readFileSync(input)) }] });
    fs.writeFileSync(input, 'PUB b()\n');
    expect(cache.getIfValid(key)).toBeUndefined();
    expect(cache.stats).toEqual({ hits: 0, misses: 1 });
  });

  test('a format-11 .dep with no sidecar declaration is corruption', () => {
    const cache = new ObjectCache(true, cacheDir);
    cache.set(key, new Uint8Array([1]), { symbols, manifest: [] });
    fs.writeFileSync(entryFile(cacheDir, key, '.dep'), JSON.stringify({ cacheFormatVersion: CACHE_FORMAT_VERSION, entries: [] }));
    expect(cache.verifySidecars(key)).toBe('.dep');
    expect(cache.getIfValid(key)).toEqual({ corrupt: '.dep' });
    expect(cache.stats).toEqual({ hits: 0, misses: 0 });
  });

  test('a .dep written under format 10 is ignored: a miss', () => {
    const cache = new ObjectCache(true, cacheDir);
    cache.set(key, new Uint8Array([1]), { symbols, manifest: [] });
    const dep = readDep(cacheDir, key);
    fs.writeFileSync(entryFile(cacheDir, key, '.dep'), JSON.stringify({ ...dep, cacheFormatVersion: 10 }));
    expect(cache.getIfValid(key)).toBeUndefined();
    expect(cache.stats).toEqual({ hits: 0, misses: 1 });
  });
});

describe('5d: a compiled entry declares all three sidecars and hits', () => {
  test.each([
    ['without --debug', ''],
    ['with --debug', '-d']
  ])(
    '%s',
    (_label, flags) => {
      const tree = stageTree(UNDEF_FILES, 'declare');
      try {
        const reference = compileUncached(tree, 'undef_top.spin2', flags);
        compileCold(tree, 'undef_top.spin2', flags);
        const deps = fs.readdirSync(tree.cacheDir).filter((name) => name.endsWith('.dep'));
        expect(deps.length).toBe(3);
        for (const name of deps) {
          const depKey = name.slice(0, -'.dep'.length);
          const dep = readDep(tree.cacheDir, depKey);
          for (const ext of ['bin', 'sym', 'dbg'] as const) {
            expect(dep.sidecars?.[ext]).toBe(hashBytes(fs.readFileSync(entryFile(tree.cacheDir, depKey, `.${ext}`))));
          }
        }
        const warm = compileWarm(tree, 'undef_top.spin2', flags);
        expect(cacheCounts(warm.stdout)).toEqual({ hits: 2, misses: 0 });
        expect(warm.binary.equals(reference.binary)).toBe(true);
      } finally {
        tree.cleanup();
      }
    },
    COMPILE_TIMEOUT_MS
  );
});

describe('5d: a damaged or spliced entry is refused, and --cache-clear recovers', () => {
  // undef_mid and undef_sib are looked up on a warm build; undef_gc is not
  // (the hit on undef_mid prunes it), so the damage goes into those two.
  const cases: { label: string; sidecar: string; victim: string; damage: (cacheDir: string) => void }[] = [
    {
      label: 'a .sym swapped between two entries',
      sidecar: '.sym',
      victim: 'undef_mid.spin2',
      damage: (cacheDir) =>
        swapFiles(
          entryFile(cacheDir, entryKey(cacheDir, 'undef_mid.spin2'), '.sym'),
          entryFile(cacheDir, entryKey(cacheDir, 'undef_sib.spin2'), '.sym')
        )
    },
    {
      label: 'one byte flipped in a .dbg',
      sidecar: '.dbg',
      victim: 'undef_sib.spin2',
      damage: (cacheDir) => {
        // The last digit of removedBytes, the payload's final field: the file
        // stays valid JSON, so only the declared hash can tell.
        const dbg = entryFile(cacheDir, entryKey(cacheDir, 'undef_sib.spin2'), '.dbg');
        const bytes = fs.readFileSync(dbg);
        const at = bytes.toString('utf8').lastIndexOf('}') - 1;
        expect(String.fromCharCode(bytes[at])).toMatch(/\d/);
        bytes[at] ^= 0x01;
        JSON.parse(bytes.toString('utf8'));
        fs.writeFileSync(dbg, bytes);
      }
    },
    {
      label: 'a declared .sym deleted',
      sidecar: '.sym',
      victim: 'undef_mid.spin2',
      damage: (cacheDir) => fs.rmSync(entryFile(cacheDir, entryKey(cacheDir, 'undef_mid.spin2'), '.sym'))
    },
    {
      label: 'a declared .dbg deleted',
      sidecar: '.dbg',
      victim: 'undef_mid.spin2',
      damage: (cacheDir) => fs.rmSync(entryFile(cacheDir, entryKey(cacheDir, 'undef_mid.spin2'), '.dbg'))
    },
    {
      label: 'a stray .dbg beside a direct-set() entry that declared none',
      sidecar: '.dbg',
      victim: 'undef_mid.spin2',
      damage: (cacheDir) => {
        // Re-store the entry the way a direct set() without debugInfo does. The
        // compiler's .dbg stays behind, now undeclared.
        const cache = new ObjectCache(true, cacheDir);
        const key = entryKey(cacheDir, 'undef_mid.spin2');
        const payload = cache.getLayoutPayload(key);
        const manifest = cache.getManifest(key);
        if (payload === undefined || manifest === undefined) {
          throw new Error('stray .dbg case: the entry to re-store is incomplete');
        }
        cache.set(key, fs.readFileSync(entryFile(cacheDir, key, '.bin')), {
          symbols: payload.own.symbols,
          ownVar: { sourceFileName: payload.own.sourceFileName, varSizes: payload.own.varSizes, ownVarBytes: payload.own.ownVarBytes },
          variants: payload.variants,
          instances: payload.instances,
          manifest
        });
        expect(readDep(cacheDir, key).sidecars).not.toHaveProperty('dbg');
        expect(fs.existsSync(entryFile(cacheDir, key, '.dbg'))).toBe(true);
      }
    },
    {
      label: 'a .bin swapped between two entries',
      sidecar: '.bin',
      victim: 'undef_mid.spin2',
      damage: (cacheDir) =>
        swapFiles(
          entryFile(cacheDir, entryKey(cacheDir, 'undef_mid.spin2'), '.bin'),
          entryFile(cacheDir, entryKey(cacheDir, 'undef_sib.spin2'), '.bin')
        )
    },
    {
      label: 'a .dep whose sidecar declaration was removed',
      sidecar: '.dep',
      victim: 'undef_mid.spin2',
      damage: (cacheDir) => {
        const key = entryKey(cacheDir, 'undef_mid.spin2');
        const dep = readDep(cacheDir, key);
        delete dep.sidecars;
        fs.writeFileSync(entryFile(cacheDir, key, '.dep'), JSON.stringify(dep));
      }
    }
  ];

  test.each(cases)(
    '$label',
    ({ sidecar, victim, damage }) => {
      const tree = stageTree(UNDEF_FILES, 'corrupt');
      try {
        const reference = compileUncached(tree, 'undef_top.spin2');
        compileCold(tree, 'undef_top.spin2');
        damage(tree.cacheDir);

        const warm = runWarm(tree, 'undef_top.spin2', ['-q']);
        expect(warm.status).toBe(1);
        expect(warm.output).toContain(`Object cache: ${sidecar} sidecar does not match its manifest for [${victim}] (key=`);
        expect(warm.output).toContain('Run with --cache-clear to rebuild.');

        const rebuilt = compileCold(tree, 'undef_top.spin2');
        expect(rebuilt.binary.equals(reference.binary)).toBe(true);
      } finally {
        tree.cleanup();
      }
    },
    COMPILE_TIMEOUT_MS
  );
});

describe('5d: what stays a miss', () => {
  test(
    'a .bin deleted with its .dep intact recompiles silently, one more miss',
    () => {
      const tree = stageTree(UNDEF_FILES, 'nobin');
      try {
        const reference = compileUncached(tree, 'undef_top.spin2');
        compileCold(tree, 'undef_top.spin2');
        const before = cacheCounts(compileWarm(tree, 'undef_top.spin2').stdout);
        fs.rmSync(entryFile(tree.cacheDir, entryKey(tree.cacheDir, 'undef_mid.spin2'), '.bin'));
        const warm = compileWarm(tree, 'undef_top.spin2');
        expect(cacheCounts(warm.stdout).misses).toBe(before.misses + 1);
        expect(warm.stdout).not.toContain('does not match its manifest');
        expect(warm.binary.equals(reference.binary)).toBe(true);
      } finally {
        tree.cleanup();
      }
    },
    COMPILE_TIMEOUT_MS
  );

  test(
    'an entry written under format 10 is ignored and rebuilt',
    () => {
      const tree = stageTree(UNDEF_FILES, 'format10');
      try {
        const reference = compileUncached(tree, 'undef_top.spin2');
        compileCold(tree, 'undef_top.spin2');
        for (const name of fs.readdirSync(tree.cacheDir).filter((file) => file.endsWith('.dep'))) {
          const depKey = name.slice(0, -'.dep'.length);
          const dep = readDep(tree.cacheDir, depKey);
          delete dep.sidecars;
          fs.writeFileSync(entryFile(tree.cacheDir, depKey, '.dep'), JSON.stringify({ ...dep, cacheFormatVersion: 10 }));
        }
        const warm = compileWarm(tree, 'undef_top.spin2');
        expect(cacheCounts(warm.stdout).hits).toBe(0);
        expect(warm.binary.equals(reference.binary)).toBe(true);
        // The rebuild stored format-11 entries, which now hit.
        const again = compileWarm(tree, 'undef_top.spin2');
        expect(cacheCounts(again.stdout)).toEqual({ hits: 2, misses: 0 });
      } finally {
        tree.cleanup();
      }
    },
    COMPILE_TIMEOUT_MS
  );
});
