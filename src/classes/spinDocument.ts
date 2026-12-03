/** @format */

// this is our file loader and internal interface to the file
// it also handles light-weight preprocessing of the file

'use strict';
// src/classes/spinDocument.ts

import fs from 'fs';
import * as path from 'path';

import {
  isSpin1File,
  isSpin2File,
  fileExists,
  dirExists,
  fileSpecFromURI,
  loadFileAsString,
  LoadedSource,
  locateIncludeFile,
  resolvedFileSpec
} from '../utils/files';
import { TextLine } from './textLine';
import { Context } from '../utils/context';
import { SymbolTable, SubstState, eLineSpan, LineSpan, LineScan } from './symbolTable';
import { eElementType } from './types';
import { RegressionReporter } from './regression';
import { withExtension } from '../utils/outputFilespecs';
import { SpinElement } from './spinElement';

export enum eEOLType {
  EOL_Unknown,
  EOL_CRLF,
  EOL_LF_ONLY,
  EOL_CR_ONLY
}

export enum eLangaugeId {
  LID_Unknown,
  LID_SPIN,
  LID_SPIN2
}

export enum eTextSub {
  SA_TEXT_YES,
  SA_NUMBER_NO
}

export enum eUndefineResult {
  /** Symbol was present and has been removed from both tables. */
  UR_REMOVED,
  /** Symbol was not present in either table. */
  UR_NOT_FOUND,
  /** Symbol is one of the preloaded built-ins; removal refused. */
  UR_BUILTIN_REFUSED
}

export enum eDiagnosticSeverity {
  /** The source cannot be compiled as written. Reported, then the build aborts. */
  DS_FATAL,
  /** Worth telling the author about, but compilation continues and artifacts are written. */
  DS_WARNING
}

/**
 * Thrown at the end of a preprocessing pass in which at least one fatal
 * diagnostic was reported.
 *
 * The diagnostics themselves have ALREADY been written to stderr by the time
 * this is thrown -- see SpinDocument.reportError(). Catch sites must therefore
 * abort without reporting anything further, or the author sees the message
 * twice. The class exists precisely so those sites can tell "already reported"
 * apart from an ordinary Error that still needs printing.
 *
 * fromErrorDirective tells the two kinds apart. An '#error' stop ends the whole
 * pass at once, includers and all (CLI-Robustness D7). Any other one ends only the
 * document that raised it: an includer records it as a fatal of its own and keeps
 * going, so its own later errors are reported in the same build.
 */
export class PreprocessorError extends Error {
  /** true when an '#error' directive raised this: a stop the author placed, not a failed pass */
  public readonly fromErrorDirective: boolean;

  constructor(message: string, fromErrorDirective: boolean = false) {
    super(message);
    this.name = 'PreprocessorError';
    this.fromErrorDirective = fromErrorDirective;
  }
}

// The message is taken from the capture group rather than a fixed offset, so it is
// immune both to leading indentation and to the two directives differing in length.
const ERROR_DIRECTIVE = /^\s*#error\s+(.*)$/i;
const WARN_DIRECTIVE = /^\s*#warn\s+(.*)$/i;

// PNut's preprocessor directive table (REF-V52A/p2com.asm:20092-20099) has no
// #IF or #ELSEIF entry -- IF/ELSEIF/ELSEIFNOT are Spin2 high-level flow-control
// keywords (type_if/type_elseif, p2com.asm:20160-20162), not preprocessor
// commands (type_pre_command). PNut's preprocessor scanner only special-cases
// an element of type_pre_command found right after '#' (@@checkline/@@command,
// p2com.asm:3465-3473); anything else is left untouched on the line and simply
// scanned past (@@checkeol) -- PNut is SILENT about a stray '#if'/'#elseif',
// not permissive: the line falls through to the ordinary Spin2 parser, which
// then fails on 'IF'/'ELSEIF' out of context, far from the real mistake.
//
// PNut-TS diagnoses it here instead, at the line the author actually wrote,
// because this is the single most likely directive a C/FlexSpin habit
// produces, and the alternative first symptom was a spurious "unbalanced
// #endif" error pointing at the wrong line (or, for '#elseif', being silently
// matched by the '#else' pattern below and taking the else branch outright,
// discarding the condition with no diagnostic at all). This is strictly a
// better diagnostic, not a new acceptance: '#if'/'#elseif' still do not open
// or extend a conditional -- only #ifdef/#ifndef/#elseifdef/#elseifndef do.
const IF_DIRECTIVE = /^\s*#if(\s|$)/i;
const ELSEIF_DIRECTIVE = /^\s*#elseif(\s|$)/i;
const MSG_UNSUPPORTED_IF: string = '#if is not a supported preprocessor directive — use #ifdef or #ifndef';
const MSG_UNSUPPORTED_ELSEIF: string = '#elseif is not a supported preprocessor directive — use #elseifdef or #elseifndef';

// PNut's exact wording for a conditional directive found with no #IFDEF/#IFNDEF
// open -- REF-V52A/p2com.asm:3635. The misspelling of "preceded" is PNut's, and it
// is matched VERBATIM rather than silently corrected: parity here means someone
// grepping build logs across both compilers gets the same hits. Do not "fix" it.
const MSG_MISSING_CONDITIONAL: string = 'Must be preceeded by #IFDEF or #IFNDEF';

// PNut's exact wording for a directive whose symbol argument is missing --
// REF-V52A/p2com.asm:3638. It deliberately does not name the offending directive.
const MSG_EXPECTED_SYMBOL: string = 'Expected a preprocessor symbol';

// PNut's exact wording (REF-V52A/p2com.asm:3628-3629), given at end of file for an
// open #IFDEF/#IFNDEF (:3478-3479) and, on the directive's own line, for an #ELSE,
// #ELSEIFDEF or #ELSEIFNDEF that follows an #ELSE in the same block (:3496-3499).
const MSG_EXPECTED_ENDIF: string = 'Expected #ENDIF';

// A directive written with nothing after it: '#define' alone on a line.
const BARE_DIRECTIVE = /^\s*#([A-Za-z_]+)\s*$/;

// Directives that are meaningless without an argument. #else and #endif are
// deliberately absent -- they legitimately stand alone, and their own patterns
// match them earlier in the chain, so they never reach the bare-directive test.
//
// The split is only about which message the bare form reports. These six are the
// ones PNut also has, so a missing symbol reports PNut's wording (MSG_EXPECTED_SYMBOL)
// no matter which code path detects it -- '#define' and '#define ' are the same
// author error, and differing by an invisible trailing space would be absurd.
const SYMBOL_TAKING_DIRECTIVES: string[] = ['define', 'undef', 'ifdef', 'ifndef', 'elseifdef', 'elseifndef'];
// These four are PNut-TS-only, so we have a free hand; their argument is a message,
// a filename or a command rather than a symbol, so they say "argument" and name
// themselves.
const ARGUMENT_TAKING_DIRECTIVES: string[] = ['error', 'warn', 'include', 'pragma'];

/**
 * Where an #include occurrence sits: the document whose line names it, that line,
 * and the name as the line writes it.
 */
export interface IncludeSite {
  /** the document containing the #include line */
  document: SpinDocument;
  /** the file named on the line, as written there ('.spin2' added when the line omits it) */
  asWritten: string;
  /** 0-based index of the #include line in the includer */
  lineIndex: number;
}

/**
 * One document on the #include nesting from the top of a preprocessing pass down
 * to the current document. A resolved path that is already on the nesting is a cycle.
 */
interface IncludeFrame {
  /** the document's identity: its resolved path */
  resolvedSpec: string;
  /** the name a reader knows it by: as written in its #include line, or its own file name at the top */
  asWritten: string;
  /** the '#include' line that named it, as 'includer:line'; undefined at the top */
  includedAt: string | undefined;
}

class PreProcState {
  private ifSideEmits: boolean = false;
  private elseSideEmits: boolean = false;
  private inIfSide: boolean = false;
  private foundElse: boolean = false; // T/F where T means the endif can be emitted even if side not emitting
  private skipThisIfDef: boolean = false; // T/F where T means all sides of IFDEF...ENDIF don't emit code

  constructor() {
    this.clear();
  }

  get thisSideEmits(): boolean {
    let shouldEmit: boolean = false;
    if (this.skipThisIfDef == false) {
      if (this.inIfSide) {
        shouldEmit = this.ifSideEmits;
      } else if (this.inIfSide == false) {
        shouldEmit = this.elseSideEmits;
      } else {
        shouldEmit = this.foundElse;
      }
    }
    return shouldEmit;
  }

  /** this block has had its #else: only #endif may follow (PNut's ELSE flag) */
  get hasElse(): boolean {
    return this.foundElse;
  }

  public clear() {
    this.ifSideEmits = false;
    this.elseSideEmits = false;
    this.inIfSide = false;
    this.foundElse = false;
    this.skipThisIfDef = false;
  }

  public setIgnoreIfdef() {
    this.skipThisIfDef = true;
  }

  public setInIf() {
    this.inIfSide = true;
  }

  public setInElse() {
    this.inIfSide = false;
    this.foundElse = true;
  }

  public setIfEmits(doesEmit: boolean = true) {
    this.ifSideEmits = doesEmit;
    this.elseSideEmits = !doesEmit;
  }
}

/**
 * The SpinDocument class represents a Spin document, providing methods to analyze and manipulate the document's content.
 */
