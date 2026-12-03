# PNut-TS - Repository Build and Test Notes
A joint project between Chip Gracey and Stephen M Moraco.

![Project Maintenance][maintenance-shield]

[![License][license-shield]](LICENSE)

![NodeJS][node-badge]

[![Release][Release-shield]](https://github.com/ironsheep/PNut-TS/releases)

[![GitHub issues][Issues-shield]](https://github.com/ironsheep/PNut-TS/issues)

Creating and using your own copy of this repository: clone it, build the compiler, run the regression suite, and get your changes back to us.

## Table of Contents

On this Page:

- [Starting with this Repository](#starting-with-this-repository) - creating your own local copy of this repo so you can build and test the compiler and any changes you make
- [Reference: npm Commands](#reference-npm-commands) - the build, test and maintenance commands used in this container
- [Reminder: getting latest from repository](#reminder-getting-latest-from-repository) - steps to updating your local copy from the main repository
- [Preparing a pull request](#preparing-a-pull-request) - how to get the changes you've made back to the PNut-TS project
- [How to Contribute](#how-to-contribute)

Additional pages:

- [Repository README](README.md) - top level page
- [PNut-TS Command-line](CommandLine.md) - command line reference
- [PNut-TS Preprocessor](Preprocessor.md) - conditional compilation support
- [PNut-TS coverage notes](Coverage.md) - how to run coverage
- [PNut-TS packaging](PACKAGING.md) - how a release is built and published
- [P2\_PNut_Public](https://github.com/parallaxinc/P2_PNut_Public) - PNut (for Windows) source is currently found in the Parallax Repo

## Starting with this Repository

This repository uses a Docker container as the work environment (see **.devcontainer/devcontainer.json**). Make sure you have Docker Desktop installed and running.

### Step 1

Make a local copy of the PNut-TS repository. Here are the overall steps:

- Clone this [repository](https://github.com/ironsheep/PNut-TS). (If you plan to send us changes, fork it first and clone your fork.)
- Open the root directory in VSCode.
- When prompted by VSCode, press [Reopen in Container].
- Lastly, run the build and the regression suite to make sure everything is running.

...and here are the actual commands I use (as an example):

```bash
# folder in which to place the clone
mkdir {workingFolder}
cd {workingFolder}
git clone https://github.com/ironsheep/PNut-TS.git
cd PNut-TS
# open the clone folder in VSCode
code .
# then in VSCode press [Reopen in Container]
# npm install starts by itself and loads all needed npm packages
```

After starting VSCode you will be prompted first for [**Reopen in Container**] - **Yes, you need to do this**.

Once you reopen in the new container, if it's the first time (the container was just created) then `npm install` runs automatically, which installs the supporting npm modules.

The container also installs the extensions listed in **.devcontainer/devcontainer.json**. VSCode may then offer the workspace recommendations in **.vscode/extensions.json** with an [**Install**] button - **Yes, you also want to do this**.

### Step 2

Occasionally npm itself will be updated. If this happens before you install this repository, the terminal output from the `npm install` command ends with a line suggesting that a new version of `npm` is available. When this happens, update npm itself with the following command:

```bash
# this is an example: use the version shown in your terminal output instead
npm install -g npm@10.8.2
```

### Step 3

Do a test build of the project:

```bash
npm run build
```

```text
> p2-pnut-ts@1.55.12 prebuild
> mkdir -p dist/ext && ./scripts/prepExt


> p2-pnut-ts@1.55.12 build
> tsc


> p2-pnut-ts@1.55.12 postbuild
> chmod +x dist/pnut-ts.js

```

(The first time, **prepExt** also prints one `* cp` line for each external object it copies into **dist/ext**.) To lint the TypeScript on its own, run `npm run lint`.

You can see the available scripts by entering `npm run`. (**NOTE**: *names starting with pre\* or post\* run automatically around the command they are named for. They are not meant to be run by themselves.*) The reference below groups them.

### Step 4

Lastly, make sure you have a working repo copy by running the entire regression test suite:

```bash
# pretest builds and lints, then jest runs the whole gated suite in band (one test file at a time)
npm test
```

`npm test` lints first, so a lint error stops it before any test runs. It then builds again and runs `jest --runInBand -c smm.jestconfig.js` over every test root listed in **jest-config/jest-coverage-config.json**. The run ends with Jest's own summary, and every test suite and every test should be reported as passed.

If the whole run is too heavy for your machine, run it in chunks. Build once, then name the test directories you want. Jest matches each name against the test file paths:

```bash
npm run build
# one chunk: the object cache and command line suites
npx jest --runInBand -c smm.jestconfig.js CACHE-tests CLI-tests
```

The **LARGE-tests** compile big projects, and each test there has a 60 second limit (`TEST_TIMEOUT_MS` in **src/tests/LARGE-tests/pnut-ts-large.test.ts**). On a slow machine one of them can still time out. If that is the only failure, you are just on a slower machine and the compiler is fine. Run that directory by itself with `npm run test-lrg` to confirm.

## Reference: npm Commands

We have a number of built-in commands we use to build code, lint our code, format our code, run tests, etc.

Lifecycle script, run with `npm test`:

| Command | Description |
| --- | --- |
| test | build and lint, then build again and run the regression suite (`jest --runInBand -c smm.jestconfig.js`) |

Build, lint and format, run with `npm run {command}`:

| Command | Description |
| --- | --- |
| build | compile all the TypeScript source in the project (`tsc`) |
| watch | watch the TypeScript files and recompile when any change |
| lint | run ESLint against all the TypeScript source in **src/** |
| prettier-format | reformat all the TypeScript source in **src/** |
| esbuild | bundle the compiler into **out/** with sourcemaps |
| esbuild-watch | same, rebuilding when any file changes |
| help | build, then print the compiler's `--help` |
| bld-dist | build the two Linux binaries (x64 and arm64) for local sanity-testing. Real release packaging is done only by the release workflow, see [PNut-TS packaging](PACKAGING.md) |

Test categories, run with `npm run {command}`. Each builds first and runs one group of test directories, so you can check one area of the compiler without the whole suite:

| Command | Test directories |
| --- | --- |
| test-datpasm | **DAT-PASM-tests** |
| test-encoding | **ENCODING-tests** |
| test-dbg | **DBG-tests** |
| test-ext | **EXT-tests** |
| test-con | **CON-tests** |
| test-cov | **COV-tests** |
| test-lrg | **LARGE-tests** |
| test-lang | **LANG-VER-tests** |
| test-langfeat | **LANG-FEAT-tests** |
| test-pre | **PREPROC-tests** |
| test-exc | **EXCEPT-tests** |
| test-cleanup | **CLEANUP-tests** (in band) |
| test-obj | **OBJ-tests** |
| test-inc | **INCLUDE-tests** |
| test-cache | **CACHE-tests** |
| test-cache-sweep | **CACHE-SWEEP-tests** (in band; not one of the roots `npm test` runs) |
| test-var | **VAR-tests** |
| test-loader | **LOADER-tests** |
| test-spin | **SPIN-tests** |
| test-map | **MAP-tests** |
| test-wummi | **WUMMI-tests** (not one of the roots `npm test` runs) |
| test-v52a | **V52A-tests** |
| test-full-only | **FULL** (in band) |
| test-short-only | **SHORT** |
| test-full | **FULL**, **SHORT** and **V52A-tests** (in band). Despite the name this is not the whole suite: `npm test` is |

The **COL-tests**, **DBG-CROP-tests**, **FLASH-tests** and **CLI-tests** directories have no category command. Run them by name as shown in Step 4.

Maintenance and checks, run with `npm run {command}`:

| Command | Description |
| --- | --- |
| cache-fuzz | build, then run the object cache's order-permutation check (**scripts/cache-order-fuzz.sh**) after any change to the cache |
| map-fuzz | build, then run seeded random object trees through the `.map` ground-truth checks |
| perf | build, then run the compile-time benchmark |
| perf-compare | compare two benchmark runs: `npm run perf-compare -- before.json after.json` |
| audit-errors | check the compiler's error codes for duplicates |
| p2kb-verify | build, then re-measure the P2 Knowledge Base's object-image dedup entry against this compiler |
| docs-check | report which tracked documents are out of date against the code they cover |
| jest-clear | clear Jest's cache |
| jest-show | print the Jest configuration the suite uses |
| jest-only | run Jest with the suite configuration, with no build first |
| gen-rebuild-scripts | regenerate the per-suite Windows GOLD scripts (see [GOLD File Regeneration Workflow](scripts/gold/README.md)) |
| gen-regold-tarball | build the folder that goes to Windows for GOLD regeneration (same page) |
| apply-regold-tarball | take the returned folder and apply the new GOLD files (same page) |

### Coverage Testing

Coverage needs no special setup. For what the results mean, see [Running coverage](Coverage.md#running-coverage).

| Coverage Commands | Description |
| --- | --- |
| npm run coverage | build, then measure which compiler lines the regression suite executes and write the report |
| npm run coverage -- --check | also check every unexecuted line against the maintainers' review list |
| npm run coverage-report | regenerate the measured block in [Regression Test Coverage Report](DOCs/Regression-Test-Coverage-Report.md) |
| npm run coverage-report-check | build, then check that block is current (exits 1 if regenerating would change it) |

### Lifecycle Hooks

These run on their own around the commands above:

| Hook | Description |
| --- | --- |
| pretest | builds and lints before the tests start |
| prebuild | makes the folder for the external objects and copies them there before the build starts |
| postbuild | marks **dist/pnut-ts.js** executable |
| precoverage | builds before coverage is measured |
| prepack | bundles and minifies before an npm pack |

## Reminder: getting latest from repository

Assuming you don't have any uncommitted changes in your workspace, the following steps will make sure you have the latest contents.

1. Ensure you have VSCode shut down (all instances)
1. From the top of the local repository run `git pull`
1. From the same top run `code .`
1. Once VSCode opens, wait for the [**Reopen in Container**] button to appear. Press it when it does. Wait for the environment to settle down again...
1. In the VSCode terminal window, run `npm test` to ensure the latest code is building and all the tests are running
1. You are ready to resume work with the newest repo content

## Preparing a pull request

There are conventional procedures to follow when preparing and then contributing changes to an open source project.

Please refer to the GitHub document [Contributing to a project](https://docs.github.com/en/get-started/exploring-projects-on-github/contributing-to-a-project) - an easy to follow process for creating your own local copy of this code, making changes, then filing a "pull request" (PR) to tell us you have a working change-set to be merged into the compiler. Before you file it, run `npm test` and make sure it passes.

We're excited to see what changes you would like to contribute!

\- *Chip and Stephen*

## How to Contribute

This is a project supporting our P2 Development Community. Please feel free to contribute to this project. You can contribute in the following ways:

- File **Feature Requests** or **Issues** (describing things you are seeing while using our code) at the [Project Issue Tracking Page](https://github.com/ironsheep/PNut-TS/issues)
- Fork this repo and then add your code to it. Finally, create a Pull Request to contribute your code back to this repository for inclusion with the projects code. See [Preparing a pull request](#preparing-a-pull-request)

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
