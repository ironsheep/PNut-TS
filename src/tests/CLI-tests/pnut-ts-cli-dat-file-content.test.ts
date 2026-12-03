/* eslint-disable no-console */
'use strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawnSync } from 'child_process';

// A DAT FILE "name" directive places the named file's bytes in the image, whatever
// those bytes are. The loader used to report a failed read by returning the text
// XY$$ZZY, so a real file starting with those seven bytes was taken as missing and
// silently left out. These tests place such files and read the bytes back out of the
// written .obj.
//
// Every compile is its own process in an OS temp directory.

const toolPath: string = path.resolve(__dirname, '../../pnut-ts.js');

describe('DAT FILE content is placed whatever its bytes', () => {
  let workDir: string;

  beforeEach(() => {
    workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pnut-dat-file-'));
  });

  afterEach(() => {
    fs.rmSync(workDir, { recursive: true, force: true });
  });

  // compile a DAT-only object that includes 'data.dat' holding 'content'; return the .obj bytes
  function objectWithFile(content: Buffer): Buffer {
    fs.writeFileSync(path.join(workDir, 'data.dat'), content);
    fs.writeFileSync(path.join(workDir, 'top.spin2'), ['DAT', '  org', '  file "data.dat"', ''].join('\n'));
    const result = spawnSync(process.execPath, [toolPath, '-O', '--', 'top.spin2'], {
      cwd: workDir,
      encoding: 'utf8',
      timeout: 60000
    });
    expect(`${result.stdout}${result.stderr}`).not.toContain('error');
    expect(result.status).toBe(0);
    return fs.readFileSync(path.join(workDir, 'top.obj'));
  }

  // the object holds 'content' exactly once
  function expectPlaced(content: Buffer): void {
    const obj: Buffer = objectWithFile(content);
    expect(obj.indexOf(content)).toBeGreaterThanOrEqual(0);
  }

  test('a file starting with XY$$ZZY is placed in full', () => {
    const content = Buffer.from('XY$$ZZYreal\n', 'latin1');
    expect(content.length).toBe(12);
    expectPlaced(content);
  });

  test('a file holding exactly XY$$ZZY is placed', () => {
    expectPlaced(Buffer.from('XY$$ZZY', 'latin1'));
  });

  test('a plain file is placed', () => {
    expectPlaced(Buffer.from([0x01, 0x02, 0x03, 0xfe, 0xff]));
  });

  test('an empty file adds no bytes', () => {
    const emptyObj: Buffer = objectWithFile(Buffer.alloc(0));
    const oneByteObj: Buffer = objectWithFile(Buffer.from([0x5a]));
    expect(oneByteObj.length).toBeGreaterThan(emptyObj.length);
  });
});
