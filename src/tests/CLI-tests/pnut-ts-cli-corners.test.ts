/* eslint-disable no-console */
'use strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawnSync } from 'child_process';

// Command-line behaviour that a .spin2 fixture row cannot select, because the
// fixture suites pass one fixed option string: the -I include-directory search for
// DAT FILE data, extensionless filenames, the --log and --pass option lists, more
// than one source filename, the PNUT_DEVELOP_MODE notice, and a run with no
// filename at all.
//
// Every compile runs in an OS temp directory, as its own process, with that
// directory as its working directory (-I and the extensionless lookup are
// relative to it).

const toolPath: string = path.resolve(__dirname, '../../pnut-ts.js');

const FILE_DATA_SOURCE: string = 'PUB main()\n  return\nDAT\n  orgh\n  file "incdata.bin"\n';
const FILE_DATA_BYTES: Buffer = Buffer.from([0xde, 0xad, 0xbe, 0xef, 0x12, 0x34, 0x56, 0x78]);
const MINIMAL_SOURCE: string = 'PUB main()\n  return\n';

interface iRunResult {
  status: number | null;
  output: string; // stdout followed by stderr
}

describe('PNut_ts command-line options and environment', () => {
  let workDir: string;

  beforeEach(() => {
    workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pnut-cli-corner-'));
  });

  afterEach(() => {
    fs.rmSync(workDir, { recursive: true, force: true });
  });

  function runCompiler(args: string[], extraEnv: NodeJS.ProcessEnv = {}): iRunResult {
    const result = spawnSync(process.execPath, [toolPath, ...args], {
      cwd: workDir,
      encoding: 'utf8',
      maxBuffer: 1 << 28,
      env: { ...process.env, ...extraEnv }
    });
    return { status: result.status, output: `${result.stdout}${result.stderr}` };
  }

  describe('-I include-directory search for DAT FILE data', () => {
    test('-I data-file search: FILE data held only in a -I directory is found and placed in the binary', () => {
      fs.writeFileSync(path.join(workDir, 'withdata.spin2'), FILE_DATA_SOURCE);
      fs.mkdirSync(path.join(workDir, 'inc'));
      fs.writeFileSync(path.join(workDir, 'inc', 'incdata.bin'), FILE_DATA_BYTES);
      const result = runCompiler(['-I', 'inc', '--', 'withdata.spin2']);
      expect(result.status).toBe(0);
      const binary: Buffer = fs.readFileSync(path.join(workDir, 'withdata.bin'));
      expect(binary.indexOf(FILE_DATA_BYTES)).toBeGreaterThanOrEqual(0);
    });

    test('-I data-file search: the same source without -I does not find the data file', () => {
      fs.writeFileSync(path.join(workDir, 'withdata.spin2'), FILE_DATA_SOURCE);
      fs.mkdirSync(path.join(workDir, 'inc'));
      fs.writeFileSync(path.join(workDir, 'inc', 'incdata.bin'), FILE_DATA_BYTES);
      const result = runCompiler(['--', 'withdata.spin2']);
      expect(result.status).toBe(1);
      expect(result.output).toContain('DAT file not found [incdata.bin]');
      expect(fs.existsSync(path.join(workDir, 'withdata.bin'))).toBe(false);
    });

    test('-I data-file search: a relative -I folder is taken from the current directory even when the source is in another folder', () => {
      fs.mkdirSync(path.join(workDir, 'src'));
      fs.writeFileSync(path.join(workDir, 'src', 'withdata.spin2'), FILE_DATA_SOURCE);
      fs.mkdirSync(path.join(workDir, 'src', 'inc'));
      fs.writeFileSync(path.join(workDir, 'src', 'inc', 'incdata.bin'), FILE_DATA_BYTES);
      const result = runCompiler(['-I', 'src/inc', '--', 'src/withdata.spin2']);
      expect(result.status).toBe(0);
      const binary: Buffer = fs.readFileSync(path.join(workDir, 'src', 'withdata.bin'));
      expect(binary.indexOf(FILE_DATA_BYTES)).toBeGreaterThanOrEqual(0);
    });
  });

  test('-v reports the Node version of the running runtime', () => {
    fs.writeFileSync(path.join(workDir, 'bare.spin2'), MINIMAL_SOURCE);
    const result = runCompiler(['-v', 'bare.spin2']);
    expect(result.status).toBe(0);
    expect(result.output).toContain(`Node version: ${process.version}`);
    expect(result.output).not.toContain('v18.5.0');
  });

  test('a filename given without its extension resolves to the .spin2 file', () => {
    fs.writeFileSync(path.join(workDir, 'bare.spin2'), MINIMAL_SOURCE);
    const result = runCompiler(['-v', '--', 'bare']);
    expect(result.status).toBe(0);
    expect(result.output).toContain('Resolved [bare] to [bare.spin2]');
    expect(fs.existsSync(path.join(workDir, 'bare.bin'))).toBe(true);
  });

  test('--log all names every logging area it switches on and the compile still succeeds', () => {
    fs.writeFileSync(path.join(workDir, 'logged.spin2'), MINIMAL_SOURCE);
    // --log takes several values, so the filename goes first
    const result = runCompiler(['-v', 'logged.spin2', '--log', 'all']);
    expect(result.status).toBe(0);
    expect(result.output).toContain('MODE: Logging:');
    for (const area of [' Outline', ' Distiller', ' Elementizer', ' Parser', ' Compile', ' Resolver']) {
      expect(result.output).toContain(area);
    }
    expect(result.output).not.toContain(' PreProcessor');
    expect(fs.existsSync(path.join(workDir, 'logged.bin'))).toBe(true);
  });

  test('--log preproc switches on preprocessor logging only', () => {
    fs.writeFileSync(path.join(workDir, 'logged.spin2'), MINIMAL_SOURCE);
    const result = runCompiler(['-v', 'logged.spin2', '--log', 'preproc']);
    expect(result.status).toBe(0);
    expect(result.output).toContain(' PreProcessor');
    expect(result.output).not.toContain(' Resolver');
  });

  test('--pass con-block names the pass it stops after', () => {
    fs.writeFileSync(path.join(workDir, 'passed.spin2'), MINIMAL_SOURCE);
    const result = runCompiler(['-v', 'passed.spin2', '--pass', 'con-block']);
    expect(result.output).toContain(' ConBlocks');
  });

  test('--pass elementize names the pass it stops after', () => {
    fs.writeFileSync(path.join(workDir, 'passed.spin2'), MINIMAL_SOURCE);
    const result = runCompiler(['-v', 'passed.spin2', '--pass', 'elementize']);
    expect(result.output).toContain(' Elementizer');
  });

  test.each(['preprocess', 'elementize', 'con-block'])('--pass %s stops cleanly: exit 0 and no output files', (passName: string) => {
    fs.writeFileSync(path.join(workDir, 'passed.spin2'), MINIMAL_SOURCE);
    const result = runCompiler(['-q', '-l', 'passed.spin2', '--pass', passName]);
    expect(result.status).toBe(0);
    expect(result.output).not.toContain('error');
    expect(fs.existsSync(path.join(workDir, 'passed.bin'))).toBe(false);
    expect(fs.existsSync(path.join(workDir, 'passed.lst'))).toBe(false);
  });

  test('two source filenames are refused and nothing is written', () => {
    fs.writeFileSync(path.join(workDir, 'first.spin2'), MINIMAL_SOURCE);
    fs.writeFileSync(path.join(workDir, 'second.spin2'), MINIMAL_SOURCE);
    const result = runCompiler(['-q', 'first.spin2', 'second.spin2']);
    expect(result.status).toBe(1);
    expect(result.output).toContain('Compiling more than one .spin2 files at a time, not supported!');
    expect(fs.existsSync(path.join(workDir, 'first.bin'))).toBe(false);
    expect(fs.existsSync(path.join(workDir, 'second.bin'))).toBe(false);
  });

  test('-o with a relative name writes the binary beside the source', () => {
    fs.writeFileSync(path.join(workDir, 'named.spin2'), MINIMAL_SOURCE);
    const result = runCompiler(['-o', 'relative.bin', '--', 'named.spin2']);
    expect(result.status).toBe(0);
    expect(fs.existsSync(path.join(workDir, 'relative.bin'))).toBe(true);
  });

  test('-o with an absolute name writes the binary at exactly that path', () => {
    fs.writeFileSync(path.join(workDir, 'named.spin2'), MINIMAL_SOURCE);
    const absoluteName: string = path.join(workDir, 'absolute.bin');
    const result = runCompiler(['-o', absoluteName, '--', 'named.spin2']);
    expect(result.status).toBe(0);
    expect(fs.existsSync(absoluteName)).toBe(true);
  });

  test('40 nested IF blocks compile, and develop mode finds every reused block identical', () => {
    let source: string = 'PUB main() : r\n';
    for (let depth = 0; depth < 40; depth++) {
      source += `${' '.repeat(depth + 2)}if r\n`;
    }
    source += `${' '.repeat(42)}r := 1\n`;
    fs.writeFileSync(path.join(workDir, 'deep.spin2'), source);
    const plain = runCompiler(['-q', '--', 'deep.spin2']);
    expect(plain.status).toBe(0);
    const plainBinary: Buffer = fs.readFileSync(path.join(workDir, 'deep.bin'));
    const checked = runCompiler(['-q', '--', 'deep.spin2'], { PNUT_DEVELOP_MODE: '1' });
    expect(checked.status).toBe(0);
    expect(fs.readFileSync(path.join(workDir, 'deep.bin')).equals(plainBinary)).toBe(true);
  });

  test('a single source filename still compiles', () => {
    fs.writeFileSync(path.join(workDir, 'only.spin2'), MINIMAL_SOURCE);
    const result = runCompiler(['-q', 'only.spin2']);
    expect(result.status).toBe(0);
    expect(fs.existsSync(path.join(workDir, 'only.bin'))).toBe(true);
  });

  test('-v reports PNUT_DEVELOP_MODE when it is set', () => {
    fs.writeFileSync(path.join(workDir, 'dev.spin2'), MINIMAL_SOURCE);
    const result = runCompiler(['-v', 'dev.spin2'], { PNUT_DEVELOP_MODE: '1' });
    expect(result.status).toBe(0);
    expect(result.output).toContain('PNUT_DEVELOP_MODE is enabled');
  });

  test('without -v the PNUT_DEVELOP_MODE notice is not printed', () => {
    fs.writeFileSync(path.join(workDir, 'dev.spin2'), MINIMAL_SOURCE);
    const result = runCompiler(['dev.spin2'], { PNUT_DEVELOP_MODE: '1' });
    expect(result.status).toBe(0);
    expect(result.output).not.toContain('PNUT_DEVELOP_MODE is enabled');
  });

  test('a .json filename is not taken as a source file', () => {
    fs.writeFileSync(path.join(workDir, 'settings.json'), '{}\n');
    const result = runCompiler(['-q', 'settings.json']);
    expect(result.status).toBe(1);
    expect(result.output).toContain('Missing filename argument');
  });

  test('a run with no filename prints the missing-filename error and no argument dump', () => {
    const result = runCompiler([]);
    expect(result.status).toBe(1);
    expect(result.output).not.toContain('combArguments:');
    expect(result.output).toContain('Missing filename argument');
  });

  test('a run with no filename and -v adds the argument dump', () => {
    const result = runCompiler(['-v']);
    expect(result.status).toBe(1);
    expect(result.output).toContain('combArguments:');
    expect(result.output).toContain('Missing filename argument');
  });

  test('--cache-clear with no source file empties the cache and exits 0', () => {
    const cacheDir: string = path.join(workDir, 'mycache');
    fs.mkdirSync(cacheDir);
    fs.writeFileSync(path.join(cacheDir, 'entry'), 'x');
    const result = runCompiler(['--cache-clear', '--cache-dir', cacheDir]);
    expect(result.status).toBe(0);
    expect(result.output).not.toContain('Missing filename argument');
    expect(fs.existsSync(path.join(cacheDir, 'entry'))).toBe(false);
  });

  describe('output names and the source file', () => {
    const ALL_OUTPUT_FLAGS: string[] = ['-l', '-m', '-O', '-F'];

    function readSource(name: string): string {
      return fs.readFileSync(path.join(workDir, name), 'utf8');
    }

    test('an upper-case .SPIN2 source gets .bin .lst .map .obj .flash and is left byte for byte unchanged', () => {
      fs.writeFileSync(path.join(workDir, 'OK2.SPIN2'), MINIMAL_SOURCE);
      const result = runCompiler([...ALL_OUTPUT_FLAGS, 'OK2.SPIN2']);
      expect(result.status).toBe(0);
      for (const extension of ['bin', 'lst', 'map', 'obj', 'flash']) {
        expect(fs.existsSync(path.join(workDir, `OK2.${extension}`))).toBe(true);
      }
      expect(readSource('OK2.SPIN2')).toBe(MINIMAL_SOURCE);
    });

    test('control: -D SYM followed by the source builds it', () => {
      fs.writeFileSync(path.join(workDir, 'ok.spin2'), MINIMAL_SOURCE);
      const result = runCompiler(['-D', 'SYM', 'ok.spin2']);
      expect(result.status).toBe(0);
      expect(fs.existsSync(path.join(workDir, 'ok.bin'))).toBe(true);
    });

    test('a folder named x.spin2dir does not redirect the outputs', () => {
      fs.mkdirSync(path.join(workDir, 'x.spin2dir'));
      fs.writeFileSync(path.join(workDir, 'x.spin2dir', 'ok.spin2'), MINIMAL_SOURCE);
      const result = runCompiler([...ALL_OUTPUT_FLAGS, path.join('x.spin2dir', 'ok.spin2')]);
      expect(result.status).toBe(0);
      for (const extension of ['bin', 'lst', 'map', 'obj', 'flash']) {
        expect(fs.existsSync(path.join(workDir, 'x.spin2dir', `ok.${extension}`))).toBe(true);
      }
      expect(fs.readdirSync(workDir).sort()).toEqual(['x.spin2dir']);
    });

    test('a folder named y.lstdir does not redirect the outputs', () => {
      fs.mkdirSync(path.join(workDir, 'y.lstdir'));
      fs.writeFileSync(path.join(workDir, 'y.lstdir', 'ok.spin2'), MINIMAL_SOURCE);
      const result = runCompiler([...ALL_OUTPUT_FLAGS, path.join('y.lstdir', 'ok.spin2')]);
      expect(result.status).toBe(0);
      for (const extension of ['bin', 'lst', 'map', 'obj', 'flash']) {
        expect(fs.existsSync(path.join(workDir, 'y.lstdir', `ok.${extension}`))).toBe(true);
      }
      expect(fs.readdirSync(workDir).sort()).toEqual(['y.lstdir']);
    });

    test('a source file named just .spin2 writes .spin2.lst and .spin2.bin', () => {
      fs.writeFileSync(path.join(workDir, '.spin2'), MINIMAL_SOURCE);
      const result = runCompiler(['-l', '.spin2']);
      expect(result.status).toBe(0);
      expect(fs.existsSync(path.join(workDir, '.spin2.lst'))).toBe(true);
      expect(fs.existsSync(path.join(workDir, '.spin2.bin'))).toBe(true);
      expect(readSource('.spin2')).toBe(MINIMAL_SOURCE);
    });

    test('-I dir followed by the source builds it', () => {
      fs.mkdirSync(path.join(workDir, 'inc'));
      fs.writeFileSync(path.join(workDir, 'file.spin2'), MINIMAL_SOURCE);
      const result = runCompiler(['-I', 'inc', 'file.spin2']);
      expect(result.status).toBe(0);
      expect(fs.existsSync(path.join(workDir, 'file.bin'))).toBe(true);
    });

    test('a source after the value of -o is still found', () => {
      fs.writeFileSync(path.join(workDir, 'ok.spin2'), MINIMAL_SOURCE);
      const result = runCompiler(['-o', 'custom.bin', '-D', 'SYM', 'ok.spin2']);
      expect(result.status).toBe(0);
      expect(fs.existsSync(path.join(workDir, 'custom.bin'))).toBe(true);
    });

    test('a -o value ending in .spin2 is not mistaken for the source when the source follows a -D value', () => {
      fs.writeFileSync(path.join(workDir, 'ok.spin2'), MINIMAL_SOURCE);
      const result = runCompiler(['-o', 'out.spin2', '-D', 'SYM', 'ok.spin2']);
      expect(result.output).not.toContain('Compiling more than one .spin2 files');
      expect(result.status).toBe(0);
      expect(fs.existsSync(path.join(workDir, 'out.spin2'))).toBe(true);
      expect(readSource('ok.spin2')).toBe(MINIMAL_SOURCE);
    });

    test('-o naming a .spin2 file, with no source given, reports the missing filename and writes nothing', () => {
      fs.writeFileSync(path.join(workDir, 'ok.spin2'), MINIMAL_SOURCE);
      const result = runCompiler(['-o', 'ok.spin2']);
      expect(result.status).toBe(1);
      expect(result.output).toContain('Missing filename argument');
      expect(readSource('ok.spin2')).toBe(MINIMAL_SOURCE);
      expect(fs.readdirSync(workDir)).toEqual(['ok.spin2']);
    });

    test('-o naming the source is refused and the source is untouched', () => {
      fs.writeFileSync(path.join(workDir, 'ok.spin2'), MINIMAL_SOURCE);
      const result = runCompiler(['-o', 'ok.spin2', 'ok.spin2']);
      expect(result.status).toBe(1);
      expect(result.output).toContain('Output file [ok.spin2] would overwrite the source');
      expect(readSource('ok.spin2')).toBe(MINIMAL_SOURCE);
    });

    test('a source that fails to compile survives when its extension is upper case', () => {
      const badSource: string = 'CON\n  X = \nPUB main()\n  repeat\n';
      fs.writeFileSync(path.join(workDir, 'Bad.SPIN2'), badSource);
      const result = runCompiler(['-l', 'Bad.SPIN2']);
      expect(result.status).toBe(1);
      expect(readSource('Bad.SPIN2')).toBe(badSource);
    });
  });

  describe('an unwritable object-cache directory', () => {
    // chmod 0o555 does not deny root a write, so none of these can fire as root.
    const runningAsRoot: boolean = typeof process.getuid === 'function' && process.getuid() === 0;
    const CHILD_PARENT_SOURCE: string = 'OBJ\n  c : "child"\nPUB main()\n  c.go()\n';
    const CHILD_SOURCE: string = 'PUB go()\n  repeat\n';

    function expectClearMessage(result: iRunResult, action: string, directory: string): void {
      expect(result.status).toBe(1);
      expect(result.output).toContain(`Unable to ${action} cache directory [${directory}]: EACCES`);
      expect(result.output).not.toContain('node:fs');
      expect(result.output).not.toMatch(/\.(spin2|ts|js):\d+:error:Unable/);
      expect(result.output).not.toMatch(/\n\s+at /);
    }

    test('--cache-dir that cannot be created gives a clear message and exit 1', () => {
      if (runningAsRoot) {
        console.warn('SKIPPED: running as root -- chmod 0o555 does not deny root a write.');
        return;
      }
      fs.writeFileSync(path.join(workDir, 'ok.spin2'), MINIMAL_SOURCE);
      const locked: string = path.join(workDir, 'locked');
      fs.mkdirSync(locked);
      fs.chmodSync(locked, 0o555);
      try {
        const result = runCompiler(['-C', '--cache-dir', path.join(locked, 'cache'), 'ok.spin2']);
        expectClearMessage(result, 'create', path.join(locked, 'cache'));
        expect(fs.existsSync(path.join(workDir, 'ok.bin'))).toBe(false);
      } finally {
        fs.chmodSync(locked, 0o755);
      }
    });

    test('--cache-clear that cannot remove the directory gives a clear message and exit 1', () => {
      if (runningAsRoot) {
        console.warn('SKIPPED: running as root -- chmod 0o555 does not deny root a write.');
        return;
      }
      const locked: string = path.join(workDir, 'locked');
      const cacheDir: string = path.join(locked, 'cache');
      fs.mkdirSync(cacheDir, { recursive: true });
      fs.writeFileSync(path.join(cacheDir, 'entry'), 'x');
      fs.chmodSync(locked, 0o555);
      try {
        const result = runCompiler(['--cache-clear', '--cache-dir', cacheDir]);
        expectClearMessage(result, 'clear', cacheDir);
      } finally {
        fs.chmodSync(locked, 0o755);
      }
    });

    test('an existing read-only cache directory gives a clear message and exit 1 when a child object is stored', () => {
      if (runningAsRoot) {
        console.warn('SKIPPED: running as root -- chmod 0o555 does not deny root a write.');
        return;
      }
      fs.writeFileSync(path.join(workDir, 'parent.spin2'), CHILD_PARENT_SOURCE);
      fs.writeFileSync(path.join(workDir, 'child.spin2'), CHILD_SOURCE);
      const cacheDir: string = path.join(workDir, 'rocache');
      fs.mkdirSync(cacheDir);
      fs.chmodSync(cacheDir, 0o555);
      try {
        const result = runCompiler(['-C', '--cache-dir', cacheDir, 'parent.spin2']);
        expectClearMessage(result, 'write', cacheDir);
        expect(fs.existsSync(path.join(workDir, 'parent.bin'))).toBe(false);
      } finally {
        fs.chmodSync(cacheDir, 0o755);
      }
    });

    test('--cache-dir under /proc fails at once instead of hanging', () => {
      if (!fs.existsSync('/proc/self')) {
        console.warn('SKIPPED: no /proc filesystem on this platform.');
        return;
      }
      fs.writeFileSync(path.join(workDir, 'ok.spin2'), MINIMAL_SOURCE);
      const cacheDir: string = '/proc/pnut-ts-no-such-dir/cache';
      // Node's recursive mkdir loops forever on this path; the timeout turns a regression into a failure.
      const result = spawnSync(process.execPath, [toolPath, '-C', '--cache-dir', cacheDir, 'ok.spin2'], {
        cwd: workDir,
        encoding: 'utf8',
        timeout: 20000
      });
      expect(result.signal).toBeNull();
      expect(result.status).toBe(1);
      expect(`${result.stdout}${result.stderr}`).toContain(`Unable to create cache directory [${cacheDir}]: ENOENT`);
    });

    test('--cache-dir with several missing parent directories creates them all', () => {
      fs.writeFileSync(path.join(workDir, 'ok.spin2'), MINIMAL_SOURCE);
      const cacheDir: string = path.join(workDir, 'one', 'two', 'cache');
      const result = runCompiler(['-C', '--cache-dir', cacheDir, 'ok.spin2']);
      expect(result.status).toBe(0);
      expect(fs.statSync(cacheDir).isDirectory()).toBe(true);
    });
  });
});
