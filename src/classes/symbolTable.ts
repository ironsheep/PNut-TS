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
  private _cachedRegex: RegExp | null = null;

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
      this._cachedRegex = null;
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
   * as it does in PNut.
   */
  private static objMemberKey(memberName: string, objId: number): string {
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
    this._cachedRegex = null;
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
      this._cachedRegex = null;
    }
  }

  public remove(symbolName: string): boolean {
    const nameKey: string = symbolName.toUpperCase();
    let removeStatus: boolean = false;
    if (this.exists(nameKey)) {
      this.symbols.delete(nameKey);
      this._cachedRegex = null;
      removeStatus = true;
    }
    return removeStatus;
  }

  /**
   * @param overrides values used in place of the table's own for this call only, keyed
   *   by uppercase name. An #include shares its includer's table but has its own
   *   __FILE__.
   */
  replaceSymbolsInString(inputString: string, overrides?: Map<string, string>): string {
    if (this.symbols.size === 0) return inputString;
    if (!this._cachedRegex) {
      const escaped = [...this.symbols.keys()].map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
      this._cachedRegex = new RegExp(escaped.join('|'), 'g');
    }
    return inputString.replace(this._cachedRegex, (match) => {
      const symbol = this.symbols.get(match);
      if (symbol === undefined) {
        throw new Error(`ERROR[INTERNAL] symbol [${match}] matched but is not in the table`);
      }
      const overrideValue: string | undefined = overrides?.get(match);
      return overrideValue !== undefined ? overrideValue : `${symbol.value}`;
    });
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
    this._cachedRegex = null;
  }
}
