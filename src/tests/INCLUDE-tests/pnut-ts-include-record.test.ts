'use strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { Context } from '../../utils/context';
import { PreprocessorError, SpinDocument } from '../../classes/spinDocument';

// What a preprocessed document records about its #includes, read directly from the
// classes: the resolved paths of the includes it kept (the object cache's include
// list), where include documents are kept (never where an OBJ lookup finds them),
// and which kind of stop a PreprocessorError is.

describe('the #include record of a preprocessed document', () => {
  let workDir: string;
  const originalStderrWrite = process.stderr.write;

  beforeEach(() => {
    workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pnut-include-record-'));
    // diagnostics are not under test here
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    process.stderr.write = (() => true) as any;
  });

  afterEach(() => {
    process.stderr.write = originalStderrWrite;
    fs.rmSync(workDir, { recursive: true, force: true });
  });

  function write(relPath: string, lines: string[]): string {
    const fileSpec: string = path.join(workDir, relPath);
    fs.mkdirSync(path.dirname(fileSpec), { recursive: true });
    fs.writeFileSync(fileSpec, `${lines.join('\n')}\n`);
    return fileSpec;
  }

  function preprocessError(context: Context, fileSpec: string): unknown {
    try {
      new SpinDocument(context, fileSpec);
    } catch (error) {
      return error;
    }
    return undefined;
  }

  test('the kept includes are listed by resolved path, nested ones carried up, repeats kept, inactive ones left out', () => {
    const topSpec: string = write('top.spin2', ['#include "a"', '#include "sub/b"', '#ifdef NOPE', '#include "c"', '#endif', 'PUB main()']);
    const aSpec: string = write('a.spin2', ['#include "sub/b"', 'CON A = 1']);
    const bSpec: string = write('sub/b.spin2', ['CON B = 2']);
    write('c.spin2', ['CON C = 3']);
    const top: SpinDocument = new SpinDocument(new Context(), topSpec);
    expect(top.includedFileSpecs).toEqual([fs.realpathSync(aSpec), fs.realpathSync(bSpec), fs.realpathSync(bSpec)]);
  });

  test('a file reached through a symbolic link is listed as the file it links to', () => {
    const topSpec: string = write('top.spin2', ['#include "alias"', 'PUB main()']);
    const realSpec: string = write('real.spin2', ['CON R = 1']);
    fs.symlinkSync('real.spin2', path.join(workDir, 'alias.spin2'));
    const top: SpinDocument = new SpinDocument(new Context(), topSpec);
    expect(top.resolvedSpec).toBe(fs.realpathSync(topSpec));
    expect(top.includedFileSpecs).toEqual([fs.realpathSync(realSpec)]);
  });

  test('an include document is found by id, never by an OBJ lookup', () => {
    const topSpec: string = write('top.spin2', ['#include "c"', 'PUB main()']);
    const cSpec: string = write('c.spin2', ['CON K = 5']);
    const context: Context = new Context();
    const top: SpinDocument = new SpinDocument(context, topSpec);
    context.sourceFiles.addTopFile(top);
    expect(context.sourceFiles.getFile(cSpec)).toBeUndefined();
    expect(context.sourceFiles.getFile(topSpec)).toBe(top);
    // the include is built while the top file preprocesses, so it has the next id
    const included: SpinDocument | undefined = context.sourceFiles.getFileHavingID(top.fileId + 1);
    expect(included?.fileName).toBe('c.spin2');
  });

  test('an #error stop is marked as one, in an include as at the top', () => {
    const topSpec: string = write('top.spin2', ['#include "stop"', 'PUB main()']);
    write('stop.spin2', ['#error stop here']);
    const error = preprocessError(new Context(), topSpec);
    expect(error).toBeInstanceOf(PreprocessorError);
    expect((error as PreprocessorError).fromErrorDirective).toBe(true);
    expect((error as Error).message).toBe('Preprocessing stopped by #error in [stop.spin2]');
  });

  test("a failed include fails its includer at the end of the includer's own pass, as an ordinary failure", () => {
    const topSpec: string = write('top.spin2', ['#include "bad"', 'PUB main()']);
    write('bad.spin2', ['#endif']);
    const error = preprocessError(new Context(), topSpec);
    expect(error).toBeInstanceOf(PreprocessorError);
    expect((error as PreprocessorError).fromErrorDirective).toBe(false);
    expect((error as Error).message).toBe('Preprocessing failed for [top.spin2]');
  });
});
