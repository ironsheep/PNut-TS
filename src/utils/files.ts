/** @format */

// Common file-system operations shares by classes in Pnut-TS.

// src/utils/files.ts

'use strict';
import * as path from 'path';
import * as fs from 'fs';
import { Context } from './context';

export function libraryDir(): string {
  return './lib';
}

/**
 * filters interferring characters from URI form of fileSpec returning just a fileSpec
 * @export
 * @param {string} docUri the URI form of a filespec
 * @return {string}  just a useable fileSpec
 */
export function fileSpecFromURI(docUri: string): string {
  const spaceRegEx = /%20/g; // we are globally replacing %20 markers
  const fileRegEx = /^file:\/\//i; // remove leading "file://", case-insensative
  return docUri.replace(fileRegEx, '').replace(spaceRegEx, ' ');
}

/**
 * Checks if a file is a Spin file.
 * @param {string} fileSpec - The path to the file.
 * @returns {boolean} True if the file is a Spin file, false otherwise.
 */
export function isSpin1File(fileSpec: string): boolean {
  const spinFileStatus: boolean = fileSpec.toLowerCase().endsWith('.spin');
  return spinFileStatus;
}

/**
 * Checks if a file is a Spin2 file.
 * @param {string} fileSpec - The path to the file.
 * @returns {boolean} True if the file is a Spin2 file, false otherwise.
 */
export function isSpin2File(fileSpec: string): boolean {
  const spinFileStatus: boolean = fileSpec.toLowerCase().endsWith('.spin2');
  return spinFileStatus;
}

/**
 * Checks if a file exists.
 * @param {string} pathSpec - The path to the file.
 * @returns {boolean} True if the file exists, false otherwise.
 */
export function fileExists(pathSpec: string): boolean {
  let existsStatus: boolean = false;
  if (fs.existsSync(pathSpec)) {
    // File exists in path
    existsStatus = true;
  }
  return existsStatus;
}

export function fileSize(fileSpec: string) {
  let fileSize: number = 0;
  if (fileExists(fileSpec)) {
    const stats = fs.statSync(fileSpec);
    fileSize = stats.size;
  }
  return fileSize;
}

/**
 * The identity of a source file: its absolute path with every symbolic link
 * followed, where the file exists. Two specs that name the same file give the same
 * string ('sub/../a.spin2', a link to it); two same-named files in different
 * folders never do.
 *
 * Case is not folded ('realpathSync', not '.native'): 'Child.spin2' and
 * 'child.spin2' stay two names, as they always have.
 *
 * @param {string} fileSpec a path to a file, relative to the working directory or absolute
 * @return {string} the resolved path; the absolute path when the file cannot be resolved
 */
export function resolvedFileSpec(fileSpec: string): string {
  const absoluteSpec: string = path.resolve(fileSpec);
  try {
    return fs.realpathSync(absoluteSpec);
  } catch {
    return absoluteSpec;
  }
}

/**
 * locate named include .spin2 file which can be in current directory
 *  NOTE: searches include directory first then the current directory
 *
 * @export
 * @param {string} includePath - an optional include file folder to search
 * @param {string} currPath - the folder containing the current source file
 * @param {string} filename - the name of file to be located
 * @return {*}  {string|undefined} - returns the fileSpec of the file if found, else undefined
 */
export function locateIncludeFile(includePaths: string[], currPath: string, filename: string): string | undefined {
  let locatedFSpec: string | undefined = undefined;
  if (isSpin2File(filename)) {
    for (const includePath of includePaths) {
      if (dirExists(includePath)) {
        const fileSpec: string = path.join(includePath, filename);
        if (fileExists(fileSpec)) {
          locatedFSpec = fileSpec;
          break;
        }
      }
    }
    if (!locatedFSpec && currPath.length > 0 && dirExists(currPath)) {
      const fileSpec: string = path.join(currPath, filename);
      if (fileExists(fileSpec)) {
        locatedFSpec = fileSpec;
      }
    }
  }
  return locatedFSpec;
}

/**
 * locate named .spin2 file which can be in current directory
 * NOTE: The current directory is searched first then the built-in library path is searched
 *
 * @export
 * @param {string} filename
 * @return {*}  {(string | undefined)}
 */
