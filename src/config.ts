import { stat } from "node:fs/promises";
import { dirname, join, relative, resolve } from "node:path";
import { CrewError } from "./errors";
import type { Config } from "./index";

/** Name of the optional configuration file in the project root. */
export const CONFIG_FILE = "crew.config.ts";

/** The configuration a build runs with. */
export type ResolvedConfig = {
    /** Name of the CLI and of its binary. */
    name: string;
    /** Absolute path of the project root. */
    projectDir: string;
    /** Absolute path of the directory that holds the command files. */
    commandsDir: string;
    /** The GitHub repository of the CLI as `owner/name`, from `repository` in package.json. */
    repository?: string;
    /** The version of the CLI, from `version` in package.json. */
    version?: string;
};

/** Binary names must start with a letter or digit and may contain letters, digits, `.`, `-` and `_`. */
const VALID_NAME = /^[a-zA-Z0-9][a-zA-Z0-9._-]*$/;

/**
 * Finds the project root: the closest directory, starting at `dir` and going up,
 * that contains `crew.config.ts` or `package.json`. Falls back to `dir`.
 */
export async function findProjectDir(dir: string): Promise<string> {
    for (let current = resolve(dir); ; current = dirname(current)) {
        for (const marker of [CONFIG_FILE, "package.json"]) {
            if (await Bun.file(join(current, marker)).exists()) return current;
        }
        if (dirname(current) === current) return resolve(dir);
    }
}

/**
 * Resolves the configuration of the project in `projectDir` from its optional `crew.config.ts`,
 * falling back to the `name` in `package.json` and to `src` as commands directory.
 */
export async function resolveConfig(projectDir: string): Promise<ResolvedConfig> {
    const config = await loadConfigFile(projectDir);
    const packageJson = await readPackageJson(projectDir);

    const name = config.name ?? packageName(packageJson.name);
    if (!name) {
        throw new CrewError(`Error: The CLI has no name. Set "name" in package.json or in ${CONFIG_FILE}.`);
    }
    if (!VALID_NAME.test(name)) {
        throw new CrewError(`Error: "${name}" is not a valid CLI name. Use letters, digits, ".", "-" and "_" only.`);
    }

    const commandsDir = resolve(projectDir, config.commandsDir ?? "src");
    if (!(await isDirectory(commandsDir))) {
        throw new CrewError(
            `Error: The commands directory ${relative(projectDir, commandsDir) || "."} does not exist.\n` +
                `Create it, or set "commandsDir" in ${CONFIG_FILE}.`,
        );
    }

    return {
        name,
        projectDir,
        commandsDir,
        repository: githubRepository(packageJson.repository),
        version: typeof packageJson.version === "string" ? packageJson.version : undefined,
    };
}

async function loadConfigFile(projectDir: string): Promise<Config> {
    const path = join(projectDir, CONFIG_FILE);
    if (!(await Bun.file(path).exists())) return {};

    let config: unknown;
    try {
        config = (await import(path)).default;
    } catch (e) {
        throw new CrewError(`Error: Could not load ${CONFIG_FILE}.`, { cause: e });
    }

    if (typeof config !== "object" || config === null) {
        throw new CrewError(
            `Error: ${CONFIG_FILE} must export its configuration as default: export default defineConfig({ ... })`,
        );
    }

    for (const key of ["name", "commandsDir"] as const) {
        const value = (config as Record<string, unknown>)[key];
        if (value !== undefined && typeof value !== "string") {
            throw new CrewError(`Error: "${key}" in ${CONFIG_FILE} must be a string.`);
        }
    }

    return config as Config;
}

async function readPackageJson(
    projectDir: string,
): Promise<{ name?: unknown; repository?: unknown; version?: unknown }> {
    const file = Bun.file(join(projectDir, "package.json"));
    return (await file.exists()) ? await file.json() : {};
}

/** The package name without its npm scope: `@acme/tool` becomes `tool`. */
function packageName(name: unknown) {
    return typeof name === "string" ? name.replace(/^@[^/]+\//, "") : undefined;
}

/**
 * The GitHub repository named by `repository` in package.json, as `owner/name`. It may be given as a string,
 * such as `owner/name`, `github:owner/name` or a GitHub URL, or as an object with such a `url`.
 */
export function githubRepository(repository: unknown): string | undefined {
    const url =
        typeof repository === "object" && repository !== null && "url" in repository ? repository.url : repository;
    if (typeof url !== "string") return undefined;

    const match =
        /^(?:github:)?([\w.-]+)\/([\w.-]+)$/.exec(url) ??
        /(?:^|[/@.])github\.com[/:]([\w.-]+)\/([\w.-]+?)\/?$/.exec(url);
    return match ? `${match[1]}/${match[2]!.replace(/\.git$/, "")}` : undefined;
}

async function isDirectory(path: string) {
    return stat(path).then(
        (stats) => stats.isDirectory(),
        () => false,
    );
}
