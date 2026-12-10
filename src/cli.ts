#!/usr/bin/env bun
import { Command } from "commander";
import { buildCli } from "./build";
import { resolveConfig, type BuildFlags } from "./config";
import { CrewError } from "./errors";
import { watchAndBuild } from "./watch";

const program = new Command();

program.name("crew").description("Build tool for crew applications");

program
    .command("build [entry]")
    .description("Build the CLI into a standalone executable")
    .option("--baseDir <path>", "Base directory for source files")
    .option("--name <name>", "Name of the output CLI")
    .action(async (entry: string | undefined, flags: BuildFlags) => {
        await runBuild(entry, flags);
    });

program
    .command("watch <glob> [entry]")
    .description("Watch for changes and rebuild the CLI")
    .option("--baseDir <path>", "Base directory for source files")
    .option("--name <name>", "Name of the output CLI")
    .action(async (globPattern: string, entry: string | undefined, flags: BuildFlags) => {
        await watchAndBuild(globPattern, () => runBuild(entry, flags));
    });

program.parse(process.argv);

/** Resolves the configuration and builds; expected failures are printed and end the process. */
async function runBuild(entry: string | undefined, flags: BuildFlags) {
    const cwd = process.cwd();

    try {
        const config = await resolveConfig(entry, flags, cwd);
        await buildCli(config, cwd);
    } catch (e) {
        if (!(e instanceof CrewError)) throw e;
        console.error(e.message);
        if (e.cause) console.error(e.cause);
        process.exit(1);
    }
}
