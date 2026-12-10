import { CrewError } from "./errors";
import type { Config } from "./index";

/** Options of `crew build` and `crew watch` that configure the CLI without an entry file. */
export type BuildFlags = {
    baseDir?: string;
    name?: string;
};

/** The configuration a build runs with. */
export type ResolvedConfig = {
    /** Name of the CLI and of the binary file. */
    name: string;
    /** Absolute path of the directory that holds the command files. */
    baseDir: string;
    /** Absolute path of the entry file the configuration was read from, if any. It is never a command. */
    entryFile?: string;
};

/**
 * Resolves the build configuration either from an entry file or from flags (never both).
 * The base directory is relative to the entry file, or to `cwd` when flags are used.
 */
export async function resolveConfig(
    entry: string | undefined,
    flags: BuildFlags,
    cwd: string,
): Promise<ResolvedConfig> {
    if (entry && (flags.baseDir || flags.name)) {
        throw new CrewError(
            "Error: Cannot use flags (--baseDir, --name) when an entry file is provided.\n" +
                "Please either configure via the entry file OR use flags directly.",
        );
    }

    if (!entry) {
        return {
            name: flags.name || "cli",
            baseDir: resolveBaseDir(cwd, flags.baseDir || "src"),
        };
    }

    const entryPath = entry.startsWith("/") ? entry : `${cwd}/${entry}`;
    let config: Config | undefined;

    try {
        const module = await import(entryPath);
        config = module.default;
    } catch (e) {
        throw new CrewError(`Error loading entry file: ${entryPath}`, { cause: e });
    }

    if (!config || !config.baseDir) {
        throw new CrewError("Error: Default export with baseDir is required in the entry file.");
    }

    const entryDir = entryPath.substring(0, entryPath.lastIndexOf("/"));

    return {
        name: config.name || "cli",
        baseDir: resolveBaseDir(entryDir, config.baseDir),
        entryFile: entryPath,
    };
}

function resolveBaseDir(dir: string, baseDir: string) {
    return baseDir.startsWith("/") ? baseDir : `${dir}/${baseDir}`;
}
