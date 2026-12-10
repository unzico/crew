import { unlink } from "node:fs/promises";
import { analyzeCommandFile, type CommandMetadata } from "./analyze";
import { generateEntry } from "./codegen";
import type { ResolvedConfig } from "./config";
import { discoverCommandFiles } from "./discover";
import { CrewError } from "./errors";
import { createManifest } from "./manifest";

/** The runtime every generated CLI runs on: `src/runtime.ts`, or `dist/runtime.js` once crew is built. */
const RUNTIME_PATH = Bun.resolveSync("./runtime", import.meta.dir);

/** A command file in the commands directory, with the metadata read from it. */
type CommandFile = {
    /** Path relative to the commands directory, e.g. `db/migrate.ts`. */
    file: string;
    /** Absolute path. */
    fullPath: string;
    meta: CommandMetadata;
};

/**
 * Builds the CLI described by `config` into a standalone executable named after the CLI.
 * The temporary entry file and the executable are written to the project directory.
 */
export async function buildCli(config: ResolvedConfig) {
    const { commandsDir, name, projectDir } = config;
    const commandFiles = await readCommandFiles(commandsDir);
    const manifest = createManifest(name, commandFiles);
    const modules = Object.fromEntries(commandFiles.map(({ file, fullPath }) => [file, fullPath]));
    const generatedCode = generateEntry(manifest, modules, RUNTIME_PATH);

    const uniqueId = Math.random().toString(36).substring(2, 8);
    const tempFile = `${projectDir}/.crew-entry-${uniqueId}.ts`;
    await Bun.write(tempFile, generatedCode);

    try {
        const proc = Bun.spawn(["bun", "build", tempFile, "--compile", "--outfile", `${projectDir}/${name}`], {
            stdio: ["inherit", "inherit", "inherit"],
        });
        await proc.exited;

        if (proc.exitCode !== 0) {
            console.error(`Build failed with code ${proc.exitCode}`);
            throw new Error(`Build process exited with code ${proc.exitCode}`);
        }

        await signBinary(`${projectDir}/${name}`);
        console.log(`Successfully built ${name}`);
    } finally {
        // The entry file may already be gone; nothing to clean up then.
        await unlink(tempFile).catch(() => {});
    }
}

async function readCommandFiles(commandsDir: string): Promise<CommandFile[]> {
    let files: string[];

    try {
        files = await discoverCommandFiles(commandsDir);
    } catch (e) {
        throw new CrewError(`Error searching for files in ${commandsDir}:`, { cause: e });
    }

    if (files.length === 0) {
        console.warn(`Warning: No source files found in ${commandsDir}`);
    }

    const commandFiles: CommandFile[] = [];

    for (const file of files) {
        const fullPath = `${commandsDir}/${file}`;
        const meta = analyzeCommandFile(fullPath, await Bun.file(fullPath).text());
        commandFiles.push({ file, fullPath, meta });
    }

    return commandFiles;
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
