import type { ArgumentMetadata, FlagMetadata } from "./analyze";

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
