#!/usr/bin/env node
/* eslint-disable no-console */
/** @format */

// src/pnut-ts.ts
'use strict';
import { Command, Option, CommanderError, type OptionValues } from 'commander';
import { Context } from './utils/context';
import { fileExists, isSpin2File } from './utils/files';
import { iOutputFilespecs, outputFilespecs, withExtension } from './utils/outputFilespecs';
import { Compiler } from './classes/compiler';
import { CacheDirectoryError, ObjectCache } from './classes/objectCache';
import { captureReference, verifyAgainstReference, VerifySnapshot } from './utils/cacheVerify';
import { PreprocessorError, SpinDocument } from './classes/spinDocument';
import path from 'path';
import fs from 'fs';
//import { UsbSerial } from './utils/usb.serial';

// NOTEs re-stdio in js/ts
// REF https://blog.logrocket.com/using-stdout-stdin-stderr-node-js/

// expose our installation path
// REF: https://stackoverflow.com/questions/32944714/best-way-to-find-the-location-of-a-specific-file-within-a-node-dependency
// can then get by:
//  var assets = require('foo');
//  fs.readFile(assets.root + '/bar.png', function(){/*whatever*/});
export const root: string = __dirname;

export class PNutInTypeScript {
  private readonly program = new Command();
  //static isTesting: boolean = false;
  private options: OptionValues = this.program.opts();
  private version: string = '1.55.12';
  private argsArray: string[] = [];
  private context: Context;
  private spinDocument: SpinDocument | undefined = undefined;
  private shouldAbort: boolean = false;
  // The source file being compiled, once it has resolved; empty before that.
  private sourceFilespec: string = '';
  private requiresFilename: boolean = false;
  // The stdout/stderr guards below are process-global, not per-compiler. Installing
  // them from the constructor once meant every additional instance in a single
  // process (the run-in-band test suites create dozens) added four more listeners
  // to the same two streams, and past ten Node emitted a MaxListenersExceededWarning
  // onto stderr -- where the suites' stderr capture wrote it into .errout files and
  // failed unrelated fixtures. Install once per process instead.
  private static streamGuardsInstalled: boolean = false;

  private static installStreamGuards(): void {
    if (PNutInTypeScript.streamGuardsInstalled) {
      return;
    }
    PNutInTypeScript.streamGuardsInstalled = true;

    process.stdout.on('error', (error: Error) => {
      console.error(`PNut-TS: An error occurred on stdout: "${error.message}", Aborting.`);
      process.exit(1);
    });

    process.stderr.on('error', (error: Error) => {
      console.error(`PNut-TS: An error occurred on stderr: "${error.message}", Aborting.`);
      process.exit(1);
    });
    process.stdout.on('close', () => {
      console.log('PNut-TS: stdout was closed');
    });

    process.stderr.on('close', () => {
      console.log('PNut-TS: stderr was closed');
    });
  }

  constructor(argsOverride?: string[]) {
    //console.log(`PNut-TS: argsOverride=[${argsOverride}]`);
    if (argsOverride !== undefined) {
      this.argsArray = argsOverride;
      //PNutInTypeScript.isTesting = true;
    }
    PNutInTypeScript.installStreamGuards();
    this.context = new Context();
    this.context.compilerVersion = this.version;
  }

  /**
   * Compile, and on any failure leave no output files behind.
   *
   * A failed build that leaves the previous run's .bin in place is worse than one
   * that leaves nothing: the file looks current, so a make-style consumer loads
   * stale code onto hardware and the author debugs a binary that does not
   * correspond to the source in front of them. A partial failure is worse still,
   * pairing a fresh .lst with a stale .bin that disagrees with it. GCC and ld
   * unlink their output on failure for exactly this reason.
   *
   * The compile proper is runCompile(); this wrapper exists so that no exit path
   * through it -- including one added later -- can skip the cleanup.
   */
  public async run(): Promise<number> {
    let exitCode: number;
    try {
      exitCode = await this.runCompile();
    } catch (error) {
      this.removeOutputFiles();
      throw error;
    }
    if (exitCode != 0) {
      this.removeOutputFiles();
    }
    return exitCode;
  }

