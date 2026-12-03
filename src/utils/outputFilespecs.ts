/** @format */

// Where this compilation's output files go.

'use strict';
// src/utils/outputFilespecs.ts

import * as path from 'path';
import { Context } from './context';

/**
 * Every file a single compilation can produce.
 *
 * The derivations used to live at the places that wrote each file -- three in
 * pnut-ts.ts and three more in spin2Parser.ts -- which meant anything else that
 * needed to know an output's name (the failure cleanup, for one) had to restate
 * the rules and would silently drift the first time one of them changed. They
 * are stated once, here, and both the writers and the cleanup read them.
 */
export interface iOutputFilespecs {
  listing: string;
  map: string;
  flash: string;
  object: string;
  /** Honours -o, which replaces the derived name entirely. */
  binary: string;
}

/**
 * A filespec with its final extension (as path.extname sees it) replaced by
 * `suffix`, which is written as it should appear, dot included.
 *
 * Only the last extension of the last path component changes: a folder named
 * `x.spin2dir` or `y.lstdir` is never touched, and a name with no extension
 * (a bare `.spin2` is one -- the dot starts a hidden-file name) simply gains the
 * suffix.
 */
export function withExtension(spec: string, suffix: string): string {
  return spec.substring(0, spec.length - path.extname(spec).length) + suffix;
}

/**
 * Derive every output filespec from the listing filespec, which pnut-ts.ts sets
 * from the source filename as soon as the source resolves.
 *
 * Returns empty strings throughout when no source has been resolved yet -- the
 * cleanup relies on that to tell "this build produced nothing" from "this build
 * produced files we should remove".
 */
export function outputFilespecs(context: Context): iOutputFilespecs {
  const listing: string = context.compileOptions.listFilename;
  if (listing.length == 0) {
    return { listing: '', map: '', flash: '', object: '', binary: '' };
  }
  const binarySuffix: string = context.compileOptions.binarySuffix;
  const overrideName: string = context.compileOptions.outputFilename;
  // -o names the binary outright, replacing both the derived name and the suffix
  // that -a would otherwise have chosen.
  // A relative name lands beside the source; an absolute one is used as written.
  const overridden: string =
    overrideName.length == 0 ? '' : path.isAbsolute(overrideName) ? overrideName : path.join(path.dirname(listing), overrideName);
  return {
    listing: listing,
    map: withExtension(listing, '.map'),
    flash: withExtension(listing, '.flash'),
    object: withExtension(listing, '.obj'),
    binary: overridden.length > 0 ? overridden : withExtension(listing, `.${binarySuffix}`)
  };
}
