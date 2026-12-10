import { chmod, mkdir, realpath, unlink } from "node:fs/promises";
import { join } from "node:path";
import {
    LAUNCHER_MARKER,
    assertReplaceable,
    assertSupportedPlatform,
    binDir,
    notCreatedByCrew,
    occupantOf,
    warnIfNotOnPath,
} from "./bin-dir";
import type { ResolvedConfig } from "./config";
import { CrewError } from "./errors";

/**
 * Puts a launcher named after the CLI into `~/.local/bin` that runs the project with `crew dev`,
 * so the CLI can be called by its name from anywhere and always runs the current source.
 * Replaces what crew put there before, but never a file crew did not write.
 */
export async function linkCli(config: ResolvedConfig) {
    assertSupportedPlatform("link");

    const { name, projectDir } = config;
    const launcher = join(binDir(), name);
    await assertReplaceable(launcher);

    const crew = await realpath(Bun.main);
    const command = [process.execPath, crew, "--project", projectDir, "dev"].map(shellQuote).join(" ");
    const script = [
        "#!/bin/sh",
        `${LAUNCHER_MARKER} for ${projectDir}; remove it with \`crew unlink\`.`,
        `exec ${command} "$@"`,
        "",
    ].join("\n");

    await mkdir(binDir(), { recursive: true });
    await Bun.write(launcher, script);
    await chmod(launcher, 0o755);

    console.log(`Linked ${name} to ${projectDir}`);
    warnIfNotOnPath(name);
}

/** Removes the launcher `crew link` wrote for the CLI. */
export async function unlinkCli(config: ResolvedConfig) {
    const launcher = join(binDir(), config.name);

    switch (await occupantOf(launcher)) {
        case "none":
            console.log(`${config.name} is not linked.`);
            return;
        case "binary":
            throw new CrewError(`Error: ${launcher} is installed, not linked.\nRemove it with crew uninstall.`);
        case "foreign":
            throw notCreatedByCrew(launcher);
        case "launcher":
            await unlink(launcher);
            console.log(`Unlinked ${config.name}`);
    }
}

/** Quotes `value` for a POSIX shell. */
function shellQuote(value: string) {
    return `'${value.replaceAll("'", `'\\''`)}'`;
}
