/** @format */

// this is our symbol table

'use strict';

import { eElementType } from './types';

export const ID_SEPARATOR_STRING = '_$_';
// src/classes/spinDocument.ts
/**
 * A symbol consists of name, type and value
 *
 * @export
 * @interface iSymbol
 */
export interface iSymbol {
  name: string;
  type: eElementType;
  value: bigint | string;
  isInline?: boolean; // true if symbol is from inline PASM (ORG/ORGH within method)
}

/**
 * Brace-comment state carried from one source line to the next.
 *
 * One instance per SpinDocument, created with the document and advanced exactly once
 * per raw line by SpinDocument.scanLineComments() -- for every line, kept or skipped,
 * directive or not. Everything that needs to know which characters of a line are
 * comment reads that line's LineScan; nothing keeps a second copy of this state.
 *
 * The two fields are never both set: inside a '{' comment a '{{' only nests deeper,
 * and inside a '{{' comment a '{' is text.
 *
 * Declared here, beside the substitution scan that reads it, rather than in
 * spinDocument.ts: spinDocument.ts imports this module, so the reverse import would
 * be a cycle.
 */
export interface SubstState {
  /** nesting depth of the '{ }' comment the next line begins inside; 0 when none */
  braceDepth: number;
  /** the next line begins inside a '{{ }}' doc comment, which the first '}}' closes */
  docComment: boolean;
}

/** The kinds of non-code text a line scan reports. */
export enum eLineSpan {
  /** a '{ }' comment; nests */
  LS_BRACE,
  /** a '{{ }}' doc comment; does not nest */
  LS_DOC,
  /** a tick comment, from the tick to the end of the line */
  LS_TICK,
  /** a double-quoted string, quotes included */
  LS_STRING
}

/** One run of non-code characters within a line. */
export interface LineSpan {
  kind: eLineSpan;
  /** index of the first character */
  start: number;
  /** index just past the last character */
  end: number;
  /** the closing brace(s) or quote are inside this span; false when it runs on to the end of the line (always false for a tick comment) */
  closes: boolean;
}

/** What one line holds, as found by SpinDocument.scanLineComments(). */
export interface LineScan {
  /** the line began inside a comment opened on an earlier line; spans[0] is its continuation and starts at 0 */
  carriedIn: boolean;
  /** the non-code runs of the line, left to right and not overlapping; everything between them is code */
  spans: LineSpan[];
}

// character classes of the substitution scan, by char code
const CH_0: number = 0x30;
const CH_9: number = 0x39;
const CH_A: number = 0x41;
const CH_Z: number = 0x5a;
const CH_a: number = 0x61;
const CH_z: number = 0x7a;
const CH_UNDERSCORE: number = 0x5f;
const CH_DOLLAR: number = 0x24;
const CH_PERCENT: number = 0x25;
const CH_DOT: number = 0x2e;
const CH_PLUS: number = 0x2b;
const CH_MINUS: number = 0x2d;
const CH_e: number = 0x65;
const CH_E: number = 0x45;

function isDigitCode(code: number): boolean {
  return code >= CH_0 && code <= CH_9;
}

function isIdentStartCode(code: number): boolean {
  return (code >= CH_A && code <= CH_Z) || (code >= CH_a && code <= CH_z) || code === CH_UNDERSCORE;
}

function isIdentCode(code: number): boolean {
  return isIdentStartCode(code) || isDigitCode(code);
}

export class SymbolEntry {
  private static nextInstanceNumber = 0;
  private _name: string;
  private _type: eElementType;
  private _value: bigint | string;
  private _instanceNumber: number;
  private _isInline: boolean;

  constructor(symbolName: string, symbolType: eElementType, symbolValue: bigint | string, isInline: boolean = false) {
    this._instanceNumber = ++SymbolEntry.nextInstanceNumber;
    this._name = symbolName;
    this._type = symbolType;
    this._value = symbolValue;
    this._isInline = isInline;
  }

