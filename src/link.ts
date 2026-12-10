import { chmod, mkdir, realpath, unlink } from "node:fs/promises";
import { homedir } from "node:os";
import { delimiter, join } from "node:path";
import type { ResolvedConfig } from "./config";
import { CrewError } from "./errors";

/** First line after the shebang of every launcher `crew link` writes; tells them apart from other files. */
const MARKER = "# Created by `crew link`";

/** Where `crew link` puts launchers: the per-user directory for executables on macOS and Linux. */
export function binDir() {
    return join(homedir(), ".local", "bin");
}

/**
 * Puts a launcher named after the CLI into `~/.local/bin` that runs the project with `crew dev`,
 * so the CLI can be called by its name from anywhere and always runs the current source.
 * Replaces an earlier launcher of the same name, but never a file `crew link` did not write.
 */
export async function linkCli(config: ResolvedConfig) {
    if (process.platform === "win32") {
        throw new CrewError("Error: crew link is only available on macOS and Linux.");
    }

    const { name, projectDir } = config;
    const launcher = join(binDir(), name);
    await assertReplaceable(launcher);

    const crew = await realpath(Bun.main);
    const command = [process.execPath, crew, "--project", projectDir, "dev"].map(shellQuote).join(" ");
    const script = [
        "#!/bin/sh",
        `${MARKER} for ${projectDir}; remove it with \`crew unlink\`.`,
        `exec ${command} "$@"`,
        "",
    ].join("\n");

    await mkdir(binDir(), { recursive: true });
    await Bun.write(launcher, script);
    await chmod(launcher, 0o755);

    console.log(`Linked ${name} to ${projectDir}`);
    if (!isOnPath(binDir())) {
        console.warn(
            `\n${binDir()} is not on your PATH, so your shell won't find ${name} yet. Add this to your shell profile:\n` +
                `  export PATH="$HOME/.local/bin:$PATH"`,
        );
    }
}

/** Removes the launcher `crew link` wrote for the CLI. */
export async function unlinkCli(config: ResolvedConfig) {
    const launcher = join(binDir(), config.name);
    if (!(await Bun.file(launcher).exists())) {
        console.log(`${config.name} is not linked.`);
        return;
    }

    await assertReplaceable(launcher);
    await unlink(launcher);
    console.log(`Unlinked ${config.name}`);
}

async function assertReplaceable(launcher: string) {
    const file = Bun.file(launcher);
    if ((await file.exists()) && !(await file.text()).includes(MARKER)) {
        throw new CrewError(
            `Error: ${launcher} already exists and was not created by crew link.\n` +
                `Remove it yourself if you want to replace it.`,
        );
    }
}

function isOnPath(dir: string) {
    return (process.env.PATH ?? "").split(delimiter).includes(dir);
}

/** Quotes `value` for a POSIX shell. */
function shellQuote(value: string) {
    return `'${value.replaceAll("'", `'\\''`)}'`;
}