export class SpinDocument {
  private context: Context;
  private isLogging: boolean;
  private isLoggingOutline: boolean;
  // unique document IDs
  static nextDocumentId: number = 0;
  private documentId: number;
  // raw lines from file
  private readonly rawLines: string[] = [];
  // remaining lines are preprocessing
  private readonly preprocessedLines: TextLine[] = [];
  // description of file
  private readonly langId: eLangaugeId = eLangaugeId.LID_Unknown;
  private readonly docFolder: string;
  private readonly fileBaseName: string;
  private haveFile: boolean = false;
  // file identity: the resolved path, not the name (see SourceFiles)
  private readonly _resolvedSpec: string;
  // the #include nesting from the top of this pass down to this document
  private readonly includeChain: IncludeFrame[];
  // built-in values that are this document's own, not its includer's (__FILE__),
  // consulted by macroSubstitute() ahead of the shared substitution table
  private readonly substitutionOverrides: Map<string, string> = new Map();
  // resolved paths of every #include this document kept, nested ones included, in
  // the order they were read; a file included twice is listed twice
  private readonly keptIncludes: string[] = [];
  // preprocessor data
  private incFolders: string[] = [];
  // The four define tables below are SHARED by reference with the includer when this
  // document is an #include occurrence (see the constructor): an include is text in
  // its includer, so a define made on either side is seen by the other from then on.
  private preProcSymbols: SymbolTable = new SymbolTable();
  // these can be used for text substitution in code
  private preProcTextSymbols: SymbolTable = new SymbolTable();
  // uppercase names of the symbols preloadSymbolTable() defined -- the set
  // #undef refuses to remove. Filled by preloadSymbolTable() itself so it can
  // never drift from the actual built-in list.
  private preloadedSymbolNames: Set<string> = new Set();
  // where this document's presence-only symbols came from, for the #ifdef/#ifndef
  // NOTE: given by -D, or exported by a '#pragma exportdef' read earlier in the build
  private cmdLineDefines: string[] = [];
  private exportedDefines: string[] = [];
  // Everything from here on is this document's own, include or not.
  private preProcNestingState: PreProcState[] = [];
  // preprocess state information
  private headerComments: TextLine[] = [];
  private trailerComments: string[] = [];
  private gatheringHeaderComment: boolean = true;
  private gatheringTrailerComment: boolean = true;
  // brace-comment state carried from one source line to the next; advanced exactly
  // once per raw line by scanLineComments(), whether or not the line is kept
  private substState: SubstState = { braceDepth: 0, docComment: false };
  // PNut-ts version number handling for this .spin2 file
  private defaultVersion: number = 41;
  private legalVersions: number[] = [41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 51, 52, 53, 54, 55];
  private requiredVersion: number = 0;
  // errors reported while processing file
  private hadFatalDiagnostic: boolean = false;
  private spinElements: SpinElement[] = [];

  /**
   * Load a source file and preprocess it.
   *
   * @param ctx the compilation context
   * @param fileSpec the file to load
   * @param includer set when this document is an #include occurrence. It is then text
   *   in its includer: it shares the includer's define tables (preProcSymbols,
   *   preProcTextSymbols, preloadedSymbolNames, cmdLineDefines, exportedDefines) by reference, so
   *   defines flow both ways across the #include, and it skips the built-in preload
   *   and the -D seeding the includer already did. Everything else -- the #ifdef
   *   nesting, comment state, header, version, raw lines and __FILE__ -- stays this
   *   document's own.
   */
  constructor(ctx: Context, fileSpec: string, includer?: IncludeSite) {
    // record file name and location
    this.context = ctx;
    this.isLogging = this.context.logOptions.logPreprocessor;
    this.isLoggingOutline = ctx.logOptions.logOutline;
    this.documentId = SpinDocument.nextDocumentId++;
    const bFileFound: boolean = fileExists(fileSpec);
    this.logMessage(`CODE: checking fileSpec=[${fileSpec}](${fileSpec.length}) bFileFound=(${bFileFound})`);
    this.docFolder = bFileFound ? path.dirname(fileSpecFromURI(fileSpec)) : '';
    this.fileBaseName = bFileFound ? path.basename(fileSpecFromURI(fileSpec)) : '';
    this._resolvedSpec = resolvedFileSpec(fileSpecFromURI(fileSpec));
    this.substitutionOverrides.set('__FILE__', this.fileBaseName);
    if (includer === undefined) {
      this.includeChain = [{ resolvedSpec: this._resolvedSpec, asWritten: this.fileBaseName, includedAt: undefined }];
    } else {
      const includerDocument: SpinDocument = includer.document;
      const includerFrame: IncludeFrame = includerDocument.includeChain[includerDocument.includeChain.length - 1];
      const thisFrame: IncludeFrame = {
        resolvedSpec: this._resolvedSpec,
        asWritten: includer.asWritten,
        includedAt: `${includerFrame.asWritten}:${includer.lineIndex + 1}`
      };
      this.includeChain = [...includerDocument.includeChain, thisFrame];
      this.preProcSymbols = includerDocument.preProcSymbols;
      this.preProcTextSymbols = includerDocument.preProcTextSymbols;
      this.preloadedSymbolNames = includerDocument.preloadedSymbolNames;
      this.cmdLineDefines = includerDocument.cmdLineDefines;
      this.exportedDefines = includerDocument.exportedDefines;
    }
    // record file type (decoded from name)
    if (bFileFound) {
      if (isSpin1File(this.fileBaseName)) {
        this.langId = eLangaugeId.LID_SPIN;
      } else if (isSpin2File(this.fileBaseName)) {
        this.langId = eLangaugeId.LID_SPIN2;
        this.haveFile = true; // only spin2 files are usable for now
      }
      if (this.langId == eLangaugeId.LID_SPIN2) {
        // load file then split into lines (removing endings)
        const loaded: LoadedSource = loadFileAsString(fileSpec);
        const fileContents: string = loaded.text;
        if (fileContents.includes('\r\n')) {
          this.rawLines = fileContents.split(/\r\n/);
        } else if (fileContents.includes('\n')) {
          this.rawLines = fileContents.split(/\n/);
        } else {
          this.rawLines = fileContents.split(/\r/);
        }
        // An unreadable file, or one with a NUL no byte-order mark explains, is a
        // fatal diagnostic at its own line, reported like a preprocessor error.
        if (loaded.readError !== undefined) {
          this.reportError(`Unable to read file: ${loaded.readError}`, 0, eDiagnosticSeverity.DS_FATAL);
        } else if (loaded.hasNul) {
          const nulLineIdx: number = this.rawLines.findIndex((line) => line.includes('\x00'));
          this.reportError(`File contains NUL bytes at line ${nulLineIdx + 1}`, nulLineIdx, eDiagnosticSeverity.DS_FATAL);
        }
        if (this.hadFatalDiagnostic) {
          throw new PreprocessorError(`Preprocessing failed for [${this.fileBaseName}]`);
        }
        this.logMessage(`CODE: loaded [${this.fileBaseName}] from [${this.docFolder}]`);
      }

      // load our predefined symbols with values -- an include shares its includer's
      if (includer === undefined) {
        this.preloadSymbolTable();
      }

      // set include folder if provided from the command line
      if (this.context.preProcessorOptions.includeFolders.length > 0) {
        for (const newFolder of this.context.preProcessorOptions.includeFolders) {
          this.setIncludePath(newFolder);
        }
      }

      // add any symbols arriving from the command line -- an include shares its
      // includer's. (So an include no longer sees a '#pragma exportdef' issued earlier
      // in its includer: that export joined defSymbols for the OBJ children only, and
      // the includer itself never saw it either.)
      // defSymbols holds the -D symbols and every export so far; cmdLineDefSymbols
      // holds the -D symbols alone, so each NOTE can name the right source.
      const cliDefinedSymbols: string[] = this.context.preProcessorOptions.defSymbols;
      if (includer === undefined && cliDefinedSymbols.length > 0) {
        const commandLineSymbols: string[] = this.context.preProcessorOptions.cmdLineDefSymbols;
        for (let index = 0; index < cliDefinedSymbols.length; index++) {
          const newSymbolName = cliDefinedSymbols[index];
          this.defineSymbol(newSymbolName, 1, eTextSub.SA_NUMBER_NO);
          // record external symbol for quick check
          if (commandLineSymbols.includes(newSymbolName)) {
            this.cmdLineDefines.push(newSymbolName);
          } else {
            this.exportedDefines.push(newSymbolName);
          }
        }
      }

      if (this.rawLines.length > 0) {
        this.logMessage(`SpinPP: file=[${this.fileBaseName}], id=(${this.fileId})`);
        this.preProcess();
        if (this.context.preProcessorOptions.writeIntermediateSpin2) {
          this.writeProprocessedSrc(this.dirName, this.fileName, this.allPreprocessedLines);
        }
      }
    } else {
      this.logMessage(`CODE: ERROR failed to load [${this.fileBaseName}] from [${this.docFolder}] - skipping EMPTY SpinDocument setup`);
    }
  }

  public writeProprocessedSrc(dirName: string, fileName: string, lines: TextLine[]) {
    const outFilename = path.join(dirName, withExtension(path.basename(fileName), '__pre.spin2'));
    this.logMessage(`* writing preprocessed source to ${outFilename}`);
    // Built in memory and written in one synchronous call -- as mapGenerator.ts does,
    // for why: stream.end() does not wait for bytes to reach disk.
    const outLines: string[] = [];
    for (const textLine of lines) {
      outLines.push(`${textLine.text}\n`);
    }
    fs.writeFileSync(outFilename, outLines.join(''));
  }

  get fileId(): number {
    // return this files' unique ID
    return this.documentId;
  }

  get resolvedSpec(): string {
    // this file's identity: its resolved path (see resolvedFileSpec)
    return this._resolvedSpec;
  }

  /**
   * Resolved paths of every #include this document kept, nested ones included, in
   * the order they were read. An include in an inactive branch is not listed. A file
   * included more than once (a diamond) is listed each time; a consumer wanting a set
   * removes the repeats. An input to this object's cache key.
   */
  get includedFileSpecs(): string[] {
    return this.keptIncludes;
  }

  get elementList(): SpinElement[] {
    // return entire element list for this file
    return this.spinElements;
  }

  public setElementList(elements: SpinElement[]) {
    // capture element list for this source file
    this.spinElements = elements;
  }