  /**
   * Remove every file this invocation could have written.
   *
   * Does nothing until a source file has resolved: 'pnut-ts nosuchfile.spin2'
   * must not delete artifacts belonging to an earlier, successful build. The
   * listing filespec is empty until the source resolves, which is the test.
   *
   * The *__pre.spin2 preprocessor dump is deliberately NOT removed. It is opt-in
   * diagnostic output requested with -i, not a build product, and it is most
   * useful precisely when the build has just failed -- the same reason GCC keeps
   * -save-temps output on failure.
   */
  private removeOutputFiles(): void {
    const outputs: iOutputFilespecs = outputFilespecs(this.context);
    if (outputs.listing.length == 0) {
      return;
    }
    const filespecs: string[] = [outputs.listing, outputs.map, outputs.flash, outputs.object, outputs.binary];
    for (const filespec of filespecs) {
      if (this.isSourceFile(filespec)) {
        continue; // never delete the source, whatever named it
      }
      if (fs.existsSync(filespec)) {
        this.context.logger.verboseMsg(`* Build failed, removing ${filespec}`);
        fs.unlinkSync(filespec);
      }
    }
  }

  /** True when filespec is the source file being compiled (same file, however it is spelled). */
  private isSourceFile(filespec: string): boolean {
    if (this.sourceFilespec.length == 0) {
      return false;
    }
    const resolve = (spec: string): string => {
      const absolute: string = path.resolve(spec);
      try {
        return fs.realpathSync(absolute);
      } catch {
        return absolute; // not there (yet): the plain absolute path is all there is to compare
      }
    };
    return resolve(filespec) === resolve(this.sourceFilespec);
  }

  /**
   * The first output filespec, as the user spelled it, that is the source file
   * itself, or undefined when none is. Only -o can name the source: every derived
   * name carries an extension of its own.
   */
  private outputNamingSource(): string | undefined {
    const outputs: iOutputFilespecs = outputFilespecs(this.context);
    const named: string = this.context.compileOptions.outputFilename;
    const filespecs: string[] = [outputs.listing, outputs.map, outputs.flash, outputs.object, outputs.binary];
    for (const filespec of filespecs) {
      if (this.isSourceFile(filespec)) {
        return filespec === outputs.binary && named.length > 0 ? named : filespec;
      }
    }
    return undefined;
  }

  /**
   * Validate a -D/-U command-line symbol argument and return it uppercased, or
   * undefined if it was rejected (an error has already been logged in that case).
   *
   * -D and -U both take a presence-only symbol name -- there is no command-line
   * equivalent of '#define SYM value'. Before this check, '-D SYM=1' silently
   * uppercased and registered the whole argument as a symbol literally named
   * 'SYM=1'; '#ifdef SYM' then never matched and the intended branch vanished
   * with no diagnostic. The same silent-acceptance class applies to any argument
   * that could never match a preprocessor symbol name: names starting with a
   * digit, names containing characters other than letters/digits/underscore, and
   * the empty string.
   */
  private validatedPreprocessorSymbolName(rawSymbol: string, option: '-D' | '-U'): string | undefined {
    const PREPROC_SYMBOL_NAME_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/;
    if (rawSymbol.includes('=')) {
      const bareName = rawSymbol.split('=')[0];
      this.context.logger.errorMsg(
        `${option} ${rawSymbol} is not supported; ${option} takes a presence-only symbol name (use ${option} ${bareName})`
      );
      return undefined;
    }
    if (!PREPROC_SYMBOL_NAME_PATTERN.test(rawSymbol)) {
      const shownSymbol = rawSymbol.length > 0 ? rawSymbol : '""';
      this.context.logger.errorMsg(`${option} ${shownSymbol} is not a valid preprocessor symbol name`);
      return undefined;
    }
    return rawSymbol.toUpperCase();
  }

