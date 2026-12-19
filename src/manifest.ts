import type { ArgumentMetadata, CommandMetadata, OptionMetadata } from "./analyze";
import { withoutExtension } from "./discover";
import { CrewError } from "./errors";
import { toKebabCase } from "./naming";

/** Positional arguments of a command, as declared by the first parameter of its function. */
export type ArgumentSpec = ArgumentMetadata;

/** One option of a command, as declared by a property of the second parameter of its function. */
export type OptionSpec = OptionMetadata;

/** What runs a command. */
export type CommandAction = FunctionAction | ScriptAction;

/** A module whose default export runs the command, and the arguments and options it accepts. */
export type FunctionAction = {
    kind: "function";
    /** Key of the module in the loaders passed to the runtime. */
    module: string;
    argument?: ArgumentSpec;
    options: OptionSpec[];
};

/** A shell script that runs the command with `bash`. It receives all arguments unchanged. */
export type ScriptAction = {
    kind: "script";
    /** Key of the script in the loaders passed to the runtime; its module's default export is the script's text. */
    module: string;
};

/** A command and its subcommands. Plain data, so it can be embedded in the generated entry as JSON. */
export type CommandManifest = {
    name: string;
    /** The version that `--version` prints. Only the root command has one. */
    version?: string;
    description?: string;
    /** Missing for commands that only group subcommands, such as directories without `index.ts`. */
    action?: CommandAction;
    subcommands: CommandManifest[];
};

/** A command file and what crew read from it. */
export type AnalyzedFile = {
    /** Path relative to the base directory, e.g. `db/migrate.ts`. Used as module key. */
    file: string;
} & (
    | { kind: "module"; meta: CommandMetadata }
    /** `description` comes from the script's header comment. */
    | { kind: "script"; description?: string }
);

/**
 * Builds the command tree from the files of the base directory, in the order given:
 * directories become command groups, `index` files configure their directory's command,
 * and every other file becomes a command. A module's default export runs its command,
 * other exports are ignored; a shell script runs as a whole.
 *
 * @throws {CrewError} if two files or directories define the same command,
 * if a file or directory name is no valid command name, or if a file has no default export.
 */
export function createManifest(name: string, files: AnalyzedFile[]): CommandManifest {
    const root: CommandManifest = { name, subcommands: [] };
    const directories = new Map<string, CommandManifest>([["", root]]);
    /** What defined each command, to explain conflicts. */
    const sources = new Map<CommandManifest, string>();
    /** Each command's path below the root, e.g. `db migrate`. */
    const paths = new Map<CommandManifest, string>([[root, ""]]);

    const conflict = (command: CommandManifest, first: string | undefined, second: string) =>
        new CrewError(
            `Error: The command "${[name, paths.get(command)].filter(Boolean).join(" ")}" is defined twice, ` +
                `by ${first} and by ${second}.\nRename one of them, or prefix it with "_" to exclude it.`,
        );

    const addSubcommand = (parent: CommandManifest, subcommandName: string, source: string) => {
        const path = [paths.get(parent), subcommandName].filter(Boolean).join(" ");
        const existing = parent.subcommands.find((c) => c.name === subcommandName);
        if (existing) throw conflict(existing, sources.get(existing), source);

        const subcommand: CommandManifest = { name: subcommandName, subcommands: [] };
        parent.subcommands.push(subcommand);
        sources.set(subcommand, source);
        paths.set(subcommand, path);
        return subcommand;
    };

    const setAction = (command: CommandManifest, action: CommandAction, description?: string) => {
        const source = action.module;
        if (command.action) throw conflict(command, command.action.module, source);

        command.action = action;
        command.description = description;
        sources.set(command, source);
    };

    for (const analyzed of files) {
        const { file } = analyzed;
        const parts = withoutExtension(file).split("/");
        assertValidNames(file, parts);
        const action = createAction(analyzed);
        const fileName = parts.pop()!;

        let command = root;
        let path = "";
        for (const directory of parts) {
            path = path ? `${path}/${directory}` : directory;
            let group = directories.get(path);
            if (!group) {
                group = addSubcommand(command, toKebabCase(directory), `the directory ${path}/`);
                directories.set(path, group);
            }
            command = group;
        }

        if (fileName !== "index") {
            command = addSubcommand(command, toKebabCase(fileName), file);
        }

        setAction(command, action, analyzed.kind === "module" ? analyzed.meta.description : analyzed.description);
    }

    return root;
}

function createAction(analyzed: AnalyzedFile): CommandAction {
    const { file } = analyzed;
    if (analyzed.kind === "script") {
        return { kind: "script", module: file };
    }

    const { meta } = analyzed;
    if (!meta.hasDefault) {
        throw new CrewError(
            `Error: ${file} has no default export, so it is no command.\n` +
                'Export the command function as default, or prefix the file with "_" to exclude it.',
        );
    }
    return { kind: "function", module: file, argument: meta.argument, options: meta.options };
}

/** Names must start with a letter or digit and may contain letters, digits, `-` and `_`. */
const VALID_NAME = /^[a-zA-Z0-9][a-zA-Z0-9_-]*$/;

function assertValidNames(file: string, names: string[]) {
    const invalid = names.find((name) => !VALID_NAME.test(name));
    if (invalid !== undefined) {
        throw new CrewError(
            `Error: "${invalid}" in ${file} is not a valid command name. ` +
                'Use letters, digits, "-" and "_" only.\nRename it, or prefix it with "_" to exclude it.',
        );
    }
}