  /**
   * Define a preprocessor symbol.
   *
   * With a line index the define is a '#define' in the source, and a symbol that
   * already exists is resolved by GCC's rule (redefinition, R3):
   *  - a built-in keeps its value; the define is reported and ignored.
   *  - a presence-only symbol (from -D or an export, which carry no value) takes the
   *    source value, silently.
   *  - a different value replaces the old one from this line on, with a warning;
   *    the same value is silent. A bare '#define X' has the value '1'.
   * Without a line index (-D, an export, the built-in preload) an existing symbol is
   * left as it is.
   *
   * @param lineIdx 0-based index of the '#define' line, for a define in the source
   */
  public defineSymbol(newSymbol: string, value: string | number, subType: eTextSub, lineIdx?: number): void {
    this.logMessage(`CODE: defSymbol(${newSymbol})=[${value}]`);
    if (lineIdx !== undefined && this.preProcSymbols.exists(newSymbol)) {
      const newValue: string = `${value}`;
      if (this.preloadedSymbolNames.has(newSymbol.toUpperCase())) {
        this.reportError(`#define [${newSymbol}] redefines a built-in symbol; built-in kept`, lineIdx, eDiagnosticSeverity.DS_WARNING);
        return;
      }
      const existingText = this.preProcTextSymbols.get(newSymbol);
      if (existingText !== undefined) {
        const oldValue: string = `${existingText.value}`;
        if (oldValue === newValue) {
          this.logMessage(`CODE: symbol(${newSymbol}) redefined with its own value [${newValue}]`);
          return;
        }
        this.reportError(`#define [${newSymbol}] redefined: [${oldValue}] replaced by [${newValue}]`, lineIdx, eDiagnosticSeverity.DS_WARNING);
        this.preProcTextSymbols.remove(newSymbol);
      } else {
        this.logMessage(`CODE: presence-only symbol(${newSymbol}) takes the source value [${newValue}]`);
      }
      this.preProcSymbols.remove(newSymbol);
      this.preProcSymbols.add(newSymbol, eElementType.type_con_int, newValue);
      this.preProcTextSymbols.add(newSymbol, eElementType.type_con_int, newValue);
      return;
    }
    if (!this.preProcSymbols.exists(newSymbol)) {
      if (typeof value === 'number') {
        this.preProcSymbols.add(newSymbol, eElementType.type_con_int, BigInt(value));
      } else {
        this.preProcSymbols.add(newSymbol, eElementType.type_con_int, value);
      }
      if (subType == eTextSub.SA_TEXT_YES) {
        if (typeof value === 'number') {
          // hmmm... this should never happen...
          this.preProcTextSymbols.add(newSymbol, eElementType.type_con_int, BigInt(value));
        } else {
          this.preProcTextSymbols.add(newSymbol, eElementType.type_con_int, value);
        }
      }
    } else {
      this.logMessage(`CODE: symbol(${newSymbol}) already exists, add skipped`);
    }
  }

  public setIncludePath(includeDir: string): void {
    this.logMessage(`CODE: setIncludePath(${includeDir})`);
    // Determine the actual include path
    // Priority: 1) absolute path, 2) relative to cwd (as-is), 3) relative to source file
    let newIncludePath: string;
    if (path.isAbsolute(includeDir)) {
      // Absolute path - use directly
      newIncludePath = includeDir;
    } else if (dirExists(includeDir)) {
      // Relative path that exists from current working directory - use as-is
      newIncludePath = includeDir;
    } else {
      // Try relative to source file's directory
      newIncludePath = path.join(this.dirName, includeDir);
    }

    // Skip if already the source directory
    if (this.dirName.endsWith(includeDir)) {
      this.logMessage(`CODE: INFO: skip add of INC, IS our current dir inc=[${includeDir}], curr=[${this.dirName}]`);
      return;
    }

    if (dirExists(newIncludePath)) {
      this.incFolders.push(newIncludePath);
      this.logMessage(`CODE: Processing includes from [${newIncludePath}]`);
    } else {
      this.logMessage(`CODE: ERROR: failed locate incFolder [${newIncludePath}]`);
    }
  }

  get versionNumber(): number {
    // return the Spin language version required by this file
    return this.requiredVersion == 0 ? this.defaultVersion : this.requiredVersion;
  }

  /**
   * If this line is a known argument-taking directive written with no argument,
   * return the directive's name; otherwise undefined.
   *
   * Every directive pattern in preProcess() requires trailing whitespace, so an
   * argument-less directive matches none of them and falls all the way through to
   * the CON enum-start branch -- whose pattern matches '#' followed by letters and
   * therefore swallows a bare #define, #ifdef, #include or #error without a word.
   *
   * The test is an EXACT token match, which is why it adds no risk to valid Spin2:
   * these tokens are already claimed as directives by the patterns above, so no
   * enum start that works today changes meaning.
   */
  private bareDirectiveName(line: string): string | undefined {
    const match: RegExpExecArray | null = BARE_DIRECTIVE.exec(line);
    if (match === null) {
      return undefined;
    }
    const token: string = match[1].toLowerCase();
    const isDirective: boolean = SYMBOL_TAKING_DIRECTIVES.includes(token) || ARGUMENT_TAKING_DIRECTIVES.includes(token);
    return isDirective ? token : undefined;
  }

  /**
   * Pull the author's message out of an #error or #warn directive.
   *
   * The usage guide writes these messages in quotes, so one surrounding pair of
   * matching quotes is removed: the quotes delimit the text, they are not part
   * of it. Any other quoting the author uses is left exactly as written.
   */
  private directiveMessage(line: string, directivePattern: RegExp): string {
    const match: RegExpExecArray | null = directivePattern.exec(line);
    let message: string = match !== null ? match[1].trim() : '';
    const firstChar: string = message.charAt(0);
    if (message.length >= 2 && (firstChar === '"' || firstChar === "'") && message.endsWith(firstChar)) {
      message = message.substring(1, message.length - 1);
    }
    return message;
  }

  /**
   * Report a preprocessor diagnostic against a line of this document.
   *
   * Diagnostics are emitted the moment they are detected, which means they
   * arrive on stderr in source order and are visible in normal operation. A
   * fatal one does NOT stop the pass: the author gets every preprocessor error
   * in the file from a single run rather than rediscovering them one build at
   * a time. preProcess() throws PreprocessorError at the end of the pass if any
   * fatal was reported.
   *
   * @param message the diagnostic text, without severity or position -- both are supplied here
   * @param lineIndex 0-based index of the offending source line; reported 1-based
   * @param severity fatal aborts the build after the pass; warning does not
   */
  private reportError(message: string, lineIndex: number, severity: eDiagnosticSeverity) {
    const severityText: string = severity === eDiagnosticSeverity.DS_FATAL ? 'error' : 'warning';
    this.context.logger.logErrorMessage(`${this.fileSpec}:${lineIndex + 1}:${severityText}:${message}`);
    if (severity === eDiagnosticSeverity.DS_FATAL) {
      this.hadFatalDiagnostic = true;
    }
  }

  get validFile(): boolean {
    return this.haveFile;
  }

  get fileName(): string {
    return this.fileBaseName;
  }

  get fileSpec(): string {
    return path.join(this.docFolder, this.fileBaseName);
  }

  get dirName(): string {
    return this.docFolder;
  }

  get rawLineCount(): number {
    return this.preprocessedLines.length;
  }

  get lastLineNumber(): number {
    return this.preprocessedLines[this.preprocessedLines.length - 1].sourceLineNumber;
  }

  get allPreprocessedLines(): TextLine[] {
    // return entire content of file
    return this.preprocessedLines;
  }

  /**
   * Returns a TextLine object representing the line at the given index.
   * @param {number} lineIndex - The index of the line to return.
   * @returns {TextLine} A TextLine object representing the line at the given index. If the index is out of range,
   * returns a TextLine object representing an empty line with a line number of -1.
   */
  public rawLineAt(lineIndex: number): TextLine {
    // NOTE: fileID cannot be less than zero nor can the line number be > max lines
    //  this just represents a line that doesn't exist
    let desiredLine: TextLine = new TextLine(-1, '', -1);
    if (lineIndex >= 0 && lineIndex < this.rawLineCount) {
      desiredLine = this.preprocessedLines[lineIndex];
      //this.logMessage(`DOC: rawLineAt(${lineIndex}) finds desiredString=[${desiredLine.text}](${desiredLine.text.length})`);
    }
    // return the with additional details about the line
    return desiredLine;
  }

  // (fileId, source line index) -> the preprocessed line, built on first use
  private sourceLineMap: Map<number, TextLine> | undefined = undefined;
  private sourceLineMapSize: number = -1;
  private lastIndexByFile: Map<number, number> = new Map<number, number>();

  /**
   * The highest line index held for the file having id fileId (this document or one #included
   * into it), or -1 when none of its lines are here. Lines the preprocessor dropped leave gaps below it.
   */
  public lastSourceLineIndex(fileId: number): number {
    this.sourceLineAt(fileId, 0); // builds the map when it is not current
    return this.lastIndexByFile.get(fileId) ?? -1;
  }

  private static sourceLineKey(fileId: number, lineIndex: number): number {
    return fileId * 0x1000000 + lineIndex;
  }

  /**
   * Returns the preprocessed line that was read from line lineIndex of the file having id fileId.
   * The file is this document or a document #included into it (textually, so its lines are in this
   * document's preprocessed lines and carry its id).
   * @param {number} fileId - The id of the file the line was read from.
   * @param {number} lineIndex - The zero-relative line index within that file.
   * @returns {TextLine} The line. If there is none (and none can be found), an empty line with a line number of -1.
   * When the preprocessor put more than one line at the same index, the last one wins.
   */
  public sourceLineAt(fileId: number, lineIndex: number): TextLine {
    if (this.sourceLineMap === undefined || this.sourceLineMapSize !== this.preprocessedLines.length) {
      const lineMap: Map<number, TextLine> = new Map<number, TextLine>();
      const lastIndexes: Map<number, number> = new Map<number, number>();
      for (const textLine of this.preprocessedLines) {
        lineMap.set(SpinDocument.sourceLineKey(textLine.fileId, textLine.sourceLineIndex), textLine);
        lastIndexes.set(textLine.fileId, Math.max(lastIndexes.get(textLine.fileId) ?? -1, textLine.sourceLineIndex));
      }
      this.sourceLineMap = lineMap;
      this.lastIndexByFile = lastIndexes;
      this.sourceLineMapSize = this.preprocessedLines.length;
    }
    // NOTE: a line that doesn't exist is represented by an empty line with line number -1
    return lineIndex >= 0
      ? (this.sourceLineMap.get(SpinDocument.sourceLineKey(fileId, lineIndex)) ?? new TextLine(-1, '', -1))
      : new TextLine(-1, '', -1);
  }

