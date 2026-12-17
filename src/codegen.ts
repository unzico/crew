import { BINARY_MARKER } from "./bin-dir";
import { isShellScript } from "./discover";
import type { CommandManifest } from "./manifest";

/**
 * Generates the source of the CLI entry point: the manifest as JSON and one loader per command module.
 * The loaders import literal paths, so `bun build --compile` bundles every module,
 * but a module is only evaluated when one of its commands runs. Shell scripts are embedded as text.
 * The first line marks the binary as built by crew.
 *
 * @param modules Absolute module paths, keyed like `CommandAction.module`.
 * @param runtimePath Absolute path of crew's runtime module.
 */
export function generateEntry(manifest: CommandManifest, modules: Record<string, string>, runtimePath: string) {
    const loaders = Object.entries(modules).map(([key, path]) => {
        const attributes = isShellScript(key) ? `, { with: { type: "text" } }` : "";
        return `    ${JSON.stringify(key)}: () => import(${JSON.stringify(path)}${attributes}),`;
    });

    return [
        `//! ${BINARY_MARKER}`,
        `import { main } from ${JSON.stringify(runtimePath)};`,
        "",
        `const manifest = ${JSON.stringify(manifest, null, 4)};`,
        "",
        "await main(manifest, {",
        ...loaders,
        "});",
        "",
    ].join("\n");
}
