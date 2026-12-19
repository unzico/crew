import { Argument, Command, InvalidArgumentError, Option } from "commander";
import type { ValueType } from "./analyze";
import type { ArgumentSpec, CommandManifest, FunctionAction, OptionSpec, ScriptAction } from "./manifest";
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
    if (manifest.version) program.version(manifest.version, "--version");
    configureCommand(program, manifest, loaders);
    await program.parseAsync(argv);
}

function configureCommand(command: Command, manifest: CommandManifest, loaders: ModuleLoaders) {
    if (manifest.description) {
        command.description(manifest.description);
    }

    if (manifest.action?.kind === "function") {
        configureFunction(command, manifest.action, loaders);
    } else if (manifest.action?.kind === "script") {
        configureScript(command, manifest.action, loaders);
    }

    // Options before a subcommand belong to the parent; scripts need this to receive theirs unchanged.
    command.enablePositionalOptions();
    for (const subcommand of manifest.subcommands) {
        configureCommand(command.command(subcommand.name), subcommand, loaders);
    }
}

function configureFunction(command: Command, action: FunctionAction, loaders: ModuleLoaders) {
    command.addArgument(createArgument(action.argument));

    for (const option of action.options) {
        command.addOption(createOption(option));
    }

    command.action(async (argument: unknown, options: Record<string, unknown>) => {
        const handler = (await load(loaders, action.module)).default;
        if (typeof handler !== "function") {
            throw new Error(`The default export of ${action.module} is not a function`);
        }

        if (action.argument?.isRest && Array.isArray(argument)) {
            // Options would end up among the values, so a rest parameter only gets them as `this.options`.
            await handler.call({ options }, ...argument);
        } else {
            await handler.call({ options }, argument, options);
        }
    });
}

/**
 * A script receives everything after the command name unchanged, `--help` included,
 * and its exit code becomes the CLI's exit code.
 */
function configureScript(command: Command, action: ScriptAction, loaders: ModuleLoaders) {
    command.argument("[args...]").helpOption(false).allowUnknownOption().passThroughOptions();

    command.action(async (args: string[]) => {
        const script = (await load(loaders, action.module)).default;
        if (typeof script !== "string") throw new Error(`${action.module} was not loaded as text`);

        // `bash -c` sets $0 to the argument after the script, and $1, $2, … to the rest.
        const proc = Bun.spawn(["bash", "-c", script, action.module, ...args], {
            stdio: ["inherit", "inherit", "inherit"],
        });
        process.exitCode = await proc.exited;
    });
}

function load(loaders: ModuleLoaders, module: string) {
    const loader = loaders[module];
    if (!loader) throw new Error(`No module loader for ${module}`);
    return loader();
}

/**
 * The positional arguments, parsed into the declared types. Lists and tuples take any number of values;
 * a single value is required unless its parameter is optional. Without a parameter, all values are strings.
 */
function createArgument(spec: ArgumentSpec | undefined) {
    if (!spec) return new Argument("[args...]");

    if (spec.type === "array" || spec.type === "tuple") {
        const types = spec.type === "array" ? undefined : spec.tupleTypes;
        // Commander passes the values one at a time; each value's position picks its tuple element type.
        return withChoices(new Argument(`[${spec.name}...]`, spec.description), spec.choices).argParser(
            (value, previous: unknown[] | undefined = []) => [
                ...previous,
                parseValue(value, (types ? types[previous.length] : spec.elementType) ?? "string", spec.choices),
            ],
        );
    }

    const type = spec.type;
    const argument = withChoices(
        new Argument(spec.isRequired ? `<${spec.name}>` : `[${spec.name}]`, spec.description),
        spec.choices,
    );
    return argument.argParser((value) => parseValue(value, type, spec.choices));
}

/**
 * An option, parsed into its declared type. Boolean options are flags without a value; array options
 * are given once per value, so `--tag a --tag b` becomes `["a", "b"]`.
 */
function createOption(spec: OptionSpec) {
    const flag = `--${toKebabCase(spec.name)}`;
    if (spec.type === "boolean") return new Option(flag, spec.description);

    if (spec.type === "array") {
        const description = [spec.description, "(repeatable)"].filter(Boolean).join(" ");
        const option = withChoices(new Option(`${flag} <value>`, description), spec.choices);
        return option.argParser((value, previous: unknown[] = []) => [
            ...previous,
            parseValue(value, spec.elementType ?? "string", spec.choices),
        ]);
    }

    const type = spec.type;
    const option = withChoices(new Option(`${flag} <value>`, spec.description), spec.choices);
    return option.argParser((value) => parseValue(value, type, spec.choices));
}

/**
 * Lets commander list the allowed values in the help. Its own check is replaced by the parser set afterwards,
 * which checks them in `parseValue`.
 */
function withChoices<T extends Argument | Option>(target: T, choices: string[] | undefined): T {
    if (choices) target.choices(choices);
    return target;
}

const TRUE_VALUES = ["true", "1", "on", "yes"];
const FALSE_VALUES = ["false", "0", "off", "no"];

/**
 * Parses a value from the command line into `type`, allowing only `choices` if given. A value that does not
 * fit stops the CLI with commander's usage error, before the command runs.
 */
function parseValue(value: string, type: ValueType, choices?: string[]) {
    if (choices && !choices.includes(value)) {
        throw new InvalidArgumentError(`Allowed choices are ${choices.join(", ")}.`);
    }
    if (type === "number") {
        const number = Number(value);
        if (value.trim() === "" || !Number.isFinite(number)) throw new InvalidArgumentError("Expected a number.");
        return number;
    }
    if (type === "boolean") {
        if (TRUE_VALUES.includes(value)) return true;
        if (FALSE_VALUES.includes(value)) return false;
        throw new InvalidArgumentError("Expected true or false.");
    }
    return value;
}
