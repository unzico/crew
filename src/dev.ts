import type { ResolvedConfig } from "./config";
import { isShellScript } from "./discover";
import { readCliSource } from "./project";
import { main, type ModuleLoaders } from "./runtime";

/**
 * Runs the CLI described by `config` straight from its source files, with `args` as its command line.
 * Nothing is compiled, so every run sees the current state of the command files.
 */
export async function runDev(config: ResolvedConfig, args: string[]) {
    const { manifest, modules } = await readCliSource(config);
    const loaders: ModuleLoaders = Object.fromEntries(
        Object.entries(modules).map(([key, path]) => [
            key,
            () => (isShellScript(key) ? import(path, { with: { type: "text" } }) : import(path)),
        ]),
    );

    await main(manifest, loaders, [process.execPath, manifest.name, ...args]);
}
