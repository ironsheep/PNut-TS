/* eslint-disable no-console */
'use strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawnSync } from 'child_process';

// Object ids and STRUCT ids are packed into the high bits of a 32-bit symbol value:
// an OBJ symbol holds id << 24, a STRUCT variable holds id << 20. PNut reads them back
// with shr (unsigned), so object ids 128-254 and STRUCT ids 2048-4095, which set bit 31,
// work like any other (REF-V52A/p2com.asm get_obj_symbol 15093-15106).
//
// A child's PUB or CON is entered in the parent as name + chr(id + 1), the id byte
// appended after the name is upper-cased and compared byte for byte
// (p2com.asm 4467-4477, 19893-19898). So o096.K (suffix 'a') is not o064.K (suffix 'A'),
// and a suffix byte from 0x80 up is printed in the listing as that one byte.
//
// Every compile is its own process in an OS temp directory.

const toolPath: string = path.resolve(__dirname, '../../pnut-ts.js');
const objSuiteDir: string = path.resolve(__dirname, '../../../TEST/OBJ-tests');

const CHILD_COUNT: number = 255; // PNut's unique-object limit: ids 0..254, id byte 1..255

interface iRunResult {
  status: number | null;
  output: string; // stdout followed by stderr
  listing: string; // latin1, one char per byte; empty when no listing was written
}

interface iListingRow {
  type: string;
  value: number;
  name: string;
}

function pad3(id: number): string {
  return String(id).padStart(3, '0');
}

// child id i: K = i, and p takes i % 5 parameters, so a call that resolves to the wrong
// child of a fold pair (ids 32 apart) has the wrong parameter count and fails to compile
function paramCount(id: number): number {
  return id % 5;
}

function callArgs(id: number): string {
  return Array.from({ length: paramCount(id) }, () => '0').join(', ');
}

function compileIn(dir: string, name: string, lines: string[] | undefined, flags: string[] = ['-l']): iRunResult {
  if (lines !== undefined) {
    fs.writeFileSync(path.join(dir, `${name}.spin2`), `${lines.join('\n')}\n`);
  }
  const result = spawnSync(process.execPath, [toolPath, ...flags, '--', `${name}.spin2`], {
    cwd: dir,
    encoding: 'utf8',
    timeout: 120000
  });
  const listingPath = path.join(dir, `${name}.lst`);
  return {
    status: result.status,
    output: `${result.stdout}${result.stderr}`,
    listing: fs.existsSync(listingPath) ? fs.readFileSync(listingPath, 'latin1') : ''
  };
}

function listingRows(result: iRunResult): iListingRow[] {
  const rows: iListingRow[] = [];
  for (const line of result.listing.split('\n')) {
    const match = /^TYPE: (\S+)\s+VALUE: ([0-9A-F]+)\s+NAME: (.*?)\r?$/.exec(line);
    if (match !== null) {
      rows.push({ type: match[1], value: parseInt(match[2], 16), name: match[3] });
    }
  }
  return rows;
}

function conValue(result: iRunResult, name: string): number | undefined {
  const row = listingRows(result).find((r) => r.type === 'CON_INT' && r.name === name);
  return row?.value;
}

function expectCompiled(result: iRunResult): void {
  if (result.status !== 0) console.error(result.output);
  expect(result.output).not.toContain('error');
  expect(result.status).toBe(0);
}

// how the listing prints a member name: an id byte of 1..32 as ",NN" (hex), any other as the byte
function listedMemberName(name: string, id: number): string {
  const idByte: number = id + 1;
  return idByte <= 32 ? `${name},${idByte.toString(16).toUpperCase().padStart(2, '0')}` : `${name}${String.fromCharCode(idByte)}`;
}