  get name(): string {
    return this._name;
  }
  get type(): eElementType {
    return this._type;
  }
  get value(): bigint | string {
    return this._value;
  }
  get instanceNumber(): number {
    return this._instanceNumber;
  }
  get isInline(): boolean {
    return this._isInline;
  }
}
/**
 * The PNut_ts symbol table class.
 *   Found in src/classes/symbolTable.ts
 *
 * @export
 * @class SymbolTable
 */
export class SymbolTable {
  private symbols = new Map<string, SymbolEntry>();

  /**
   *  Record a new symbol in this symbol table
   *
   * @param {string} symbolName
   * @param {eElementType} symbolType
   * @param {bigint} symbolValue
   * @memberof SymbolTable
   */
  public add(symbolName: string, symbolType: eElementType, symbolValue: bigint | string, isInline: boolean = false) {
    const nameKey: string = symbolName.toUpperCase();
    if (!this.exists(nameKey)) {
      const newEntry: SymbolEntry = new SymbolEntry(symbolName, symbolType, symbolValue, isInline);
      //const newSymbol: iSymbol = { name: nameKey, type: symbolType, value: symbolValue };
      this.symbols.set(nameKey, newEntry);
    }
  }

  /**
   * The key an object member is stored under: PNut's own symbol bytes.
   *
   * PNut takes the member name upper-case (the child writes it from its upper-cased
   * symbols; get_symbol upper-cases the name after the dot), then appends the child's
   * object id + 1 as a raw byte (p2com.asm compile_obj_symbols 4467-4477,
   * get_obj_symbol 15102-15106), and compares symbols byte for byte (check_symbol
   * 19893-19898). So only the name is folded here; the id byte never is. A plain
   * symbol whose upper-cased name equals this key collides with the member, exactly
   * as it does in PNut; so does a built-in symbol, which PNut searches first
   * (SpinResolver.getObjSymbol).
   */
  public static objMemberKey(memberName: string, objId: number): string {
    return `${memberName.toUpperCase()}${String.fromCharCode(objId + 1)}`;
  }

  /**
   *  Record a child object's PUB or CON as its parent sees it.
   *
   *  The entry's name is name + chr(objId + 1), which the listing prints (e.g. `GO032!`).
   *  The entry is written to the map directly: add() and exists() upper-case the whole
   *  key and would fold the id byte.
   *
   *  PNut's enter_symbol2 appends every record with no duplicate check, its listing
   *  prints every record, and check_symbol returns the first one entered
   *  (p2com.asm 19766-19781, 19991-19994, 19881-19891). So when the key is already
   *  taken, the existing entry keeps every lookup and this one is stored under a
   *  listing-only key (as addAllowDupe() does): its row prints, no lookup reaches it.
   *
   * @param {string} memberName the member name as read from the child's PUB/CON list
   * @param {number} objId the child's 0-based object-file index (0..254)
   * @param {eElementType} symbolType type_obj_pub or type_obj_con_int/float/struct
   * @param {bigint} symbolValue the member's value
   * @memberof SymbolTable
   */
  public addObjMember(memberName: string, objId: number, symbolType: eElementType, symbolValue: bigint | string) {
    const nameKey: string = SymbolTable.objMemberKey(memberName, objId);
    const newEntry: SymbolEntry = new SymbolEntry(`${memberName}${String.fromCharCode(objId + 1)}`, symbolType, symbolValue);
    if (this.symbols.has(nameKey)) {
      this.symbols.set(`${nameKey}${ID_SEPARATOR_STRING}${newEntry.instanceNumber}`, newEntry);
    } else {
      this.symbols.set(nameKey, newEntry);
    }
  }

  /**
   * Return what PNut finds for objName.memberName: the entry under PNut's key for
   * the member, or undefined. That entry is the member itself unless a plain symbol
   * entered earlier holds the same key, as in PNut.
   *
   * @param {string} memberName the name after the dot, in any case
   * @param {number} objId the child's 0-based object-file index (unsigned, 0..254)
   * @return {*}  {(iSymbol | undefined)}
   * @memberof SymbolTable
   */
  public getObjMember(memberName: string, objId: number): iSymbol | undefined {
    const symbolEntry: SymbolEntry | undefined = this.symbols.get(SymbolTable.objMemberKey(memberName, objId));
    return symbolEntry === undefined ? undefined : { name: symbolEntry.name, type: symbolEntry.type, value: symbolEntry.value };
  }

