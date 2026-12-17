import { mkdir, rmdir, unlink } from "node:fs/promises";
import { basename, join } from "node:path";
import { generateEntry } from "./codegen";
import type { ResolvedConfig } from "./config";
import { CrewError } from "./errors";
import { readCliSource } from "./project";

/** The runtime every generated CLI runs on: `src/runtime.ts`, or `dist/runtime.js` once crew is built. */
const RUNTIME_PATH = Bun.resolveSync("./runtime", import.meta.dir);

/** Directory in the project root for files that only exist during a build. */
const TEMP_DIR = ".crew";

/**
 * Builds the CLI described by `config` into standalone executables in the project root and returns their paths.
 *
 * Without `targets`, it builds one binary for this machine, named after the CLI. Otherwise it builds one
 * binary per target, such as `linux-x64` or `darwin-arm64`, named `<name>-<target>` (plus `.exe` for Windows).
 * The generated entry file only exists in `.crew/` while the build runs.
 */
export async function buildCli(config: ResolvedConfig, targets: string[] = []): Promise<string[]> {
    const { name, projectDir } = config;
    const { manifest, modules } = await readCliSource(config);
    const generatedCode = generateEntry(manifest, modules, RUNTIME_PATH);

    const tempDir = join(projectDir, TEMP_DIR);
    const tempFile = join(tempDir, `entry-${Math.random().toString(36).substring(2, 8)}.ts`);
    await mkdir(tempDir, { recursive: true });
    await Bun.write(tempFile, generatedCode);

    try {
        const binaries: string[] = [];
        for (const target of targets.length > 0 ? targets.map(withoutBunPrefix) : [undefined]) {
            binaries.push(await compile(tempFile, join(projectDir, binaryName(name, target)), target));
        }
        return binaries;
    } finally {
        // Nothing to clean up if the file is already gone; keep .crew/ if something else is in it.
        await unlink(tempFile).catch(() => {});
        await rmdir(tempDir).catch(() => {});
    }
}

/** Compiles `entry` into `binary` for `target`, or for this machine without one. */
async function compile(entry: string, binary: string, target: string | undefined) {
    const targetArgs = target ? ["--target", `bun-${target}`] : [];
    const proc = Bun.spawn(["bun", "build", entry, "--compile", ...targetArgs, "--outfile", binary], {
        stdio: ["inherit", "inherit", "inherit"],
    });

    if ((await proc.exited) !== 0) {
        throw new CrewError(`Error: Building ${basename(binary)} failed, see the output of bun build above.`);
    }

    const targetPlatform = target?.split("-")[0] ?? process.platform;
    if (targetPlatform === "darwin") {
        await signBinary(binary);
    }

    console.log(`Successfully built ${basename(binary)}`);
    return binary;
}

/** Bun's own target names start with `bun-`; crew accepts them with or without. */
function withoutBunPrefix(target: string) {
    return target.startsWith("bun-") ? target.slice("bun-".length) : target;
}

function binaryName(name: string, target: string | undefined) {
    if (!target) return name;
    return target.startsWith("windows") ? `${name}-${target}.exe` : `${name}-${target}`;
}

/**
 * Re-signs the binary with an ad-hoc signature on macOS.
 * Recent macOS versions kill binaries that only carry the linker signature `bun build --compile` produces.
 */
async function signBinary(binaryPath: string) {
    if (process.platform !== "darwin") {
        const file = basename(binaryPath);
        console.warn(`Note: Sign ${file} on macOS before running it there: codesign --force --sign - ${file}`);
        return;
    }

    const proc = Bun.spawn(["codesign", "--force", "--sign", "-", binaryPath], {
        stdio: ["ignore", "ignore", "pipe"],
    });
    const stderr = await new Response(proc.stderr).text();
    await proc.exited;

    if (proc.exitCode !== 0) {
        throw new CrewError(`Error: Signing ${binaryPath} failed: ${stderr.trim()}`);
    }
}
