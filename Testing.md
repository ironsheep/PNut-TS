# PNut-TS - Testing a Release
A joint project between Chip Gracey and Stephen M Moraco.

![Project Maintenance][maintenance-shield]

[![License][license-shield]](LICENSE)

![NodeJS][node-badge]

[![Release][Release-shield]](https://github.com/ironsheep/PNut-TS/releases)

[![GitHub issues][Issues-shield]](https://github.com/ironsheep/PNut-TS/issues)

*Thank you for considering helping us do further testing of our new PNut-TS compiler!*

Here's an overview of the process we use for testing. More detailed descriptions follow.

Testing consists of locating projects that compile with PNut on Windows, compiling that code on Windows, and then compiling the same code with PNut-TS. We then compare the two sets of output.

## Table of Contents

On this Page:

- [How testing works](#how-testing-works) - the overview, and what the .GOLD suffix means
- [Testing Steps](#testing-steps) - the recap, one numbered list
- [Verifying that files are the same](#verifying-that-files-are-the-same) - how to compare .bin, .obj and .lst files, and the one difference that is allowed
- [If you use the object cache](#if-you-use-the-object-cache) - one more check for `--cache` builds
- [Send us your project](#send-us-your-project) - what to send us when you find a difference
- [Thank You!](#thank-you)
- [How to Contribute](#how-to-contribute)

Additional pages:

- [Repository README](README.md) - top level page
- [PNut-TS Command-line](CommandLine.md) - command line reference, including `--cache-verify`
- [PNut-TS repository notes](BUILD-RUN.md) - how to build, run tests, etc.
- [PNut-TS coverage notes](Coverage.md) - how we measure what the regression suite exercises

## How testing works

With each compile you generate .obj, .bin and .lst files. You rename the files PNut generated to .obj.GOLD, .bin.GOLD and .lst.GOLD. (*The .GOLD suffix marks these as the expected output that PNut-TS must also generate to be working correctly.*)

Next you compile the same code with PNut-TS, then compare each file type to its .GOLD counterpart. We expect them to match.

By way of example, here is what I do:

- With the listing (.lst) files I use a simple diff tool. There is one line that can differ, and it is an **allowed difference**.
- With the binary files (.obj, .bin) I first calculate a checksum for each file. If the sums differ I look at a hex diff to inspect the differences. There are no allowed differences in the binary files: a binary that differs is a finding.

This is all discussed in more detail in "**Verifying that files are the same**" below. First, let's be specific about how we test.

## Testing Steps

Here's a recap of the testing steps:

1. Locate project source to be tested.
2. Compile the project source on Windows with the headless PNut shell, **PNut_shell.bat**, which lives in your PNut install folder (v55 is the version PNut-TS currently matches):<BR>non-debug: `PNut_shell.bat -c {filename}.spin2`<BR>-OR-<BR>with-debug: `PNut_shell.bat -cd {filename}.spin2`
3. The shell writes the .obj, .bin and .lst files next to the source. You don't need to open the PNut editor to get the listing.
4. Rename these output files to their .GOLD counterparts: (.lst to .lst.GOLD, etc.)
5. Now compile the same source using PNut-TS:<BR>non-debug: `pnut-ts -l -O {filename}.spin2`<BR>-OR-<BR>with-debug: `pnut-ts -l -O -d {filename}.spin2`
6. Compare each of the file pairs (.lst <-> .lst.GOLD, .obj <-> .obj.GOLD, and .bin <-> .bin.GOLD).
7. If any files differ, decide whether the difference is the allowed one (see below) or a code-generation issue.
8. If you think you've found a code-generation issue then send it to us. See "[Send us your project](#send-us-your-project)" below.

Next, let's look at how we verify the output files.

## Verifying that files are the same

### Binary files: .bin vs. .bin.GOLD, and .obj vs. .obj.GOLD

The first thing to determine for binary files is whether they are the same. I do this with the **md5sum** tool on Linux. You can use `shasum -a 256` on macOS or `Get-FileHash` in PowerShell on Windows. Generate the sums for the files on the platform you're running on and compare the sums.

If they differ there is a code-generation problem. It's these code-generation problem cases that we want to hear about (and subsequently fix).

Here is one of my scripts running the sum generation (in this case I'm on Linux using **md5sum**):

![Cmp Script output MD5](./DOCs/images/test-cmp-output.png)<BR>**FIGURE 1:** Authors' comparison script output of .obj and .bin files

And here is the script I used to generate the above output:

![Cmp Script output MD5](./DOCs/images/test-cmpScript.png)<BR>**FIGURE 2:** Authors' script which generated the above output

**When the files are different** you'll want a binary/hex diff tool. In VSCode I use the [hexdiff](https://marketplace.visualstudio.com/items?itemName=sj0000e.hexdiff) extension (**sj0000e.hexdiff**). The extension's instructions tell you how to use it.

### Text Files: .lst vs. .lst.GOLD

We expect the .lst and .lst.GOLD files to compare exactly except for the allowed difference below. Our own regression tests compare line by line after trimming each line and dropping blank lines, so line-end differences (Windows CRLF vs. Linux LF) and indentation are not findings. Use your diff tool's ignore-whitespace and ignore-blank-lines options.

If you see no differences, or only the allowed ones, then PNut-TS is working well with your code. If there are any other differences then we want to test with your code so that we can isolate and fix the code-generation problems you have found.

**Allowed Difference**: Count of Redundant Object Bytes Removed

Ignore any difference in the `Redundant OBJ bytes removed:` line. The count can differ, and the line can be missing from one listing. Our regression tests skip this line when they compare against PNut and check our count a different way (**src/tests/OBJ-tests/redundantBytes.test.ts**), so a difference here is not a finding. The following Figure 3 and Figure 4 show how these differences can appear in the listing file:

![Cmp Script output MD5](./DOCs/images/diff-removed-diff.png)<BR>**FIGURE 3:** Redundant Obj Bytes Removed different, OK!

![Cmp Script output MD5](./DOCs/images/diff-removed-np.png)<BR>**FIGURE 4:** Redundant Obj Bytes Removed just not present, OK!

**NOTE:** *When you compile with `-d`, the PNut-TS listing also carries two extra lines that PNut doesn't print: `DEBUG records:` and `DEBUG data:`, just below the `VAR bytes:` line. They are ours, and our regression tests skip them as well.*

## If you use the object cache

The object cache (`-C` / `--cache`) skips recompiling child objects whose inputs have not changed. It is a large speed win on a multi-object project. It is also the one part of the compiler that can hand you a **wrong binary while reporting success**: a cache defect looks exactly like a good build until you compare bytes.

So if you build with `--cache`, add one more step to the checks above:

```bash
# compile twice, once with the cache and once without, and compare the results
pnut-ts --cache-verify -d -m my-top-level.spin2
```

`--cache-verify` compiles your project **twice**. The uncached build runs first, in a separate process, so nothing about the cached build can influence it. The cached build runs second. If the two results differ the build fails. On success it prints `Object cache verified: output matches an uncached build`. On failure it names the artifact that disagreed (the binary, or the map when you asked for one), exits non-zero, and removes the output files of that build, so a bad image cannot be flashed by accident.

Two things worth knowing:

- **It is opt-in.** A plain `--cache` build has no such check. If a cache defect exists, that build emits the wrong binary and exits 0 with no warning. If you script your builds, this is a cheap thing to run in CI on a layout your own tests do not cover.
- **A mismatch is worth reporting, always.** It means a cache hit served content a fresh compile would not have produced. Include the command line, the `--cache-verify` output, and (if you can) the sources, since these defects depend on the *shape* of your object tree and on which program filled the cache first. Two such defects were fixed in v1.55.5, both found this way: `--cache -d` builds that did not reproduce the uncached result.

**After upgrading the compiler**, expect the first build to be slow. A release that changes the cache format discards every existing entry, and the first compile afterwards recompiles everything. That is intended, not a fault.

## Send us your project

You've compiled your project and found differences that are more than the allowed one. In this case, we would like you to send us your project (a .zip of all files needed to compile it) and a narrative describing what you found to be different. Screen captures are good here too. (Send to **stephen "at" ironsheep.biz**, or file an issue at the [Project Issue Tracking Page](https://github.com/ironsheep/PNut-TS/issues).)

We then perform the same steps you did and inspect everything ourselves. If you did find a compiler issue, we make a smaller version of your code which causes the same failure, add that code to our regression test suite, find and fix the problem, then record a new issue in our repository. The issue notes the problem we found, how it was fixed, and which version of the compiler carries the fix, so that your code compiles without error.

We will reply to say the issue is fixed and that a new version is coming. If we don't think it was a code-generation issue, we will reply explaining our findings and reasoning.

## Thank You!

This new PNut-TS compiler will get better with every finding you report. Thank you for your time in helping us make this compiler as good as we can.

\- *Chip and Stephen*

## How to Contribute

This is a project supporting our P2 Development Community. Please feel free to contribute to this project. You can contribute in the following ways:

- File **Feature Requests** or **Issues** (describing things you are seeing while using our code) at the [Project Issue Tracking Page](https://github.com/ironsheep/PNut-TS/issues)
- Fork this repo and then add your code to it. Finally, create a Pull Request to contribute your code back to this repository for inclusion with the projects code. See [Preparing a pull request](BUILD-RUN.md#preparing-a-pull-request)

---

> If you like my work and/or this has helped you in some way then feel free to help me out for a couple of :coffee:'s or :pizza: slices!
>
> [![coffee](https://www.buymeacoffee.com/assets/img/custom_images/black_img.png)](https://www.buymeacoffee.com/ironsheep) &nbsp;&nbsp; -OR- &nbsp;&nbsp; [![Patreon](./DOCs/images/patreon.png)](https://www.patreon.com/IronSheep?fan_landing=true)[Patreon.com/IronSheep](https://www.patreon.com/IronSheep?fan_landing=true)

---

## Disclaimer and Legal

Parallax, Propeller Spin, and the Parallax and Propeller Hat logos are trademarks of Parallax Inc., dba Parallax Semiconductor

---

## License

Licensed under the MIT License.

Follow these links for more information:

### [Copyright](copyright) | [License](LICENSE)

[maintenance-shield]: https://img.shields.io/badge/maintainer-stephen%40ironsheep%2ebiz-blue.svg?style=for-the-badge

[license-shield]: https://img.shields.io/badge/License-MIT-yellow.svg

[Release-shield]: https://img.shields.io/github/release/ironsheep/PNut-TS/all.svg

[Issues-shield]: https://img.shields.io/github/issues/ironsheep/PNut-TS.svg

[node-badge]: https://img.shields.io/badge/node.js-6DA55F?style=for-the-badge&logo=node.js&logoColor=white