  public addAllowDupe(symbolName: string, symbolType: eElementType, symbolValue: bigint | string, isInline: boolean = false) {
    const newEntry: SymbolEntry = new SymbolEntry(symbolName, symbolType, symbolValue, isInline);
    const nameKey: string = `${symbolName.toUpperCase()}${ID_SEPARATOR_STRING}${newEntry.instanceNumber}`;
    if (!this.exists(nameKey)) {
      //const newSymbol: iSymbol = { name: nameKey, type: symbolType, value: symbolValue };
      this.symbols.set(nameKey, newEntry);
    }
  }

  public remove(symbolName: string): boolean {
    const nameKey: string = symbolName.toUpperCase();
    let removeStatus: boolean = false;
    if (this.exists(nameKey)) {
      this.symbols.delete(nameKey);
      removeStatus = true;
    }
    return removeStatus;
  }

  /**
   * Substitute this table's symbols into one source line: the #define substitution.
   *
   * One left-to-right scan of the characters outside the line's comments. The comments
   * are the line's LineScan, which SpinDocument.scanLineComments() built from the
   * document's one carried comment state -- so the continuation lines of a '{ }' or
   * '{{ }}' comment opened on an earlier line are skipped too. The rule, the same in
   * code and inside a "string":
   *  - an identifier [A-Za-z_][A-Za-z0-9_]* is looked up whole, upper-cased, so
   *    '#define FOO' replaces 'foo', and with AB and ABC both defined 'ABC' is ABC's
   *    value. Part of an identifier never matches: NONE_X and "NONE" keep their ONE.
   *  - a number literal ($.., %.., %%.., 1_000, 1.5e-3) is consumed whole, so $ABC,
   *    %ABC and 1_ABC are never touched.
   *  - an identifier right after a single '.' (obj.NAME, struct.member) is not
   *    substituted; one after '..' is (the range 0..MAX).
   *  - '{ }', '{{ }}' and tick comments are left exactly as written.
   *
   * @param line the line to substitute: the raw line, or that line with comments blanked
   *   to spaces (blanking keeps every column, so the scan's spans still fit it)
   * @param lineScan the raw line's comments and strings
   * @param overrides values used in place of the table's own for this call only, keyed
   *   by uppercase name. An #include shares its includer's table but has its own
   *   __FILE__.
   * @returns the substituted line; the same string when nothing was substituted
   */
  replaceSymbolsInString(line: string, lineScan: LineScan, overrides?: ReadonlyMap<string, string>): string {
    if (this.symbols.size === 0) {
      return line;
    }
    const length: number = line.length;
    // the substituted line is built only once something is substituted
    let pieces: string[] | undefined = undefined;
    let copiedUpTo: number = 0;
    let codeStart: number = 0;
    // the code runs are the gaps between comment spans; a string span is scanned as code
    const spans: LineSpan[] = lineScan.spans;
    for (let spanIdx = 0; spanIdx <= spans.length && codeStart < length; spanIdx++) {
      let codeEnd: number = length;
      let nextStart: number = length;
      if (spanIdx < spans.length) {
        const span: LineSpan = spans[spanIdx];
        if (span.kind === eLineSpan.LS_STRING) {
          continue;
        }
        codeEnd = Math.min(span.start, length);
        nextStart = Math.min(span.end, length);
      }
      let i: number = codeStart;
      while (i < codeEnd) {
        const code: number = line.charCodeAt(i);
        if (isIdentStartCode(code)) {
          let j: number = i + 1;
          while (j < codeEnd && isIdentCode(line.charCodeAt(j))) {
            j++;
          }
          const afterMember: boolean = i > 0 && line.charCodeAt(i - 1) === CH_DOT && !(i > 1 && line.charCodeAt(i - 2) === CH_DOT);
          if (!afterMember) {
            const nameKey: string = line.substring(i, j).toUpperCase();
            const symbol: SymbolEntry | undefined = this.symbols.get(nameKey);
            if (symbol !== undefined) {
              const overrideValue: string | undefined = overrides?.get(nameKey);
              if (pieces === undefined) {
                pieces = [];
              }
              pieces.push(line.substring(copiedUpTo, i), overrideValue !== undefined ? overrideValue : `${symbol.value}`);
              copiedUpTo = j;
            }
          }
          i = j;
        } else if (isDigitCode(code) || code === CH_DOLLAR || code === CH_PERCENT) {
          i = this.numberLiteralEnd(line, i, codeEnd);
        } else {
          i++;
        }
      }
      codeStart = nextStart;
    }
    if (pieces === undefined) {
      return line;
    }
    pieces.push(line.substring(copiedUpTo));
    return pieces.join('');
  }

