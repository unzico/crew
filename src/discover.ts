/**
 * Finds the command files in `commandsDir`, as sorted paths relative to it.
 *
 * Skipped are files and directories whose name starts with `_` or `.`, everything inside `node_modules`,
 * and files with a second extension, such as tests (`.test.ts`), type declarations (`.d.ts`)
 * and configuration (`.config.ts`).
 */
export async function discoverCommandFiles(commandsDir: string): Promise<string[]> {
    const files: string[] = [];
    const glob = new Bun.Glob("**/*.{ts,js}");

    for await (const file of glob.scan({ cwd: commandsDir, dot: false })) {
        if (isCommandFile(file)) {
            files.push(file);
        }
    }

    return files.sort();
}

function isCommandFile(file: string) {
    const segments = file.split("/");

    if (segments.some((segment) => segment.startsWith("_") || segment === "node_modules")) {
        return false;
    }

    const fileName = segments[segments.length - 1]!;
    return !fileName.replace(/\.(ts|js)$/, "").includes(".");
}
