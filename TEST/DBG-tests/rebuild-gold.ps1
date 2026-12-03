<#
.SYNOPSIS
    Regenerate GOLDs for DBG-tests using Windows PNut.

.DESCRIPTION
    GENERATED FILE - DO NOT EDIT. Written by scripts/gold/gen-rebuild-scripts.js
    from scripts/gold/suites.json, scripts/fixtures/fixtures.json and this
    directory's .spin2 listing. Change those, then run: npm run gen-rebuild-scripts

    Rules:
      - Default flag: -cd
      - Produces:     lst, obj, bin
      - Patterns:     (none)
      - Per-file:     (none)
      - Skip:         1 file(s), listed in -Skip below
      - Expect fail:  (none)

    Sourced from: src/tests/DBG-tests/pnut-ts-dbg.test.ts (glob *.spin2).
    Default -cd: all DBG-tests files contain debug() calls.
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
        -DefaultFlag "-cd" `
        -Skip @(
            # child of a generated fixture, compiled through its parent
            "gen_dbg_download_baud_child__c.spin2"
        )
}
finally {
    Pop-Location
}
