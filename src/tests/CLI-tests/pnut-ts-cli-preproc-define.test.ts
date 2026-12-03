/* eslint-disable no-console */
'use strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawnSync } from 'child_process';

// #define substitution, redefinition, #else order and the exportdef NOTEs
// (PNut-Fusion-Fixes plan §5: R1, R2, R3, A24, B9).
//
// Substitution replaces whole identifiers only, looked up upper-cased, with one rule
// in code and inside strings. Number literals are consumed whole, comments are left
// alone (including the continuation lines of a comment opened on an earlier line),
// and a name right after a single '.' is a member, not a define.
//
// Every compile is its own process in an OS temp directory, run with -i so the
// preprocessed text (<name>__pre.spin2) can be read beside the listing.

const toolPath: string = path.resolve(__dirname, '../../pnut-ts.js');
const packageVersion: string = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../../package.json'), 'utf8')).version;

interface iRunResult {
  status: number | null;
  output: string; // stdout followed by stderr
  listing: string; // empty when no listing was written
  pre: string[]; // the preprocessed lines of the top file; empty when none was written
}

describe('#define substitution, redefinition, #else order and exportdef notes', () => {
  let workDir: string;

  beforeEach(() => {
    workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pnut-preproc-define-'));
  });

  afterEach(() => {
    fs.rmSync(workDir, { recursive: true, force: true });
  });

  function writeSource(name: string, lines: string[]): void {
    fs.writeFileSync(path.join(workDir, `${name}.spin2`), `${lines.join('\n')}\n`);
  }

  function readPre(name: string): string[] {
    const prePath = path.join(workDir, `${name}__pre.spin2`);
    return fs.existsSync(prePath) ? fs.readFileSync(prePath, 'utf8').split('\n') : [];
  }

  function compile(name: string, lines: string[], flags: string[] = []): iRunResult {
    writeSource(name, lines);
    const result = spawnSync(process.execPath, [toolPath, '-i', '-l', ...flags, '--', `${name}.spin2`], {
      cwd: workDir,
      encoding: 'utf8',
      timeout: 60000
    });
    const listingPath = path.join(workDir, `${name}.lst`);
    return {
      status: result.status,
      output: `${result.stdout}${result.stderr}`,
      listing: fs.existsSync(listingPath) ? fs.readFileSync(listingPath, 'utf8') : '',
      pre: readPre(name)
    };
  }

  // the value of a CON integer as the listing's symbol table gives it
  function conValue(result: iRunResult, name: string): number | undefined {
    const match = new RegExp(`VALUE: ([0-9A-F]+)\\s+NAME: ${name}\\s*$`, 'm').exec(result.listing);
    return match !== null ? parseInt(match[1], 16) : undefined;
  }

  function expectCompiled(result: iRunResult): void {
    expect(result.output).not.toContain('error');
    expect(result.status).toBe(0);
  }

  describe('normal', () => {
    test('#define foo 7 substitutes both FOO and foo', () => {
      const result = compile('lower_define', ['#define foo 7', 'CON', '  X = FOO + foo', 'PUB main()']);
      expectCompiled(result);
      expect(conValue(result, 'X')).toBe(14);
    });

    test('-D SYM with #define SYM 9 takes the source value, silently', () => {
      const result = compile('cli_then_source', ['#define SYM 9', 'CON', '  C = SYM', 'PUB main()'], ['-D', 'SYM']);
      expectCompiled(result);
      expect(result.output).not.toContain('warning');
      expect(conValue(result, 'C')).toBe(9);
    });

    test('byte "__VERSION__",0 gives the version string', () => {
      const result = compile('version_string', ['DAT', '  byte "__VERSION__",0', 'PUB main()']);
      expectCompiled(result);
      expect(result.pre).toContain(`  byte "${packageVersion}",0`);
    });

    test('#define MSG "hi" then byte MSG,0 compiles to the string', () => {
      const result = compile('quoted_value', ['#define MSG "hi"', 'DAT', '  byte MSG,0', 'PUB main()']);
      expectCompiled(result);
      expect(result.pre).toContain('  byte "hi",0');
    });

    test('#define ONE 5 makes both "ONE" and "one" in a string "5"', () => {
      const result = compile('word_in_string', ['#define ONE 5', 'DAT', '  byte "ONE",0', '  byte "one",0', 'PUB main()']);
      expectCompiled(result);
      expect(result.pre.filter((line) => line === '  byte "5",0')).toHaveLength(2);
    });

    test('a multi-word value substituted inside a string gives all its words', () => {
      const result = compile('multi_in_string', ['#define MSG hello there world', 'DAT', '  byte "MSG",0', 'PUB main()']);
      expectCompiled(result);
      expect(result.pre).toContain('  byte "hello there world",0');
    });

    // Pinned: one rule for code and strings means a value that holds quotes ends the
    // string early. "say "hi"" elementizes as "say ", hi, "" -- the empty string.
    test('a quoted value substituted inside a string gives "say "hi"" and the Empty string error', () => {
      const result = compile('quoted_in_string', ['#define MSG "hi"', 'DAT', '  byte "say MSG",0', 'PUB main()']);
      expect(result.pre).toContain('  byte "say "hi"",0');
      expect(result.status).not.toBe(0);
      expect(result.output).toContain('quoted_in_string.spin2:3:error:Empty string');
    });

    // Pinned: a bare #define stores the text 1, which substitutes like any value.
    test('a bare #define FLAG makes "flag" in a string "1"', () => {
      const result = compile('bare_in_string', ['#define FLAG', 'DAT', '  byte "flag",0', 'PUB main()']);
      expectCompiled(result);
      expect(result.pre).toContain('  byte "1",0');
    });
  });

  describe('edge', () => {
    test('part of an identifier, a string word or a number literal is never substituted', () => {
      const result = compile('partial_words', [
        '#define ONE 5',
        '#define ABC 2',
        'CON',
        '  NONE_X = 1, ONE_ONE = 2',
        '  H = $ABC',
        '  B = %ABC',
        '  D = 1_ABC',
        'DAT',
        '  byte "NONE",0',
        'PUB main()'
      ]);
      expect(result.pre).toContain('  NONE_X = 1, ONE_ONE = 2');
      expect(result.pre).toContain('  H = $ABC');
      expect(result.pre).toContain('  B = %ABC');
      expect(result.pre).toContain('  D = 1_ABC');
      expect(result.pre).toContain('  byte "NONE",0');
    });

    test('a tick comment and a closed brace comment are left alone', () => {
      const result = compile('line_comments', [
        '#define ONE 5',
        'CON',
        "  X = ONE ' ONE in a tick comment",
        '  Y = ONE { ONE in a brace comment }',
        'PUB main()'
      ]);
      expectCompiled(result);
      expect(result.pre).toContain("  X = 5 ' ONE in a tick comment");
      expect(result.pre).toContain('  Y = 5 { ONE in a brace comment }');
    });

    test('ONE on a continuation line of a multi-line brace or doc comment is left alone', () => {
      const result = compile('continuation_lines', [
        '#define ONE 5',
        'CON',
        '  X = ONE { brace comment opened after code',
        '  ONE in brace after code',
        '  }',
        '{ brace comment at column 1',
        '  ONE in brace at column 1',
        '}',
        '  {{ doc comment, indented',
        '  ONE in doc indented',
        '  }}',
        '{{ doc comment at column 1',
        '  ONE in doc at column 1',
        '}}',
        '  Y = 1 {{ doc comment opened after code',
        '  ONE in doc after code',
        '  }}',
        'PUB main()'
      ]);
      expectCompiled(result);
      expect(conValue(result, 'X')).toBe(5);
      for (const where of ['brace after code', 'doc indented', 'doc at column 1', 'doc after code']) {
        expect(result.pre).toContain(`  ONE in ${where}`);
      }
      // a column-1 brace comment is blanked, so its text never reaches the output
      expect(result.pre.join('\n')).not.toContain('5 in brace at column 1');
    });

    test('with AB and ABC both defined, ABC substitutes as itself', () => {
      const result = compile('longest_name', ['#define AB 1', '#define ABC 2', 'CON', '  X = ABC', '  Y = AB', 'PUB main()']);
      expectCompiled(result);
      expect(conValue(result, 'X')).toBe(2);
      expect(conValue(result, 'Y')).toBe(1);
    });

    test('obj.ONE is a member and is left alone; 0..ONE is a range and is substituted', () => {
      writeSource('member_child', ['CON', '  ONE = 42', 'PUB go()']);
      const result = compile('member_top', [
        '#define ONE 5',
        'OBJ',
        '  c : "member_child"',
        'CON',
        '  K = c.ONE',
        'PUB main() : r',
        '  case r',
        '    0..ONE: r := 1',
        '  c.go()'
      ]);
      expectCompiled(result);
      expect(result.pre).toContain('  K = c.ONE');
      expect(result.pre).toContain('    0..5: r := 1');
      expect(conValue(result, 'K')).toBe(42);
    });

    test('the same value redefined is silent', () => {
      const result = compile('same_value', ['#define SAME 3', '#define SAME 3', 'CON', '  X = SAME', 'PUB main()']);
      expectCompiled(result);
      expect(result.output).not.toContain('warning');
      expect(conValue(result, 'X')).toBe(3);
    });

    test('"v__VERSION__x" is one word and is left alone', () => {
      const result = compile('version_in_word', ['DAT', '  byte "v__VERSION__x",0', 'PUB main()']);
      expectCompiled(result);
      expect(result.pre).toContain('  byte "v__VERSION__x",0');
    });
  });

  describe('error', () => {
    test('a different-value redefinition warns once and the new value holds from that line on', () => {
      const result = compile('redefined', ['#define V 1', 'CON', '  A = V', '#define V 2', '  B = V', 'PUB main()']);
      expectCompiled(result);
      const warnings = result.output.split('\n').filter((line) => line.includes(':warning:'));
      expect(warnings).toHaveLength(1);
      expect(warnings[0]).toContain('redefined.spin2:4:warning:#define [V] redefined: [1] replaced by [2]');
      expect(conValue(result, 'A')).toBe(1);
      expect(conValue(result, 'B')).toBe(2);
    });

    test('#define __P2__ 5 warns and keeps the built-in', () => {
      const result = compile('builtin_redefined', ['#define __P2__ 5', '#ifdef __P2__', 'CON X = 1', '#endif', 'PUB main()']);
      expectCompiled(result);
      expect(result.output).toContain('builtin_redefined.spin2:1:warning:#define [__P2__] redefines a built-in symbol; built-in kept');
      expect(conValue(result, 'X')).toBe(1);
    });

    test.each([
      ['#else', ['#ifdef A', '#else', '#else', '#endif', 'PUB main()']],
      ['#elseifdef', ['#ifdef A', '#else', '#elseifdef B', '#endif', 'PUB main()']],
      ['#elseifndef', ['#ifndef A', '#else', '#elseifndef B', '#endif', 'PUB main()']]
    ])('%s after the block #else gives Expected #ENDIF at line 3', (_directive, lines) => {
      const result = compile('else_after_else', lines);
      expect(result.status).not.toBe(0);
      expect(result.output).toContain('else_after_else.spin2:3:error:Expected #ENDIF');
    });

    test('byte "__FILE__",0 inside an include gives the include\'s name', () => {
      writeSource('named_inc', ['DAT', '  inc_name byte "__FILE__",0']);
      const result = compile('file_top', ['#include "named_inc"', 'DAT', '  top_name byte "__FILE__",0', 'PUB main()']);
      expectCompiled(result);
      expect(result.pre).toContain('  inc_name byte "named_inc.spin2",0');
      expect(result.pre).toContain('  top_name byte "file_top.spin2",0');
    });
  });

  describe('exportdef notes (B9)', () => {
    test('a repeat export says already exported; an export of a -D symbol says -D', () => {
      writeSource('note_child', ['PUB go()']);
      const result = compile(
        'note_top',
        ['#pragma exportdef FEAT', '#pragma exportdef FEAT', '#pragma exportdef CLI', 'OBJ', '  c : "note_child"', 'PUB main()', '  c.go()'],
        ['-D', 'CLI']
      );
      expectCompiled(result);
      expect(result.pre).toContain("' NOTE: #pragma exportdef FEAT IGNORED, already exported");
      expect(result.pre).toContain(`' NOTE: #pragma exportdef CLI IGNORED, already defined by "-D CLI" on command line`);
    });

    test("a child's #ifdef NOTE names the export or the -D the symbol came from", () => {
      writeSource('origin_child', ['#ifdef FEAT', '#endif', '#ifdef CLI', '#endif', 'PUB go()']);
      const result = compile('origin_top', ['#pragma exportdef FEAT', 'OBJ', '  c : "origin_child"', 'PUB main()', '  c.go()'], ['-D', 'CLI']);
      expectCompiled(result);
      const childPre: string[] = readPre('origin_child');
      expect(childPre).toContain("' NOTE: FEAT provided by #pragma exportdef FEAT");
      expect(childPre).toContain("' NOTE: CLI provided on command line using -D CLI");
      expect(childPre.join('\n')).not.toContain('FEAT provided on command line');
    });
  });
});
