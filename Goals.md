# PNut-TS - Project Goals
A joint project between Chip Gracey and Stephen M Moraco.

![Project Maintenance][maintenance-shield]

[![License][license-shield]](LICENSE)

![NodeJS][node-badge]

[![Release][Release-shield]](https://github.com/ironsheep/PNut-TS/releases)

[![GitHub issues][Issues-shield]](https://github.com/ironsheep/PNut-TS/issues)

This page presents what we set out to build when we started the project: PNut for Windows, re-implemented in a platform agnostic language.

## Table of Contents

On this Page:

- [Simplified project goals](#simplified-project-goals) - what PNut-TS is and is not
- [Accomplishments of this port effort](#accomplishments-of-this-port-effort) - what the port gave us beyond a straight copy
- [Possible Futures](#possible-futures) - next steps we are not committing to
- [Typescript References](#typescript-references) - good references for studying TypeScript
- [Extensions for viewing X86 code](#extensions-for-viewing-x86-code) - the PNut source we ported is x86 assembly, and these extensions help us read it
- [Repository Configuration](#repository-configuration) - more about this repo
- [How to Contribute](#how-to-contribute)

Additional pages:

- [Repository README](README.md) - top level page
- [PNut-TS Command-line](CommandLine.md) - command line reference
- [PNut-TS Preprocessor](Preprocessor.md) - conditional compilation support
- [PNut-TS Porting Guide](Porting.md) - what PNut-TS accepts that PNut does not
- [PNut-TS repository notes](BUILD-RUN.md) - how to build, run tests, etc.
- [PNut-TS coverage notes](Coverage.md) - how to run coverage
- [P2\_PNut_Public](https://github.com/parallaxinc/P2_PNut_Public) - PNut (for Windows) source is currently found in the Parallax Repo

## Simplified project goals

**Question**? This will only be a P2 compiler, right?
- Yes, this is a P2 compiler.

The goals:

- Replace all use of Delphi/Pascal, x86 assembly, and SmallBASIC with pure TypeScript.
- Produce a command line tool (command line options may be slightly different).
- Omit the editor component: this is a command line compiler only.
- Be listing, object and binary compatible with PNut of the same version. We started at PNut v43 and the current release matches PNut v55.

### Accomplishments of this port effort

- Internal table-size limits PNut has are lifted where they are an implementation artifact. [Porting.md](Porting.md) lists which ones, and which limits we keep.
- Simplified file handling.
- More reports and information about each loadable image build, such as the `.map` file (`-m`).
- A light-weight [preprocessor](Preprocessor.md).

### Possible Futures

Now that we have a compiler, how much more would it take to port?
*(We are not committing to doing these. They are the next most beneficial steps, we think.)*

- The debug display serial port listener that interprets the serial data and presents the debug windows and terms.
- The Debugger itself.
- Port the P1 compiler, auto selecting it from this compiler when asked to process .spin files.

## Typescript References

I'm usually learning as I go. I search the web for the best patterns for how to do "such and such". Here are a couple of quick links for getting good answers and for finding reference docs, along with a few more that look to be useful:

- This is my go-to for most "remind me how to..." questions: [W3 Typescript Tutorial](https://www.w3schools.com/typescript/)
- This one says it's a free course (**codecademy.com**): [Master Typescript - Learn by Doing](https://www.codecademy.com/learn/learn-typescript) - could be good.
- The TypeScript Doc site: [TypeScript Documentation](https://www.typescriptlang.org/docs/)
- If you're looking for a book, "**O'Reilly - Learning TypeScript**" seems to be a good one: [Book Website](https://www.learningtypescript.com/) - this website provides links to buying the book and provides accompanying exercises

## Extensions for viewing X86 code

The PNut we ported is Pascal plus an x86 assembly compiler core (**p2com.asm**), available from the Parallax repo linked above. I'm using the following VSCode extensions, which make the .asm file more readable:

- [x86_64 Assembly Pro](https://marketplace.visualstudio.com/items?itemName=EhlKr.x86-64-assembly-pro)
- [ASM Code Lens](https://marketplace.visualstudio.com/items?itemName=maziac.asm-code-lens)
- [Intel x86 Instruction Reference](https://marketplace.visualstudio.com/items?itemName=whiteout2.x86ex)

Download these extensions, close all VSCode instances, then open VSCode and they'll be working.

## Repository Configuration

This project is configured to run in a Docker container. Docker is essentially a way to run stuff in a local sandboxed environment. The environment is specified by a Docker image, and its main component is a snapshot of all files that are needed to run.

Want to clone the PNut-TS repository locally and run regression tests, or even contribute to this compiler? Then start by installing Docker Desktop on your machine. See [Overview of Docker Desktop](https://docs.docker.com/desktop/) at the Docker website.

In general, if you've not used Docker before you'll follow these steps to get up and running:

- Install [Docker Desktop](https://docs.docker.com/desktop/) - see the install links on the left panel
- [Clone our repository](BUILD-RUN.md)
- Open the repo in VSCode (also shown on the "clone..." page above)

VSCode tells Docker what image needs to be downloaded, starts the container, then asks you to [Reopen in Container]. Once you reopen, the container runs `npm install` to get your local copy ready to build and run.

Linting and formatting of TypeScript is set up using the **Prettier** formatter and **ESLint** (see **.prettierrc.json** and **.eslintrc.json**). See [How to use Prettier with ESLint and TypeScript in VSCode](https://khalilstemmler.com/blogs/tooling/prettier/).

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
