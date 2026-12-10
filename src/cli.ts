#!/usr/bin/env bun
import { Command } from "commander";
import { buildCli } from "./build";
import { findProjectDir, resolveConfig } from "./config";
import { CrewError } from "./errors";
import { watchAndBuild } from "./watch";

const program = new Command();

program.name("crew").description("Build tool for crew applications");

program
    .command("build")
    .description("Build the CLI into a standalone executable")
    .action(async () => {
        await runBuild();
    });

program
    .command("watch <glob>")
    .description("Watch for changes and rebuild the CLI")
    .action(async (globPattern: string) => {
        await watchAndBuild(globPattern, runBuild);
    });

program.parse(process.argv);

/** Resolves the configuration and builds; expected failures are printed and end the process. */
async function runBuild() {
    try {
        const config = await resolveConfig(await findProjectDir(process.cwd()));
        await buildCli(config);
    } catch (e) {
        if (!(e instanceof CrewError)) throw e;
        console.error(e.message);
        if (e.cause) console.error(e.cause);
        process.exit(1);
    }
}
