/* eslint-disable no-console */
'use strict';
import { spawnSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';

// How a source file's bytes become text (loadFileAsString): the byte-order mark decides,
// else UTF-16LE only when the first block looks like it, else latin1 with a NUL reported
// at its own line. Every case builds files in a scratch directory.
const toolPath = path.resolve(__dirname, '../../../dist/pnut-ts.js');

const BODY = '{Spin2_v55}\nPUB main() | x\n  x := 1\nDAT\n  s byte "caf\xe9", 0\n';
const ASCII_BODY = '{Spin2_v55}\nPUB main() | x\n  x := 1\n';

const scratch: string = fs.mkdtempSync(path.join(os.tmpdir(), 'pnut-ts-enc-'));

afterAll(() => {
  fs.rmSync(scratch, { recursive: true, force: true });
});

function utf16le(text: string): Buffer {
  return Buffer.from(text, 'utf16le');
}

function build(name: string, bytes: Buffer): { status: number; stderr: string; bin: Buffer | undefined } {
  const dir = path.join(scratch, name);
  fs.mkdirSync(dir, { recursive: true });
  const src = path.join(dir, 't.spin2');
  fs.writeFileSync(src, bytes);
  const result = spawnSync('node', [toolPath, '-q', '--', src], { encoding: 'utf8' });
  const binPath = path.join(dir, 't.bin');
  return {
    status: result.status ?? -1,
    stderr: `${result.stdout}${result.stderr}`,
    bin: fs.existsSync(binPath) ? fs.readFileSync(binPath) : undefined
  };
}

describe('byte-order marks decide the encoding', () => {
  let plain: { status: number; stderr: string; bin: Buffer | undefined };
  beforeAll(() => {
    plain = build('plain', Buffer.from(ASCII_BODY, 'latin1'));
  });

  test('plain text builds', () => {
    expect(plain.status).toBe(0);
    expect(plain.bin).toBeDefined();
  });

  test('UTF-8 with a BOM builds the same .bin as plain text', () => {
    const got = build('u8bom', Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(ASCII_BODY, 'latin1')]));
    expect(got.stderr).not.toContain('error');
    expect(got.status).toBe(0);
    expect(got.bin?.equals(plain.bin as Buffer)).toBe(true);
  });

  test('UTF-16BE with a BOM builds the same .bin as plain text', () => {
    const got = build('u16be', Buffer.concat([Buffer.from([0xfe, 0xff]), utf16le(ASCII_BODY).swap16()]));
    expect(got.stderr).not.toContain('error');
    expect(got.status).toBe(0);
    expect(got.bin?.equals(plain.bin as Buffer)).toBe(true);
  });

  test('UTF-16LE with a BOM is unchanged', () => {
    const got = build('u16le', Buffer.concat([Buffer.from([0xff, 0xfe]), utf16le(ASCII_BODY)]));
    expect(got.status).toBe(0);
    expect(got.bin?.equals(plain.bin as Buffer)).toBe(true);
  });

  test('UTF-16LE without a BOM is still recognised from its first block', () => {
    const got = build('u16le_nobom', utf16le(ASCII_BODY));
    expect(got.status).toBe(0);
    expect(got.bin?.equals(plain.bin as Buffer)).toBe(true);
  });

  test('UTF-16LE without a BOM longer than the first block still loads', () => {
    const long = ASCII_BODY + "'" + 'x'.repeat(1200) + '\n';
    const plainLong = build('long_plain', Buffer.from(long, 'latin1'));
    const got = build('long_u16le', utf16le(long));
    expect(got.status).toBe(0);
    expect(got.bin?.equals(plainLong.bin as Buffer)).toBe(true);
  });

  test('Latin-1 high bytes stay byte-faithful, with and without a UTF-8 BOM', () => {
    const bare = build('latin1', Buffer.from(BODY, 'latin1'));
    expect(bare.status).toBe(0);
    expect(bare.bin?.includes(Buffer.from('caf\xe9', 'latin1'))).toBe(true);
    const marked = build('latin1_bom', Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(BODY, 'latin1')]));
    expect(marked.status).toBe(0);
    expect(marked.bin?.equals(bare.bin as Buffer)).toBe(true);
  });
});

describe('a NUL no byte-order mark explains is reported at its own line', () => {
  test('a NUL in an 8-bit file names its line', () => {
    const got = build('nul3', Buffer.from('{Spin2_v55}\nPUB main()\n  \x00\n  return\n', 'latin1'));
    expect(got.status).not.toBe(0);
    expect(got.stderr).toContain('t.spin2:3:error:File contains NUL bytes at line 3');
    expect(got.bin).toBeUndefined();
  });

  test('a lone NUL at an odd byte offset is not mistaken for UTF-16LE', () => {
    // the NUL is byte 13: odd, as ASCII-in-UTF-16LE would have it, but nothing else is
    const got = build('nul_odd', Buffer.from('PUB main()\n  \x00\n', 'latin1'));
    expect(got.status).not.toBe(0);
    expect(got.stderr).toContain('t.spin2:2:error:File contains NUL bytes at line 2');
  });

  test('a NUL at an even byte offset rules out UTF-16LE and is reported at its line', () => {
    // the NUL is byte 12: even, where ASCII-in-UTF-16LE never has one
    const got = build('nul_even', Buffer.from('PUB main()\n\n\x00\n  repeat\n', 'latin1'));
    expect(got.status).not.toBe(0);
    expect(got.stderr).toContain('t.spin2:3:error:File contains NUL bytes at line 3');
  });

  test('a source that cannot be read is a fatal error at line 1, not an empty file', () => {
    const dir = path.join(scratch, 'unreadable');
    fs.mkdirSync(path.join(dir, 't.spin2'), { recursive: true });
    const result = spawnSync('node', [toolPath, '-q', '--', path.join(dir, 't.spin2')], { encoding: 'utf8' });
    expect(result.status).not.toBe(0);
    expect(`${result.stdout}${result.stderr}`).toContain('t.spin2:1:error:Unable to read file:');
  });

  test('a NUL after a UTF-8 BOM is reported at its line', () => {
    const got = build('nul_bom', Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('PUB main()\n  return\n\x00\n', 'latin1')]));
    expect(got.status).not.toBe(0);
    expect(got.stderr).toContain('t.spin2:3:error:File contains NUL bytes at line 3');
  });
});