describe('object ids 128-254 and the member key suffix (A25, A26)', () => {
  let workDir: string;
  let objBlock: string[];

  beforeAll(() => {
    workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pnut-packed-ids-'));
    for (let id = 0; id < CHILD_COUNT; id++) {
      const params: string = Array.from({ length: paramCount(id) }, (_, k) => `a${k}`).join(', ');
      const lines: string[] = ['CON', `  K = ${id}`];
      if (id === 64) {
        lines.push('  GO000 = 64000'); // key GO000 + 'A', the same bytes as a user symbol GO000A
      }
      // mv, not p: P + the id byte spells the built-ins PA, PB and PI at ids 64, 65 and
      // 72, which are found before the member (as in PNut), so o064.p() is an error
      lines.push(`PUB mv(${params}) : r`, `  r := ${id}`);
      fs.writeFileSync(path.join(workDir, `c${pad3(id)}.spin2`), `${lines.join('\n')}\n`);
    }
    objBlock = ['OBJ'];
    for (let id = 0; id < CHILD_COUNT; id++) {
      objBlock.push(`  o${pad3(id)} : "c${pad3(id)}"`);
    }
  });

  afterAll(() => {
    fs.rmSync(workDir, { recursive: true, force: true });
  });

  test('o096.K is 96 and o064.K is 64; ids 121 and 122 are their own', () => {
    // ids below 128, so only the key decides: 'a' (id 96) used to fold onto 'A' (id 64)
    const result = compileIn(workDir, 'low_ids', [
      ...objBlock,
      'CON',
      '  R064 = o064.K',
      '  R096 = o096.K',
      '  R089 = o089.K',
      '  R121 = o121.K',
      '  R122 = o122.K',
      'PUB main()'
    ]);
    expectCompiled(result);
    expect(conValue(result, 'R064')).toBe(64);
    expect(conValue(result, 'R096')).toBe(96);
    expect(conValue(result, 'R089')).toBe(89);
    expect(conValue(result, 'R121')).toBe(121);
    expect(conValue(result, 'R122')).toBe(122);
  });

  test('members and methods of o127, o128, o129 and o254', () => {
    const picks: number[] = [127, 128, 129, 254];
    const result = compileIn(workDir, 'high_ids', [
      ...objBlock,
      'CON',
      ...picks.map((id) => `  R${pad3(id)} = o${pad3(id)}.K`),
      'VAR long x',
      'PUB main()',
      ...picks.map((id) => `  x := o${pad3(id)}.mv(${callArgs(id)})`)
    ]);
    expectCompiled(result);
    for (const id of picks) {
      expect(conValue(result, `R${pad3(id)}`)).toBe(id);
    }
  });

  test('every id 0-254 resolves oNNN.K to its own child (suffix bytes 1-255)', () => {
    const lines: string[] = [...objBlock, 'CON'];
    for (let id = 0; id < CHILD_COUNT; id++) {
      lines.push(`  R${pad3(id)} = o${pad3(id)}.K`);
    }
    lines.push('PUB main()');
    const result = compileIn(workDir, 'all_cons', lines);
    expectCompiled(result);
    const wrong: string[] = [];
    for (let id = 0; id < CHILD_COUNT; id++) {
      const value: number | undefined = conValue(result, `R${pad3(id)}`);
      if (value !== id) wrong.push(`o${pad3(id)}.K=${value}`);
    }
    expect(wrong).toEqual([]);
  });

  test('every id 0-254 calls its own child method oNNN.mv()', () => {
    const lines: string[] = [...objBlock, 'VAR long x', 'PUB main()'];
    for (let id = 0; id < CHILD_COUNT; id++) {
      lines.push(`  x := o${pad3(id)}.mv(${callArgs(id)})`);
    }
    expectCompiled(compileIn(workDir, 'all_calls', lines));
  });

  test('the listing has one K and one MV row per child, each with its own id byte', () => {
    // a member whose folded key equalled another child's used to be dropped from the table
    const result = compileIn(workDir, 'rows', [...objBlock, 'PUB main()']);
    expectCompiled(result);
    const rows: iListingRow[] = listingRows(result);
    const missing: string[] = [];
    for (let id = 0; id < CHILD_COUNT; id++) {
      const kRows = rows.filter((r) => r.type === 'OBJ_CON_INT' && r.name === listedMemberName('K', id));
      const pRows = rows.filter((r) => r.type === 'OBJ_PUB' && r.name === listedMemberName('MV', id));
      if (kRows.length !== 1 || kRows[0].value !== id) missing.push(`K of ${id}: ${JSON.stringify(kRows)}`);
      if (pRows.length !== 1) missing.push(`P of ${id}: ${pRows.length} rows`);
    }
    expect(missing).toEqual([]);
    expect(rows.filter((r) => r.type === 'OBJ_CON_INT').length).toBe(CHILD_COUNT + 1); // + GO000 of id 64
    expect(rows.filter((r) => r.type === 'OBJ_PUB').length).toBe(CHILD_COUNT);
  });

  test('a user symbol with a member key keeps every lookup; the member still lists (PNut enter_symbol2 appends)', () => {
    // GO000A (user, entered in the first CON pass) and member GO000 of id 64 (suffix 'A')
    // share PNut's key. PNut appends both records and lists both; the first entered answers.
    const result = compileIn(workDir, 'dupe_listed', [...objBlock, 'CON', '  GO000a = 7', '  U1 = GO000a', 'PUB main()']);
    expectCompiled(result);
    expect(conValue(result, 'U1')).toBe(7);
    const rows: iListingRow[] = listingRows(result).filter((r) => r.name === 'GO000A');
    expect(rows).toEqual([
      { type: 'CON_INT', value: 7, name: 'GO000A' },
      { type: 'OBJ_CON_INT', value: 64000, name: 'GO000A' }
    ]);
  });

  // Stability guards: these pass on the code before this change too.
  describe('stability guards', () => {
    test('INTERIM (asm reading, «#135» probes PNut): o064.GO000 beside a user GO000A finds the user symbol first', () => {
      const result = compileIn(workDir, 'dupe_alias', [...objBlock, 'CON', '  GO000a = 7', '  M1 = o064.GO000', 'PUB main()']);
      expect(result.status).not.toBe(0);
      expect(result.output).toContain(`dupe_alias.spin2:${objBlock.length + 3}:error:Expected an object constant, structure, or method`);
    });

    test('a missing member on a high id gives the same error', () => {
      const result = compileIn(workDir, 'missing_high', [...objBlock, 'CON', '  MISS = o200.NOPE', 'PUB main()']);
      expect(result.status).not.toBe(0);
      expect(result.output).toContain(`missing_high.spin2:${objBlock.length + 2}:error:Expected an object constant, structure, or method`);
    });

    test('a missing member on a low id gives the same error', () => {
      const result = compileIn(workDir, 'missing_low', [...objBlock, 'CON', '  MISS = o010.NOPE', 'PUB main()']);
      expect(result.status).not.toBe(0);
      expect(result.output).toContain(`missing_low.spin2:${objBlock.length + 2}:error:Expected an object constant, structure, or method`);
    });
  });
});

