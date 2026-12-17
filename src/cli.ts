#!/usr/bin/env bun
import { Command } from "commander";
import { buildCli } from "./build";
import { findProjectDir, resolveConfig, type ResolvedConfig } from "./config";
import { runDev } from "./dev";
import { CrewError } from "./errors";
import { installCli, uninstallCli } from "./install";
import { linkCli, unlinkCli } from "./link";
import { releaseCli } from "./release";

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
    .option("--target <targets...>", "build for other platforms, e.g. linux-x64 darwin-arm64 windows-x64")
    .action(async ({ target }: { target?: string[] }) => {
        await withProject((config) => buildCli(config, target));
    });

program
    .command("release")
    .description("Build the CLI for all platforms into dist/release, ready to upload as a release")
    .option("--target <targets...>", "build only for these platforms, e.g. linux-x64 darwin-arm64")
    .action(async ({ target }: { target?: string[] }) => {
        await withProject((config) => releaseCli(config, target));
    });

program
    .command("link")
    .description("Make the CLI callable by its name, running from source")
    .action(async () => {
        await withProject(linkCli);
    });

program
    .command("unlink")
    .description("Remove what crew link created")
    .action(async () => {
        await withProject(unlinkCli);
    });

program
    .command("install")
    .description("Build the CLI and make the binary callable by its name")
    .action(async () => {
        await withProject(installCli);
    });

program
    .command("uninstall")
    .description("Remove what crew install installed")
    .action(async () => {
        await withProject(uninstallCli);
    });

program.parse(process.argv);

/**
 * Runs `task` for the project around the working directory, or around `--project`.
 * Expected failures are printed and end the process.
 */
async function withProject(task: (config: ResolvedConfig) => Promise<unknown>) {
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
