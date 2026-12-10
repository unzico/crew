import { analyzeCommandFiles } from "./analyze";
import type { ResolvedConfig } from "./config";
import { discoverCommandFiles, isShellScript } from "./discover";
import { CrewError } from "./errors";
import { createManifest, type CommandManifest } from "./manifest";

/** Everything needed to run a CLI: its command tree, and where the module of each command lives. */
export type CliSource = {
    manifest: CommandManifest;
    /** Absolute module paths, keyed like `CommandAction.module`. */
    modules: Record<string, string>;
};

/** Discovers and analyzes the command files of the project described by `config`. */
export async function readCliSource(config: ResolvedConfig): Promise<CliSource> {
    const { commandsDir, name } = config;
    let files: string[];

    try {
        files = await discoverCommandFiles(commandsDir);
    } catch (e) {
        throw new CrewError(`Error searching for files in ${commandsDir}:`, { cause: e });
    }

    if (files.length === 0) {
        console.warn(`Warning: No source files found in ${commandsDir}`);
    }

    const modules = Object.fromEntries(files.map((file) => [file, `${commandsDir}/${file}`]));
    const metadata = analyzeCommandFiles(files.filter((file) => !isShellScript(file)).map((file) => modules[file]!));
    const manifest = createManifest(
        name,
        files.map((file) => ({ file, meta: metadata.get(modules[file]!) })),
    );

    return { manifest, modules };
}
