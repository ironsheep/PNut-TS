# tools - PNut-TS External Tools

This folder holds standalone utilities for working with PNut-TS compiled binaries. They are separate from the compiler itself and are intended for external use. They are not built by `npm run build` and they are not part of the release packages.

| Filename | Purpose | Description |
|---|---|---|
| [detect-debug-binary.ts](detect-debug-binary.ts) | Command line detector | Detects whether a `.bin` file was compiled with debug mode enabled (`-d`). |
| [binaryAnalyzer.ts](binaryAnalyzer.ts) | Analysis module | The same detection as a TypeScript module, for use from your own code. |

## detect-debug-binary.ts

**Purpose**: Detect if a `.bin` file was compiled with debug mode enabled.

**Usage**:

```bash
# Basic check
npx ts-node tools/detect-debug-binary.ts myprogram.bin

# Detailed analysis
npx ts-node tools/detect-debug-binary.ts -d myprogram.bin

# Quiet mode (just result)
npx ts-node tools/detect-debug-binary.ts -q myprogram.bin
```

The script's own header names `npx tsx` as its runner. **tsx** is not one of this project's dependencies, but **ts-node** is a development dependency (installed by `npm install`), and the commands above run under it from the repository root.

**Exit Codes**:

- `0` = Non-debug binary
- `1` = Debug binary detected
- `2` = Error: no file named, or (with `-d`) the file was not found

In the basic and quiet modes a file that does not exist is reported as `NON-DEBUG` with exit code `0`, so check the path first.

**Use Case**: External downloaders and flashers can use this to tell a debug build from a non-debug one.

**Detection Method**: Looks for the first 16 bytes of **Spin2_debugger.obj** at the beginning of the binary file:

```text
[50 f8 08 fc 51 04 08 fc 41 a2 60 fd 51 6a 10 fc]
```

**Limits you should know about**:

- It reads `.bin` files. PNut-TS writes a flash image (`-F`) as a `.flash` file, which has a different layout, and this tool does not recognise a debug build inside one: a debug `.flash` file is reported as non-debug.
- The detailed output (`-d`) labels a non-debug Spin2 binary `Mode: PASM2`. Its interpreter signature is the one from PNut v43, and the current **Spin2_interpreter.obj** starts with different bytes. Trust the `Debug Mode` line, not the `Mode` line.

## binaryAnalyzer.ts

**Purpose**: TypeScript module providing programmatic binary analysis functions.

**Functions**:

- `isDebugBinary(filePath)` - Quick boolean check
- `analyzeBinary(filePath)` - Full analysis with component detection (the same limits as above apply)
- `formatAnalysisResult(result)` - Human-readable output formatting
- `analyzeBinaryFile(filePath)` - Prints the formatted analysis, or the error and exit code 1

**Example**:

```typescript
import { isDebugBinary, analyzeBinary } from './tools/binaryAnalyzer';

const hasDebug = isDebugBinary('myprogram.bin');
const analysis = analyzeBinary('myprogram.bin');
console.log(`Debug mode: ${analysis.hasDebugger}`);
```

These tools are completely self-contained and do not depend on PNut-TS compiler internals. They import only Node's `fs` and `path`.

- [Top README](../README.md) - Return to the top-level README for this repository