  private preProcess(): void {
    // Gather header (doc-only and non-doc) comments and trailer (doc-only) comments
    // From header (doc-only and non-doc) comments identify required version if any version
    // Process raw-lines into file content lines w/original line numbers based on #ifdef/#ifndef, etc. directives
    this.logMessage(`SpinPP: preProcess() file=[${this.fileBaseName}], id=(${this.fileId})- ENTRY`);
    let replaceCurrent: string = ``;
    // the open '{' comment carried into the next line was opened on a code line, so its
    // lines are emitted as written rather than blanked (see the code-line case below)
    let passCarriedComment: boolean = false;
    for (let lineIdx = 0; lineIdx < this.rawLines.length; lineIdx++) {
      let skipThisline: boolean = false;
      let forceKeepThisline: boolean = false;
      let insertTextLines: TextLine[] = [];
      let currLine = this.rawLines[lineIdx];
      this.logMessage(`SpinPP: currLine[${lineIdx}]: [${currLine}](${currLine.length})`);
      // Every line advances the carried comment state, whatever happens to it below:
      // a line skipped by an inactive #ifdef can still open or close a comment, as in
      // PNut, whose preprocessor reads every line with the elementizer
      // (REF-V52A/p2com.asm:3465-3476).
      const lineScan: LineScan = this.scanLineComments(currLine, this.substState);
      const carriedKind: eLineSpan | undefined = lineScan.carriedIn ? lineScan.spans[0].kind : undefined;
      if (carriedKind === eLineSpan.LS_BRACE && passCarriedComment) {
        // continuing a '{..' comment a code line opened: emitted as written, never a
        // directive, until the line that closes it
        this.logMessage(`SpinPP: IN-{ (code): pass through [${currLine}]`);
        passCarriedComment = this.substState.braceDepth > 0;
      } else if (carriedKind === eLineSpan.LS_BRACE) {
        // continuing a '{..' non-doc comment opened on an earlier line. Tested before the
        // tick and directive tests: inside a brace comment a leading tick or '#' is
        // comment text, so a '}' after a tick still closes (PNut p2com.asm @@bcom3) and
        // a '#define' is never run.
        if (/^\s*'/.test(currLine)) {
          this.recordComment(currLine, lineIdx);
        }
        // whatever follows the closing '}' is source, as in PNut -- emit it
        currLine = this.blankCommentSpans(currLine, lineScan, true).trimEnd();
        if (currLine.trim().length == 0) {
          this.logMessage(`SpinPP: IN-{: Line is comment [${this.rawLines[lineIdx]}]`);
          skipThisline = true; // is comment but let's skip emitting it
        }
      } else if (carriedKind === eLineSpan.LS_DOC) {
        // continuing a '{{..' doc comment opened on an earlier line. Its text is kept for
        // the elementizer, which handles a multi-line doc comment itself. Tested before
        // the tick and directive tests for the same reason as the '{' case above.
        const docSpan: LineSpan = lineScan.spans[0];
        // record only comment portion of line
        this.recordComment(docSpan.closes ? currLine.substring(0, docSpan.end - 1) : currLine, lineIdx);
        currLine = this.blankOpenComment(currLine, lineScan);
      } else if (/^\s*'/.test(currLine)) {
        // have single line non-doc (') or doc ('') comment
        this.recordComment(currLine, lineIdx);
      } else if (/^\s*#/.test(currLine)) {
        // handle preprocessor #directive
        this.gatheringHeaderComment = false; // no more gathering once we hit text
        const bareDirective: string | undefined = this.bareDirectiveName(currLine);
        if (/^\s*#define\s+/i.test(currLine)) {
          // parse #define {symbol} {value}
          const [symbol, value] = this.getSymbolValue(currLine);
          replaceCurrent = this.commentOut(currLine);
          if (symbol?.includes('(')) {
            // Function-like form: '#define SQ(x) ...'. Without this check the
            // symbol registered literally as 'SQ(X)' -- #ifdef SQ was false,
            // #ifdef SQ(X) was true, and every use site of the macro passed
            // through unexpanded. Fatal, because a macro that never expands
            // makes the build wrong. Only the SYMBOL token is inspected -- a
            // value with parens is fine.
            this.reportError('Expected end of line', lineIdx, eDiagnosticSeverity.DS_FATAL);
          } else if (symbol) {
            const canAdd = this.thisSideKeepsCode() || !this.inIfDef();
            if (canAdd) {
              this.logMessage(`SpinPP: add new symbol [${symbol}]=[${value}]`);
              this.defineSymbol(symbol, value, eTextSub.SA_TEXT_YES, lineIdx);
            }
          } else {
            // ERROR bad statement
            this.reportError(MSG_EXPECTED_SYMBOL, lineIdx, eDiagnosticSeverity.DS_FATAL);
          }
        } else if (/^\s*#undef\s+/i.test(currLine)) {
          // parse #undef {symbol}
          const symbol = this.getSymbolName(currLine);
          if (symbol) {
            // this.logMessage(`SpinPP: (DBG) UNDEF inPreProcIForIxFNOT=(${inPreProcIForIxFNOT}), thisSidxeKeepsCode=(${thisSideKexepsCode})`);
            if (this.thisSideKeepsCode() || !this.inIfDef()) {
              const undefResult: eUndefineResult = this.undefineSymbol(symbol);
              if (undefResult == eUndefineResult.UR_BUILTIN_REFUSED) {
                // Warning, not error: the refusal keeps the build correct.
                this.reportError(`cannot undefine built-in symbol [${symbol}]`, lineIdx, eDiagnosticSeverity.DS_WARNING);
              } else if (undefResult == eUndefineResult.UR_NOT_FOUND) {
                // Not fatal: C specifies #undef of an undefined symbol as a no-op.
                this.reportError(`#undef symbol [${symbol}] not found`, lineIdx, eDiagnosticSeverity.DS_WARNING);
              } else {
                this.logMessage(`SpinPP: removed symbol [${symbol}]`);
              }
              // Either way the directive leaves the stream. A #undef that reached the
              // elementizer would be reported as a syntax error on the author's own
              // valid directive -- which is what happened before the warning existed.
              replaceCurrent = this.commentOut(currLine);
            } else {
              // ignore this code since in conditional code
              this.logMessage(`SpinPP: NOT keeping code SKIP [${currLine}]`);
            }
          } else {
            replaceCurrent = this.commentOut(currLine);
            this.reportError(MSG_EXPECTED_SYMBOL, lineIdx, eDiagnosticSeverity.DS_FATAL);
          }
        } else if (/^\s*#ifdef\s+/i.test(currLine) || /^\s*#elseifdef\s+/i.test(currLine)) {
          // parse #ifdef {symbol}
          // parse #elseifdef {symbol}
          const isElseForm: boolean = /^\s*#elseifdef\s+/i.test(currLine);
          const wasEmitting = !this.inIfDef() || (this.inIfDef() && this.thisSideKeepsCode());
          const ifState = isElseForm ? this.currIfDef() : this.enterIf();
          if (ifState === undefined) {
            replaceCurrent = this.commentOut(currLine);
            this.reportError(MSG_MISSING_CONDITIONAL, lineIdx, eDiagnosticSeverity.DS_FATAL);
          } else if (isElseForm && ifState.hasElse) {
            // after this block's #else only #endif may follow (A24); nothing changes
            replaceCurrent = this.commentOut(currLine);
            this.reportError(MSG_EXPECTED_ENDIF, lineIdx, eDiagnosticSeverity.DS_FATAL);
          } else {
            ifState.setInIf();
            if (isElseForm) {
              // For #elseifdef: if a previous branch already emitted (wasEmitting true),
              // skip this branch. Don't skip just because wasEmitting is false - that means
              // no previous branch matched yet, so we should evaluate this one.
              if (wasEmitting == true) {
                ifState.setIgnoreIfdef();
              }
            } else {
              // For #ifdef: if we're in a non-emitting outer block, skip this nested ifdef
              if (wasEmitting == false) {
                ifState.setIgnoreIfdef();
              }
            }
            if (isElseForm == false || this.inIfDef()) {
              // this.logMessage(`SpinPP: (DBG) inPreProcIxForIFNOT=(${inPrePxrocIForIFNOT})`);
              const symbol = this.getSymbolName(currLine);
              if (symbol !== undefined) {
                insertTextLines = this.symbolOriginNote(symbol, lineIdx);
                const symbolDefined: boolean = this.preProcSymbols.exists(symbol);
                ifState.setIfEmits(symbolDefined === true);
                if (symbolDefined) {
                  this.logMessage(`SpinPP: ifdef - symbol defined [${symbol}]`);
                  // found symbol... we are keeping code from IF side
                } else {
                  // symbol doesn't exist keep code from ELSE side
                  this.logMessage(`SpinPP: ifdef - NOT symbol defined [${symbol}]`);
                }
                forceKeepThisline = true;
                // this.logMessage(`SpinPP: (DBG) thisSideKeexpsCode=(${thisSideKxeepsCode})`);
                replaceCurrent = this.commentOut(currLine);
              } else {
                // ERROR bad statement
                replaceCurrent = this.commentOut(currLine);
                this.reportError(MSG_EXPECTED_SYMBOL, lineIdx, eDiagnosticSeverity.DS_FATAL);
              }
            } else {
              // ERROR missing preceeding #if*...
              replaceCurrent = this.commentOut(currLine);
              this.reportError(MSG_MISSING_CONDITIONAL, lineIdx, eDiagnosticSeverity.DS_FATAL);
            }
          }
        } else if (/^\s*#ifndef\s+/i.test(currLine) || /^\s*#elseifndef\s+/i.test(currLine)) {
          // parse #ifndef {symbol}
          // parse #elseifndef {symbol}
          const isElseForm: boolean = /^\s*#elseifndef\s+/i.test(currLine);
          const wasEmitting = !this.inIfDef() || (this.inIfDef() && this.thisSideKeepsCode());
          const ifState = isElseForm ? this.currIfDef() : this.enterIf();
          if (ifState === undefined) {
            replaceCurrent = this.commentOut(currLine);
            this.reportError(MSG_MISSING_CONDITIONAL, lineIdx, eDiagnosticSeverity.DS_FATAL);
          } else if (isElseForm && ifState.hasElse) {
            // after this block's #else only #endif may follow (A24); nothing changes
            replaceCurrent = this.commentOut(currLine);
            this.reportError(MSG_EXPECTED_ENDIF, lineIdx, eDiagnosticSeverity.DS_FATAL);
          } else {
            ifState.setInIf();
            if (isElseForm) {
              // For #elseifndef: if a previous branch already emitted (wasEmitting true),
              // skip this branch. Don't skip just because wasEmitting is false - that means
              // no previous branch matched yet, so we should evaluate this one.
              if (wasEmitting == true) {
                ifState.setIgnoreIfdef();
              }
            } else {
              // For #ifndef: if we're in a non-emitting outer block, skip this nested ifndef
              if (wasEmitting == false) {
                ifState.setIgnoreIfdef();
              }
            }
            if (isElseForm == false || this.inIfDef()) {
              // this.logMessage(`SpinPP: (DBG) inPreProcIxForIFNOT=(${inPreProcIFxorIFNOT})`);
              const symbol = this.getSymbolName(currLine);
              if (symbol !== undefined) {
                insertTextLines = this.symbolOriginNote(symbol, lineIdx);
                const symbolDefined: boolean = this.preProcSymbols.exists(symbol);
                ifState.setIfEmits(symbolDefined === false);
                if (symbolDefined === false) {
                  // found symbol... we are keeping code from ELSE side
                  this.logMessage(`SpinPP: ifndef - symbol NOT defined [${symbol}]`);
                } else {
                  // symbol doesn't exist keep code from IF side
                  this.logMessage(`SpinPP: ifndef - symbol defined [${symbol}]`);
                }
                replaceCurrent = this.commentOut(currLine);
                // this.logMessage(`SpinPP: (DBG) thisSideKeexpsCode=(${thisSideKexepsCode})`);
              } else {
                // ERROR bad statement
                replaceCurrent = this.commentOut(currLine);
                this.reportError(MSG_EXPECTED_SYMBOL, lineIdx, eDiagnosticSeverity.DS_FATAL);
              }
            } else {
              // ERROR missing preceeding #if*...
              replaceCurrent = this.commentOut(currLine);
              this.reportError(MSG_MISSING_CONDITIONAL, lineIdx, eDiagnosticSeverity.DS_FATAL);
            }
          }
        } else if (IF_DIRECTIVE.test(currLine) || ELSEIF_DIRECTIVE.test(currLine)) {
          // '#if' / '#elseif' -- unsupported C-style spellings; see IF_DIRECTIVE
          // comment above for why PNut itself is silent here and PNut-TS is not.
          // Placed ahead of the '#else' pattern below on purpose: '#else' is
          // written unanchored ('#else\s*' with no word-boundary or '$'), so it
          // otherwise matches the '#else' PREFIX of '#elseif' too and would
          // silently treat '#elseif X' as a bare '#else', discarding X.
          const isElseForm: boolean = ELSEIF_DIRECTIVE.test(currLine);
          replaceCurrent = this.commentOut(currLine);
          this.reportError(isElseForm ? MSG_UNSUPPORTED_ELSEIF : MSG_UNSUPPORTED_IF, lineIdx, eDiagnosticSeverity.DS_FATAL);
        } else if (/^\s*#else(?![A-Za-z0-9_])/i.test(currLine)) {
          // parse #else
          const ifState = this.currIfDef();
          if (ifState === undefined) {
            // ERROR missing preceeding #if*...
            replaceCurrent = this.commentOut(currLine);
            this.reportError(MSG_MISSING_CONDITIONAL, lineIdx, eDiagnosticSeverity.DS_FATAL);
          } else if (ifState.hasElse) {
            // a second #else in one block (A24); nothing changes
            replaceCurrent = this.commentOut(currLine);
            this.reportError(MSG_EXPECTED_ENDIF, lineIdx, eDiagnosticSeverity.DS_FATAL);
          } else {
            replaceCurrent = this.commentOut(currLine);
            ifState.setInElse();
          }
        } else if (/^\s*#endif(?![A-Za-z0-9_])/i.test(currLine)) {
          // parse #endif
          if (!this.inIfDef()) {
            // ERROR missing preceeding #if*...
            replaceCurrent = this.commentOut(currLine);
            this.reportError(MSG_MISSING_CONDITIONAL, lineIdx, eDiagnosticSeverity.DS_FATAL);
          } else {
            replaceCurrent = this.commentOut(currLine);
            this.exitIf();
          }
          // this.logMessage(`SpinPP: (DBG) inPrePrxocIForIFNOT=(${inPreProcIFoxrIFNOT})`);
        } else if (ERROR_DIRECTIVE.test(currLine)) {
          // parse #error {message}
          replaceCurrent = this.commentOut(currLine);
          if (this.thisSideKeepsCode() || !this.inIfDef()) {
            this.reportError(this.directiveMessage(currLine, ERROR_DIRECTIVE), lineIdx, eDiagnosticSeverity.DS_FATAL);
            // #error is a stop the author placed deliberately -- "abort here" is what
            // it means -- so unlike other fatals it does not wait for the end of the
            // pass. Nothing after it in this file is expected to be meaningful.
            throw new PreprocessorError(`Preprocessing stopped by #error in [${this.fileBaseName}]`, true);
          }
        } else if (WARN_DIRECTIVE.test(currLine)) {
          // parse #warn {message}
          replaceCurrent = this.commentOut(currLine);
          if (this.thisSideKeepsCode() || !this.inIfDef()) {
            this.reportError(this.directiveMessage(currLine, WARN_DIRECTIVE), lineIdx, eDiagnosticSeverity.DS_WARNING);
          }
        } else if (/^\s*#include\s+/i.test(currLine)) {
          this.logMessage(`SpinPP: have #include [${currLine}]`);
          // handle #include "filename"
          //  ensure suffix not present or must be ".spin2"
          // An #include in an inactive branch is inert, as every other directive is
          // there: not read, not checked. Its line is dropped below with the rest of
          // the branch.
          const includeIsActive: boolean = this.thisSideKeepsCode() || !this.inIfDef();
          const filename: string | undefined = includeIsActive ? this.isolateFilename(currLine, lineIdx) : undefined;
          if (!includeIsActive) {
            this.logMessage(`SpinPP: inactive #include ignored [${currLine}]`);
          } else if (filename !== undefined) {
            const filespec = locateIncludeFile(this.incFolders, this.dirName, filename);
            if (filespec !== undefined) {
              replaceCurrent = this.commentOut(currLine);
              currLine = '';
              const includeSpec: string = resolvedFileSpec(filespec);
              const cycleStart: number = this.includeChain.findIndex((frame) => frame.resolvedSpec === includeSpec);
              if (cycleStart !== -1) {
                // Reported on the line that closes the cycle; the line is commented out
                // above and the pass continues. Each file is named as its #include line
                // writes it, with where that line is: two same-named files in two
                // folders must read as two.
                this.reportError(this.includeCycleMessage(cycleStart, filename, lineIdx), lineIdx, eDiagnosticSeverity.DS_FATAL);
              } else {
                // Every occurrence is preprocessed fresh, never reused: under shared
                // defines the same file can expand differently at each place it is
                // included.
                this.logMessageOutline(`--- load include file [${path.basename(filespec)}]`);
                let incSpinDocument: SpinDocument | undefined = undefined;
                try {
                  incSpinDocument = new SpinDocument(this.context, filespec, {
                    document: this,
                    asWritten: filename,
                    lineIndex: lineIdx
                  });
                } catch (error) {
                  // An '#error' stop ends the whole pass, as it does at the top; it is
                  // already reported, so it travels on untouched. Any other failed
                  // include has reported its own diagnostics: fail this file too, and
                  // keep going so this file's later errors reach the author in this
                  // build. The end-of-pass throw below fails the build.
                  if (!(error instanceof PreprocessorError) || error.fromErrorDirective) {
                    throw error;
                  }
                  this.hadFatalDiagnostic = true;
                }
                if (incSpinDocument !== undefined) {
                  // recorded so a line it contributed can be traced back to it by id
                  this.context.sourceFiles.addIncludeFile(incSpinDocument);
                  // this include and every include it kept, for the object cache
                  this.keptIncludes.push(incSpinDocument.resolvedSpec, ...incSpinDocument.includedFileSpecs);
                  // get parsed content from spinDoc inserting into current content after / -or / in-place-of this line
                  insertTextLines = incSpinDocument.allPreprocessedLines;
                }
              }
            } else {
              // Fatal - include file not found. Reported like every other preprocessor
              // diagnostic rather than thrown as a bare Error: the text already carries
              // its own file:line:error: framing, so routing it through the top-level
              // handler stamped a second 'pnut-ts: ERROR- ' prefix on front of it.
              replaceCurrent = this.commentOut(currLine);
              this.reportError(`File [${filename}] not found in #include (m630)`, lineIdx, eDiagnosticSeverity.DS_FATAL);
            }
          } else {
            // isolateFilename() already reported precisely what was wrong with the
            // argument. The generic "Filename missing from #include statement" that
            // used to be thrown here buried that specific message under a vaguer one
            // -- and was not even accurate for an unsupported filetype.
            replaceCurrent = this.commentOut(currLine);
          }
        } else if (/^\s*#pragma\s+/i.test(currLine)) {
          // handle #pragma {comand} {symbol}
          const [command, symbol, value] = this.getPragmaSymbolValue(currLine);
          if (command.length > 0 && command.toUpperCase() == 'EXPORTDEF') {
            if (symbol !== undefined) {
              const foundUndefine: boolean = this.context.preProcessorOptions.undefSymbols.includes(symbol);
              const alreadyDefined: boolean = this.context.preProcessorOptions.defSymbols.includes(symbol);
              const canAdd = (this.thisSideKeepsCode() || !this.inIfDef()) && !foundUndefine && !alreadyDefined;
              replaceCurrent = this.commentOut(currLine);
              if (canAdd) {
                this.logMessage(`SpinPP: #pragam ${command}: force -D of symbol [${symbol}]=[${value}]`);
                this.context.preProcessorOptions.defSymbols.push(symbol.toUpperCase());
              } else if (foundUndefine) {
                this.logMessage(`SpinPP: #pragma exportdef [${symbol}] prevented by "-U ${symbol}" on command line`);
                insertTextLines = [
                  new TextLine(this.fileId, `' NOTE: #pragma exportdef ${symbol} prevented by command line "-U ${symbol}"`, lineIdx)
                ];
              } else if (alreadyDefined) {
                // defSymbols holds the -D symbols and the exports: say which this one is
                const alreadyWhy: string = this.context.preProcessorOptions.cmdLineDefSymbols.includes(symbol)
                  ? `already defined by "-D ${symbol}" on command line`
                  : 'already exported';
                this.logMessage(`SpinPP: #pragma exportdef [${symbol}] IGNORED, ${alreadyWhy}`);
                insertTextLines = [new TextLine(this.fileId, `' NOTE: #pragma exportdef ${symbol} IGNORED, ${alreadyWhy}`, lineIdx)];
              }
            } else {
              // #pragma is a PNut-TS extension with no parity constraint, and it takes a
              // command argument that PNut's generic wording would not explain -- so this
              // one names the pragma rather than using MSG_EXPECTED_SYMBOL.
              replaceCurrent = this.commentOut(currLine);
              this.reportError(`#pragma ${command} is missing symbol name`, lineIdx, eDiagnosticSeverity.DS_FATAL);
            }
          } else {
            // ERROR bad statement
            replaceCurrent = this.commentOut(currLine);
            this.reportError(`#pragma [${command}] UNSUPPORTED!`, lineIdx, eDiagnosticSeverity.DS_FATAL);
          }
        } else if (bareDirective !== undefined) {
          // A known directive written with no argument. Without this test the CON
          // enum-start pattern below would match it and silently discard it.
          replaceCurrent = this.commentOut(currLine);
          const bareMessage: string = SYMBOL_TAKING_DIRECTIVES.includes(bareDirective)
            ? MSG_EXPECTED_SYMBOL
            : `#${bareDirective} is missing its argument`;
          this.reportError(bareMessage, lineIdx, eDiagnosticSeverity.DS_FATAL);
        } else if (currLine.match(/^\s*#-*[0-9%$]+\s*,*|^\s*#_*[A-Za-z_]+\s*,*/)) {
          // ignore these enumeration starts, they are not meant to be directives
          this.logMessage(`SpinPP: SKIP ENUM [${currLine}]`);
          // a comment left open here is code-line text: passed through, as below
          passCarriedComment = this.substState.braceDepth > 0;
        } else {
          // generate error! vs. throwing exception
          this.reportError('Undefined symbol', lineIdx, eDiagnosticSeverity.DS_FATAL);
          skipThisline = true;
        }
      } else if (currLine.startsWith('{{')) {
        // handle start of doc-comment {{..}}: its text is kept for the elementizer
        if (this.gatheringHeaderComment) {
          this.logMessage(`SpinPP: hdrCmt++[${currLine}]`);
          this.headerComments.push(new TextLine(this.fileId, currLine, lineIdx));
        }
        currLine = this.blankOpenComment(currLine, lineScan);
      } else if (currLine.startsWith('{')) {
        // starting a line with a non-doc comment, could be one of many cases...
        // if we are positioned at the start of a '{.{..}.}' non-doc comment then skip lines until
        // NOTE: handle case where {..}{..} (the nondoc-comments are back to back with/without spaces in-between)
        if (this.gatheringHeaderComment) {
          this.logMessage(`SpinPP: hdrCmt++[${currLine}]`);
          this.headerComments.push(new TextLine(this.fileId, currLine, lineIdx));
        }
        // source outside the comment(s) is emitted, even when a comment stays open past EOL
        currLine = this.blankCommentSpans(currLine, lineScan, true).trimEnd();
        if (currLine.trim().length == 0) {
          if (this.substState.braceDepth > 0) {
            this.logMessage(`SpinPP: STRT-{: Line is comment [${this.rawLines[lineIdx]}]`);
            skipThisline = true; // is comment but let's skip emitting it
          } else {
            continue;
          }
        }
      } else if (currLine.trim().length === 0) {
        // blank line - don't stop gathering header comments
      } else {
        // have code line
        this.gatheringHeaderComment = false; // no more gathering once we hit text
        this.gatheringTrailerComment = true; // from here on out, we are...
        this.trailerComments = []; // but every non-comment line we clear all we have so we only get final comments
        // A '{' comment opened after indentation or after code and left open is passed
        // through as written, with every line it covers: a comment spanning lines is how
        // Spin2 continues a statement, f(a, { note <newline> } b), so blanking it would
        // cut the statement in two. The elementizer reads the comment itself.
        passCarriedComment = this.substState.braceDepth > 0;
      }

      // ifSideKeepsCode || inIfSide
      //     true             false    skip = true
      //     true             true     skip = false
      //     false            false    skip = false
      //     false            true     skip = true
      if (!skipThisline) {
        if (this.inIfDef()) {
          skipThisline = this.thisSideKeepsCode() ? false : true;
          if (forceKeepThisline) {
            skipThisline = false;
          }
        }
      }

      if (!skipThisline) {
        // A line replaced by its commented-out form (a directive) is a tick comment, which
        // substitution leaves alone; so is a line that is a tick comment already.
        const skipSubst: boolean = replaceCurrent.length > 0 || this.isPreprocessorDirective(currLine) || /^\s*'/.test(currLine);
        currLine = replaceCurrent.length > 0 ? replaceCurrent : currLine;
        if (!skipSubst) {
          const tmpLine: string = this.macroSubstitute(currLine, lineScan);
          if (currLine !== tmpLine) {
            const nonSubstLine: string = `' ${currLine}`;
            this.preprocessedLines.push(new TextLine(this.fileId, nonSubstLine, lineIdx));
            this.logMessage(`SpinPP: EMIT replacement Line [${nonSubstLine}]`);
            this.logMessage(`SpinPP: MACRO currLine [${currLine}](${currLine.length})`);
            this.logMessage(`SpinPP: MACRO  tmpLine [${tmpLine}](${tmpLine.length})`);
            currLine = tmpLine.trimEnd();
          }
        }
        this.preprocessedLines.push(new TextLine(this.fileId, currLine, lineIdx));
        if (replaceCurrent.length > 0) {
          this.logMessage(`SpinPP: EMIT replacement Line [${currLine}]`);
        }
        replaceCurrent = ''; // used, empty it so no dupes
      } else {
        //this.logMessage(`SpinPP: Line SKIP [${currLine}]`);
      }

      if (insertTextLines.length > 0) {
        this.logMessage(`SpinPP: INSERT #${insertTextLines.length} line(s)`);
        for (const newTextLine of insertTextLines) {
          // assume these are already preprocessed
          this.preprocessedLines.push(newTextLine);
        }
        //insertTextLines = []; // included new lines, empty list
      }
    }
    this.getVersionFromHeader(this.headerComments);

    // A '{' comment still open at EOF swallowed every line after it. PNut stops here
    // with 'Expected "}"' at the END OF FILE (REF-V52A/p2com.asm @@error_bcom2 ->
    // error_erb, pointer left at EOF; Windows GOLD pperr_unterminated_brace_comment).
    // This pass skips comment lines, so the elementizer never reaches EOF inside the
    // comment to say so -- report it here. The last rawLines entry is PNut's EOF line:
    // the empty entry after a trailing newline, else the final line itself.
    const braceCommentOpenAtEof: boolean = this.substState.braceDepth > 0;
    if (braceCommentOpenAtEof) {
      this.reportError(`Expected "}"`, this.rawLines.length - 1, eDiagnosticSeverity.DS_FATAL);
    }

    // A '{{' doc comment still open at EOF: PNut stops with 'Expected "}}"' at the END
    // OF FILE (REF-V52A/p2com.asm @@error_bdoc -> error_erbb, 8743-8746, 2305; Windows
    // GOLD err_a_erbb). The elementizer would say the same on the same line, but only
    // for lines this pass emits -- a doc comment opened on a line an inactive #ifdef
    // skips never reaches it -- so it is reported here, on the same EOF line as above.
    const docCommentOpenAtEof: boolean = this.substState.docComment;
    if (docCommentOpenAtEof) {
      this.reportError(`Expected "}}"`, this.rawLines.length - 1, eDiagnosticSeverity.DS_FATAL);
    }

    // An #ifdef/#ifndef the author never closed does not fail on its own -- it just
    // ends at EOF, leaving the rest of the file's inclusion decided by a block that
    // was never finished. PNut's wording and position (REF-V52A/p2com.asm:3629): the
    // error lands on the END OF FILE line, the empty entry after a trailing newline,
    // else the final line itself.
    // Not reported under an open '{' or '{{' comment, which may have swallowed the
    // #endif: PNut's preprocessor reads that comment with the elementizer and stops at
    // its 'Expected "}"' (p2com.asm:8573-8575, 8738-8741) or 'Expected "}}"'
    // (p2com.asm:2305, 8743-8746) before it reaches its own end-of-file #ENDIF test
    // (p2com.asm:3478-3479), so that is the only error.
    if (this.inIfDef() && !braceCommentOpenAtEof && !docCommentOpenAtEof) {
      const unclosedLevel: PreProcState | undefined = this.currIfDef();
      if (unclosedLevel !== undefined) {
        this.reportError(MSG_EXPECTED_ENDIF, this.rawLines.length - 1, eDiagnosticSeverity.DS_FATAL);
      }
    }

    // Every diagnostic has already been written to stderr as it was detected, so
    // the author sees all of this file's preprocessor errors from one run rather
    // than one per build. Now that the pass has shown them all, refuse to go on.
    if (this.hadFatalDiagnostic) {
      throw new PreprocessorError(`Preprocessing failed for [${this.fileBaseName}]`);
    }

    // if regression testing the emit our preprocessing result
    if (this.context?.reportOptions.writePreprocessReport) {
      this.logMessage('SpinPP: writePreprocessReport()');
      const reporter: RegressionReporter = new RegressionReporter(this.context);
      reporter.writeProprocessResults(this.dirName, this.fileName, this.allPreprocessedLines);
    }
    this.logMessage(`SpinPP: preProcess() file=[${this.fileBaseName}], ver=(v${this.versionNumber}) id=(${this.fileId})- EXIT`);
  }

  private isPreprocessorDirective(line: string): boolean {
    let foundDirectiveStatus: boolean = false;
    if (/^\s*#define\s+/i.test(line)) {
      foundDirectiveStatus = true;
    } else if (/^\s*#undef\s+/i.test(line)) {
      foundDirectiveStatus = true;
    } else if (/^\s*#ifdef\s+/i.test(line)) {
      foundDirectiveStatus = true;
    } else if (/^\s*#ifndef\s+/i.test(line)) {
      foundDirectiveStatus = true;
    } else if (/^\s*#elseifdef\s+/i.test(line)) {
      foundDirectiveStatus = true;
    } else if (/^\s*#elseifndef\s+/i.test(line)) {
      foundDirectiveStatus = true;
    } else if (WARN_DIRECTIVE.test(line)) {
      foundDirectiveStatus = true;
    } else if (ERROR_DIRECTIVE.test(line)) {
      foundDirectiveStatus = true;
    } else if (/^\s*#include\s+/i.test(line)) {
      foundDirectiveStatus = true;
    } else if (IF_DIRECTIVE.test(line) || ELSEIF_DIRECTIVE.test(line)) {
      foundDirectiveStatus = true;
    } else if (/^\s*#else(?![A-Za-z0-9_])/i.test(line)) {
      foundDirectiveStatus = true;
    } else if (/^\s*#endif(?![A-Za-z0-9_])/i.test(line)) {
      foundDirectiveStatus = true;
    } else if (/^\s*#pragma\s+/i.test(line)) {
      foundDirectiveStatus = true;
    }
    return foundDirectiveStatus;
  }

  private recordComment(line: string, lineIndex: number) {
    if (this.gatheringHeaderComment) {
      this.logMessage(`SpinPP: hdrCmt++[${line}]`);
      this.headerComments.push(new TextLine(this.fileId, line, lineIndex));
    } else if (this.gatheringTrailerComment) {
      this.trailerComments.push(line);
    }
  }

  private undefineSymbol(oldSymbol: string): eUndefineResult {
    // The built-in guard lives here, not at the directive site, so every
    // caller inherits it: the preloaded __*__ symbols describe the compilation
    // environment and stay defined no matter who asks. -D symbols are not in
    // the preloaded set and remain undefinable (-U is their counterpart).
    if (this.preloadedSymbolNames.has(oldSymbol.toUpperCase())) {
      return eUndefineResult.UR_BUILTIN_REFUSED;
    }
    // Mirror of defineSymbol(): a symbol lives in the presence table alone
    // (SA_NUMBER_NO) or in both it and the substitution table (SA_TEXT_YES).
    // Remove from both; found-in-either is success, so a symbol in only one
    // table does not trip the caller's not-found warning. Both removes run
    // before the ||: collapsing them into it would short-circuit past the
    // substitution-table removal.
    const presenceRemoved: boolean = this.preProcSymbols.remove(oldSymbol);
    const substitutionRemoved: boolean = this.preProcTextSymbols.remove(oldSymbol);
    if (presenceRemoved || substitutionRemoved) {
      this.logMessage(`SpinPP: undefSymbol(${oldSymbol})`);
      return eUndefineResult.UR_REMOVED;
    }
    return eUndefineResult.UR_NOT_FOUND;
  }

  /**
   * Substitute the defines into one kept line.
   *
   * @param line the raw line, or that line with comments blanked (columns kept)
   * @param lineScan the raw line's comments and strings, from scanLineComments()
   */
  private macroSubstitute(line: string, lineScan: LineScan): string {
    const substitutedLine: string = this.preProcTextSymbols.replaceSymbolsInString(line, lineScan, this.substitutionOverrides);
    return substitutedLine;
  }

  /**
   * The NOTE an #ifdef/#ifndef line gains when its symbol came from outside this
   * file: given by -D, or exported by a '#pragma exportdef' read earlier in the build.
   * None for any other symbol.
   */
  private symbolOriginNote(symbol: string, lineIdx: number): TextLine[] {
    let note: string | undefined = undefined;
    if (this.cmdLineDefines.includes(symbol)) {
      note = `' NOTE: ${symbol} provided on command line using -D ${symbol}`;
    } else if (this.exportedDefines.includes(symbol)) {
      note = `' NOTE: ${symbol} provided by #pragma exportdef ${symbol}`;
    }
    if (note === undefined) {
      return [];
    }
    this.logMessage(`SpinPP: ${note}`);
    return [new TextLine(this.fileId, note, lineIdx)];
  }

  /**
   * The text for an #include that closes a cycle, e.g.
   * '#include cycle: a.spin2 -> b.spin2 (a.spin2:2) -> a.spin2 (b.spin2:2)'.
   *
   * Runs from the document the cycle returns to, down the nesting, to the file named
   * on the closing line. Each file is named as its #include line writes it, followed
   * by that line as 'includer:line'; the top file has no such line and is named by
   * its file name.
   *
   * @param cycleStart index in includeChain of the document the cycle returns to
   * @param asWritten the file named on the closing #include line, as written there
   * @param lineIndex 0-based index of the closing #include line in this document
   */
  private includeCycleMessage(cycleStart: number, asWritten: string, lineIndex: number): string {
    const describe = (name: string, includedAt: string | undefined): string => (includedAt !== undefined ? `${name} (${includedAt})` : name);
    const thisFrame: IncludeFrame = this.includeChain[this.includeChain.length - 1];
    const names: string[] = this.includeChain.slice(cycleStart).map((frame) => describe(frame.asWritten, frame.includedAt));
    names.push(describe(asWritten, `${thisFrame.asWritten}:${lineIndex + 1}`));
    return `#include cycle: ${names.join(' -> ')}`;
  }

  /**
   * Find the comments and strings on one source line, and advance the carried
   * brace-comment state past it. This is the one place that state changes; call it
   * exactly once per raw line, in order.
   *
   * The rules are PNut's own elementizer (REF-V52A/p2com.asm:8450-8582), the same ones
   * spinElementizer applies -- this scan must agree with it or lines go missing:
   *  - inside a non-doc comment ONLY '{' and '}' matter: they nest, and every other
   *    character -- a tick, a quote -- is comment text.
   *  - inside a doc comment only '}}' matters: the first one closes it (no nesting).
   *  - outside a comment a tick starts a line comment: the rest of the line is NOT
   *    scanned, so braces after it ('  ' $2f: += {[') open and close nothing.
   *  - outside a comment a double-quoted string runs to the next '"' (no escapes), and
   *    braces inside it are string text. A string never runs on to the next line.
   *  - an unmatched '}' outside a comment is code: the elementizer reports it with
   *    PNut's wording. Depth never goes negative.
   *  - outside a comment a backtick (a DEBUG backtick string) starts tick text: braces
   *    in it open comments as anywhere else, a '"' or backtick in it is plain text, and a
   *    "'" in it ends the scan (braces after it open and close nothing).
   *  - outside a comment '{{' opens a doc comment and '{' a non-doc comment.
   *
   * @param line the raw source line
   * @param state the document's carried state: read as the line's start, left as its end
   * @returns the line's comment and string spans
   */
  private scanLineComments(line: string, state: SubstState): LineScan {
    const spans: LineSpan[] = [];
    const carriedIn: boolean = state.braceDepth > 0 || state.docComment;
    const length: number = line.length;
    // a doc comment beginning at 'start', its closer searched for from 'from'
    const scanDocComment = (start: number, from: number): number => {
      const closePosn: number = line.indexOf('}}', from);
      const closes: boolean = closePosn !== -1;
      const end: number = closes ? closePosn + 2 : length;
      state.docComment = !closes;
      spans.push({ kind: eLineSpan.LS_DOC, start, end, closes });
      return end;
    };
    // a non-doc comment beginning at 'start' at depth state.braceDepth, nesting scanned from 'from'
    const scanBraceComment = (start: number, from: number): number => {
      let end: number = from;
      while (end < length && state.braceDepth > 0) {
        if (line[end] === '{') {
          state.braceDepth++;
        } else if (line[end] === '}') {
          state.braceDepth--;
        }
        end++;
      }
      spans.push({ kind: eLineSpan.LS_BRACE, start, end, closes: state.braceDepth === 0 });
      return end;
    };
    // set by a backtick outside a comment: the rest of the line is DEBUG tick text
    let inTickText: boolean = false;
    let i: number = 0;
    if (state.docComment) {
      i = scanDocComment(0, 0);
    } else if (state.braceDepth > 0) {
      i = scanBraceComment(0, 0);
    }
    while (i < length) {
      const char: string = line[i];
      if (char === '"' && !inTickText) {
        const closePosn: number = line.indexOf('"', i + 1);
        const end: number = closePosn !== -1 ? closePosn + 1 : length;
        spans.push({ kind: eLineSpan.LS_STRING, start: i, end, closes: closePosn !== -1 });
        i = end;
      } else if (char === "'" && !inTickText) {
        spans.push({ kind: eLineSpan.LS_TICK, start: i, end: length, closes: false });
        i = length;
      } else if (char === "'") {
        // a "'" in tick text ends what PNut's element reader looks at, so a brace after
        // it opens nothing (measured: "`don't { x" builds in PNut v55); no span, so the
        // text is left as it was
        i = length;
      } else if (char === '`') {
        // a DEBUG backtick string: PNut reads a brace anywhere in its text as a comment
        // (p2com.asm:8551-8582), so braces keep opening and closing comments for the
        // rest of the line. A quote or tick in the text is text, not a string or comment.
        inTickText = true;
        i++;
      } else if (char === '{' && line[i + 1] === '{') {
        i = scanDocComment(i, i + 2);
      } else if (char === '{') {
        state.braceDepth = 1;
        i = scanBraceComment(i, i + 1);
      } else {
        i++;
      }
    }
    return { carriedIn, spans };
  }

  /**
   * Replace comment characters on a line with spaces, keeping every column.
   *
   * @param closedToo true: blank every '{ }' comment and every '{{ }}' comment that closes
   *  on this line. false: blank only a '{ }' comment still open at the end of the line,
   *  so a comment that closes on its own line stays as written. A doc comment left
   *  open is never blanked: its text is kept for the elementizer, which handles a
   *  multi-line doc comment itself.
   */
  private blankCommentSpans(line: string, lineScan: LineScan, closedToo: boolean): string {
    let blankedLine: string = line;
    for (const span of lineScan.spans) {
      const blankIt: boolean =
        span.kind === eLineSpan.LS_BRACE ? closedToo || !span.closes : span.kind === eLineSpan.LS_DOC && closedToo && span.closes;
      if (blankIt) {
        blankedLine = blankedLine.substring(0, span.start) + ' '.repeat(span.end - span.start) + blankedLine.substring(span.end);
      }
    }
    if (blankedLine !== line) {
      this.logMessage(`SpinPP: blankCS(${closedToo}) depth->(${this.substState.braceDepth}) [${line}] -> [${blankedLine}]`);
    }
    return blankedLine;
  }

  /**
   * A line whose '{ }' comment is still open at its end loses that comment's opening
   * part, and trailing space; any other line is returned exactly as written.
   */
  private blankOpenComment(line: string, lineScan: LineScan): string {
    const blankedLine: string = this.blankCommentSpans(line, lineScan, false);
    return blankedLine !== line ? blankedLine.trimEnd() : line;
  }

  private commentOut(line: string): string {
    return `' ${line}`;
  }

  private isolateFilename(currLine: string, index: number): string | undefined {
    let isolatedFilename: string | undefined = undefined;
    const match = currLine.match(/#include\s+"(.*)"/i);
    if (match) {
      const filename = match[1];
      const fileExtension = path.extname(filename);
      //this.logMessage(`CODE: filename=[${filename}], fileExtension=[${fileExtension}]`);
      if (fileExtension.length == 0) {
        isolatedFilename = `${filename}.spin2`;
      } else if (fileExtension.length > 0 && fileExtension.toLowerCase() === '.spin2') {
        isolatedFilename = filename;
      } else {
        this.reportError(`Filetype [${fileExtension}] NOT supported, must be .spin2`, index, eDiagnosticSeverity.DS_FATAL);
      }
    } else {
      this.reportError(`Unable to get filename from #include ... (missing quotes?)`, index, eDiagnosticSeverity.DS_FATAL);
    }
    this.logMessage(`CODE: isolatedFilename=[${isolatedFilename}]`);
    return isolatedFilename;
  }

  private getSymbolValue(line: string): [string | undefined, string] {
    const lineParts = this.splitLineOnWhiteSpace(line);
    let symbol: string | undefined = undefined;
    let value: string = '1';
    if (lineParts.length > 1) {
      // internally all Preprocessor symbols are UPPER CASE
      symbol = lineParts[1].toUpperCase();
      if (lineParts.length > 2) {
        // The value is everything after the symbol token, not just the next
        // token: '#define MSG hello there world' substitutes all three words
        // (C and FlexSpin take the rest of the line; taking one token
        // silently dropped the others). Interior spacing is preserved; the
        // value ends at the first tick or open-brace outside quotes. The
        // symbol stays the whitespace-split token above -- the caller's
        // function-like '(' check depends on that.
        const restMatch = /^\s*#define\s+\S+([ \t].*)$/i.exec(line);
        if (restMatch !== null) {
          const restValue: string = this.removeTrailingLineComment(restMatch[1]).trim();
          if (restValue.length > 0) {
            value = restValue;
          }
        }
      }
    }
    return [symbol, value];
  }

  private removeTrailingLineComment(text: string): string {
    // Cut at the first tick or open-brace outside a double-quoted string --
    // the quote guard keeps '#define MEMDRIVER "driver2.spin2"' intact.
    let insideString: boolean = false;
    for (let i = 0; i < text.length; i++) {
      const char = text[i];
      if (char === '"') {
        insideString = !insideString;
      } else if (!insideString && (char === "'" || char === '{')) {
        return text.substring(0, i);
      }
    }
    return text;
  }

  private getPragmaSymbolValue(line: string): [string, string | undefined, string] {
    const lineParts = this.splitLineOnWhiteSpace(line);
    // handle #pragma {command} {symbol}
    let symbol: string | undefined = undefined;
    let command: string = '';
    const value: string = '1';
    // internally all Preprocessor symbols are UPPER CASE
    if (lineParts.length > 1) {
      command = lineParts[1].toUpperCase();
    }
    if (lineParts.length > 2) {
      symbol = lineParts[2].toUpperCase();
    }
    // The command is reported even when the symbol is missing. Requiring both meant
    // '#pragma exportdef' with no symbol came back with an empty command and was
    // reported as an unsupported pragma rather than as the missing symbol it is.
    return [command, symbol, value];
  }

  private splitLineOnWhiteSpace(line: string): string[] {
    const lineParts = line.split(/[ \t\r\n]/).filter(Boolean);
    // this.logMessage(`CODE: (DBG) splitLineOnWhiteSpace(${line})`);
    // this.logMessage(`CODE: (DBG) lineParts=[${lineParts}](${lineParts.length})`);
    return lineParts;
  }

  private getSymbolName(line: string): string | undefined {
    const lineParts = this.splitLineOnWhiteSpace(line);
    let symbol: string | undefined = undefined;
    if (lineParts.length > 1) {
      // internally all Preprocessor symbols are UPPER CASE
      symbol = lineParts[1].toUpperCase();
    }
    return symbol;
  }

  private getVersionFromHeader(headerComments: TextLine[]): void {
    // exactly two digits: anything else is an ordinary comment, as in PNut
    const spinLangVersionRegEx = /\{Spin2_v(\d{2})\}/i;
    for (const headerLine of headerComments) {
      const symbolMatch = headerLine.text.match(spinLangVersionRegEx);
      // yields: symbolMatch=[{Spin2_v43},43](2), hdr=[' {Spin2_v43}]
      if (symbolMatch) {
        const possibleVersion = parseInt(symbolMatch[1]);
        this.requiredVersion = this.legalVersions.includes(possibleVersion) ? possibleVersion : 0;
        if (possibleVersion == 44) {
          // v44 is selectable but unsupported; it is reported at its directive, as PNut does
          this.reportError(
            '{Spin2_v44} is no longer supported due to changes in data structures beginning in v45',
            headerLine.sourceLineIndex,
            eDiagnosticSeverity.DS_FATAL
          );
          return;
        }
        if (possibleVersion != this.requiredVersion) {
          // Fatal: compiling a source against a language level it did not ask for is
          // exactly the silent-wrong-output failure this must not produce. The line
          // index comes from the header comment itself -- using its position within
          // headerComments[] cited a line number that meant nothing.
          const versionMessage: string =
            possibleVersion < this.legalVersions[0]
              ? `Lowest selectable Spin2 version is v${this.legalVersions[0]}`
              : `Highest selectable Spin2 version is v${this.legalVersions[this.legalVersions.length - 1]}`;
          this.reportError(versionMessage, headerLine.sourceLineIndex, eDiagnosticSeverity.DS_FATAL);
          // like PNut, only the first version directive found is reported
          return;
        }
      }
    }
  }

  private preloadSymbolTable() {
    const now = new Date();
    // Outputs: YYYY-MM-DD
    const formattedDate = `${now.getFullYear()}-${(now.getMonth() + 1).toString().padStart(2, '0')}-${now.getDate().toString().padStart(2, '0')}`;
    // Outputs: HH:MM
    const formattedTime = `${now.getHours().toString().padStart(2, '0')}:${now.getMinutes().toString().padStart(2, '0')}`;

    const baseSymbols: { [key: string]: number | string } = {};
    // build list of internal symbols
    baseSymbols['__propeller__'] = 1;
    baseSymbols['__P2__'] = 1;
    baseSymbols['__propeller2__'] = 1;
    baseSymbols['__PNUT_TS__'] = 1;
    baseSymbols['__DATE__'] = formattedDate;
    baseSymbols['__FILE__'] = this.fileBaseName;
    baseSymbols['__TIME__'] = formattedTime;
    // bare form, no 'v' prefix -- read from the CLI's single version source
    // via Context, never restated here. Defining it late in pnut-ts.ts ran
    // AFTER preprocessing (which happens in this constructor), so the symbol
    // never existed when a source referenced it. Guarded: should a context
    // ever arrive without a version, an ABSENT symbol (#ifdef false) beats a
    // defined-but-empty one that substitutes to nothing.
    const compilerVersion: string = this.context?.compilerVersion ?? '';
    if (compilerVersion.length > 0) {
      baseSymbols['__VERSION__'] = compilerVersion;
    }
    if (this.context?.compileOptions.enableDebug) {
      baseSymbols['__DEBUG__'] = 1;
    }
    // populate our symbol table with this list
    for (const symbolKey of Object.keys(baseSymbols)) {
      const value = baseSymbols[symbolKey];
      const symTextFlag: eTextSub = value === 1 ? eTextSub.SA_NUMBER_NO : eTextSub.SA_TEXT_YES;
      this.defineSymbol(symbolKey, value, symTextFlag);
      this.preloadedSymbolNames.add(symbolKey.toUpperCase());
    }
  }

  // #ifdef/#ifndef support routines

  private enterIf(): PreProcState {
    const newProcLevel = new PreProcState();
    newProcLevel.setInIf();
    this.preProcNestingState.push(newProcLevel);
    return newProcLevel;
  }

  private exitIf(): PreProcState {
    if (!this.inIfDef()) {
      throw new Error(`[PREPROCESSOR] error found #endif without #ifdef or #ifndef`);
    }
    this.preProcNestingState.pop(); // remove top most
    const procLevel = this.preProcNestingState[this.preProcNestingState.length - 1];
    return procLevel;
  }

  private inIfDef(): boolean {
    return this.preProcNestingState.length > 0;
  }

  private currIfDef(): PreProcState | undefined {
    let desiredLevel: PreProcState | undefined = undefined;
    if (this.preProcNestingState.length > 0) {
      desiredLevel = this.preProcNestingState[this.preProcNestingState.length - 1];
    }
    return desiredLevel;
  }

  private thisSideKeepsCode(): boolean {
    let emitCode: boolean = false;
    if (this.inIfDef()) {
      const ifState = this.currIfDef();
      if (ifState !== undefined) {
        emitCode = ifState.thisSideEmits;
      }
    }
    return emitCode;
  }

  private logMessage(message: string): void {
    if (this.isLogging) {
      this.context.logger.logMessage(message);
    }
  }

  private logMessageOutline(message: string): void {
    if (this.isLoggingOutline) {
      this.context.logger.logMessage(message);
    }
  }
}
