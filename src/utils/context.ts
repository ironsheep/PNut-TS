/* eslint-disable @typescript-eslint/no-explicit-any */
/** @format */

// Common runtime context shares by classes in Pnut-TS.

// src/utils/context.ts

'use strict';
import fs from 'fs';
import path from 'path';
import { Logger } from '../classes/logger';
import { SpinDocument } from '../classes/spinDocument';
import { ChildObjectsImage } from '../classes/childObjectsImage';
import { ObjectImage } from '../classes/objectImage';
import { SpinFiles } from '../classes/spinFiles';
import { ObjectLayout } from '../classes/objectLayout';
import { resolvedFileSpec } from './files';

export interface RuntimeEnvironment {
  serialPortDevices: string[];
  developerModeEnabled: boolean;
}
export interface PassOptions {
  afterPreprocess: boolean; // stop after preprocessing
  afterElementize: boolean; // stop after elementize
  afterConBlock: boolean; // stop after compiling CON block
}

export interface LogOptions {
  logElementizer: boolean; // write elementizer log
  logParser: boolean; // write parser log
  logResolver: boolean; // write resolver log
  logPreprocessor: boolean; // write preprocessor log
  logCompile: boolean;
  logOutline: boolean; // write overview of operation log
  logDistiller: boolean; // write distiller log
}

export interface ReportOptions {
  writeElementsReport: boolean; // write elementizer
  writePreprocessReport: boolean;
  writeResolverReport: boolean;
  regressionTesting: boolean;
  coverageTesting: boolean;
}

export interface PreProcessorOptions {
  defSymbols: string[]; // symbols from -Dsymbol, then every '#pragma exportdef' export as it is read
  cmdLineDefSymbols: string[]; // symbols from -Dsymbol only (never an export)
  undefSymbols: string[]; // symbols from -Usymbol
  includeFolders: string[]; // paths from -Ipath
  writeIntermediateSpin2: boolean;
}

export interface CompileOptions {
  compile: boolean; // compile file
  enableDebug: boolean; // compile with debug
  outputFilename: string; // override output filename with this name
  binarySuffix: string; // use this output suffix for binary file
  writeListing: boolean; // write compile report (.lst file)
  v44FormatListing: boolean; // write compile report (.lst file) use v44 style
  //v43Compile: boolean; // compile emitting v43 compatible code (maybe)
  writeObj: boolean; // write object file (.obj file)
  writeBin: boolean; // write binary file (.bin file)
  listFilename: string; // write compile report to this file
  propPlug: string; // selected deviceNode for PropPlug
  writeFlashImageFile: boolean; // write flash file (.flash file)
  flashFilename: string; // write flash image to this file
  writeMapFile: boolean; // write memory map file (.map file)
  mapFilename: string; // write memory map to this file
  cache: boolean; // enable object compilation cache
  cacheDir: string; // object cache directory (default: '.pnut-cache')
  cacheClear: boolean; // clear object cache before compiling
  cacheVerify: boolean; // prove a cached build matches an uncached one
}

export interface CompileData {
  objectData: ChildObjectsImage; // pascal P2.ObjData
  datFileData: ChildObjectsImage; // pascal P2.DatData
  objImage: ObjectImage; // pascal P2.Obj
  spinFiles: SpinFiles; // our list of OBJ and DAT files
}

export class SourceFiles {
  // The top file and every OBJ child, one document per file. A file is known by its
  // resolved path (resolvedFileSpec), never by its name: two c.spin2 in two folders
  // are two files.
  private _srcFiles: SpinDocument[] = [];
  // Every #include occurrence, each preprocessed fresh where it occurs. Kept apart
  // from _srcFiles so that getFile() never returns one: an included a/c.spin2 is
  // text in its includer, not an object, and must never satisfy OBJ "c".
  private _includeFiles: SpinDocument[] = [];

  public addFile(fileReference: SpinDocument) {
    if (!this.hasFile(fileReference.resolvedSpec)) {
      this._srcFiles.push(fileReference);
    }
  }

  /**
   * Record one #include occurrence. Never de-duplicated: the same file included
   * twice is two documents, each preprocessed under the defines of its own place.
   */
  public addIncludeFile(fileReference: SpinDocument) {
    this._includeFiles.push(fileReference);
  }

  /**
   * Record the top-level file at index 0, where getTopFile() looks for it.
   *
   * The top file preprocesses inside its own constructor, so it is recorded only
   * after the files it #includes. Those go to their own list (addIncludeFile), so
   * none can pose as the top file; inserting at the front keeps index 0 the top
   * file whatever else has been recorded first.
   */
  public addTopFile(fileReference: SpinDocument) {
    if (!this._srcFiles.includes(fileReference)) {
      this._srcFiles.unshift(fileReference);
    }
  }

