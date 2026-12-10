#!/usr/bin/env bun
import { Command } from "commander";
import { buildCli } from "./build";
import { findProjectDir, resolveConfig, type ResolvedConfig } from "./config";
import { runDev } from "./dev";
import { CrewError } from "./errors";

const program = new Command();

program
    .name("crew")
    .description("Build tool for crew applications")
    .option("--project <dir>", "use the project in <dir> instead of the current one")
    .enablePositionalOptions();

program
    .command("dev")
    .description("Run the CLI from source, passing all arguments to it")
    .argument("[args...]", "the command line of your CLI, e.g. `greet Ada --loud`")
    .helpOption(false)
    .allowUnknownOption()
    .passThroughOptions()
    .action(async (args: string[]) => {
        await withProject((config) => runDev(config, args));
    });

program
    .command("build")
    .description("Build the CLI into a standalone executable")
    .action(async () => {
        await withProject(buildCli);
    });

program.parse(process.argv);

/**
 * Runs `task` for the project around the working directory, or around `--project`.
 * Expected failures are printed and end the process.
 */
async function withProject(task: (config: ResolvedConfig) => Promise<void>) {
    const { project } = program.opts<{ project?: string }>();

    try {
        await task(await resolveConfig(await findProjectDir(project ?? process.cwd())));
    } catch (e) {
        if (!(e instanceof CrewError)) throw e;
        console.error(e.message);
        if (e.cause) console.error(e.cause);
        process.exit(1);
    }
}
