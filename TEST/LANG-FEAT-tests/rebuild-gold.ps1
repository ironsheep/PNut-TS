<#
.SYNOPSIS
    Regenerate GOLDs for LANG-FEAT-tests using Windows PNut.

.DESCRIPTION
    GENERATED FILE - DO NOT EDIT. Written by scripts/gold/gen-rebuild-scripts.js
    from scripts/gold/suites.json, scripts/fixtures/fixtures.json and this
    directory's .spin2 listing. Change those, then run: npm run gen-rebuild-scripts

    Rules:
      - Default flag: -c
      - Produces:     lst, obj, bin
      - Patterns:     (none)
      - Per-file:     (none)
      - Skip:         2 file(s), listed in -Skip below
      - Expect fail:  (none)

    Sourced from: src/tests/LANG-FEAT-tests/pnut-ts-langfeat.test.ts (glob
    *.spin2; *__pre.spin2 is handled by the lib).
    Default -c: the test header explicitly notes "no -d flag".
    The test groups files by prefix (field_*, struct_*) but applies the same
    flag to all.
#>
param(
    [int]$PNutVersion = 55,
    [string]$PNutInstallRoot = "C:\Program Files (x86)\Parallax Inc",
    [string]$PNutBinary = ""
)

. (Join-Path $PSScriptRoot "..\..\scripts\gold\rebuild-gold-lib.ps1")

Push-Location $PSScriptRoot
try {
    Invoke-RebuildGold `
        -PNutVersion $PNutVersion `
        -PNutInstallRoot $PNutInstallRoot `
        -PNutBinary $PNutBinary `
        -DefaultFlag "-c" `
        -Skip @(
            # child of a generated fixture, compiled through its parent
            "gen_lang_struct_ids_4095__ca.spin2"
            "gen_lang_struct_ids_4095__cb.spin2"
        )
}
finally {
    Pop-Location
}