describe('gen_acc_obj_unique_255 listing, compared byte for byte', () => {
  // The suite's listing compare reads UTF-8, so every suffix byte from 0x80 up reads as
  // U+FFFD on both sides. Read both as latin1 here so each id byte is compared.
  let workDir: string;

  beforeAll(() => {
    workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pnut-unique-255-'));
    for (const entry of fs.readdirSync(objSuiteDir)) {
      if (/^gen_acc_obj_unique_255(__c\d{3})?\.spin2$/.test(entry)) {
        fs.copyFileSync(path.join(objSuiteDir, entry), path.join(workDir, entry));
      }
    }
  });

  afterAll(() => {
    fs.rmSync(workDir, { recursive: true, force: true });
  });

  test('every row matches the PNut GOLD, and GO200 is followed by the byte 0xC9', () => {
    const result = compileIn(workDir, 'gen_acc_obj_unique_255', undefined, ['-v', '-l', '-O', '--regression', 'element']);
    expectCompiled(result);
    const gold: string = fs.readFileSync(path.join(objSuiteDir, 'gen_acc_obj_unique_255.lst.GOLD'), 'latin1');
    const lines = (text: string): string[] =>
      text
        .split(/\r\n|\r|\n/) // the GOLD ends lines with CR alone
        .map((line) => line.trim())
        .filter((line) => line.length > 0);
    const ours: string[] = lines(result.listing);
    const theirs: string[] = lines(gold);
    // the symbol rows: one per member, with its raw id byte
    const symbolRows = (all: string[]): string[] => all.filter((line) => line.startsWith('TYPE: '));
    expect(symbolRows(ours)).toEqual(symbolRows(theirs));
    expect(symbolRows(ours).length).toBeGreaterThan(CHILD_COUNT);
    expect(ours).toEqual(theirs);
    const go200 = (text: string): number => {
      const at: number = text.indexOf('NAME: GO200');
      return at < 0 ? -1 : text.charCodeAt(at + 'NAME: GO200'.length);
    };
    expect(go200(result.listing)).toBe(0xc9);
    expect(go200(gold)).toBe(0xc9);
  });
});