  /**
   * The top file or OBJ child at this path, matched by resolved path. Never an
   * #include document.
   */
  public getFile(fileSpec: string): SpinDocument | undefined {
    const wantedSpec: string = resolvedFileSpec(fileSpec);
    return this._srcFiles.find((fileReference) => fileReference.resolvedSpec === wantedSpec);
  }

  public getTopFile(): SpinDocument {
    if (this._srcFiles.length == 0) {
      throw new Error(`CODE CONSTRUCTION ERROR: getTopFile() this._srcFiles[] shouldn't be empty`);
    }
    return this._srcFiles[0];
  }

  /** Any document, object or #include occurrence, by its id: a source line names the document it came from. */
  public getFileHavingID(fileID: number): SpinDocument | undefined {
    return this._srcFiles.find((file) => file.fileId === fileID) ?? this._includeFiles.find((file) => file.fileId === fileID);
  }

  private hasFile(resolvedSpec: string): boolean {
    return this._srcFiles.some((file) => file.resolvedSpec === resolvedSpec);
  }
}

export function logContextState(ctx: Context, callerId: string) {
  ctx.logger.logMessage('');
  ctx.logger.logMessage(`LogCtx requested by ${callerId}:`);
  const logCompile: boolean = ctx.logOptions.logCompile;
  ctx.logger.logMessage(`  LogCtx: logCompile=(${logCompile})`);
  const logElementizer: boolean = ctx.logOptions.logElementizer;
  ctx.logger.logMessage(`  LogCtx: logElementizer=(${logElementizer})`);
  const logParser: boolean = ctx.logOptions.logParser;
  ctx.logger.logMessage(`  LogCtx: logParser=(${logParser})`);
  const logPreprocessor: boolean = ctx.logOptions.logPreprocessor;
  ctx.logger.logMessage(`  LogCtx: logPreprocessor=(${logPreprocessor})`);
  const logResolver: boolean = ctx.logOptions.logResolver;
  ctx.logger.logMessage(`  LogCtx: logResolver=(${logResolver})`);
}

export class Context {
  public compilerVersion: string = '';
  public libraryFolder: string;
  public extensionFolder: string;
  public currentFolder: string;
  public logger: Logger;
  public sourceFiles: SourceFiles;
  public compileOptions: CompileOptions;
  public compileData: CompileData;
  public logOptions: LogOptions;
  public reportOptions: ReportOptions;
  public preProcessorOptions: PreProcessorOptions;
  public passOptions: PassOptions;
  public runEnvironment: RuntimeEnvironment;
  /** Object layout of the last compile, built when a map is written. */
  public objectLayout: ObjectLayout | undefined = undefined;

  constructor() {
    this.logOptions = {
      logElementizer: false,
      logParser: false,
      logResolver: false,
      logPreprocessor: false,
      logCompile: false,
      logOutline: false,
      logDistiller: false
    };
    this.reportOptions = {
      writeElementsReport: false,
      writePreprocessReport: false,
      writeResolverReport: false,
      regressionTesting: false,
      coverageTesting: false
    };
    this.preProcessorOptions = { defSymbols: [], cmdLineDefSymbols: [], undefSymbols: [], includeFolders: [], writeIntermediateSpin2: false };
    this.runEnvironment = { serialPortDevices: [], developerModeEnabled: false };
    this.passOptions = { afterPreprocess: false, afterElementize: false, afterConBlock: false };
    this.compileOptions = {
      compile: false,
      enableDebug: false,
      outputFilename: '',
      binarySuffix: 'bin', // compiler default suffix
      writeListing: false,
      writeObj: false,
      writeBin: false,
      listFilename: '',
      v44FormatListing: false,
      propPlug: '',
      writeFlashImageFile: false,
      flashFilename: '',
      writeMapFile: false,
      mapFilename: '',
      cache: false,
      cacheDir: '.pnut-cache',
      cacheClear: false,
      cacheVerify: false
    };
    this.compileData = {
      objectData: new ChildObjectsImage(this, 'GlbObjData'), // pascal P2.ObjData
      datFileData: new ChildObjectsImage(this, 'GlbDatData'), // pascal P2.DatData
      objImage: new ObjectImage(this, 'GlbObj'), // pascal P2.Obj
      spinFiles: new SpinFiles(this) // our list of OBJ and DAT files
    };
    let possiblePath = path.join(__dirname, '../lib');
    if (!fs.existsSync(possiblePath)) {
      possiblePath = path.join(__dirname, 'lib');
    }
    this.libraryFolder = possiblePath;
    possiblePath = path.join(__dirname, '../ext');
    if (!fs.existsSync(possiblePath)) {
      possiblePath = path.join(__dirname, 'ext');
    }
    this.extensionFolder = possiblePath;
    this.currentFolder = process.cwd();
    this.logger = new Logger();
    this.sourceFiles = new SourceFiles();
  }
}