export function locateSpin2File(filename: string, canSearchLibray: boolean = false, ctx: Context): string | undefined {
  let locatedFSpec: string | undefined = undefined;
  if (isSpin2File(filename)) {
    // is it in our current directory?
    let fileSpec: string = path.join(ctx.currentFolder, filename);
    //if (ctx) ctx.logger.logMessage(`TRC: locateSpin2File() checking [${fileSpec}]`);
    if (fileExists(fileSpec)) {
      locatedFSpec = fileSpec;
    } else if (canSearchLibray) {
      // no, is it in our LIB directory?
      fileSpec = path.join(libraryDir(), filename);
      //if (ctx) ctx.logger.logMessage(`TRC: locateSpin2File() checking [${fileSpec}]`);
      if (fileExists(fileSpec)) {
        locatedFSpec = fileSpec;
      }
    }
    // NEW Issue (#9) allow OBJ files to exist in include folders
    if (locatedFSpec === undefined && ctx.preProcessorOptions.includeFolders.length > 0) {
      for (const includeFolder of ctx.preProcessorOptions.includeFolders) {
        const incFolder: string = path.isAbsolute(includeFolder) ? includeFolder : path.join(ctx.currentFolder, includeFolder);
        //if (ctx) ctx.logger.logMessage(`TRC: locateSpin2File() CHK inc [${incFolder}]`);
        if (dirExists(incFolder)) {
          fileSpec = path.join(incFolder, filename);
          //if (ctx) ctx.logger.logMessage(`TRC: locateSpin2File() checking [${fileSpec}]`);
          if (fileExists(fileSpec)) {
            locatedFSpec = fileSpec;
            break; // found it, so exit loop
          }
        }
      }
    }
    //if (ctx) ctx.logger.logMessage(`TRC: locateSpin2File() -> [${locatedFSpec}]`);
    //} else {
    //if (ctx) ctx.logger.logMessage(`TRC: locateSpin2File(${path.basename(filename)}) NOT a .spin2 file!`);
  }
  return locatedFSpec;
}

/**
 * locate named .spin2 file which can be in current directory
 * NOTE: The current directory is searched first then the built-in library path is searched
 *
 * @export
 * @param {string} filename
 * @return {*}  {(string | undefined)}
 */
export function locateDataFile(workingDir: string, filename: string, ctx?: Context): string | undefined {
  let locatedFSpec: string | undefined = undefined;
  // is it in our current directory?
  let fileSpec: string = path.join(workingDir, filename);
  if (ctx) {
    // nothing
  }
  //if (ctx) ctx.logger.logMessage(`TRC: locateDataFile() checking [${fileSpec}]`);
  if (fileExists(fileSpec)) {
    locatedFSpec = fileSpec;
  } else {
    // no, is it in our LIB directory?
    fileSpec = path.join(libraryDir(), filename);
    //if (ctx) ctx.logger.logMessage(`TRC: locateDataFile() checking [${fileSpec}]`);
    if (fileExists(fileSpec)) {
      locatedFSpec = fileSpec;
    }
  }
  // NEW Issue (#9) allow DAT files to exist in include folders
  if (locatedFSpec == undefined && ctx && ctx.preProcessorOptions.includeFolders.length > 0) {
    for (const includeFolder of ctx.preProcessorOptions.includeFolders) {
      const incFolder: string = path.isAbsolute(includeFolder) ? includeFolder : path.join(workingDir, includeFolder);
      //if (ctx) ctx.logger.logMessage(`TRC: locateDataFile() CHK inc [${incFolder}]`);
      if (dirExists(incFolder)) {
        fileSpec = path.join(incFolder, filename);
        //if (ctx) ctx.logger.logMessage(`TRC: locateDataFile() checking [${fileSpec}]`);
        if (fileExists(fileSpec)) {
          locatedFSpec = fileSpec;
          break; // found it, so exit loop
        }
      }
    }
  }
  //if (ctx) ctx.logger.logMessage(`TRC: locateDataFile() -> [${locatedFSpec}]`);
  return locatedFSpec;
}

export function dirExists(pathSpec: string): boolean {
  let existsStatus: boolean = false;
  if (fs.existsSync(pathSpec)) {
    // File exists in path
    existsStatus = true;
  }
  return existsStatus;
}

/**
 * What loadFileAsString found. A file that cannot be read has an empty text and a
 * readError; the caller reports it. A file with a NUL that no byte-order mark or
 * UTF-16 pattern explains has hasNul set, its text left byte-faithful, and the
 * caller finds the line (it knows the line splitting).
 */
export interface LoadedSource {
  text: string;
  /** set when the file could not be read: the reason, for the diagnostic */
  readError?: string;
  /** true when the decoded text still holds a NUL character */
  hasNul: boolean;
}

/**
 * How many bytes at the start of a file the no-BOM UTF-16LE test looks at: its "first
 * block". Source that is UTF-16LE with ASCII letters has a NUL in every odd byte, so
 * 512 bytes (256 characters) is plenty of evidence while one stray NUL in an 8-bit
 * file cannot pass for it.
 */
const UTF16_PROBE_BYTES = 512;

/**
 * True when the start of the file looks like UTF-16LE without a byte-order mark:
 * within the first UTF16_PROBE_BYTES bytes no NUL falls at an even offset, and the
 * odd offsets are NUL at least three times in four (ASCII text in UTF-16LE has
 * every one). One stray NUL in an 8-bit file therefore never qualifies, however
 * short the file, unless the file is itself only a few characters.
 */
function looksLikeUtf16leWithoutBom(buffer: Buffer): boolean {
  const pairs: number = Math.floor(Math.min(buffer.length, UTF16_PROBE_BYTES) / 2);
  if (pairs === 0) {
    return false;
  }
  let oddNuls: number = 0;
  for (let pair = 0; pair < pairs; pair++) {
    if (buffer[pair * 2] === 0) {
      return false; // a NUL at an even offset: not ASCII in UTF-16LE
    }
    if (buffer[pair * 2 + 1] === 0) {
      oddNuls++;
    }
  }
  return oddNuls * 4 >= pairs * 3;
}

