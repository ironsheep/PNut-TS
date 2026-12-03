# PNut-TS - Distribution
A joint project between Chip Gracey and Stephen M Moraco.

![Project Maintenance][maintenance-shield]

[![License][license-shield]](../../LICENSE)

![NodeJS][node-badge]

[![Release][Release-shield]](https://github.com/ironsheep/PNut-TS/releases)

[![GitHub issues][Issues-shield]](https://github.com/ironsheep/PNut-TS/issues)

On this page you'll learn what a PNut-TS release package contains and how to install one. The package is built only by `.github/workflows/release.yml`; the mechanics are in [PACKAGING.md](../../PACKAGING.md).

## Table of Contents

On this Page:

- [What a release package contains](#what-a-release-package-contains) - the archives, the folder inside and the documents that ship
- [Installing PNut-TS](#installing-pnut-ts) - the steps for each platform
- [How to Contribute](#how-to-contribute)

Additional pages:

- [PNut-TS README](../../README.md) - the top-level page, with the installation overview
- [PNut-TS Packaging](../../PACKAGING.md) - how the release workflow builds, signs and publishes the packages
- [PNut-TS Release Process](../RELEASE-PROCESS.md) - the checklist run before a release is tagged
- [PNut-TS Command-line](../../CommandLine.md) - command line reference
- [PNut-TS Preprocessor](../../Preprocessor.md) - conditional compilation support
- [PNut-TS Porting Guide](../../Porting.md) - what PNut-TS accepts that PNut does not
- [PNut-TS ChangeLog](../../CHANGELOG.md) - history of releases

## What a release package contains

Each release publishes six archives, one per platform and architecture, plus a `checksums.txt` of SHA256 sums. The `{MMmmpp}` in a name is the packed version, with each part of `1.55.12` zero-padded to two digits (`015512`).

| Archive | Platform | What is inside |
|---|---|---|
| `pnut-ts-win-x64-{MMmmpp}.zip` | Windows, Intel x86-64 | a `pnut-ts-win-x64-{MMmmpp}` folder holding `pnut_ts/` |
| `pnut-ts-win-arm64-{MMmmpp}.zip` | Windows, ARM 64 | a `pnut-ts-win-arm64-{MMmmpp}` folder holding `pnut_ts/` |
| `pnut-ts-linux-x64-{MMmmpp}.zip` | Linux, Intel x86-64 | a `pnut-ts-linux-x64-{MMmmpp}` folder holding `pnut_ts/` |
| `pnut-ts-linux-arm64-{MMmmpp}.zip` | Linux and Raspberry Pi, ARM 64 | a `pnut-ts-linux-arm64-{MMmmpp}` folder holding `pnut_ts/` |
| `pnut-ts-macos-x64-{MMmmpp}.zip` | macOS, Intel x86-64 | one `.dmg` disk image |
| `pnut-ts-macos-arm64-{MMmmpp}.zip` | macOS, Apple Silicon | one `.dmg` disk image |

The `pnut_ts/` folder (on macOS, the folder inside the DMG) holds the compiler and these documents, copied from the repository root:

| File | What it is |
|---|---|
| **pnut-ts** (**pnut-ts.exe** on Windows) | the compiler: a standalone executable with the Node.js runtime and the external `.obj` files built in, so you don't install Node.js |
| **pnut_ts** (**pnut_ts.exe** on Windows) | the same compiler under the older underscored name. A symlink to **pnut-ts** on Linux and macOS, a copy of **pnut-ts.exe** on Windows |
| **README.md** | the top-level README |
| **CHANGELOG.md** | the history of releases |
| **CommandLine.md** | the command line reference |
| **Preprocessor.md** | the preprocessor reference |
| **Porting.md** | the porting guide |
| **AUTHORS**, **copyright** | credits and the copyright notice |
| **LICENSE.txt** | the MIT license text, copied from the repository's **LICENSE** file |

The workflow stops the release if **README.md**, **CHANGELOG.md**, **AUTHORS**, **CommandLine.md**, **Preprocessor.md**, **Porting.md** or **copyright** is missing from the repository. A missing license file only prints a warning.

**NOTE:** *The macOS archives are signed and notarized only when the repository's signing certificate is configured for the release run. Without it the DMGs still build, but unsigned and unnotarized.*

## Installing PNut-TS

Installation is pretty easy:

1. Identify and download the `.zip` for your platform and architecture from the [latest release](https://github.com/ironsheep/PNut-TS/releases).
1. Unzip it. On **Windows** and **Linux** you get a folder containing `pnut_ts/`; on **macOS** you get the DMG.
1. On **Windows** and **Linux**, move the `pnut_ts/` folder to your install location. On **macOS**, open the DMG and drag the `pnut_ts` folder onto the `Applications` link in the same window.
1. Add that folder to your PATH (or the equivalent for your system), so the **pnut-ts** (or **pnut_ts**) executable runs from anywhere.
1. Run VSCode with the **Spin2 extension** (v2.3.0 or later) to confirm it finds the installed compiler.

The extension's pages cover each platform in more detail: [macOS](https://github.com/ironsheep/P2-vscode-langserv-extension/blob/main/TASKS-User-macOS.md#installing-pnut-ts-on-macos), [Windows](https://github.com/ironsheep/P2-vscode-langserv-extension/blob/main/TASKS-User-win.md#installing-pnut-ts-on-windows) and [Linux/RPi](https://github.com/ironsheep/P2-vscode-langserv-extension/blob/main/TASKS-User-RPi.md#installing-pnut-ts-on-rpilinux).

That's all there is to it!

## How to Contribute

This is a project supporting our P2 Development Community. Please feel free to contribute to this project. You can contribute in the following ways:

- File **Feature Requests** or **Issues** (describing things you are seeing while using our code) at the [Project Issue Tracking Page](https://github.com/ironsheep/PNut-TS/issues)
- Fork this repo and then add your code to it. Finally, create a Pull Request to contribute your code back to this repository for inclusion with the projects code. See [Preparing a pull request](../../BUILD-RUN.md#preparing-a-pull-request)

---

> If you like my work and/or this has helped you in some way then feel free to help me out for a couple of :coffee:'s or :pizza: slices!
>
> [![coffee](https://www.buymeacoffee.com/assets/img/custom_images/black_img.png)](https://www.buymeacoffee.com/ironsheep) &nbsp;&nbsp; -OR- &nbsp;&nbsp; [![Patreon](../images/patreon.png)](https://www.patreon.com/IronSheep?fan_landing=true)[Patreon.com/IronSheep](https://www.patreon.com/IronSheep?fan_landing=true)

---

## Disclaimer and Legal

Parallax, Propeller Spin, and the Parallax and Propeller Hat logos are trademarks of Parallax Inc., dba Parallax Semiconductor

---

## License

Licensed under the MIT License.

Follow these links for more information:

### [Copyright](../../copyright) | [License](../../LICENSE)

[maintenance-shield]: https://img.shields.io/badge/maintainer-stephen%40ironsheep%2ebiz-blue.svg?style=for-the-badge

[license-shield]: https://img.shields.io/badge/License-MIT-yellow.svg

[Release-shield]: https://img.shields.io/github/release/ironsheep/PNut-TS/all.svg

[Issues-shield]: https://img.shields.io/github/issues/ironsheep/PNut-TS.svg

[node-badge]: https://img.shields.io/badge/node.js-6DA55F?style=for-the-badge&logo=node.js&logoColor=white
