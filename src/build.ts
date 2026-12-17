import { mkdir, rmdir, unlink } from "node:fs/promises";
import { join } from "node:path";
import { generateEntry } from "./codegen";
import type { ResolvedConfig } from "./config";
import { readCliSource } from "./project";

/** The runtime every generated CLI runs on: `src/runtime.ts`, or `dist/runtime.js` once crew is built. */
const RUNTIME_PATH = Bun.resolveSync("./runtime", import.meta.dir);

/** Directory in the project root for files that only exist during a build. */
const TEMP_DIR = ".crew";

/**
 * Builds the CLI described by `config` into a standalone executable named after the CLI,
 * in the project root, and returns its path. The generated entry file only exists in `.crew/` while the build runs.
 */
export async function buildCli(config: ResolvedConfig): Promise<string> {
    const { name, projectDir } = config;
    const { manifest, modules } = await readCliSource(config);
    const generatedCode = generateEntry(manifest, modules, RUNTIME_PATH);

    const tempDir = join(projectDir, TEMP_DIR);
    const tempFile = join(tempDir, `entry-${Math.random().toString(36).substring(2, 8)}.ts`);
    const binary = join(projectDir, name);
    await mkdir(tempDir, { recursive: true });
    await Bun.write(tempFile, generatedCode);

    try {
        const proc = Bun.spawn(["bun", "build", tempFile, "--compile", "--outfile", binary], {
            stdio: ["inherit", "inherit", "inherit"],
        });
        await proc.exited;

        if (proc.exitCode !== 0) {
            console.error(`Build failed with code ${proc.exitCode}`);
            throw new Error(`Build process exited with code ${proc.exitCode}`);
        }

        await signBinary(binary);
        console.log(`Successfully built ${name}`);
        return binary;
    } finally {
        // Nothing to clean up if the file is already gone; keep .crew/ if something else is in it.
        await unlink(tempFile).catch(() => {});
        await rmdir(tempDir).catch(() => {});
    }
}

/**
 * Re-signs the binary with an ad-hoc signature on macOS.
 * Recent macOS versions kill binaries that only carry the linker signature `bun build --compile` produces.
 */
async function signBinary(binaryPath: string) {
    if (process.platform !== "darwin") return;

    const proc = Bun.spawn(["codesign", "--force", "--sign", "-", binaryPath], {
        stdio: ["ignore", "ignore", "pipe"],
    });
    const stderr = await new Response(proc.stderr).text();
    await proc.exited;

    if (proc.exitCode !== 0) {
        throw new Error(`Signing ${binaryPath} failed: ${stderr.trim()}`);
    }
}