/**
 * loads the content of a file, deciding its encoding by its byte-order mark:
 *   EF BB BF  UTF-8 mark: dropped, the rest read byte-faithfully as latin1
 *   FF FE     UTF-16LE
 *   FE FF     UTF-16BE (bytes swapped, then read as UTF-16LE)
 * With no mark, UTF-16LE only when looksLikeUtf16leWithoutBom(); otherwise latin1,
 * and a NUL in the result is reported by the caller (hasNul).
 * @param {string} fileSpec - The path to the file.
 * @returns {LoadedSource} The content of the file, or why it could not be read.
 */
export function loadFileAsString(fspec: string): LoadedSource {
  let fileContent: string = '';
  let readError: string | undefined = undefined;
  if (fs.existsSync(fspec)) {
    // ctx.logger.log(`TRC: loadFileAsString() attempt load of [${fspec}]`);
    // See: https://nodejs.org/api/buffer.html#buffers-and-character-encodings
    try {
      // PNut is byte-oriented \u2014 it has no Unicode model. A source byte >= $80
      // inside a string literal must reach the object image as that same byte.
      // Latin-1 maps every byte 1:1 onto a character of the same value, which
      // is exactly PNut's behaviour, and is byte-for-byte identical to UTF-8
      // for pure-ASCII source (which is nearly all of it).
      //
      // Decoding UTF-8 instead silently loses a byte per non-ASCII character:
      // "-- 180<deg> ..." holds `c2 b0` on disk, UTF-8 collapses it to one
      // character, and we emitted 38 bytes where PNut emits 39 \u2014 shifting every
      // method offset and DAT address after it. Found 2026-09-17 via the fresh
      // v55 GOLDs for LARGE-tests/TOF (punch list \u00A723).
      //
      // The old code reached latin1 only as a FALLBACK, when the UTF-8 decode
      // produced U+FFFD. That is why WUMMI's German sources were always right
      // (malformed UTF-8, so they fell through to latin1) while well-formed
      // UTF-8 sources were wrong \u2014 the correctness depended on the source file
      // being invalid.
      const buffer = fs.readFileSync(fspec);
      // The byte-order mark is stripped in every case: left in, it would sit at the
      // start of line 1 and hide a {Spin2_vNN} header (or a line-1 block keyword)
      // from the preprocessor's startsWith() checks, or be an unrecognized character.
      if (buffer.length >= 3 && buffer[0] === 0xef && buffer[1] === 0xbb && buffer[2] === 0xbf) {
        fileContent = buffer.subarray(3).toString('latin1');
      } else if (buffer.length >= 2 && buffer[0] === 0xff && buffer[1] === 0xfe) {
        fileContent = buffer.subarray(2).toString('utf16le');
      } else if (buffer.length >= 2 && buffer[0] === 0xfe && buffer[1] === 0xff) {
        // swap16 wants an even length and works in place: take an even-length copy
        const body: Buffer = Buffer.from(buffer.subarray(2, 2 + ((buffer.length - 2) & ~1)));
        fileContent = body.swap16().toString('utf16le');
      } else if (looksLikeUtf16leWithoutBom(buffer)) {
        fileContent = buffer.toString('utf16le');
      } else {
        fileContent = buffer.toString('latin1');
      }
    } catch (err) {
      readError = err instanceof Error ? err.message : String(err);
    }
  } else {
    readError = 'file not found';
  }
  return { text: fileContent, readError, hasNul: fileContent.includes('\x00') };
}

/**
 * Read a file's bytes.
 *
 * @returns the bytes, or undefined when the file is missing or cannot be read. Every
 *  byte sequence, the empty one included, is real file content.
 */
export function loadFileAsUint8Array(fspec: string, ctx: Context | undefined = undefined): Uint8Array | undefined {
  let fileContent: Uint8Array | undefined = undefined;
  if (fs.existsSync(fspec)) {
    try {
      const buffer = fs.readFileSync(fspec);
      fileContent = new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength);
      //if (ctx) ctx.logger.logMessage(`TRC: loadFileAsUint8Array() loaded (${fileContent.length}) bytes from [${path.basename(fspec)}]`);
    } catch (err) {
      if (ctx) ctx.logger.logMessage(`TRC: loadFileAsUint8Array() ERROR: [${err}]!`);
    }
  } else {
    if (ctx) ctx.logger.logMessage(`TRC: loadFileAsUint8Array() fspec=[${fspec}] NOT FOUND!`);
  }

  if (fileContent !== undefined) {
    const fileSizeInBytes = fileSize(fspec);
    if (fileSizeInBytes != fileContent.length) {
      if (ctx)
        ctx.logger.logMessage(`TRC: loadFileAsUint8Array() loaded but SIZE MISMATCH stat=(${fileSizeInBytes}), loaded=(${fileContent.length})`);
    }
  }
  return fileContent;
}
