/* eslint-disable no-console */
'use strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawnSync } from 'child_process';

// Elementizer scan bookkeeping, seen through the compiler's output: a brace comment
// removed from the middle of a line must leave every later token at its true place
// (value, column, DEBUG text), a numeric literal of any length is judged by the
// 32-bit rule, a '[' repeat count may follow a binary or quaternary literal, and a
// '...' continuation at the very end of a file with no final newline ends.
//
// Every compile is its own process in an OS temp directory. The expected bytes are
// computed from the language rules (for example 1+2+4 is 7), not from a GOLD file.

const toolPath: string = path.resolve(__dirname, '../../pnut-ts.js');

interface iRunResult {
  status: number | null;
  timedOut: boolean;
  output: string; // stdout followed by stderr
  bin: Buffer | undefined;
}

describe('elementizer scan bookkeeping', () => {
  let workDir: string;

  beforeEach(() => {
    workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pnut-elem-scan-'));
  });

  afterEach(() => {
    fs.rmSync(workDir, { recursive: true, force: true });
  });

  function compile(name: string, source: string, flags: string[] = [], timeoutMs: number = 60000): iRunResult {
    fs.writeFileSync(path.join(workDir, `${name}.spin2`), source);
    const result = spawnSync(process.execPath, [toolPath, ...flags, '--', `${name}.spin2`], {
      cwd: workDir,
      encoding: 'utf8',
      maxBuffer: 1 << 28,
      timeout: timeoutMs
    });
    const binPath = path.join(workDir, `${name}.bin`);
    return {
      status: result.status,
      timedOut: result.error !== undefined && (result.error as NodeJS.ErrnoException).code === 'ETIMEDOUT',
      output: `${result.stdout}${result.stderr}`,
      bin: fs.existsSync(binPath) ? fs.readFileSync(binPath) : undefined
    };
  }

  // a program holding only DAT data: the binary is exactly the data bytes
  function dataBytes(name: string, conLines: string[], dataExpr: string): number[] {
    const source = `CON\n${conLines.map((line) => `  ${line}`).join('\n')}\n\nDAT\n  org\n  byte ${dataExpr}\n`;
    const result = compile(name, source);
    expect(result.output).not.toContain('error');
    expect(result.status).toBe(0);
    return Array.from(result.bin as Buffer);
  }

  describe('{{doc}} comment followed by code on the same line', () => {
    test('1 {{d}}+2+4 and 10 {{two words}}-3 both evaluate to 7', () => {
      expect(dataBytes('doc_mid', ['A = 1 {{d}}+2+4', 'B = 10 {{two words}}-3'], 'A, B')).toEqual([7, 7]);
    });

    test('a column-1 {{d}} before a constant name leaves the name intact', () => {
      expect(dataBytes('doc_col1', ['A = 1', '{{d}}F = 3'], 'A, F')).toEqual([1, 3]);
    });

    test('two {{..}} comments back to back before an expression', () => {
      expect(dataBytes('doc_pair', ['A = {{d}}{{e}}+2+4'], 'A')).toEqual([6]);
    });

    test('a {{..}} comment spanning lines leaves the rest of its closing line intact', () => {
      expect(dataBytes('doc_multi', ['A = 1 {{a', 'b}}+2+4'], 'A')).toEqual([7]);
    });
  });

  describe('{brace} comment not at column 1', () => {
    test('a nested {a{b}c} comment and a {x / y} comment spanning lines both leave later code intact', () => {
      expect(dataBytes('brace_forms', ['A = 1 {a{b}c}+1', 'B = 5 {x', 'y}+1'], 'A, B')).toEqual([2, 6]);
    });

    test('debug({c} udec(abc)) gives the same bytes as debug( udec(abc)), including the text A a b c', () => {
      const withComment = compile('dbg_c', 'PUB main() | abc\n  debug({c} udec(abc))\n', ['-d']);
      const without = compile('dbg_plain', 'PUB main() | abc\n  debug(udec(abc))\n', ['-d']);
      expect(withComment.status).toBe(0);
      expect(without.status).toBe(0);
      expect((withComment.bin as Buffer).equals(without.bin as Buffer)).toBe(true);
      expect((withComment.bin as Buffer).indexOf(Buffer.from([0x41, 0x61, 0x62, 0x63]))).toBeGreaterThanOrEqual(0);
    });

    test('two comments on one DEBUG line give the same bytes as the line without them', () => {
      const withComment = compile('dbg_two_c', 'PUB main() | abc\n  debug(udec(abc){c}, udec(abc))\n', ['-d']);
      const without = compile('dbg_two_plain', 'PUB main() | abc\n  debug(udec(abc), udec(abc))\n', ['-d']);
      expect(withComment.status).toBe(0);
      expect(without.status).toBe(0);
      expect((withComment.bin as Buffer).equals(without.bin as Buffer)).toBe(true);
    });

    test('a statement that follows a {c} comment on its line stays inside the repeat block it sits in', () => {
      // repeat at column 5; the x++ statement is at column 6 in both programs
      const withComment = compile('rep_c', 'PUB main() | x\n    repeat\n  {c}x++\n');
      const withSpaces = compile('rep_sp', 'PUB main() | x\n    repeat\n     x++\n');
      expect(withComment.status).toBe(0);
      expect(withSpaces.status).toBe(0);
      expect((withComment.bin as Buffer).equals(withSpaces.bin as Buffer)).toBe(true);
    });
  });

  describe('binary and quaternary literals followed by a repeat count', () => {
    test('byte %0101[4], %%0123[2], $5[4] give 05 05 05 05 1B 1B 05 05 05 05', () => {
      const source = 'DAT\n  org\n  byte %0101[4], %%0123[2], $5[4]\n';
      const result = compile('repeat_counts', source);
      expect(result.status).toBe(0);
      expect(Array.from(result.bin as Buffer)).toEqual([5, 5, 5, 5, 0x1b, 0x1b, 5, 5, 5, 5]);
    });
  });

  describe('numeric literal length', () => {
    test('400 zeros then 1 is the legal value 1', () => {
      expect(dataBytes('zeros', [`A = ${'0'.repeat(400)}1`], 'A')).toEqual([1]);
    });

    test.each([
      ['400-digit decimal', '9'.repeat(400)],
      ['300-digit hexadecimal', `$${'F'.repeat(300)}`],
      ['1100-digit binary', `%${'1'.repeat(1100)}`],
      ['600-digit quaternary', `%%${'3'.repeat(600)}`]
    ])('a %s literal is reported as exceeding 32 bits, on its own line', (_label: string, literal: string) => {
      const result = compile('too_long', `CON\n  A = 1\n  B = ${literal}\n`);
      expect(result.status).toBe(1);
      expect(result.output).toContain('too_long.spin2:3:error:Constant exceeds 32 bits');
      expect(result.output).not.toContain('BigInt');
    });
  });

  describe('... continuation at the end of a file', () => {
    test('a file ending in ... with no final newline ends within the timeout', () => {
      const result = compile('dots_at_eof', 'PUB main()\n  return\n...', [], 20000);
      expect(result.timedOut).toBe(false);
      expect(result.status === 0 || result.status === 1).toBe(true);
    });

    test('an indented ... line, then another, with no final newline ends within the timeout', () => {
      const result = compile('dots_indented', 'PUB main()\n  return\n   ...\n   ...', [], 20000);
      expect(result.timedOut).toBe(false);
      expect(result.status === 0 || result.status === 1).toBe(true);
    });
  });
});
