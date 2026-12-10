/**
 * Finds the command files in `baseDir`, as sorted paths relative to it.
 * Files and directories starting with `_` and type declarations (`.d.ts`) are skipped.
 */
export async function discoverCommandFiles(baseDir: string): Promise<string[]> {
    const files: string[] = [];
    const glob = new Bun.Glob("**/*.{ts,js}");

    for await (const file of glob.scan({ cwd: baseDir })) {
        if (!file.startsWith("_") && !file.includes("/_") && !file.endsWith(".d.ts")) {
            files.push(file);
        }
    }

    return files.sort();
}
