/* eslint-disable no-console */
'use strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawnSync } from 'child_process';

// Every line the preprocessor hands the elementizer carries the id of the file it was read
// from, so an #included file's lines are read against that file: an error in it names it at
// its own line, and a debug() in it stores its own text (PNut-Fusion-Fixes plan section 7,
// A19 and A29). Before, the includer's id went on every element and the line text was looked
// up by line number alone, last match winning.
//
// Each case builds its sources in an OS temp directory and runs the compiler as its own
// process, as pnut-ts-cli-include.test.ts does.

const toolPath: string = path.resolve(__dirname, '../../pnut-ts.js');

interface iRunResult {
  status: number | null;
  stderr: string;
}

describe('an #included file is known by its own id: errors and DEBUG text name the right file', () => {
  let workDir: string;

  beforeEach(() => {
    workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pnut-include-identity-'));
  });

  afterEach(() => {
    fs.rmSync(workDir, { recursive: true, force: true });
  });

  function write(relPath: string, lines: string[]): void {
    const fileSpec: string = path.join(workDir, relPath);
    fs.mkdirSync(path.dirname(fileSpec), { recursive: true });
    fs.writeFileSync(fileSpec, `${lines.join('\n')}\n`);
  }

  function compile(args: string[]): iRunResult {
    const result = spawnSync(process.execPath, [toolPath, '-q', ...args], { cwd: workDir, encoding: 'utf8' });
    return { status: result.status, stderr: result.stderr };
  }

  /** the error lines of a run, without the folder in front of each file name or the (mNNN) tag */
  function errorLines(result: iRunResult): string[] {
    return result.stderr
      .split(/\r?\n/)
      .filter((line) => /:error:/.test(line))
      .map((line) => line.replace(/^.*?([^/\\]+\.spin2:\d+:error:)/, '$1').replace(/ \(m\d+\)$/, ''));
  }

  function build(args: string[]): void {
    const result: iRunResult = compile(args);
    if (result.status !== 0) {
      console.log(`compile failed:\n${result.stderr}`);
    }
    expect(result.status).toBe(0);
  }

  // ---------------------------------------------------------------- normal

  test('a compile error on line N of an include is reported as that include at line N', () => {
    write('inc.spin2', ['PUB helper()', '', '', '  junk junk']);
    write('top.spin2', ['PUB main()', '#include "inc.spin2"']);
    const result: iRunResult = compile(['top.spin2']);
    expect(result.status).toBe(1);
    expect(errorLines(result)).toEqual(['inc.spin2:4:error:Expected an instruction or variable']);
  });

  test('an error in the includer after the include is still the includer, at its own line', () => {
    write('inc.spin2', ['PUB helper()', '  return', '', '']);
    write('top.spin2', ['#include "inc.spin2"', 'PUB main()', '  junk junk']);
    const result: iRunResult = compile(['top.spin2']);
    expect(result.status).toBe(1);
    expect(errorLines(result)).toEqual(['top.spin2:3:error:Expected an instruction or variable']);
  });

  // ---------------------------------------------------------------- edge

  test('an include placed first: the DEBUG bytes hold inchelp and topvar, and equal the flattened build', () => {
    // debug() sits on line 4 of both files, so a lookup by line number alone finds two
    // candidates; the include's lines come first, and the last match (the includer's) used to win
    const incLines: string[] = ['CON _clkfreq = 200_000_000', '', 'PUB helper() | inchelp', '  debug(udec(inchelp))'];
    const topLines: string[] = ['', 'PUB main() | topvar', '  debug(udec(topvar))'];
    write('inc.spin2', incLines);
    write('top.spin2', ['#include "inc.spin2"', ...topLines]);
    write('flat.spin2', [...incLines, ...topLines]);
    build(['-d', 'top.spin2']);
    build(['-d', 'flat.spin2']);
    const withInclude: Buffer = fs.readFileSync(path.join(workDir, 'top.bin'));
    const flattened: Buffer = fs.readFileSync(path.join(workDir, 'flat.bin'));
    expect(withInclude.includes(Buffer.from('inchelp'))).toBe(true);
    expect(withInclude.includes(Buffer.from('topvar'))).toBe(true);
    expect(withInclude.equals(flattened)).toBe(true);
  });

  test('a debug() string in an include (backtick form) keeps the include text, and equals the flattened build', () => {
    const incLines: string[] = ['CON _clkfreq = 200_000_000', '', 'PUB helper()', '  debug(`incdisplay)'];
    const topLines: string[] = ['', 'PUB main()', '  debug(`topdisplay)'];
    write('inc.spin2', incLines);
    write('top.spin2', ['#include "inc.spin2"', ...topLines]);
    write('flat.spin2', [...incLines, ...topLines]);
    build(['-d', 'top.spin2']);
    build(['-d', 'flat.spin2']);
    const withInclude: Buffer = fs.readFileSync(path.join(workDir, 'top.bin'));
    expect(withInclude.includes(Buffer.from('incdisplay'))).toBe(true);
    expect(withInclude.includes(Buffer.from('topdisplay'))).toBe(true);
    expect(withInclude.equals(fs.readFileSync(path.join(workDir, 'flat.bin')))).toBe(true);
  });

  test('nested includes: the error is in the innermost file at its own line', () => {
    write('leaf.spin2', ['PUB leaf()', '', '', '', '  junk junk']);
    write('mid.spin2', ['PUB middle()', '  return', '#include "leaf.spin2"', 'PUB middle2()', '  return']);
    write('top.spin2', ['PUB main()', '  return', '#include "mid.spin2"']);
    const result: iRunResult = compile(['top.spin2']);
    expect(result.status).toBe(1);
    expect(errorLines(result)).toEqual(['leaf.spin2:5:error:Expected an instruction or variable']);
  });

  test('nested includes: DEBUG text in the innermost file is its own', () => {
    const leafLines: string[] = ['CON _clkfreq = 200_000_000', '', 'PUB leaf() | leafvar', '  debug(udec(leafvar))'];
    write('leaf.spin2', leafLines);
    write('mid.spin2', ['#include "leaf.spin2"', '', 'PUB middle() | midvar', '  debug(udec(midvar))']);
    write('top.spin2', ['#include "mid.spin2"', '', 'PUB main() | topvar', '  debug(udec(topvar))']);
    write('flat.spin2', [...leafLines, '', 'PUB middle() | midvar', '  debug(udec(midvar))', '', 'PUB main() | topvar', '  debug(udec(topvar))']);
    build(['-d', 'top.spin2']);
    build(['-d', 'flat.spin2']);
    const withInclude: Buffer = fs.readFileSync(path.join(workDir, 'top.bin'));
    for (const name of ['leafvar', 'midvar', 'topvar']) {
      expect(withInclude.includes(Buffer.from(name))).toBe(true);
    }
    expect(withInclude.equals(fs.readFileSync(path.join(workDir, 'flat.bin')))).toBe(true);
  });

  test('an unterminated { at the end of an include is reported in the include, not the includer', () => {
    write('inc.spin2', ['PUB helper()', '  return', '{ open']);
    write('top.spin2', ['PUB main()', '  return', '#include "inc.spin2"', 'PUB two()', '  return']);
    const result: iRunResult = compile(['top.spin2']);
    expect(result.status).toBe(1);
    expect(errorLines(result)).toEqual(['inc.spin2:4:error:Expected "}"']);
  });

  // ---------------------------------------------------------------- error

  test('an elementizer error in an include names the include at its own line', () => {
    write('inc.spin2', ['PUB helper() | x', '', '', '  x := ""']);
    write('top.spin2', ['PUB main()', '  return', '', '#include "inc.spin2"']);
    const result: iRunResult = compile(['top.spin2']);
    expect(result.status).toBe(1);
    expect(errorLines(result)).toEqual(['inc.spin2:4:error:Empty string']);
  });

  test('an elementizer error in a grandchild object names the grandchild, not the previous file', () => {
    write('g.spin2', ['PUB go()', '', '', '  x := ""']);
    write('c.spin2', ['OBJ', '  g : "g"', 'PUB go()', '  g.go()']);
    write('top.spin2', ['OBJ', '  c : "c"', 'PUB main()', '  c.go()']);
    const result: iRunResult = compile(['top.spin2']);
    expect(result.status).toBe(1);
    expect(errorLines(result)).toEqual(['g.spin2:4:error:Empty string']);
  });

  test('an elementizer error in a child object names the child; in a top file, the top file', () => {
    write('c.spin2', ['PUB go()', '', '', '  x := ""']);
    write('top.spin2', ['OBJ', '  c : "c"', 'PUB main()', '  c.go()']);
    const inChild: iRunResult = compile(['top.spin2']);
    expect(inChild.status).toBe(1);
    expect(errorLines(inChild)).toEqual(['c.spin2:4:error:Empty string']);
    const inTop: iRunResult = compile(['c.spin2']);
    expect(inTop.status).toBe(1);
    expect(errorLines(inTop)).toEqual(['c.spin2:4:error:Empty string']);
  });
});
