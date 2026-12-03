/**
 * The listing's "Redundant OBJ bytes removed" count, checked against an
 * independent witness rather than against PNut's GOLD (the harness filters that
 * line, by decision: our count is not compared with PNut's).
 *
 * The witness is a CONTROL tree: the same tree with the second parent's child
 * replaced by a distinct child of the same size (`r := 7` -> `r := 8`), so
 * nothing can be shared. The bytes deduplication saved are then
 * `psize(control top) - psize(top)`, psize being the long at byte offset 4 of
 * each `-O` .obj. The distiller never computes that value, so the witness is
 * independent of it. It must also equal the shared child's own psize (the whole
 * subtree of that child is what is saved), measured by compiling the child
 * alone.
 *
 * Also here: a tree that shares nothing prints no line (the stale-offsets
 * defect, A15), a child's DAT FILE data does not leak into its parent (A12),
 * and uncached, cold-cache and warm-cache listings are identical (A16).
 */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { execFileSync } from 'child_process';
import { ObjectCache } from '../../classes/objectCache';

const toolPath = path.resolve(__dirname, '../../pnut-ts.js');
const objTestDir = path.resolve(__dirname, '../../../TEST/OBJ-tests');

type Files = Record<string, string>;

function stage(files: Files): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pnut-redundant-'));
  for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), text);
  return dir;
}

function compile(dir: string, entry: string, flags: string[] = []): void {
  execFileSync(process.execPath, [toolPath, '-q', '-l', '-O', ...flags, entry], { cwd: dir, stdio: 'pipe' });
}

/** The count on the "Redundant OBJ bytes removed" line, or undefined when no such line prints. */
function redundantLine(listing: string): number | undefined {
  const m = /^Redundant OBJ bytes removed:\s+(\d+)\s*$/m.exec(listing);
  return m === null ? undefined : Number(m[1]);
}

function psize(objFile: string): number {
  return fs.readFileSync(objFile).readUInt32LE(4);
}

function listingOf(dir: string, top: string): string {
  return fs.readFileSync(path.join(dir, `${top}.lst`), 'utf8');
}

const LEAF_G = 'PUB go() : r\n  r := 7\n';
const LEAF_H = 'PUB go() : r\n  r := 8\n'; // same size as LEAF_G, different bytes
const TOP = 'OBJ\n  a : "a"\n  b : "b"\nPUB main()\n  a.go()\n  b.go()\n';
const PARENT_A = 'OBJ\n  g : "g"\nPUB go()\n  g.go()\n';

// shared: b and a both use g. control: b uses h instead.
const leafShared: Files = {
  'g.spin2': LEAF_G,
  'a.spin2': PARENT_A,
  'b.spin2': 'OBJ\n  g : "g"\nPUB go()\n  g.go()\n  g.go()\n',
  'top.spin2': TOP
};
const leafControl: Files = { ...leafShared, 'h.spin2': LEAF_H, 'b.spin2': 'OBJ\n  g : "h"\nPUB go()\n  g.go()\n  g.go()\n' };

// grandchild: g itself has a child k, so g's psize covers k's bytes too.
const grandShared: Files = {
  'k.spin2': LEAF_G,
  'g.spin2': 'OBJ\n  k : "k"\nPUB go()\n  k.go()\n',
  'a.spin2': PARENT_A,
  'b.spin2': 'OBJ\n  g : "g"\nPUB go()\n  g.go()\n  g.go()\n',
  'top.spin2': TOP
};
const grandControl: Files = {
  ...grandShared,
  'k2.spin2': LEAF_H,
  'h.spin2': 'OBJ\n  k : "k2"\nPUB go()\n  k.go()\n',
  'b.spin2': 'OBJ\n  g : "h"\nPUB go()\n  g.go()\n  g.go()\n'
};

// The sharing happens INSIDE a cached child (p), so on a warm build p is a hit
// and its removed bytes exist only in the cached entry's share (A16).
const innerShared: Files = {
  'g.spin2': LEAF_G,
  'x.spin2': PARENT_A,
  'y.spin2': 'OBJ\n  g : "g"\nPUB go()\n  g.go()\n  g.go()\n',
  'p.spin2': 'OBJ\n  x : "x"\n  y : "y"\nPUB go()\n  x.go()\n  y.go()\n',
  'top.spin2': 'OBJ\n  p : "p"\nPUB main()\n  p.go()\n'
};
const innerControl: Files = {
  ...innerShared,
  'h.spin2': LEAF_H,
  'y.spin2': 'OBJ\n  g : "h"\nPUB go()\n  g.go()\n  g.go()\n'
};

// A15: nothing shared at all (the child of a, and a childless distinct b).
const nothingShared: Files = {
  'g.spin2': 'PUB go()\n  return\n',
  'a.spin2': PARENT_A,
  'b.spin2': 'PUB go() : r\n  r := 2\n',
  'top.spin2': TOP
};

