# crew (BETA)

**Build your own CLI in minutes using only files.**

`crew` turns your TypeScript files and shell scripts into a fully functional CLI.
Stop writing boilerplate configuration and focus on your logic.

> `crew` is currently in BETA. Please report any issues you may encounter.

## Requirements

This library requires [Bun](https://bun.sh) to work.

## Features

- 📂 **File-system Routing**: Your folder structure IS your command structure.
- 🎩 **Type-Safe Options**: Define options as TypeScript types—flags are generated automatically.
- 🛡️ **Auto-Coercion**: Arguments are automatically cast to their declared TypeScript types (numbers, booleans).
- 📝 **Self-Documentation**: JSDoc comments and script headers automatically become CLI help text.
- 🐚 **Shell Scripts**: Drop a `.sh` file into the folder and it becomes a command, too.
- ⏱️ **Dev Mode**: Run your CLI straight from source with `crew dev`, no build step in between.
- ⚡ **Zero Config**: One file per command; just export a function as default.

## Get Started

In this guide, we'll build a simple CLI to manage users in a SQLite database.

### 1. Install

```bash
mkdir my-cli && cd my-cli
bun init -y
bun add crew -D
```

`crew` is the only package you need: it brings everything it uses to analyze and run your commands.

### 2. Create your command

`crew` uses your file structure to create commands. Create a file at `src/create-user.ts`.
This will automatically become the `create-user` command.

`src/create-user.ts`:

```typescript
import { Database } from "bun:sqlite";

const db = new Database("mydb.sqlite");

// 1. Define your options as a Type
type UserOptions = {
    /**
     * User's age
     */
    age?: number;
    /**
     * Grant admin privileges
     */
    admin?: boolean;
};

/**
 * Create a new user in the database
 * @param name The username to create
 */
export default function main(name: string, options: UserOptions) {
    // 2. Write your logic
    db.query("CREATE TABLE IF NOT EXISTS users (name TEXT, age INTEGER, admin BOOLEAN)").run();

    db.query("INSERT INTO users (name, age, admin) VALUES ($name, $age, $admin)").run({
        $name: name,
        $age: options.age || 0,
        $admin: options.admin || false,
    });

    console.log(`Created user ${name}!`);
}
```

### 3. Try it out

Run your CLI straight from source while you work on it:

```bash
bunx crew dev create-user "Alice" --age 30 --admin
# Output: Created user Alice!
```

### 4. Build & Run

Once you're happy with it, compile your CLI:

```bash
bunx crew build
```

`crew` finds the commands in `src/` and names the binary after the `name` in your `package.json`,
here `my-cli`. Now you can run your new CLI:

```bash
./my-cli create-user "Alice" --age 30 --admin
# Output: Created user Alice!
```

To call it by its name from anywhere, install it:

```bash
bunx crew install
my-cli create-user "Bob"
```

## Usage

### Structure maps to Commands

`crew` intuitively maps your `src` directory to CLI commands. Each command is one file: either a TypeScript or
JavaScript file whose `default` export runs the command, or a [shell script](#shell-scripts).

- **Named Files** (`create.ts`) -> `my-cli create`
- **Directories** (`db/`) -> `my-cli db ...`
- **Index Files** (`db/index.ts`) -> `my-cli db` (root command for the directory)

```text
src/
├── index.ts          # -> my-cli
├── user.ts           # -> my-cli user
├── deploy.sh         # -> my-cli deploy
└── db/
    ├── index.ts      # -> my-cli db
    └── migrate.ts    # -> my-cli db migrate
```

#### Files that are not commands

`crew` skips these files, so you can keep helpers, tests and configuration next to your commands:

- Files and directories starting with `_` (`_utils.ts`, `_lib/`) or `.`
- Files with a second extension (`user.test.ts`, `types.d.ts`, `tool.config.ts`)
- Everything inside `node_modules`

#### Naming rules

Command names may contain letters, digits, `-` and `_`, and are converted to kebab-case (`createUser.ts` -> `create-user`).
The build stops with an error if a name is invalid, if a command file has no default export,
or if two files define the same command, such as `db.ts` next to a `db/` directory.

### Configuration

`crew` needs no configuration: it reads the commands from `src/` and names the CLI after `package.json`
(without an npm scope, so `@acme/tool` becomes `tool`). The binary is written to the project root,
and `crew build` works from any directory inside the project.

To change these defaults, add a `crew.config.ts` to the project root:

```typescript
import { defineConfig } from "crew";

export default defineConfig({
    name: "tool", // name of the CLI and its binary
    commandsDir: "commands", // directory of the command files, relative to the project root
});
```

During a build, `crew` writes temporary files to `.crew/` and removes them afterwards.

`crew` works with the project around the current directory. To use another one, pass `--project <dir>` before the
command, e.g. `crew --project ../my-cli build`.

### Development

`crew dev` runs your CLI from source. Everything after `dev` goes to your CLI, `--help` included:

```bash
bunx crew dev greet hello --loud
bunx crew dev --help
```

Nothing is compiled, so every run sees your latest changes. Commands behave as in the built binary.

To call your CLI by its name from any directory while you work on it, link it:

```bash
bunx crew link     # creates ~/.local/bin/my-cli, which runs `crew dev`
my-cli greet hello --loud
bunx crew unlink   # removes it again
```

Commands run in the directory you call them from. If `~/.local/bin` is not on your `PATH`, `crew link` tells you how
to add it. Linking works on macOS and Linux.

### Installing

`crew install` builds the CLI and copies the binary to `~/.local/bin/my-cli`. Run it again after changes to update the
installed binary, and remove it with `crew uninstall`:

```bash
bunx crew install
bunx crew uninstall
```

`~/.local/bin` is the same place `crew link` uses, so installing replaces a linked CLI and linking replaces an
installed one. `crew` never replaces or removes a file there that it did not create. Like linking, installing works on
macOS and Linux, and `crew` tells you if `~/.local/bin` is not on your `PATH` yet.

### Building for other platforms

By default, `crew build` builds for the machine it runs on. To build for others, list their targets:

```bash
bunx crew build --target linux-x64 linux-arm64 darwin-arm64 windows-x64
```

This writes one binary per target, named after it: `my-cli-linux-x64`, …, `my-cli-windows-x64.exe`.
`crew` accepts every target `bun build --compile` supports, such as `linux-x64-musl`, with or without the `bun-` prefix;
see [Bun's list of targets](https://bun.com/docs/bundler/executables).

Binaries for macOS are signed when you build on macOS. When you build them elsewhere, `crew` tells you how to sign them
on a Mac.

### Releasing

To share your CLI with people who have neither Bun nor its source, `crew release` builds it for macOS and Linux
(`arm64` and `x64`) and Windows (`x64`), ready to upload as a release:

```bash
bunx crew release
```

It replaces the contents of `dist/release/` with:

- `my-cli-darwin-arm64.tar.gz`, `my-cli-linux-x64.tar.gz`, …: one archive per platform, with the binary `my-cli` in it
- `my-cli-windows-x64.exe`: the binary for Windows, as it is
- `install.sh`: installs the CLI from your latest GitHub release, if `package.json` names the repository
- `SHA256SUMS`: the checksum of each file, to check a download with `sha256sum --check`

`--target` limits the release to some platforms, such as `bunx crew release --target linux-x64 darwin-arm64`. To
publish the files as a GitHub release, upload them with the [GitHub CLI](https://cli.github.com):

```bash
gh release create v1.0.0 dist/release/*
```

For `install.sh`, name your GitHub repository in `package.json`, as `"repository": "github:acme/my-cli"` or as its URL.
Users of macOS and Linux then install your CLI with a single command, and run it again to update it:

```bash
curl -fsSL https://github.com/acme/my-cli/releases/latest/download/install.sh | sh
```

The script downloads the archive for their system from the latest release and checks it against `SHA256SUMS`. It
puts the binary into `~/.local/bin`, like `crew install` does, and signs it on macOS. It never replaces a file there
that crew did not create.

### Arguments & Options

Simply export a function as default, either as `function` or as arrow function. The first parameter receives the
command-line arguments, and the properties of the second parameter become the options.

`crew` reads both with the TypeScript type checker, so you can declare them inline, as a type alias, as an interface
or with a type imported from another file. Arguments and options are coerced to the declared types:

| Declared type               | Command line                            |
| --------------------------- | --------------------------------------- |
| `string`                    | `greet Alice`                           |
| `number`                    | `wait 5`, `wait 1.5`                    |
| `boolean`                   | `toggle true` (also `1`, `on`, `yes`)   |
| `string[]`, `number[]`      | `add 1 2 3`                             |
| `...values: number[]`       | `add 1 2 3`, each value as one argument |
| `[string, number]` (tuple)  | `move north 3`                          |
| `"dev" \| "prod"`, `1 \| 2` | `deploy prod`, only these values        |
| optional (`name?: string`)  | the argument may be left out            |

A value that does not fit its type stops the CLI before the command runs, like `wait soon`:

```
error: command-argument value 'soon' is invalid for argument 'seconds'. Expected a number.
```

Booleans are `true`, `1`, `on`, `yes` or `false`, `0`, `off`, `no`. Options of type `boolean` are flags without a value.
Array options, such as `tags?: string[]`, take one value each time you give them: `--tags api --tags v2` passes
`["api", "v2"]`.
Literal types, their unions and string enums allow only their own values, and the help lists them for options:
`--env <value>  Target (choices: "dev", "prod")`.

`src/greet.ts`:

```typescript
type GreetOptions = {
    /**
     * Shout the greeting
     */
    loud?: boolean;

    /**
     * Name to greet
     */
    name?: string;
};

/**
 * Greets someone
 * @param greeting How to greet, like "Hello"
 */
// > my-cli greet hello --loud --name=World
export default function (greeting: string, options: GreetOptions) {
    const name = options.name || "stranger";

    if (options.loud) {
        console.log(`${greeting.toUpperCase()} ${name.toUpperCase()}!`);
    } else {
        console.log(`${greeting} ${name}.`);
    }
}
```

Try it out:

```bash
$ bunx crew dev greet hello --loud --name=World
HELLO WORLD!
```

### Shell Scripts

A `.sh` file becomes a command just like a `.ts` file. `src/db/backup.sh`:

```bash
#!/usr/bin/env bash
# Back up the database into a file.
#
# Usage: my-cli db backup [file]
pg_dump "$DATABASE_URL" > "${1:-backup.sql}"
```

```bash
my-cli db backup today.sql
```

- The first paragraph of the comment at the top becomes the help text, here "Back up the database into a file.".
  A blank `#` line ends it, so notes like the usage line stay out of the help.
- The script runs with `bash`, in the directory you call the CLI from.
- It receives everything after the command name unchanged, `--help` included, as `$1`, `$2`, …
- Its exit code becomes the exit code of the CLI.
- `crew build` embeds the script in the binary, so the binary runs without the source files. For the same reason,
  a script cannot `source` files next to it.

### Generated Help Text

`crew` automatically generates the help menu from your JSDoc comments, and from the header comments of shell scripts.
The JSDoc of the function describes the command, its `@param` tag the argument, and the JSDoc of each property of the
options the option:

```bash
$ ./my-cli greet --help
Usage: my-cli greet [options] <greeting>

Greets someone

Arguments:
  greeting        How to greet, like "Hello"

Options:
  --loud          Shout the greeting
  --name <value>  Name to greet
  -h, --help      display help for command
```

If `package.json` has a `version`, `crew` builds it into the CLI, and `my-cli --version` prints it. The top-level
command can then not declare an option `version` of its own.

### Errors

If a command throws, the CLI prints the error message and exits with code `1`:

```bash
$ ./my-cli deploy
error: Could not reach the server
```

Set `CREW_DEBUG` to also print the stack trace:

```bash
CREW_DEBUG=1 ./my-cli deploy
```
