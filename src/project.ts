import { analyzeCommandFiles } from "./analyze";
import type { ResolvedConfig } from "./config";
import { discoverCommandFiles, isShellScript } from "./discover";
import { CrewError } from "./errors";
import { createManifest, type AnalyzedFile, type CommandManifest } from "./manifest";
import { toKebabCase } from "./naming";
import { readScriptDescription } from "./script";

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
        await Promise.all(
            files.map(async (file): Promise<AnalyzedFile> => {
                const path = modules[file]!;
                return isShellScript(file)
                    ? { kind: "script", file, description: readScriptDescription(await Bun.file(path).text()) }
                    : { kind: "module", file, meta: metadata.get(path)! };
            }),
        ),
    );

    if (config.version) {
        assertNoVersionOption(manifest);
        manifest.version = config.version;
    }

    return { manifest, modules };
}

/** Once the CLI has a version, `--version` prints it, so the root command must not declare such an option itself. */
function assertNoVersionOption(root: CommandManifest) {
    const { action } = root;
    if (action?.kind === "function" && action.options.some((option) => toKebabCase(option.name) === "version")) {
        throw new CrewError(
            `Error: ${action.module} declares an option --version, but crew adds --version to print the version ` +
                `from package.json.\nRename the option.`,
        );
    }
}
