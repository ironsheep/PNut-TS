# PNut Re-implementation in TypeScript (PNut-TS)
A joint project between Chip Gracey and Stephen M Moraco.

![Project Maintenance][maintenance-shield]

[![License][license-shield]](LICENSE)

![NodeJS][node-badge]

[![Release][Release-shield]](https://github.com/ironsheep/PNut-TS/releases)

[![GitHub issues][Issues-shield]](https://github.com/ironsheep/PNut-TS/issues)

Reimplementation of PNut for Windows in a platform agnostic language.

## We welcome testing help

While this is no longer our first release, we hope that our community can help us expand our testing beyond what we've been able to do, to find any compilation issues we may not have found. Our regression test suite is large: it compiles hundreds of .spin2 fixtures and compares the output byte for byte against Windows PNut, and it generates coverage reports that let us quickly find regions of code we haven't tested. There is still no such thing as too much testing.

The Testing page in our [GitHub repository](https://github.com/ironsheep/PNut-TS) will help you learn how to test and identify what to report when you find an issue.

## Table of Contents

On this Page:

- [PNut-TS Features](#pnut-ts-features) - what this compiler does
- [Installing PNut-TS](#installing-pnut-ts) - installation notes for the supported platforms
- [Repository Configuration](#repository-configuration) - more about this Repo
- [How to Contribute](#how-to-contribute)

Additional pages:

- [PNut-TS Command-line](CommandLine.md) - command line reference
- [PNut-TS Preprocessor](Preprocessor.md) - conditional compilation support
- [PNut-TS Porting Guide](Porting.md) - what PNut-TS accepts that PNut does not
- [PNut-TS ChangeLog](CHANGELOG.md) - history of releases (including what's new in this release)
- [P2\_PNut_Public](https://github.com/parallaxinc/P2_PNut_Public) - PNut (for Windows) source is currently found in the Parallax Repo

## PNut-TS Features

The features of this new implementation are:

- A full P2 Compiler (equivalent to PNut on Windows) for all platforms
- Written in a language which is relatively easy to maintain
- A command line tool with standard option processing
- Has a full featured light-weight [preprocessor](Preprocessor.md)
- Listing, object, and binary compatible with PNut of same version.<BR>(PNut v43, initially (at testing release), now at PNut v55 with this release.)
- A persistent object cache that skips recompiling child objects whose inputs have not changed, including inputs further down the tree, such as an object your object uses, a file kept with `#include`, or a file embedded with `DAT ... FILE`
- `--cache-verify` proves a cached build is honest: it compiles the project a second time without the cache, in a separate process, and fails the build if the two results differ
- A warning when one build reaches byte-identical source through two different paths, naming both files. The build still succeeds, but duplicated source is a structural smell only the compiler can see
- The cache is checked for correctness, not just for speed: a cached object also carries its nested objects' `debug()` information, so a cached build with `-d` produces the same binary as an uncached one whichever program filled the cache first. A release that changes the cache format discards any existing cache, so the first build after such an upgrade recompiles everything (see [Command Line](CommandLine.md))
- Memory map files (`-m`) naming each compiled *image* and each *instance* that runs it, with the address range, size and VAR block of every instance. The `.map` format has changed between releases, so check the [CHANGELOG](CHANGELOG.md) if you parse these files
- Internal table-size-limits are now easy to adjust if we find a need.

## Installing PNut-TS

Install .zip files available for each release:

| Archive Name | Operating System | Architecture | Contents |
| --- | --- | --- | --- |
| pnut-ts-linux-arm64-{MMmmpp}.zip | Linux, RPi | ARM 64 bit | pnut-ts-linux-arm64-{MMmmpp}/ folder holding pnut_ts/ |
| pnut-ts-linux-x64-{MMmmpp}.zip | Linux | Intel x86-64 bit | pnut-ts-linux-x64-{MMmmpp}/ folder holding pnut_ts/ |
| pnut-ts-macos-arm64-{MMmmpp}.zip | macOS | Apple Silicon | DMG installer |
| pnut-ts-macos-x64-{MMmmpp}.zip | macOS | Intel x86-64 bit | DMG installer |
| pnut-ts-win-arm64-{MMmmpp}.zip | Windows | ARM 64 bit | pnut-ts-win-arm64-{MMmmpp}/ folder holding pnut_ts/ |
| pnut-ts-win-x64-{MMmmpp}.zip | Windows | Intel x86-64 bit | pnut-ts-win-x64-{MMmmpp}/ folder holding pnut_ts/ |

**NOTE:** *where {MMmmpp} is the packed release version. (E.g., 014303 means v1.43.3, 015107 means v1.51.7)*

The `pnut_ts/` folder (on macOS, the folder inside the DMG) holds the compiler and this documentation: **README.md**, **CHANGELOG.md**, **CommandLine.md**, **Preprocessor.md**, **Porting.md**, **AUTHORS**, **copyright** and **LICENSE.txt**.

Installation is pretty easy for PNut-TS. Here are the general steps: (*more specific instructions links are below.*)

- Identify and download the .zip file for your platform and architecture (from the latest release.)
- Unzip the file:
  - **Windows/Linux**: Creates a `pnut-ts-<platform>-{MMmmpp}/` folder with the `pnut_ts/` folder one level down, containing the executable
  - **macOS**: Contains a signed and notarized DMG installer
- On **Windows**, **Linux** move the `pnut_ts/` folder to your preferred install location.<BR>On **macOS** open the DMG and drag the `pnut_ts/` folder to the /Applications folder. *(This is a signed and notarized application so it should run without Gatekeeper warnings.)*
- Setup an environment variable (typically PATH) so that the **pnut_ts** (or **pnut-ts**) executable can be referenced from anywhere.
- Run VSCode with the **Spin2 extension** (v2.3.0 or later) to ensure that the installed compiler was found.

See detailed installation instructions for; **[macOS](https://github.com/ironsheep/P2-vscode-langserv-extension/blob/main/TASKS-User-macOS.md#installing-pnut-ts-on-macos)**, **[Windows](https://github.com/ironsheep/P2-vscode-langserv-extension/blob/main/TASKS-User-win.md#installing-pnut-ts-on-windows)**, and **[Linux/RPi](https://github.com/ironsheep/P2-vscode-langserv-extension/blob/main/TASKS-User-RPi.md#installing-pnut-ts-on-rpilinux)**.

That's really all there is to it!

## Repository Configuration

This project is configured to run in a docker container. Docker is essentially a way to run stuff in a local sandboxed environment. The environment is specified by a docker image, and its main component is a snapshot of all files that are needed to run.

Wanting to clone the PNut_TS repository locally and run regression tests, or even maybe contribute to this compiler? Then start with installing Docker Desktop on your machine. See [Overview of Docker Desktop](https://docs.docker.com/desktop/) at the Docker website.

In general if you've not used docker before you'll follow these steps to get up and running:

- Install [docker desktop](https://docs.docker.com/desktop/) - see install links on left panel
- Clone our [repository](https://github.com/ironsheep/PNut-TS) - the build and run notes are in the repository
- Open the repo in VSCode

VSCode will tell docker what image needs to be downloaded and then it will start the container and then ask you to [Reopen in Container]. Once you do reopen VSCode will then install the NPM packages to get your local copy ready to build and run.

Linting and formatting of TypeScript is setup using **Prettier** formatter and **ESLint**.
See [How to use Prettier with ESLint and TypeScript in VSCode](https://khalilstemmler.com/blogs/tooling/prettier/)

## How to Contribute

This is a project supporting our P2 Development Community. Please feel free to contribute to this project. You can contribute in the following ways:

- File **Feature Requests** or **Issues** (describing things you are seeing while using our code) at the [Project Issue Tracking Page](https://github.com/ironsheep/PNut-TS/issues)
- Fork this repo and then add your code to it. Finally, create a Pull Request to contribute your code back to this repository for inclusion with the projects code. See the repository on [GitHub](https://github.com/ironsheep/PNut-TS)

---

> If you like my work and/or this has helped you in some way then feel free to help me out for a couple of :coffee:'s or :pizza: slices!
>
> [![coffee](https://www.buymeacoffee.com/assets/img/custom_images/black_img.png)](https://www.buymeacoffee.com/ironsheep) &nbsp;&nbsp; -OR- &nbsp;&nbsp; [Patreon.com/IronSheep](https://www.patreon.com/IronSheep?fan_landing=true)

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