describe('STRUCT ids 2048-4095 (A27)', () => {
  // Two children export filler STRUCTs, which take ids 0..2n-1 in the parent; the
  // parent's own s and t come next. A STRUCT id never reaches the image, so the parent
  // must compile to the same bytes as with children that export no STRUCT.
  let workDir: string;

  beforeEach(() => {
    workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pnut-struct-ids-'));
  });

  afterEach(() => {
    fs.rmSync(workDir, { recursive: true, force: true });
  });

  function child(tag: string, fillers: number): string[] {
    const lines: string[] = ['{Spin2_v55}', 'CON'];
    for (let i = 0; i < fillers; i++) {
      lines.push(`  STRUCT ${tag}${String(i).padStart(4, '0')}(BYTE z)`);
    }
    lines.push(`PUB go_${tag}()`, '  return');
    return lines;
  }

  // s used in a VAR, a local, a parameter, a pointer parameter and DAT; t in a VAR, a local and a result
  function parent(prefix: string, extraStructs: number = 0): string[] {
    const lines: string[] = ['{Spin2_v55}', 'OBJ', `  ca : "${prefix}_ca"`, `  cb : "${prefix}_cb"`, 'CON'];
    lines.push('  STRUCT s(LONG a, LONG b)', '  STRUCT t(LONG a, WORD b, BYTE c)');
    for (let i = 0; i < extraStructs; i++) {
      lines.push(`  STRUCT x${i}(LONG a)`);
    }
    lines.push(
      'VAR',
      '  s gv',
      '  t gt',
      'PUB main() | s lv, t lt, x',
      '  gv.b := 5',
      '  gt.c := 2',
      '  lv.a := 1',
      '  lv.b := gv.b',
      '  lt.b := gt.c',
      '  x := sum(lv)',
      '  x := walk(@gv)',
      '  ds.b := 9',
      'PRI sum(s pv) : r',
      '  r := pv.a + pv.b',
      'PRI walk(^s pp) : r',
      '  r := pp[++].b',
      '  r := [--]pp.a',
      'PRI make() : t rv',
      '  rv.a := 7',
      '  rv.c := 8',
      'DAT',
      '  orgh',
      'ds s'
    );
    return lines;
  }

  function buildPair(fillersPerChild: number): { big: iRunResult; small: iRunResult } {
    for (const [prefix, fillers] of [
      ['big', fillersPerChild],
      ['small', 0]
    ] as [string, number][]) {
      fs.writeFileSync(path.join(workDir, `${prefix}_ca.spin2`), `${child('fa', fillers).join('\n')}\n`);
      fs.writeFileSync(path.join(workDir, `${prefix}_cb.spin2`), `${child('fb', fillers).join('\n')}\n`);
    }
    const small = compileIn(workDir, 'small', parent('small'), ['-l', '-O']);
    const big = compileIn(workDir, 'big', parent('big'), ['-l', '-O']);
    return { big, small };
  }

  function expectSameImage(): void {
    const bigBin: Buffer = fs.readFileSync(path.join(workDir, 'big.bin'));
    const smallBin: Buffer = fs.readFileSync(path.join(workDir, 'small.bin'));
    expect(bigBin.equals(smallBin)).toBe(true);
  }

  test('struct id 2048 in a VAR, a local, a parameter, a result and DAT', () => {
    const { big, small } = buildPair(1024);
    expectCompiled(small);
    expectCompiled(big);
    expect(listingRows(big).find((r) => r.type === 'CON_STRUCT' && r.name === 'S')?.value).toBe(2048);
    expectSameImage();
  });

  test('struct ids 4094 and 4095', () => {
    const { big, small } = buildPair(2047);
    expectCompiled(small);
    expectCompiled(big);
    const rows: iListingRow[] = listingRows(big);
    expect(rows.find((r) => r.type === 'CON_STRUCT' && r.name === 'S')?.value).toBe(4094);
    expect(rows.find((r) => r.type === 'CON_STRUCT' && r.name === 'T')?.value).toBe(4095);
    expectSameImage();
  });

  // stability guard: passes on the code before this change too
  test('a 4097th STRUCT gives the existing limit error', () => {
    for (const tag of ['ca', 'cb']) {
      fs.writeFileSync(path.join(workDir, `over_${tag}.spin2`), `${child(tag === 'ca' ? 'fa' : 'fb', 2047).join('\n')}\n`);
    }
    const result = compileIn(workDir, 'over', parent('over', 1));
    expect(result.status).not.toBe(0);
    // line 8 is the third own STRUCT, x0: 2 x 2047 imported + s + t = 4096 already
    expect(result.output).toContain('over.spin2:8:error:Limit of 4096 data structure definitions exceeded');
  });
});
