import { chmod, copyFile, mkdir, rename, unlink } from "node:fs/promises";
import { join } from "node:path";
import {
    assertReplaceable,
    assertSupportedPlatform,
    binDir,
    notCreatedByCrew,
    occupantOf,
    warnIfNotOnPath,
} from "./bin-dir";
import { buildCli } from "./build";
import type { ResolvedConfig } from "./config";
import { CrewError } from "./errors";

/**
 * Builds the CLI and copies the binary into `~/.local/bin`, so it can be called by its name from anywhere.
 * Replaces what crew put there before, such as a launcher from `crew link`, but never a file crew did not write.
 */
export async function installCli(config: ResolvedConfig) {
    assertSupportedPlatform("install");

    const target = join(binDir(), config.name);
    await assertReplaceable(target);
    const binary = (await buildCli(config))[0]!;

    // Copy next to the target, then rename: the swap is atomic, so a shell never finds a half-copied binary,
    // and a copy of the CLI that is still running keeps its own file.
    const temp = `${target}.crew-${process.pid}`;
    await mkdir(binDir(), { recursive: true });
    try {
        await copyFile(binary, temp);
        await chmod(temp, 0o755);
        await rename(temp, target);
    } finally {
        await unlink(temp).catch(() => {});
    }

    console.log(`Installed ${config.name} to ${target}`);
    warnIfNotOnPath(config.name);
}

/** Removes the binary `crew install` put into `~/.local/bin`. */
export async function uninstallCli(config: ResolvedConfig) {
    const target = join(binDir(), config.name);

    switch (await occupantOf(target)) {
        case "none":
            console.log(`${config.name} is not installed.`);
            return;
        case "launcher":
            throw new CrewError(`Error: ${target} is linked, not installed.\nRemove it with crew unlink.`);
        case "foreign":
            throw notCreatedByCrew(target);
        case "binary":
            await unlink(target);
            console.log(`Uninstalled ${config.name}`);
    }
}
