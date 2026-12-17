import { homedir } from "node:os";
import { delimiter, join } from "node:path";
import { CrewError } from "./errors";

/** Marks a launcher written by `crew link`: the line after its shebang starts with it. */
export const LAUNCHER_MARKER = "# Created by `crew link`";

/** Marks a binary built by crew: the generated entry starts with it as a legal comment, which bundling keeps. */
export const BINARY_MARKER = "Built with crew";

/** What crew finds in the CLI's place in the bin directory. */
export type Occupant = "launcher" | "binary" | "foreign" | "none";

/**
 * The per-user directory for executables on macOS and Linux, where `crew link` and `crew install`
 * put the CLI under its name.
 */
export function binDir() {
    return join(homedir(), ".local", "bin");
}

/** Tells what is at `path`: a launcher from `crew link`, a binary built by crew, another file, or nothing. */
export async function occupantOf(path: string): Promise<Occupant> {
    const file = Bun.file(path);
    if (!(await file.exists())) return "none";

    const content = Buffer.from(await file.arrayBuffer());
    if (content.subarray(0, 2).toString() === "#!") {
        return content.includes(LAUNCHER_MARKER) ? "launcher" : "foreign";
    }
    return content.includes(BINARY_MARKER) ? "binary" : "foreign";
}

/** Stops unless `path` is free or holds something crew put there, which it may replace. */
export async function assertReplaceable(path: string) {
    if ((await occupantOf(path)) === "foreign") throw notCreatedByCrew(path);
}

export function notCreatedByCrew(path: string) {
    return new CrewError(
        `Error: ${path} already exists and was not created by crew.\n` +
            `Remove it yourself if you want to replace it.`,
    );
}

/** Explains how to put the bin directory on the PATH when it is not there yet. */
export function warnIfNotOnPath(name: string) {
    if ((process.env.PATH ?? "").split(delimiter).includes(binDir())) return;

    console.warn(
        `\n${binDir()} is not on your PATH, so your shell won't find ${name} yet. Add this to your shell profile:\n` +
            `  export PATH="$HOME/.local/bin:$PATH"`,
    );
}

/** The bin directory is only set up for macOS and Linux. */
export function assertSupportedPlatform(command: string) {
    if (process.platform === "win32") {
        throw new CrewError(`Error: crew ${command} is only available on macOS and Linux.`);
    }
}
