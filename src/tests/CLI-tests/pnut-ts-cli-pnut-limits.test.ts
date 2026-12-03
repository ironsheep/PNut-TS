/* eslint-disable no-console */
'use strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawnSync } from 'child_process';

// Limits that must match PNut (PNut-Fusion-Fixes plan section 12):
//   A20  VAR size is checked against the constant obj_size_limit ($100000), never against
//        the hub limit a child's DAT "orgh addr,limit" set (p2com.asm 4639-4679).
//   A21  the 1025th OBJ instance is an error: cmp eax,objs_limit / je error_loxoie before
//        inc [obj_count] (p2com.asm 4120-4122).
//   A22  "#sym" where sym is a DAT label outside the cog register range is an error:
//        Expected a register symbol (p2com.asm 9387-9391).
//
// Every compile is its own process in an OS temp directory.

const toolPath: string = path.resolve(__dirname, '../../pnut-ts.js');

describe('limits that match PNut', () => {
  let workDir: string;

  beforeEach(() => {
    workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pnut-limits-'));
  });

  afterEach(() => {
    fs.rmSync(workDir, { recursive: true, force: true });
  });

  // write the files, compile top.spin2; return the exit status and the combined output
  function compile(files: { [name: string]: string[] }): { status: number | null; output: string } {
    for (const name of Object.keys(files)) {
      fs.writeFileSync(path.join(workDir, name), files[name].join('\n') + '\n');
    }
    const result = spawnSync(process.execPath, [toolPath, '-q', '--', 'top.spin2'], {
      cwd: workDir,
      encoding: 'utf8',
      timeout: 60000
    });
    return { status: result.status, output: `${result.stdout}${result.stderr}` };
  }

  // a parent whose VAR holds the given declarations, over a child with the given hub limit
  function parentOverChild(childOrgh: string, varLines: string[]): { status: number | null; output: string } {
    return compile({
      'c.spin2': ['PUB go()', 'DAT', `  ${childOrgh}`, '  long 0'],
      'top.spin2': ['OBJ', '  c : "c"', 'VAR', ...varLines, 'PUB main()', '  c.go()']
    });
  }

  // five arrays of one child; the last one holds 'lastCount' instances (A21)
  function instances(lastCount: number): { status: number | null; output: string } {
    return compile({
      'x.spin2': ['PUB go()', '  return'],
      'top.spin2': [
        'OBJ',
        '  a[255] : "x"',
        '  b[255] : "x"',
        '  c[255] : "x"',
        '  d[255] : "x"',
        `  e[${lastCount}] : "x"`,
        'PUB main()',
        '  return'
      ]
    });
  }

  describe('A20: VAR size is checked against obj_size_limit', () => {
    test('a child orgh $400,$800 does not shrink the parent VAR space', () => {
      const result = parentOverChild('orgh $400,$800', ['  long arr[600]']);
      expect(result.output).not.toContain('error');
      expect(result.status).toBe(0);
    });

    test('a child orgh $400,$404 does not shrink it either: VAR one long below the limit gets past m601', () => {
      // 4 + $3FFFE longs ends at $FFFFC, below $100000: the too-much-space check passes and
      // the later whole-program size check is what reports.
      const result = parentOverChild('orgh $400,$404', ['  long b[$3FFFE]']);
      expect(result.output).not.toContain('m601');
      expect(result.output).toContain('Program requirement exceeds 512KB hub RAM');
    });

    test('VAR reaching exactly $100000 is rejected, whatever the child limit', () => {
      for (const childOrgh of ['orgh $400,$800', 'orgh']) {
        const result = parentOverChild(childOrgh, ['  long b[$3FFFF]']);
        expect(result.status).not.toBe(0);
        expect(result.output).toContain('Too much variable space is declared (m601)');
      }
    });

    test('alignment is checked against obj_size_limit: ending at $FFFFC passes, $100000 is m602', () => {
      const ok = parentOverChild('orgh $400,$800', ['  long b[$3FFFD]', '  byte q[4]']);
      expect(ok.output).not.toContain('m60');
      const over = parentOverChild('orgh $400,$800', ['  long b[$3FFFD]', '  byte q[5]']);
      expect(over.output).toContain('Too much variable space is declared (m602)');
    });
  });

  describe('A21: 1024 OBJ instances', () => {
    test('1024 instances are accepted', () => {
      const result = instances(4);
      expect(result.output).not.toContain('error');
      expect(result.status).toBe(0);
    });

    test('the 1025th instance is an error at its line', () => {
      const result = instances(5);
      expect(result.status).not.toBe(0);
      expect(result.output).toContain('top.spin2:6:error:Limit of 1024 OBJ instances exceeded');
    });
  });

  describe('A22: #symbol needs a register symbol', () => {
    test('#cogsym of a label in the cog register range works', () => {
      const result = compile({ 'top.spin2': ['PUB main() | x', '  x := #cogsym', 'DAT', '  org', 'cogsym long 0'] });
      expect(result.output).not.toContain('error');
      expect(result.status).toBe(0);
    });

    test('#sym at register $3FF, the highest below $400, is accepted', () => {
      const result = compile({ 'top.spin2': ['PUB main() | x', '  x := #topsym', 'DAT', '  org $3FF', 'topsym long 0'] });
      expect(result.output).not.toContain('error');
      expect(result.status).toBe(0);
    });

    test('#hubsym, a label at hub address $400, is an error at its line', () => {
      const result = compile({ 'top.spin2': ['PUB main() | x', '  x := #hubsym', 'DAT', '  orgh', 'hubsym long 0'] });
      expect(result.status).not.toBe(0);
      expect(result.output).toContain('top.spin2:2:error:Expected a register symbol');
    });
  });
});
