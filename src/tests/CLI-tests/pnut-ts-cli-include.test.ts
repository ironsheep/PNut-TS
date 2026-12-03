/* eslint-disable no-console */
'use strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawnSync } from 'child_process';

// #include is textual, as C's is: the included file is read at the place of the
// #include line, under the defines in force there, and its defines stay in force
// after it. A file is known by its resolved path, not its name. A cycle is an error
// on the line that closes it; an error inside an include does not hide the
// includer's later errors; an #error stops the whole pass.
//
// Every case builds its own sources in an OS temp directory and runs the compiler
// as its own process (exit status and stderr are the behaviour under test). Values
// are read back from the listing's symbol table, so each case asserts what was
// compiled, not only that something was.

const toolPath: string = path.resolve(__dirname, '../../pnut-ts.js');

interface iRunResult {
  status: number | null;
  stderr: string;
}

describe('#include: file identity, recursion, inactive branches, textual defines, every error', () => {
  let workDir: string;

  beforeEach(() => {
    workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pnut-cli-include-'));
  });

  afterEach(() => {
    fs.rmSync(workDir, { recursive: true, force: true });
  });

  /** write one source file under the work directory, given as lines */
  function write(relPath: string, lines: string[]): void {
    const fileSpec: string = path.join(workDir, relPath);
    fs.mkdirSync(path.dirname(fileSpec), { recursive: true });
    fs.writeFileSync(fileSpec, `${lines.join('\n')}\n`);
  }

  function compile(args: string[]): iRunResult {
    const result = spawnSync(process.execPath, [toolPath, ...args], { cwd: workDir, encoding: 'utf8' });
    return { status: result.status, stderr: result.stderr };
  }

  /** compile top.spin2 with a listing; fails the test unless it builds */
  function compileTop(extraArgs: string[] = []): iRunResult {
    const result = compile(['-q', '-l', ...extraArgs, 'top.spin2']);
    if (result.status !== 0) {
      console.log(`compile failed:\n${result.stderr}`);
    }
    expect(result.status).toBe(0);
    return result;
  }

  /** NAME -> value of every integer constant in top.lst's symbol table (object members as NAME,01) */
  function listedConstants(): Map<string, number> {
    const values: Map<string, number> = new Map();
    const listing: string = fs.readFileSync(path.join(workDir, 'top.lst'), 'utf8');
    for (const line of listing.split(/\r?\n/)) {
      const match = /^TYPE:\s+(?:OBJ_)?CON_INT\s+VALUE:\s+([0-9A-F]{8})\s+NAME:\s+(\S+)/.exec(line);
      if (match !== null) {
        values.set(match[2], parseInt(match[1], 16));
      }
    }
    return values;
  }

  /** the error lines of a run, without the folder in front of each file name */
  function errorLines(result: iRunResult): string[] {
    return result.stderr
      .split(/\r?\n/)
      .filter((line) => /:error:/.test(line))
      .map((line) => line.replace(/^.*?([^/\\]+\.spin2:\d+:error:)/, '$1'));
  }

  // ---------------------------------------------------------------- normal

  describe('normal', () => {
    test('two same-named files in different folders are two files: both are included', () => {
      write('top.spin2', ['#include "a/x"', '#include "b/x"', 'PUB main() : r', '  r := FA + FB']);
      write('a/x.spin2', ['CON FA = 1']);
      write('b/x.spin2', ['CON FB = 2']);
      compileTop();
      const values = listedConstants();
      expect(values.get('FA')).toBe(1);
      expect(values.get('FB')).toBe(2);
    });

    test('an included a/c.spin2 does not satisfy OBJ "c": the object is c.spin2', () => {
      write('top.spin2', ['#include "a/c"', 'OBJ o : "c"', 'CON R = o.K', 'PUB main() : x', '  x := R + IC']);
      write('a/c.spin2', ['CON IC = 3']);
      write('c.spin2', ['CON K = 5', 'PUB go()']);
      compileTop();
      const values = listedConstants();
      expect(values.get('R')).toBe(5);
      expect(values.get('IC')).toBe(3);
    });

    test("a define made in an include is seen by the includer, and the includer's defines are seen inside", () => {
      write('top.spin2', [
        '#define TOPDEF',
        '#define TOPVAL 7',
        '#include "board"',
        '#ifdef BOARD_EDGE',
        'CON E = 1',
        '#else',
        'CON E = 0',
        '#endif',
        'PUB main() : r',
        '  r := E + T + V'
      ]);
      write('board.spin2', ['#define BOARD_EDGE', '#ifdef TOPDEF', 'CON T = 1', '#else', 'CON T = 0', '#endif', 'CON V = TOPVAL']);
      compileTop();
      const values = listedConstants();
      expect(values.get('E')).toBe(1);
      expect(values.get('T')).toBe(1);
      expect(values.get('V')).toBe(7);
    });

    test('an #include in an inactive branch is not read: a missing file, a bad type and no quotes all build', () => {
      write('top.spin2', ['#ifdef NOPE', '#include "missing"', '#include "bad.txt"', '#include noquotes', '#endif', 'PUB main() : r', '  r := 1']);
      const result = compileTop();
      expect(errorLines(result)).toEqual([]);
    });

    test('the same #include in an active branch is read: the missing file is reported (control)', () => {
      write('top.spin2', ['#ifndef NOPE', '#include "missing"', '#endif', 'PUB main() : r', '  r := 1']);
      const result = compile(['-q', 'top.spin2']);
      expect(result.status).toBe(1);
      expect(errorLines(result)).toEqual(['top.spin2:2:error:File [missing.spin2] not found in #include (m630)']);
    });
  });

  // ---------------------------------------------------------------- edge

  describe('edge', () => {
    test('a diamond is not a cycle: a guarded common file is read once', () => {
      write('top.spin2', ['#include "l"', '#include "r"', 'PUB main() : x', '  x := L + R + COMMON']);
      write('l.spin2', ['#include "common"', 'CON L = 1']);
      write('r.spin2', ['#include "common"', 'CON R = 2']);
      write('common.spin2', ['#ifndef COMMON_INC', '#define COMMON_INC', 'CON COMMON = 4', '#endif']);
      const result = compileTop();
      expect(result.stderr).not.toContain('cycle');
      const values = listedConstants();
      expect(values.get('COMMON')).toBe(4);
      expect(values.get('L')).toBe(1);
      expect(values.get('R')).toBe(2);
    });

    test('the same file included twice under different defines expands twice, differently', () => {
      write('top.spin2', ['#define FIRST', '#include "twice"', '#undef FIRST', '#include "twice"', 'PUB main() : r', '  r := T1 + T2']);
      write('twice.spin2', ['#ifdef FIRST', 'CON T1 = 1', '#else', 'CON T2 = 2', '#endif']);
      compileTop();
      const values = listedConstants();
      expect(values.get('T1')).toBe(1);
      expect(values.get('T2')).toBe(2);
    });

    test('nested includes: each level is read in place, and a define from the deepest reaches the top', () => {
      write('top.spin2', ['#include "mid"', '#ifdef LEAF_SEEN', 'CON S = 1', '#else', 'CON S = 0', '#endif', 'PUB main() : r', '  r := M + L + S']);
      write('mid.spin2', ['CON M = 2', '#include "sub/leaf"']);
      write('sub/leaf.spin2', ['#define LEAF_SEEN', 'CON L = 3']);
      compileTop();
      const values = listedConstants();
      expect(values.get('M')).toBe(2);
      expect(values.get('L')).toBe(3);
      expect(values.get('S')).toBe(1);
    });

    test('__FILE__ inside an include names the include; in the includer, the includer', () => {
      write('top.spin2', ['#include "finc"', 'DAT', 'tf byte "__FILE__",0', 'PUB main()']);
      write('finc.spin2', ['DAT', 'incf byte "__FILE__",0']);
      compileTop(['-i']);
      const preprocessed: string = fs.readFileSync(path.join(workDir, 'top__pre.spin2'), 'utf8');
      expect(preprocessed).toContain('incf byte "finc.spin2",0');
      expect(preprocessed).toContain('tf byte "top.spin2",0');
    });

    test('exportdef across OBJ is unchanged; an include no longer sees an export made earlier in its includer', () => {
      // pnut-ts -q -i -I inc -D A -U BLOCKED top.spin2
      write('top.spin2', [
        '#define CLK 200',
        '#pragma exportdef USE_X',
        '#pragma exportdef lowcase',
        '#pragma exportdef BLOCKED',
        '#include "seesexp"',
        'OBJ c : "child"',
        'CON RX = c.CX, RL = c.CL, RB = c.CB, RC = c.CC, RA = c.CA',
        'PUB main() : r',
        '  r := c.v() + SEES'
      ]);
      write('seesexp.spin2', ['#ifdef USE_X', 'CON SEES = 100', '#else', 'CON SEES = 200', '#endif']);
      write('inc/child.spin2', [
        '#ifdef USE_X',
        'CON CX = 1',
        '#else',
        'CON CX = 0',
        '#endif',
        '#ifdef LOWCASE',
        'CON CL = 1',
        '#else',
        'CON CL = 0',
        '#endif',
        '#ifdef BLOCKED',
        'CON CB = 1',
        '#else',
        'CON CB = 0',
        '#endif',
        '#ifdef CLK',
        'CON CC = 1',
        '#else',
        'CON CC = 0',
        '#endif',
        '#ifdef A',
        'CON CA = 1',
        '#else',
        'CON CA = 0',
        '#endif',
        'PUB v() : r'
      ]);
      compileTop(['-I', 'inc', '-D', 'A', '-U', 'BLOCKED']);
      const values = listedConstants();
      expect(values.get('RX')).toBe(1); // exported
      expect(values.get('RL')).toBe(1); // exported, name uppercased
      expect(values.get('RB')).toBe(0); // export refused by -U
      expect(values.get('RC')).toBe(0); // a #define is not exported
      expect(values.get('RA')).toBe(1); // -D reaches every file
      // The export is for OBJ children only; the include is text in the top file,
      // which does not see its own export either.
      expect(values.get('SEES')).toBe(200);
    });
  });

  // ---------------------------------------------------------------- error

  describe('error', () => {
    test('a self-include is a cycle, reported on its #include line', () => {
      write('top.spin2', ['CON X = 1', '#include "top"', 'PUB main() : r', '  r := X']);
      const result = compile(['-q', 'top.spin2']);
      expect(result.status).toBe(1);
      expect(errorLines(result)).toEqual(['top.spin2:2:error:#include cycle: top.spin2 -> top.spin2 (top.spin2:2)']);
    });

    test("a mutual include is a cycle, reported in the file that closes it; the includer's later errors are still reported", () => {
      write('top.spin2', ['CON X = 1', '#include "b"', '#endif', 'PUB main() : r', '  r := X']);
      write('b.spin2', ['CON Y = 2', '#include "top"']);
      const result = compile(['-q', 'top.spin2']);
      expect(result.status).toBe(1);
      expect(errorLines(result)).toEqual([
        'b.spin2:2:error:#include cycle: top.spin2 -> b.spin2 (top.spin2:2) -> top.spin2 (b.spin2:2)',
        'top.spin2:3:error:Must be preceeded by #IFDEF or #IFNDEF'
      ]);
    });

    test('a cycle between same-named files names each as its #include line writes it, with that line', () => {
      write('top.spin2', ['CON T = 1', '#include "a/x"', 'PUB main() : r', '  r := T']);
      write('a/x.spin2', ['CON AX = 1', '#include "../b/x"']);
      write('b/x.spin2', ['CON BX = 2', '', '#include "../a/x"']);
      const result = compile(['-q', 'top.spin2']);
      expect(result.status).toBe(1);
      expect(errorLines(result)).toEqual([
        'x.spin2:3:error:#include cycle: a/x.spin2 (top.spin2:2) -> ../b/x.spin2 (a/x.spin2:2) -> ../a/x.spin2 (../b/x.spin2:3)'
      ]);
      expect(result.stderr).toContain(`${path.join('b', 'x.spin2')}:3:error:`);
    });

    test('errors in two includes and a bad directive after them are all reported, each once', () => {
      write('top.spin2', ['#include "e1"', '#include "e2"', '#endif', 'PUB main()']);
      write('e1.spin2', ['CON E1 = 1', '#ifdef']);
      write('e2.spin2', ['CON E2 = 2', '#pragma bogus X']);
      const result = compile(['-q', 'top.spin2']);
      expect(result.status).toBe(1);
      expect(errorLines(result)).toEqual([
        'e1.spin2:2:error:Expected a preprocessor symbol',
        'e2.spin2:2:error:#pragma [BOGUS] UNSUPPORTED!',
        'top.spin2:3:error:Must be preceeded by #IFDEF or #IFNDEF'
      ]);
      expect(fs.existsSync(path.join(workDir, 'top.bin'))).toBe(false);
    });

    test('two #error directives: only the first is reported (the pass stops there)', () => {
      write('top.spin2', ['CON X = 1', '#error first', 'CON Y = 2', '#error second', 'PUB main()']);
      const result = compile(['-q', 'top.spin2']);
      expect(result.status).toBe(1);
      expect(errorLines(result)).toEqual(['top.spin2:2:error:first']);
    });

    test('an #error inside an include stops the whole pass, printed once', () => {
      write('top.spin2', ['#include "stop"', '#endif', 'PUB main()']);
      write('stop.spin2', ['CON S = 1', '#error stop here', '#endif']);
      const result = compile(['-q', 'top.spin2']);
      expect(result.status).toBe(1);
      expect(errorLines(result)).toEqual(['stop.spin2:2:error:stop here']);
      expect(result.stderr).not.toContain('Preprocessing');
    });
  });
});
