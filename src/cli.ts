#!/usr/bin/env bun
import { Command } from "commander";
import { watch } from "node:fs";
import { buildCli } from "./build";
import { resolveConfig, type BuildFlags } from "./config";
import { CrewError } from "./errors";

const program = new Command();

program.name("crew").description("Build tool for crew applications");

program
    .command("build [entry]")
    .description("Build the CLI into a standalone executable")
    .option("--baseDir <path>", "Base directory for source files")
    .option("--name <name>", "Name of the output CLI")
    .action(async (entryVal: string | undefined, options: BuildFlags) => {
        await runBuild(entryVal, options);
    });

program
    .command("watch <glob> [entry]")
    .description("Watch for changes and rebuild the CLI")
    .option("--baseDir <path>", "Base directory for source files")
    .option("--name <name>", "Name of the output CLI")
    .action(async (globPattern: string, entryVal: string | undefined, options: BuildFlags) => {
        // Initial build
        await runBuild(entryVal, options);

        console.log(`\nWatching for changes matching: ${globPattern}`);
        console.log("Press Ctrl+C to stop.\n");

        const glob = new Bun.Glob(globPattern);

        // Simple debounce to prevent double-builds
        let isBuilding = false;
        let pendingBuild = false;

        const triggerBuild = async () => {
            if (isBuilding) {
                pendingBuild = true;
                return;
            }

            isBuilding = true;
            console.log("Change detected, rebuilding...");
            try {
                await runBuild(entryVal, options);
            } catch (e) {
                console.error("Build failed:", e);
            } finally {
                isBuilding = false;
                if (pendingBuild) {
                    pendingBuild = false;
                    triggerBuild();
                }
            }
        };

        const debouncedBuild = debounce(triggerBuild, 200);

        const watcher = watch(process.cwd(), { recursive: true }, (_, filename) => {
            if (filename && glob.match(filename)) {
                debouncedBuild();
            }
        });

        const teardown = () => {
            console.log("\nStopping watch mode...");
            watcher.close();
            process.exit(0);
        };

        process.on("SIGINT", teardown);
        process.on("SIGTERM", teardown);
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

function debounce(func: Function, wait: number) {
    let timeout: Timer;

    return function (...args: any[]) {
        clearTimeout(timeout);
        timeout = setTimeout(() => func(...args), wait);
    };
}