  /**
   * The index just past the number literal that starts at 'start' (a digit, '$' or
   * '%'): its digits, letters and underscores, then for a decimal a fraction and a
   * signed exponent. Looser than the elementizer, on purpose: the scan only has to
   * keep a literal's letters from being read as a name.
   */
  private numberLiteralEnd(line: string, start: number, end: number): number {
    const firstCode: number = line.charCodeAt(start);
    let i: number = start + 1;
    if (firstCode === CH_PERCENT && i < end && line.charCodeAt(i) === CH_PERCENT) {
      i++;
    }
    while (i < end && isIdentCode(line.charCodeAt(i))) {
      i++;
    }
    if (isDigitCode(firstCode)) {
      // a fraction: '.' then a digit ('0..MAX' is a range, not a fraction)
      if (i + 1 < end && line.charCodeAt(i) === CH_DOT && isDigitCode(line.charCodeAt(i + 1))) {
        i += 2;
        while (i < end && isIdentCode(line.charCodeAt(i))) {
          i++;
        }
      }
      // a signed exponent: 1.5e-3 (an unsigned one was consumed with the digits)
      const lastCode: number = line.charCodeAt(i - 1);
      const signCode: number = i < end ? line.charCodeAt(i) : 0;
      if (
        (lastCode === CH_e || lastCode === CH_E) &&
        (signCode === CH_PLUS || signCode === CH_MINUS) &&
        i + 1 < end &&
        isDigitCode(line.charCodeAt(i + 1))
      ) {
        i += 2;
        while (i < end && isIdentCode(line.charCodeAt(i))) {
          i++;
        }
      }
    }
    return i;
  }

  /**
   * Return the symbol and its attributes if present in table
   *
   * @param {string} symbolName
   * @return {*}  {(iSymbol | undefined)}
   * @memberof SymbolTable
   */
  public get(symbolName: string): iSymbol | undefined {
    const nameKey: string = symbolName.toUpperCase();
    let desiredSymbol: iSymbol | undefined = undefined;
    const symbolEntry: SymbolEntry | undefined = this.symbols.get(nameKey);
    if (symbolEntry !== undefined) {
      desiredSymbol = { name: symbolEntry.name, type: symbolEntry.type, value: symbolEntry.value };
    }
    return desiredSymbol;
  }

  get length(): number {
    return this.symbols.size;
  }

  get allSymbols(): SymbolEntry[] {
    return Array.from(this.symbols.values());
  }

  /**
   * Return T/F where T means the symbol is present in our table
   *
   * @param {string} symbolName
   * @return {*}  {boolean}
   * @memberof SymbolTable
   */
  public exists(symbolName: string): boolean {
    const nameKey: string = symbolName.toUpperCase();
    return this.symbols.has(nameKey);
  }

  /**
   * Empty our symbol table
   *
   * @memberof SymbolTable
   */
  public reset(): void {
    this.symbols.clear();
  }
}
