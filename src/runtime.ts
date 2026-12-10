import { Command } from "commander";
import type { ValueType } from "./analyze";
import type { ArgumentSpec, CommandAction, CommandManifest, OptionSpec } from "./manifest";
import { toKebabCase } from "./naming";

/** Loads the command modules on demand, keyed like `CommandAction.module`. */
export type ModuleLoaders = Record<string, () => Promise<Record<string, unknown>>>;

/**
 * Entry point of every generated CLI: runs it, and reports a failing command
 * as a single `error:` line on stderr with exit code 1, like commander's own usage errors.
 * With the environment variable `CREW_DEBUG` set, the stack trace follows.
 */
export async function main(manifest: CommandManifest, loaders: ModuleLoaders, argv: string[] = process.argv) {
    try {
        await run(manifest, loaders, argv);
    } catch (error) {
        console.error(`error: ${error instanceof Error ? error.message : String(error)}`);
        if (process.env.CREW_DEBUG && error instanceof Error && error.stack) {
            console.error(error.stack);
        }
        process.exitCode = 1;
    }
}

/**
 * Runs the CLI described by `manifest` and resolves once the invoked command has finished.
 * Only the module of the command that is invoked is loaded. This module is bundled into every generated CLI.
 */
export async function run(manifest: CommandManifest, loaders: ModuleLoaders, argv: string[] = process.argv) {
    const program = new Command();
    program.name(manifest.name);
    configureCommand(program, manifest, loaders);
    await program.parseAsync(argv);
}

function configureCommand(command: Command, manifest: CommandManifest, loaders: ModuleLoaders) {
    if (manifest.description) {
        command.description(manifest.description);
    }

    if (manifest.action) {
        configureAction(command, manifest.action, loaders);
    }

    for (const subcommand of manifest.subcommands) {
        configureCommand(command.command(subcommand.name), subcommand, loaders);
    }
}

function configureAction(command: Command, action: CommandAction, loaders: ModuleLoaders) {
    command.argument(argumentSyntax(action.argument));

    for (const option of action.options) {
        command.option(optionSyntax(option), option.description);
    }

    command.action(async (args: string | string[] | undefined, options: Record<string, unknown>) => {
        const load = loaders[action.module];
        if (!load) throw new Error(`No module loader for ${action.module}`);

        const handler = (await load()).default;
        if (typeof handler !== "function") {
            throw new Error(`The default export of ${action.module} is not a function`);
        }

        coerceOptions(options, action.options);
        await handler.call({ options }, coerceArgument(args, action.argument), options);
    });
}

/** Lists and tuples take any number of values; a single value is required unless its parameter is optional. */
function argumentSyntax(argument: ArgumentSpec | undefined) {
    if (!argument || argument.type === "array" || argument.type === "tuple") {
        return "[args...]";
    }
    return argument.isRequired ? `<${argument.name}>` : `[${argument.name}]`;
}

function optionSyntax(option: OptionSpec) {
    const flag = `--${toKebabCase(option.name)}`;
    return option.type === "boolean" ? flag : `${flag} <value>`;
}

function coerceArgument(args: string | string[] | undefined, argument: ArgumentSpec | undefined) {
    if (!argument || args === undefined) return args;

    if (Array.isArray(args)) {
        if (argument.type === "array") {
            return args.map((value) => coerceValue(value, argument.elementType ?? "string"));
        }
        if (argument.type === "tuple") {
            return args.map((value, i) => coerceValue(value, argument.tupleTypes[i] ?? "string"));
        }
        return args;
    }

    if (argument.type === "array" || argument.type === "tuple") return args;
    return coerceValue(args, argument.type);
}

/** Commander already turns boolean options into booleans; only numbers need converting. */
function coerceOptions(options: Record<string, unknown>, specs: OptionSpec[]) {
    for (const spec of specs) {
        if (spec.type === "number" && options[spec.name] !== undefined) {
            options[spec.name] = Number(options[spec.name]);
        }
    }
}

function coerceValue(value: string, type: ValueType) {
    if (type === "number") return Number(value);
    if (type === "boolean") return value === "true" || value === "1" || value === "on";
    return value;
}
