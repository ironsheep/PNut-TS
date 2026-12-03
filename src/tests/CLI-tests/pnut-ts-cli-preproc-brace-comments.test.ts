/* eslint-disable no-console */
'use strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawnSync } from 'child_process';

// A preprocessor directive inside a brace comment is comment text, wherever the
// comment opened: at column 1, after indentation, or after code on the line. PNut
// finds directives with its elementizer (REF-V52A/p2com.asm:3461-3476), so it never
// sees a '#' inside a comment. The preprocessor carries the comment state from line
// to line, and lines that an inactive #ifdef skips still open and close comments.
//
// Every compile is its own process in an OS temp directory. Each source decides the
// value of the constant Y by an #ifdef on a symbol that a hidden #define would set:
// Y = 2 means the #define ran, Y = 3 means it was ignored.

const toolPath: string = path.resolve(__dirname, '../../pnut-ts.js');

interface iRunResult {
  status: number | null;
  output: string; // stdout followed by stderr
  listing: string; // empty when no listing was written
}

describe('preprocessor directives inside brace comments', () => {
  let workDir: string;

  beforeEach(() => {
    workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pnut-preproc-brace-'));
  });

  afterEach(() => {
    fs.rmSync(workDir, { recursive: true, force: true });
  });

  function compile(name: string, lines: string[], flags: string[] = []): iRunResult {
    fs.writeFileSync(path.join(workDir, `${name}.spin2`), `${lines.join('\n')}\n`);
    const result = spawnSync(process.execPath, [toolPath, '-l', ...flags, '--', `${name}.spin2`], {
      cwd: workDir,
      encoding: 'utf8',
      timeout: 60000
    });
    const listingPath = path.join(workDir, `${name}.lst`);
    return {
      status: result.status,
      output: `${result.stdout}${result.stderr}`,
      listing: fs.existsSync(listingPath) ? fs.readFileSync(listingPath, 'utf8') : ''
    };
  }

  // the value of a CON integer as the listing's symbol table gives it
  function conValue(result: iRunResult, name: string): number | undefined {
    const match = new RegExp(`VALUE: ([0-9A-F]+)\\s+NAME: ${name}\\s*$`, 'm').exec(result.listing);
    return match !== null ? parseInt(match[1], 16) : undefined;
  }

  // the comment lines, then the #ifdef that shows whether the #define inside ran
  function hiddenDefineProgram(commentLines: string[]): string[] {
    return ['CON', ...commentLines, '#ifdef INSIDE', '  Y = 2', '#else', '  Y = 3', '#endif', '', 'PUB main()'];
  }

  function expectCompiled(result: iRunResult): void {
    expect(result.output).not.toContain('error');
    expect(result.status).toBe(0);
  }

  describe('a comment opened anywhere hides the directives inside it', () => {
    test('a { opened after code on the line', () => {
      const result = compile('mid_brace', hiddenDefineProgram(['  X = 1 { open', '#define INSIDE', '}']));
      expectCompiled(result);
      expect(conValue(result, 'X')).toBe(1);
      expect(conValue(result, 'Y')).toBe(3);
    });

    test('a { opened after indentation', () => {
      const result = compile('indent_brace', hiddenDefineProgram(['  X = 1', '  { open', '#define INSIDE', '}']));
      expectCompiled(result);
      expect(conValue(result, 'Y')).toBe(3);
    });

    test('a {{ opened after indentation', () => {
      const result = compile('indent_doc', hiddenDefineProgram(['  X = 1', '  {{ open', '#define INSIDE', '}}']));
      expectCompiled(result);
      expect(conValue(result, 'Y')).toBe(3);
    });

    test('a {{ opened after code on the line', () => {
      const result = compile('mid_doc', hiddenDefineProgram(['  X = 1 {{ open', '#define INSIDE', '}}']));
      expectCompiled(result);
      expect(conValue(result, 'X')).toBe(1);
      expect(conValue(result, 'Y')).toBe(3);
    });

    test('a { left open one level deep after a nested comment closes on the line', () => {
      const result = compile('nested_brace', hiddenDefineProgram(['  X = 1 { a { b }', '#define INSIDE', '}', '  Z = 4']));
      expectCompiled(result);
      expect(conValue(result, 'Y')).toBe(3);
      expect(conValue(result, 'Z')).toBe(4);
    });

    test('a { opened on a line an inactive #ifdef skips still hides the #endif inside it', () => {
      const result = compile(
        'inactive_brace',
        hiddenDefineProgram(['  X = 1', '#ifdef NOPE', '  W = 9 { opened in skipped code', '#endif', '#define INSIDE', '}', '#endif'])
      );
      expectCompiled(result);
      expect(conValue(result, 'W')).toBeUndefined();
      expect(conValue(result, 'Y')).toBe(3);
    });
  });

  // Stability guards: these pass on the code before comment state was tracked on
  // every line, and pin that tracking it changed none of them.
  describe('stability guards', () => {
    test('a { opened at column 1 hides the #define inside it, as before', () => {
      const result = compile('col1_brace', hiddenDefineProgram(['  X = 1', '{ open', '#define INSIDE', '}']));
      expectCompiled(result);
      expect(conValue(result, 'Y')).toBe(3);
    });

    test('a {{ opened at column 1 hides the #define inside it, as before', () => {
      const result = compile('col1_doc', hiddenDefineProgram(['  X = 1', '{{ open', '#define INSIDE', '}}']));
      expectCompiled(result);
      expect(conValue(result, 'Y')).toBe(3);
    });

    test('a { comment closed on its own line hides nothing after it', () => {
      const result = compile('closed_brace', hiddenDefineProgram(['  X = 1 { note { nested } }', '#define INSIDE']));
      expectCompiled(result);
      expect(conValue(result, 'Y')).toBe(2);
    });

    test('a { opened after code and closed on a later line continues the statement', () => {
      // The pattern of TEST/LARGE-tests/TOF/p2textdrv.spin2:337-340: a call split over
      // lines by trailing comments. The comment must reach the elementizer as written,
      // or the call ends at the first line's comma.
      const result = compile('split_call', [
        'PUB main() | r',
        '  r := sum(1,     { first',
        '}        2)       { second',
        '}',
        'PUB sum(a, b) : c',
        '  c := a + b'
      ]);
      expectCompiled(result);
    });

    test('a { opened after code and closed on a later line joins a CON line', () => {
      const result = compile('split_con', hiddenDefineProgram(['  X = 1 { open', '#define INSIDE', '}, W = 4']));
      expectCompiled(result);
      expect(conValue(result, 'W')).toBe(4);
      expect(conValue(result, 'Y')).toBe(3);
    });

    test('a { inside a string opens no comment', () => {
      const result = compile('string_brace', ['DAT', '  byte "a { b", 0', '#define INSIDE', ...hiddenDefineProgram([])]);
      expectCompiled(result);
      expect(conValue(result, 'Y')).toBe(2);
    });

    test("a { inside a ' comment opens no comment", () => {
      const result = compile('tick_brace', hiddenDefineProgram(["  X = 1 ' a { b", '#define INSIDE']));
      expectCompiled(result);
      expect(conValue(result, 'Y')).toBe(2);
    });

    // inside DEBUG backtick text a brace is still read as a comment (an unclosed one is
    // Expected "}", as in PNut v55), but one closed on the line hides nothing after it
    test('a {c} closed inside a DEBUG backtick string hides no later directive', () => {
      const result = compile('debug_brace', ['PUB go()', '  debug(`a {c} b)', '#define INSIDE', ...hiddenDefineProgram([])]);
      expectCompiled(result);
      expect(conValue(result, 'Y')).toBe(2);
    });

    test("a ' in DEBUG backtick text ends the brace scan, so a { after it opens no comment", () => {
      const result = compile('debug_tick_apostrophe', ['PUB go()', "  debug(`don't { b)", '#define INSIDE', ...hiddenDefineProgram([])]);
      expectCompiled(result);
      expect(conValue(result, 'Y')).toBe(2);
    });
  });

  describe('a comment left open at end of file', () => {
    test('an open { that hides the #endif is reported only as Expected "}", at end of file', () => {
      const result = compile('swallowed_endif', ['#ifdef NOPE', 'CON A = 1 { never closed', '#endif', 'PUB main()']);
      expect(result.status).not.toBe(0);
      // four lines and a final newline: PNut reports end of file as line 5
      expect(result.output).toContain('swallowed_endif.spin2:5:error:Expected "}"');
      expect(result.output).not.toContain('Expected #ENDIF');
    });

    test('an open {{ after code that hides the #endif is reported only as Expected "}}", at end of file', () => {
      const result = compile('swallowed_endif_doc', ['#ifdef NOPE', 'CON A = 1 {{ never closed', '#endif', 'PUB main()']);
      expect(result.status).not.toBe(0);
      expect(result.output).toContain('swallowed_endif_doc.spin2:5:error:Expected "}}"');
      expect(result.output).not.toContain('Expected #ENDIF');
    });

    test('an open {{ at column 1 that hides the #endif is reported only as Expected "}}", at end of file', () => {
      const result = compile('swallowed_endif_doc_col1', ['#ifdef NOPE', '{{ never closed', '#endif', 'PUB main()']);
      expect(result.status).not.toBe(0);
      expect(result.output).toContain('swallowed_endif_doc_col1.spin2:5:error:Expected "}}"');
      expect(result.output).not.toContain('Expected #ENDIF');
    });

    // stability guard: reported by the elementizer before, by the preprocessor now
    test('an open {{ after code with no #ifdef is reported at end of file', () => {
      const result = compile('open_doc_at_eof', ['CON A = 1 {{ never closed', 'PUB main()']);
      expect(result.status).not.toBe(0);
      expect(result.output).toContain('open_doc_at_eof.spin2:3:error:Expected "}}"');
    });

    // stability guard: reported by the elementizer before, by the preprocessor now
    test('an open { after code on the last line is reported at end of file', () => {
      const result = compile('open_at_eof', ['{Spin2_v55}', 'PUB main()', '  return { oops']);
      expect(result.status).not.toBe(0);
      expect(result.output).toContain('open_at_eof.spin2:4:error:Expected "}"');
    });
  });
});
