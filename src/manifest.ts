import type { ArgumentMetadata, CommandMetadata, FlagMetadata } from "./analyze";
import { CrewError } from "./errors";
import { toKebabCase } from "./naming";

/** Positional arguments of a command, as declared by the first parameter of its function. */
export type ArgumentSpec = Omit<ArgumentMetadata, "functionName">;

/** One option of a command, as declared by a property of the second parameter of its function. */
export type OptionSpec = Omit<FlagMetadata, "functionName">;

/** The exported function that runs a command, and the arguments and options it accepts. */
export type CommandAction = {
    /** Key of the module in the loaders passed to the runtime. */
    module: string;
    /** `"default"` or the name of a named export. */
    exportName: string;
    argument?: ArgumentSpec;
    options: OptionSpec[];
};

/** A command and its subcommands. Plain data, so it can be embedded in the generated entry as JSON. */
export type CommandManifest = {
    name: string;
    description?: string;
    /** Missing for commands that only group subcommands, such as directories without `index.ts`. */
    action?: CommandAction;
    subcommands: CommandManifest[];
};

/** A command file and the metadata read from it. */
export type AnalyzedFile = {
    /** Path relative to the base directory, e.g. `db/migrate.ts`. Used as module key. */
    file: string;
    meta: CommandMetadata;
};

/**
 * Builds the command tree from the files of the base directory, in the order given:
 * directories become command groups, `index` files configure their directory's command,
 * other files become commands, and named function exports become subcommands of their file's command.
 *
 * @throws {CrewError} if two files, directories or exports define the same command,
 * or if a file or directory name is no valid command name.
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

    const setAction = (command: CommandManifest, action: CommandAction, description: string | undefined) => {
        const source = describeSource(action);
        if (command.action) throw conflict(command, describeSource(command.action), source);

        command.action = action;
        command.description = description;
        sources.set(command, source);
    };

    for (const { file, meta } of files) {
        const parts = file.replace(/\.(ts|js)$/, "").split("/");
        assertValidNames(file, parts);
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

        if (meta.hasDefault) {
            setAction(command, createAction(file, "default", meta), meta.descriptions["default"]);
        }

        for (const exportName of meta.namedExports) {
            if (exportName.startsWith("_")) continue;

            const action = createAction(file, exportName, meta);
            const subcommand = addSubcommand(command, toKebabCase(exportName), describeSource(action));
            setAction(subcommand, action, meta.descriptions[exportName]);
        }
    }

    return root;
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

function describeSource(action: CommandAction) {
    return action.exportName === "default" ? action.module : `the export ${action.exportName} in ${action.module}`;
}

function createAction(file: string, exportName: string, meta: CommandMetadata): CommandAction {
    const argument = meta.arguments.find((a) => a.functionName === exportName);

    return {
        module: file,
        exportName,
        argument: argument && withoutFunctionName(argument),
        options: meta.flags.filter((f) => f.functionName === exportName).map(withoutFunctionName),
    };
}

function withoutFunctionName<T extends { functionName: string }>({ functionName, ...rest }: T) {
    return rest;
}