describe('Redundant OBJ bytes removed', () => {
  const dirs: string[] = [];
  const make = (files: Files): string => {
    const d = stage(files);
    dirs.push(d);
    return d;
  };
  afterAll(() => {
    for (const d of dirs) fs.rmSync(d, { recursive: true, force: true });
  });

  describe.each([
    ['leaf child shared', leafShared, leafControl, 'g'],
    ['grandchild shared', grandShared, grandControl, 'g'],
    ['shared inside a cached child', innerShared, innerControl, 'g']
  ])('%s', (_name, shared, control, sharedChild) => {
    test('the listing equals the control-tree witness and the shared child psize; the control prints no line', () => {
      const sharedDir = make(shared);
      const controlDir = make(control);
      compile(sharedDir, 'top.spin2');
      compile(controlDir, 'top.spin2');
      compile(sharedDir, `${sharedChild}.spin2`);

      const witness = psize(path.join(controlDir, 'top.obj')) - psize(path.join(sharedDir, 'top.obj'));
      expect(witness).toBeGreaterThan(0);
      expect(witness).toBe(psize(path.join(sharedDir, `${sharedChild}.obj`)));
      expect(redundantLine(listingOf(sharedDir, 'top'))).toBe(witness);
      expect(redundantLine(listingOf(controlDir, 'top'))).toBeUndefined();
    });

    test('uncached, cold and warm listings are identical', () => {
      const dir = make(shared);
      compile(dir, 'top.spin2');
      const uncached = listingOf(dir, 'top');
      compile(dir, 'top.spin2', ['--cache', '--cache-clear', '--cache-dir', 'cc']);
      const cold = listingOf(dir, 'top');
      compile(dir, 'top.spin2', ['--cache', '--cache-dir', 'cc']);
      const warm = listingOf(dir, 'top');
      expect(redundantLine(uncached)).toBeGreaterThan(0);
      expect(cold).toBe(uncached);
      expect(warm).toBe(uncached);
    });
  });

  test('a tree with nothing shared prints no line (A15), uncached, cold and warm', () => {
    const dir = make(nothingShared);
    compile(dir, 'top.spin2');
    const uncached = listingOf(dir, 'top');
    expect(redundantLine(uncached)).toBeUndefined();
    compile(dir, 'top.spin2', ['--cache', '--cache-clear', '--cache-dir', 'cc']);
    const cold = listingOf(dir, 'top');
    compile(dir, 'top.spin2', ['--cache', '--cache-dir', 'cc']);
    const warm = listingOf(dir, 'top');
    expect(cold).toBe(uncached);
    expect(warm).toBe(uncached);
  });

  test('a childless sibling after a sibling with children prints no line', () => {
    const dir = make(nothingShared);
    compile(dir, 'top.spin2');
    expect(redundantLine(listingOf(dir, 'top'))).toBeUndefined();
  });

  test('a child DAT FILE does not leak into the parent (A12)', () => {
    const dir = make({
      'x.dat': 'XXXXXXX\n',
      'a.dat': 'AAA\n',
      'child.spin2': 'PUB go()\nDAT\n  xd FILE "x.dat"\n',
      'top.spin2': 'OBJ\n  c : "child"\nPUB main()\n  c.go()\nDAT\n  ad FILE "a.dat"\n  xd2 FILE "x.dat"\n'
    });
    compile(dir, 'top.spin2');
    const image = fs.readFileSync(path.join(dir, 'top.obj')).toString('latin1');
    const count = (needle: string) => image.split(needle).length - 1;
    expect(count('XXXXXXX\n')).toBe(2); // xd in the child, xd2 in the top
    expect(count('AAA\n')).toBe(1); // ad
    expect(count('AAAXXXX')).toBe(0); // the old leak: xd2 reading a.dat bytes at offset 0
  });

  test.each([
    ['spin_test14', 16],
    ['spin_test15', 140],
    ['spin_test16', 116],
    ['spin_test17', 80]
  ])('%s listing prints %d (the count its PNut GOLD prints)', (name, expected) => {
    const files: Files = {};
    for (const f of fs.readdirSync(objTestDir)) {
      if (f.startsWith(name) && f.endsWith('.spin2')) files[f] = fs.readFileSync(path.join(objTestDir, f), 'utf8');
    }
    const dir = make(files);
    compile(dir, `${name}.spin2`);
    expect(redundantLine(listingOf(dir, name))).toBe(expected);
  });
});

describe('cache entry removedBytes field', () => {
  let cacheDir: string;
  beforeEach(() => {
    cacheDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pnut-redundant-cache-'));
  });
  afterEach(() => fs.rmSync(cacheDir, { recursive: true, force: true }));

  test('round-trips, and a missing field reads as 0', () => {
    const cache = new ObjectCache(true, cacheDir);
    const withField = 'a'.repeat(64);
    const without = 'b'.repeat(64);
    cache.set(withField, new Uint8Array([1]), { debugInfo: { records: [], brkSites: [], subtreeExports: [], removedBytes: 36 } });
    cache.set(without, new Uint8Array([1]), { debugInfo: { records: [], brkSites: [], subtreeExports: [] } });
    expect(cache.getDebugInfo(withField)?.removedBytes).toBe(36);
    expect(cache.getDebugInfo(without)?.removedBytes).toBe(0);
  });
});
