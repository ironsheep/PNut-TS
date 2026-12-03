/* eslint-disable no-console */
'use strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawnSync } from 'child_process';

// Suspicions from the PNut-Fusion report that reproduced (PNut-Fusion-Fixes plan section 14):
//   S5   a DAT line that starts with a DAT STRUCT symbol. PNut tests type_dat_struct, not the
//        STRUCT keyword (p2com.asm 4789-4796), and enters the STRUCT symbol on pass 0 like every
//        DAT symbol (4806-4819): the listing prints it in source order, and redeclaring it, in
//        either form, is "Symbol is already defined" at the second declaration.
//   S9   a v44 keyword used under an older version is named with the version that enables it,
//        as the other versioned keywords are. {Spin2_v44} itself is refused, so that is v45.
//   S11  with --cache, a capacity error (DEBUG records, OBJ data) raised while a cached child
//        was replayed named whichever file had compiled last; it must name what an uncached
//        build names. The OBJ data cases are in pnut-ts-cli-diagnostics.test.ts.
//
// Every compile is its own process in an OS temp directory.

const toolPath: string = path.resolve(__dirname, '../../pnut-ts.js');

describe('PNut-Fusion suspicions that reproduced', () => {
  let workDir: string;

  beforeEach(() => {
    workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pnut-suspicions-'));
  });

  afterEach(() => {
    fs.rmSync(workDir, { recursive: true, force: true });
  });

  function write(files: { [name: string]: string[] }): void {
    for (const name of Object.keys(files)) {
      fs.writeFileSync(path.join(workDir, name), files[name].join('\n') + '\n');
    }
  }

  // compile one file in workDir; return the exit status and the combined output
  function run(args: string[]): { status: number | null; output: string } {
    const result = spawnSync(process.execPath, [toolPath, '-q', ...args], {
      cwd: workDir,
      encoding: 'utf8',
      timeout: 120000
    });
    return { status: result.status, output: `${result.stdout}${result.stderr}` };
  }

  function compile(files: { [name: string]: string[] }, flags: string[] = []): { status: number | null; output: string } {
    write(files);
    return run([...flags, '--', 'top.spin2']);
  }

  describe('S5: a DAT line that starts with a DAT STRUCT symbol', () => {
    const header = ['{Spin2_v55}', 'CON', '  struct pt(long x, long y)', 'PUB main()', 'DAT', '  orgh'];

    test('the STRUCT symbol is listed in source order, and a local label after it still resolves', () => {
      const result = compile(
        {
          'top.spin2': [
            '{Spin2_v55}',
            'CON',
            '  struct pt(long x, long y)',
            'PUB main() | v',
            '  v := b',
            'DAT',
            '  orgh',
            'a long 1',
            'p pt',
            'b long .m',
            '.m long 3'
          ]
        },
        ['-l']
      );
      expect(result.output).not.toContain('error');
      expect(result.status).toBe(0);
      const listing = fs.readFileSync(path.join(workDir, 'top.lst'), 'utf8');
      const datNames = listing
        .split(/\r?\n/)
        .filter((line) => line.startsWith('TYPE: DAT_'))
        .map((line) => line.replace(/^.*NAME: /, ''));
      expect(datNames).toEqual(['A', 'P', 'B', "M'0003"]);
    });

    test('a STRUCT symbol declared twice is "Symbol is already defined" at the second', () => {
      const result = compile({ 'top.spin2': [...header, 'p pt', 'p pt'] });
      expect(result.status).not.toBe(0);
      expect(result.output).toContain('top.spin2:8:error:Symbol is already defined');
    });

    test('a label reusing a STRUCT symbol is "Symbol is already defined" at the label', () => {
      const result = compile({ 'top.spin2': [...header, 'p pt', 'p long 0'] });
      expect(result.status).not.toBe(0);
      expect(result.output).toContain('top.spin2:8:error:Symbol is already defined');
    });

    test('a STRUCT reusing a label is "Symbol is already defined" at the STRUCT (unchanged)', () => {
      const result = compile({ 'top.spin2': [...header, 'p long 0', 'p pt'] });
      expect(result.status).not.toBe(0);
      expect(result.output).toContain('top.spin2:8:error:Symbol is already defined');
    });

    test('the STRUCT keyword starting a DAT line is not a DAT symbol', () => {
      const result = compile({ 'top.spin2': ['{Spin2_v55}', 'PUB main()', 'DAT', '  orgh', '  struct q(long a)'] });
      expect(result.status).not.toBe(0);
      expect(result.output).toContain('top.spin2:5:error:Expected a unique name, BYTE, WORD, LONG, or assembly instruction');
    });
  });

  describe('S9: a versioned keyword names the version that enables it', () => {
    test('a v44 keyword names {Spin2_v45}', () => {
      for (const keyword of ['byteswap', 'longcomp', 'bool_']) {
        const result = compile({ 'top.spin2': ['{Spin2_v43}', 'CON', `  ${keyword} 5`] });
        expect(result.status).not.toBe(0);
        expect(result.output).toContain(`top.spin2:3:error:"${keyword.toUpperCase()}" requires {Spin2_v45} or later`);
      }
    });

    test("a v45 keyword still names {Spin2_v45}, and a plain name still gets PNut's message", () => {
      const v45 = compile({ 'top.spin2': ['{Spin2_v43}', 'CON', '  sizeof 5'] });
      expect(v45.output).toContain('top.spin2:3:error:"SIZEOF" requires {Spin2_v45} or later');
      const plain = compile({ 'top.spin2': ['{Spin2_v43}', 'CON', '  notakeyword 5'] });
      expect(plain.output).toContain('top.spin2:3:error:Expected "=", "[" ",", or end of line');
    });
  });

  describe('S11: a capacity error names the same place with and without the cache', () => {
    const cacheFlags = (): string[] => ['--cache', '--cache-dir', path.join(workDir, 'cache')];
    // a child whose 'count' DEBUG records are all distinct
    const child = (tag: string, count: number): string[] => [
      'PUB go()',
      ...Array.from({ length: count }, (_, i) => `  debug("${tag}${String(i).padStart(3, '0')}")`)
    ];

    test('DEBUG records: the 256th record is reported in the child that holds it, cached or not', () => {
      write({
        'c1.spin2': child('a', 200),
        'c2.spin2': child('b', 100),
        'top.spin2': ['OBJ', '  c1 : "c1"', '  c2 : "c2"', 'PUB main()', '  c1.go()', '  c2.go()'],
        'only2.spin2': ['OBJ', '  c2 : "c2"', 'PUB main()', '  c2.go()']
      });
      const expected = 'c2.spin2:57:error:DEBUG data is too long (m153)';
      const cold = run(['-d', '--', 'top.spin2']);
      expect(cold.status).not.toBe(0);
      expect(cold.output).toContain(expected);
      // c2 alone fits: this build stores it, so the next build replays it after compiling c1
      const warmUp = run(['-d', ...cacheFlags(), '--', 'only2.spin2']);
      expect(warmUp.status).toBe(0);
      const warm = run(['-d', ...cacheFlags(), '--', 'top.spin2']);
      expect(warm.status).not.toBe(0);
      expect(warm.output).toContain(expected);
      expect(warm.output).not.toContain('c1.spin2');
    });

    test('DEBUG records: a replay that fits is still a hit, and its build equals the uncached one', () => {
      write({
        'c1.spin2': child('a', 100),
        'c2.spin2': child('b', 100),
        'top.spin2': ['OBJ', '  c1 : "c1"', '  c2 : "c2"', 'PUB main()', '  c1.go()', '  c2.go()']
      });
      const cold = run(['-d', '--', 'top.spin2']);
      expect(cold.status).toBe(0);
      const coldBin = fs.readFileSync(path.join(workDir, 'top.bin'));
      expect(run(['-d', ...cacheFlags(), '--', 'top.spin2']).status).toBe(0);
      const warm = run(['-d', ...cacheFlags(), '--', 'top.spin2']);
      expect(warm.status).toBe(0);
      expect(warm.output).toContain('2 hit(s), 0 miss(es)');
      expect(fs.readFileSync(path.join(workDir, 'top.bin')).equals(coldBin)).toBe(true);
    });

    // The OBJ data limits (m691, m490) on a hit are covered in pnut-ts-cli-diagnostics.test.ts.
  });
});
