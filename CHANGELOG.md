# Changelog

All notable changes to this project will be documented in this file.

## [Unreleased]

## [0.10.0] - 2026-12-19

crew now covers the whole way from a folder of command files to a CLI on your users' machines: `crew dev` runs it
from source, `crew build` makes a binary, `crew install` and `crew link` put it on your own PATH, and `crew release`
builds release files with an `install.sh` for everyone else.

The version jumps from 0.1.0 to 0.10.0: an earlier package named `crew` used most versions below 0.10.0 on npm,
and npm never accepts a version number twice.

### Breaking changes

- **One file, one command.** Named function exports no longer become subcommands. Every command is one file, and
  its default export runs it. Move each named export into its own file. (#10)
- **Settings come from `package.json`.** `crew build` takes no arguments: the entry file argument and the
  `--baseDir` and `--name` flags are gone. The CLI is named after `name` in `package.json` and reads its commands
  from `src`. To change either, add a `crew.config.ts` with `defineConfig({ name, commandsDir })`; `baseDir` is now
  `commandsDir`. (#11)
- **`crew watch` is removed.** Run the CLI from source with `crew dev <args>` instead. (#14)
- **Values are checked.** A generated CLI stops with an error when a value is not a number where the command
  expects one (it used to pass `NaN`), and when a boolean value is not one of `true`/`false`, `1`/`0`, `on`/`off`,
  `yes`/`no` (it used to become `false`). (#23)
- **`--version` belongs to crew.** When `package.json` has a version, every generated CLI prints it with
  `--version`, and a root command (`src/index.ts`) with an option named `version` stops the build. Rename the
  option. (#27)

### Added

- `crew dev` runs the CLI from source, without building. (#13)
- `crew link` and `crew unlink` make the CLI callable by its own name, running from source. (#15)
- `crew install` and `crew uninstall` build the CLI and put the binary into `~/.local/bin`. (#18)
- `crew build --target` builds for other platforms. (#19)
- `crew release` builds an archive for macOS and Linux, a `.exe` for Windows and their `SHA256SUMS`. (#21)
- With a GitHub `repository` in `package.json`, `crew release` also writes an `install.sh` that installs the CLI
  from the latest GitHub release. (#22)
- `.sh` files are commands too, described by their header comment. (#16, #17)
- Options and arguments may use type aliases, interfaces, imported and utility types, and every form of default
  export. (#12)
- Array options can be repeated: `--tag a --tag b`. (#24)
- Unions of string literals become choices, which are checked and listed in the help. (#25)
- `@param` comments describe arguments in the help. (#26)
- crew stops the build with a clear message for commands that are defined twice, and skips `node_modules`, test
  files and files with a second extension. (#8)
- With `CREW_DEBUG` set, a failing command prints its stack trace. (#6)

### Fixed

- Binaries built on macOS are signed ad hoc, so macOS runs them. (#2)
- A failing command prints `error: <message>` and exits with code 1, instead of a stack trace. (#6)
- Projects no longer need to install `commander` and `typescript` themselves. (#7)
- Rest parameters receive the values themselves, not an array and the options. (#20)
- The npm package no longer contains files left over from earlier builds. (#28)

## [0.1.0] - 2026-01-27

## [0.0.12] - 2026-01-15

## [0.0.11] - 2026-01-14

## [0.0.10] - 2026-01-14

## [0.0.9] - 2026-01-14

## [0.0.8] - 2026-01-14

## [0.0.7] - 2026-01-14

## [0.0.6] - 2026-01-13

## [0.0.5] - 2026-01-13

## [0.0.4] - 2026-01-13

## [0.0.3] - 2026-01-13

## [0.0.2] - 2026-01-11

- Initial release setup.
