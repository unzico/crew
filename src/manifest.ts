import type { ArgumentMetadata, CommandMetadata, FlagMetadata } from "./analyze";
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
 */
export function createManifest(name: string, files: AnalyzedFile[]): CommandManifest {
    const root: CommandManifest = { name, subcommands: [] };
    const directories = new Map<string, CommandManifest>([["", root]]);

    for (const { file, meta } of files) {
        const parts = file.replace(/\.(ts|js)$/, "").split("/");
        const fileName = parts.pop()!;

        let command = root;
        let path = "";
        for (const directory of parts) {
            path = path ? `${path}/${directory}` : directory;
            let group = directories.get(path);
            if (!group) {
                group = addSubcommand(command, toKebabCase(directory));
                directories.set(path, group);
            }
            command = group;
        }

        if (fileName !== "index") {
            command = addSubcommand(command, toKebabCase(fileName));
        }

        if (meta.hasDefault) {
            command.description = meta.descriptions["default"];
            command.action = createAction(file, "default", meta);
        }

        for (const exportName of meta.namedExports) {
            if (exportName.startsWith("_")) continue;

            const subcommandName = toKebabCase(exportName);
            const subcommand =
                command.subcommands.find((c) => c.name === subcommandName) ?? addSubcommand(command, subcommandName);
            subcommand.description = meta.descriptions[exportName];
            subcommand.action = createAction(file, exportName, meta);
        }
    }

    return root;
}

function addSubcommand(parent: CommandManifest, name: string): CommandManifest {
    const subcommand: CommandManifest = { name, subcommands: [] };
    parent.subcommands.push(subcommand);
    return subcommand;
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