  private async runCompile(): Promise<number> {
    // ensure we know early if we are running in developer mode
    if (process.env.PNUT_DEVELOP_MODE) {
      this.context.runEnvironment.developerModeEnabled = true;
    }
    // now setup and process arguments
    this.program
      .configureOutput({
        // Visibly override write routines as example!
        writeOut: (str) => process.stdout.write(this.prefixName(str)),
        writeErr: (str) => process.stderr.write(this.prefixName(str)),
        // Argument errors go out as plain text, like every other diagnostic -- see
        // logger.compilerErrorMsg() for why we do not colorize at the source.
        outputError: (str, write) => write(str)
      })
      .name('pnut-ts')
      .version(`v${this.version}`, '-V, --version', 'Output the version number')
      .usage('[options] filename')
      .description(`Propeller Spin2 compiler - v${this.version}`)
      .arguments('[filename]')
      .action((filename: string) => {
        this.options.filename = filename;
      })
      .option('-d, --debug', 'Compile with DEBUG')
      .option('-l, --list', 'Generate listing files (.lst) from compilation')
      .option('-m, --map', 'Generate memory map file (.map) from compilation')
      .option('-v, --verbose', 'Output verbose messages')
      .option('-a, --altbin', 'Use alternate .binary name vs. .bin')
      .option('-o, --output <name>', 'Specify output file basename')
      .option('-i, --intermediate', 'Generate *__pre.spin2 after preprocessing')
      .option('-q, --quiet', 'Quiet mode (suppress banner and non-error text)')
      .option('-F, --flashfile', 'Generate FLASH image file (.flash) suitable for writing to flash chip')
      .option('-O, --obj', 'Generate object files (.obj) from compilation')
      .option('-D, --Define <symbol...>', 'Define (add) preprocessor symbol(s)')
      .option('-U, --Undefine <symbol...>', 'Undefine (remove) preprocessor symbol(s)')
      .option('-I, --Include <dir...>', 'Add preprocessor include directories')
      .option('-C, --cache', 'Enable object compilation cache')
      .option('--cache-dir <dir>', 'Set object cache directory (default: .pnut-cache in current directory)')
      .option('--cache-clear', 'Clear object cache before compiling')
      .option('--cache-verify', 'Prove the cache is honest: also compile without it and fail if the results differ (implies --cache)')
      .addOption(
        new Option('--log <objectName...>', 'objectName').choices([
          'all',
          'outline',
          'compiler',
          'elementizer',
          'parser',
          'distiller',
          'preproc',
          'resolver'
        ])
      )
      .addOption(new Option('--regression <testName...>', 'testName').choices(['element', 'resolver', 'preproc']))
      .addOption(new Option('--pass <passName...>', 'Stop after passName').choices(['preprocess', 'elementize', 'con-block']));

    this.program.addHelpText('beforeAll', `$-`);

    this.program.addHelpText(
      'afterAll',
      `$-
      Example:
         $ pnut-ts my-top-level.spin2         # compile leaving .bin file
         $ pnut-ts -l my-top-level.spin2      # compile file leaving .bin and .lst files
         `
    );

    this.program.exitOverride(); // throw instead of exit

    this.context.logger.setProgramName(this.program.name());

    // Combine process.argv with the modified this.argsArray
    //const testArgsInterp = this.argsArray.length === 0 ? '[]' : this.argsArray.join(', ');
    //this.context.logger.progressMsg(`** process.argv=[${process.argv.join(', ')}], this.argsArray=[${testArgsInterp}]`);
    let processArgv: string[] = process.argv;
    const runningCoverageTesting: boolean = processArgv.includes('--coverage') || path.basename(processArgv[1]) == 'processChild.js';
    const foundJest: boolean = path.basename(processArgv[1]) == 'jest';
    if (foundJest && !runningCoverageTesting) {
      processArgv = processArgv.slice(0, 2);
    }
    // An in-process caller (argsArray provided) hands us a self-contained argv
    // of the form ['node', 'pnut-ts.js', ...testFlags]; parse exactly that.
    // Splicing in the real process.argv here (as this used to do) fed jest's
    // own flags -- '--coverage', '--verbose', etc. -- to commander alongside
    // the test's flags whenever running under coverage. That only "worked"
    // because an unknown option was silently ignored; making unknown options
    // abort (below) would otherwise abort every in-process test run under
    // coverage on jest's own flags.
    const combinedArgs: string[] = this.argsArray.length == 0 ? processArgv : this.argsArray;
    //console.log(`DBG: combinedArgs=[${combinedArgs}](${combinedArgs.length})`);

    //if (!runningCoverageTesting) {
    //}
    //const GAHrunAsCoverageBUG: boolean = combinedArgs.includes('/workspaces/Pnut-ts-dev/node_modules/.bin/jest');
    /*
    if (combinedArgs.includes('/workspaces/Pnut-ts-dev/node_modules/.bin/jest')) {
      //console.error(`ABORT pnut-ts.js run as jest coverage`);
      return 0;
      //process.exit(0);
    }
    //*/
    try {
      this.program.parse(combinedArgs);
    } catch (error: unknown) {
      if (error instanceof CommanderError) {
        // --version and --help exit cleanly; commander already wrote their output.
        // (error.name is always 'CommanderError' for these -- it comes from the
        // imported class, not a string we control -- but a minified distribution
        // build can rename the class itself, so branch on the stable string code
        // instead of the class/error name.)
        if (error.code === 'commander.version' || error.code === 'commander.help' || error.code === 'commander.helpDisplayed') {
          return Promise.resolve(0);
        }
        // Anything else is a parse failure -- unknown option, missing argument,
        // excess arguments, etc. Commander already wrote the error message;
        // abort rather than silently continuing to compile.
        this.context.logger.logMessage(``); // our blank line so prompt is not too close after output
        this.context.logger.logMessage(`  (See --help for available options)\n`);
        return Promise.resolve(1);
      } else {
        this.context.logger.logMessage(`XYZZY Catch unknown error=[${error}]`);
        return Promise.resolve(1);
      }
    }

    //this.context.logger.progressMsg(`** RUN WITH ARGV=[${combinedArgs.join(', ')}]`);
    if (!foundJest && runningCoverageTesting) {
      this.context.reportOptions.coverageTesting = true;
    }

    //this.context.logger.progressMsg(`after parse()`);
    //console.log('arguments: %o', this.program.args);  // should be just filespec to compile
    //console.log('combArguments: %o', combinedArgs);
    //console.log('options: %o', this.program.opts());

    this.options = { ...this.options, ...this.program.opts() };

    const showingHelp: boolean = this.program.args.includes('--help') || this.program.args.includes('-h');
    const showingVersion: boolean = combinedArgs.includes('--version') || combinedArgs.includes('-V');

    // Exit early for --version (Commander already printed it)
    if (showingVersion) {
      return Promise.resolve(0);
    }

    if (!showingHelp) {
      if (foundJest || runningCoverageTesting) {
        this.context.logger.progressMsg(`(DBG) foundJest=(${foundJest}), runningCoverageTesting=(${runningCoverageTesting})`);
      }
    }

    if (this.options.verbose) {
      this.context.logger.enabledVerbose();
    }
    // reported here, once -v has switched verbose output on
    if (this.context.runEnvironment.developerModeEnabled) {
      this.context.logger.verboseMsg('PNUT_DEVELOP_MODE is enabled');
    }
    if (this.options.intermediate) {
      this.context.preProcessorOptions.writeIntermediateSpin2 = true;
    }
    if (this.options.flashfile) {
      this.context.compileOptions.writeFlashImageFile = true;
    }
    if (this.options.list) {
      this.context.compileOptions.writeListing = true;
    }
    if (this.options.map) {
      this.context.compileOptions.writeMapFile = true;
    }
    //if (this.options.ver44) {
    // always true from here out...
    this.context.compileOptions.v44FormatListing = true;
    //}

    if (this.options.altbin) {
      this.context.compileOptions.binarySuffix = 'binary'; // use binary vs bin
      this.context.logger.verboseMsg('Writing .binary suffix binary files');
    }

    this.context.compileOptions.writeBin = true;

    if (this.options.obj) {
      this.context.compileOptions.writeObj = true;
    }

    if (this.options.cache) {
      this.context.compileOptions.cache = true;
    }
    if (this.options.cacheVerify) {
      // Verification without the cache would compare a build to itself.
      this.context.compileOptions.cache = true;
      this.context.compileOptions.cacheVerify = true;
    }
    if (this.options.cacheDir) {
      this.context.compileOptions.cacheDir = this.options.cacheDir;
    }
    if (this.options.cacheClear) {
      this.context.compileOptions.cacheClear = true;
      const targetDir = path.resolve(this.context.compileOptions.cacheDir);
      let removed: boolean;
      try {
        removed = ObjectCache.clearCacheDir(targetDir);
      } catch (error) {
        if (error instanceof CacheDirectoryError) {
          this.context.logger.errorMsg(error.message);
          return Promise.resolve(1);
        }
        throw error;
      }
      if (removed) {
        this.context.logger.infoMsg(`Cleared object cache: ${targetDir}`);
      } else {
        this.context.logger.verboseMsg(`Cache directory not present, nothing to clear: ${targetDir}`);
      }
    }

    /*
    if (this.options.dvcnodes) {
      this.loadUsbPortsFound();
      for (let index = 0; index < this.context.runEnvironment.serialPortDevices.length; index++) {
        const dvcNode = this.context.runEnvironment.serialPortDevices[index];
        this.context.logger.progressMsg(` USB #${index + 1} [${dvcNode}]`);
      }
      if (this.context.runEnvironment.serialPortDevices.length == 0) {
        this.context.logger.progressMsg(` USB  - no Serial Ports Found!`);
      }
    }

    if (this.options.plug) {
      this.context.compileOptions.propPlug = this.options.plug;
      this.context.logger.verboseMsg(`* using USB [${this.context.compileOptions.propPlug}]`);
    }
    */

    if (!this.options.quiet && !foundJest && !runningCoverageTesting) {
      const signOnCompiler: string = "Propeller Spin2/PASM2 Compiler 'pnut_ts' (c) 2024-2026 Iron Sheep Productions, LLC., Parallax Inc.";
      this.context.logger.infoMsg(`* ${signOnCompiler}`);
      const signOnVersion: string = `Version ${this.version}, {buildDateHere}`;
      this.context.logger.infoMsg(`* ${signOnVersion}`);
    }

    if (!this.options.quiet && !showingHelp) {
      let commandLine: string;
      if ((foundJest || runningCoverageTesting) && this.argsArray.length === 0) {
        commandLine = `pnut_ts -- pre-run, IGNORED --`;
      } else {
        commandLine = `pnut_ts ${combinedArgs.slice(2).join(' ')}`;
      }
      this.context.logger.infoMsg(`* ${commandLine}`);
    }

    // One source file per run: a second positional filename is refused rather
    // than letting the loop below silently compile only the last one named.
    // (Empty arguments are not filenames -- see the override just below.)
    const positionalFilenames: string[] = this.program.args.filter((argument) => argument.length > 0);
    if (positionalFilenames.length > 1) {
      this.context.logger.errorMsg('Compiling more than one .spin2 files at a time, not supported!');
      return Promise.resolve(1);
    }

    // OVERRIDE mech to allow args of ['', 'filename.spin2'] - spin2 extension does this!!!
    for (let index = 0; index < this.program.args.length; index++) {
      const argument: string = this.program.args[index];
      if (argument.length > 0 && argument.toLowerCase().includes('.spin')) {
        if (this.options.filename !== argument) {
          this.options.filename = argument;
        }
      }
    }

    if (this.options.filename === undefined) {
      // -D, -U and -I each take several values, so a filename written right after
      // one of them is parsed as one more of its values and never reaches the
      // positional arguments. Those values -- and only those -- are searched. The
      // value of -o, for one, is an output name and must never be taken for the
      // source.
      const variadicValues: string[] = [
        ...((this.options.Define as string[] | undefined) ?? []),
        ...((this.options.Undefine as string[] | undefined) ?? []),
        ...((this.options.Include as string[] | undefined) ?? [])
      ];
      let needAbort: boolean = false;
      for (const candidate of variadicValues) {
        if (candidate.length > 0 && isSpin2File(candidate)) {
          if (this.options.filename === undefined) {
            this.options.filename = candidate;
          } else {
            this.context.logger.errorMsg('Compiling more than one .spin2 files at a time, not supported!');
            needAbort = true;
            break;
          }
        }
      }
      if (needAbort) {
        return Promise.resolve(1);
      }
    }

    //this.context.logger.verboseMsg(`* opts[${this.program.opts()}]`);
    //this.context.logger.verboseMsg(`* args[${this.program.args}]`);

    // let other systems know we are running tests of the compiler
    this.context.reportOptions.regressionTesting = foundJest || runningCoverageTesting;

    if (this.options.regression) {
      // forward our REGRESSION TEST Options
      this.requiresFilename = true;
      const choices: string[] = this.options.regression;
      this.context.logger.verboseMsg('MODE: Regression Testing- Gen Reports:');
      if (choices.includes('element')) {
        this.context.reportOptions.writeElementsReport = true;
        this.context.logger.verboseMsg('  Element Report');
      }
      if (choices.includes('preproc')) {
        this.context.reportOptions.writePreprocessReport = true;
        this.context.logger.verboseMsg('  preProcessor Report');
      }
      if (choices.includes('resolver')) {
        this.context.reportOptions.writeResolverReport = true;
        this.context.logger.verboseMsg('  resolver Report');
      }
    }

    if (this.options.log) {
      // forward our LOG Options
      this.requiresFilename = true;
      const choices: string[] = this.options.log;
      this.context.logger.verboseMsg('MODE: Logging:');
      //this.context.logger.verboseMsg(`* log: [${choices}]`);
      const wantsAll: boolean = choices.includes('all');
      if (choices.includes('outline') || wantsAll) {
        this.context.logOptions.logOutline = true;
        this.context.logger.verboseMsg('  Outline');
      }
      if (choices.includes('distiller') || wantsAll) {
        this.context.logOptions.logDistiller = true;
        this.context.logger.verboseMsg('  Distiller');
      }
      if (choices.includes('elementizer') || wantsAll) {
        this.context.logOptions.logElementizer = true;
        this.context.logger.verboseMsg('  Elementizer');
      }
      if (choices.includes('parser') || wantsAll) {
        this.context.logOptions.logParser = true;
        this.context.logger.verboseMsg('  Parser');
      }
      if (choices.includes('compiler') || wantsAll) {
        this.context.logOptions.logCompile = true;
        this.context.logger.verboseMsg('  Compile');
      }
      if (choices.includes('resolver') || wantsAll) {
        this.context.logOptions.logResolver = true;
        this.context.logger.verboseMsg('  Resolver');
      }
      if (choices.includes('preproc')) {
        this.context.logOptions.logPreprocessor = true;
        this.context.logger.verboseMsg('  PreProcessor');
      }
    }

    if (this.options.pass) {
      // forward our PASS Options (stop after pass)
      this.requiresFilename = true;
      const choices: string[] = this.options.pass;
      this.context.logger.verboseMsg('MODE: End after:');
      if (choices.includes('preprocess')) {
        this.context.passOptions.afterPreprocess = true;
        this.context.logger.verboseMsg('  PreProcessing');
      }
      if (choices.includes('elementize')) {
        this.context.passOptions.afterElementize = true;
        this.context.logger.verboseMsg('  Elementizer');
      }
      if (choices.includes('con-block')) {
        this.context.passOptions.afterConBlock = true;
        this.context.logger.verboseMsg('  ConBlocks');
      }
    }

    if (this.options.output) {
      // forward our Output Filename
      const outFilename = this.options.output;
      this.context.compileOptions.outputFilename = outFilename;
      this.context.logger.verboseMsg(`* Override output filename, now [${outFilename}]`);
    }

    if (this.options.debug) {
      this.context.logger.progressMsg('Compiling with DEBUG');
      this.context.compileOptions.enableDebug = true;
      this.requiresFilename = true;
    }

    if (!showingHelp) {
      if ((foundJest || runningCoverageTesting) && this.options.filename === undefined) {
        // we don't handle this!
        this.requiresFilename = false;
        this.context.compileOptions.compile = false;
      } else {
        this.requiresFilename = true;
        this.context.compileOptions.compile = true;
      }
    }
    //}

    if (this.options.Include) {
      // forward  Include Folder name(s)
      const includeDirs: string[] = this.options.Include;
      for (const newFolder of includeDirs) {
        // a relative -I folder names a folder relative to the current directory;
        // it is made absolute here so that every later search (OBJ, DAT FILE,
        // #include) resolves it the same way, whatever the source file's folder
        const resolvedFolder: string = path.resolve(newFolder);
        if (fs.existsSync(resolvedFolder) && fs.statSync(resolvedFolder).isDirectory()) {
          this.context.preProcessorOptions.includeFolders.push(resolvedFolder);
        }
      }
      //this.context.logger.verboseMsg(`Include Dirs=[${this.context.preProcessorOptions.includeFolders}]`);
    }

    if (this.options.Define) {
      // forward  Defined Symbol(s)
      this.context.logger.verboseMsg(`* Def [${this.options.Define}]`);
      // internally all Preprocessor symbols are UPPER CASE
      for (const newSymbol of this.options.Define) {
        // -D takes several values, so a filename written right after it
        // (`pnut-ts -D SYM file.spin2`) lands in this list too. The filename
        // is resolved separately above; it is not a symbol.
        if (newSymbol === this.options.filename) continue;
        const validatedSymbol = this.validatedPreprocessorSymbolName(newSymbol, '-D');
        if (validatedSymbol === undefined) {
          this.shouldAbort = true;
        } else {
          this.context.preProcessorOptions.defSymbols.push(validatedSymbol);
          this.context.preProcessorOptions.cmdLineDefSymbols.push(validatedSymbol);
        }
      }
    }

    if (this.options.Undefine) {
      // forward Symbol(s) to be Undefined
      this.context.logger.verboseMsg(`* Undef [${this.options.Undefine}]`);
      // internally all Preprocessor symbols are UPPER CASE
      for (const newSymbol of this.options.Undefine) {
        // -U takes several values, so a filename written right after it
        // (`pnut-ts -U SYM file.spin2`) lands in this list too. The filename
        // is resolved separately above; it is not a symbol.
        if (newSymbol === this.options.filename) continue;
        const validatedSymbol = this.validatedPreprocessorSymbolName(newSymbol, '-U');
        if (validatedSymbol === undefined) {
          this.shouldAbort = true;
        } else {
          this.context.preProcessorOptions.undefSymbols.push(validatedSymbol);
        }
      }
    }

    let filename: string | undefined = this.options.filename;
    if (filename !== undefined && filename.endsWith('.json')) {
      // we don't handle .json files if presented
      filename = undefined;
    }

    // If filename has no extension, try resolving to .spin2 in the same directory
    if (filename !== undefined && filename.length > 0 && path.extname(filename) === '') {
      const spin2Filename = filename + '.spin2';
      if (fs.existsSync(spin2Filename)) {
        this.context.logger.verboseMsg(`Resolved [${filename}] to [${spin2Filename}]`);
        filename = spin2Filename;
      }
    }

    if (filename !== undefined && filename.length > 0) {
      this.context.logger.verboseMsg(`Working with file [${filename}]`);
      // Claim the output namespace BEFORE preprocessing, not after. Preprocessing
      // happens inside the SpinDocument constructor, so a preprocessor error never
      // reaches the code below -- and if the listing filespec were still unset at
      // that point, removeOutputFiles() would decline to clean up and leave the
      // previous build's .bin sitting there looking current. The source having
      // resolved is what matters here (decision D3), and it has: the file exists
      // and is a .spin2. Whether it compiles is the question we are about to ask.
      if (fileExists(filename) && isSpin2File(filename)) {
        this.sourceFilespec = filename;
        this.context.compileOptions.listFilename = withExtension(filename, '.lst');
        const overwritten: string | undefined = this.outputNamingSource();
        if (overwritten !== undefined) {
          this.context.logger.errorMsg(`Output file [${overwritten}] would overwrite the source`);
          return Promise.resolve(1);
        }
      }
      // and load our .spin2 top-level file
      try {
        this.spinDocument = new SpinDocument(this.context, filename);
      } catch (error) {
        // A PreprocessorError means the diagnostics were already written to stderr
        // as they were detected -- reporting here too would print each one twice.
        if (error instanceof PreprocessorError) {
          // nothing to say; the author has already seen every diagnostic
        } else if (error instanceof Error) {
          this.context.logger.errorMsg(error.message);
        } else {
          this.context.logger.errorMsg(`Preprocessing failed: ${error}`);
        }
        this.shouldAbort = true;
        return Promise.resolve(1);
      }
      if (this.spinDocument === undefined || !this.spinDocument.validFile) {
        this.context.logger.errorMsg(`File [${filename}] does not exist or is not a .spin2 file!`);
        this.shouldAbort = true;
      } else {
        // record this new file in our master list of files we compiled to buid the binary,
        // ahead of any files it #included (those registered during its preprocessing)
        this.context.sourceFiles.addTopFile(this.spinDocument);
        this.context.currentFolder = this.spinDocument.dirName;
        // listFilename was set above, before preprocessing; everything else derives
        // from it.
        const outputs: iOutputFilespecs = outputFilespecs(this.context);
        this.context.compileOptions.flashFilename = outputs.flash;
        this.context.compileOptions.mapFilename = outputs.map;
        if (this.options.list) {
          this.context.logger.verboseMsg(`* Write listing file: ${outputs.listing}`);
        }
        if (this.options.map) {
          this.context.logger.verboseMsg(`* Write memory map file: ${outputs.map}`);
        }
        if (this.context.compileOptions.writeObj) {
          this.context.logger.verboseMsg(`* Write object file: ${outputs.object}`);
        }
      }
    } else {
      // --cache-clear has already done its work, so it needs no source file
      if (this.requiresFilename && !this.options.cacheClear) {
        if (this.options.verbose) {
          console.log('arguments: %o', this.program.args);
          console.log('combArguments: %o', combinedArgs);
          console.log('options: %o', this.program.opts());
        }
        this.context.logger.errorMsg('Missing filename argument');
        this.shouldAbort = true;
      }
    }

    if (this.shouldAbort == false) {
      this.context.logger.verboseMsg(''); // blank line
      this.context.logger.verboseMsg(`ext dir [${this.context.extensionFolder}]`);
      this.context.logger.verboseMsg(`lib dir [${this.context.libraryFolder}]`);
      this.context.logger.verboseMsg(`wkg dir [${this.context.currentFolder}]`);
      if (this.context.preProcessorOptions.includeFolders.length > 0) {
        this.context.logger.verboseMsg(`inc dir [${this.context.preProcessorOptions.includeFolders}]`);
      }
      this.context.logger.verboseMsg(''); // blank line
      // the Node runtime executing this compiler (the bundled one in a packaged binary)
      this.context.logger.verboseMsg(`Node version: ${process.version}`);
    }

    if (!this.shouldAbort && this.spinDocument && this.context.compileOptions.compile) {
      this.context.logger.verboseMsg(`Compiling file [${filename}]`);
      if (!this.context.passOptions.afterPreprocess) {
        // --cache-verify builds its uncached reference BEFORE the real compile.
        // `-o` renames only the binary, so a reference run cannot be redirected
        // away from the listing/map/object paths — it necessarily writes over
        // them. Running it first and snapshotting what it produced lets the
        // cached compile overwrite them normally, and the comparison is made
        // against the snapshot.
        let reference: VerifySnapshot | undefined = undefined;
        if (this.context.compileOptions.cacheVerify) {
          reference = captureReference(this.context);
          if (reference === undefined) {
            return Promise.resolve(1);
          }
        }
        let theCompiler: Compiler;
        try {
          theCompiler = new Compiler(this.context);
        } catch (error) {
          // Nothing has reported this yet (the constructor opens the object cache)
          this.context.logger.errorMsg(error instanceof Error ? error.message : `${error}`);
          return Promise.resolve(1);
        }
        try {
          await theCompiler.Compile();
        } catch {
          // Error already logged by Compiler.Compile()
          return Promise.resolve(1);
        }
        if (reference !== undefined && !verifyAgainstReference(this.context, reference)) {
          return Promise.resolve(1);
        }
      }
    }
    // const optionsString: string = 'options: ' + String(this.options);
    // this.verboseMsg(optionsString);
    if (!this.options.quiet && !showingHelp) {
      if (this.shouldAbort) {
        this.context.logger.progressMsg('Aborted!');
      } else {
        this.context.logger.progressMsg('Done');
      }
    }
    return Promise.resolve(this.shouldAbort ? 1 : 0);
  }

  //private async loadUsbPortsFound(): Promise<void> {
  //  const deviceNodes: string[] = await UsbSerial.serialDeviceList();
  //  this.context.runEnvironment.serialPortDevices = deviceNodes;
  //}

  private prefixName(str: string): string {
    if (str.startsWith('$-')) {
      return `${str.substring(2)}`;
    } else {
      return `PNut-TS: ${str}`;
    }
  }
}

// --------------------------------------------------
// our actual command line tool when run stand-alone
//
//if (PNutInTypeScript.isTesting == false) {
const cliTool = new PNutInTypeScript();
cliTool.run().then((exitCode) => {
  if (exitCode !== 0) {
    process.exitCode = exitCode;
  }
});
//}
