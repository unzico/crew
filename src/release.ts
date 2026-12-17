import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { binaryName, compileCli, isWindowsTarget, withoutBunPrefix } from "./build";
import type { ResolvedConfig } from "./config";
import { CrewError } from "./errors";
import { generateInstallScript } from "./install-script";

/** The platforms `crew release` builds for unless it is given targets. */
export const RELEASE_TARGETS = ["darwin-arm64", "darwin-x64", "linux-arm64", "linux-x64", "windows-x64"];

/** Where `crew release` writes the release files, relative to the project root. */
export const RELEASE_DIR = join("dist", "release");

/** Name of the file that lists the SHA-256 checksum of every release file, as `sha256sum` writes it. */
export const CHECKSUMS_FILE = "SHA256SUMS";

/**
 * Builds the CLI for each target into `dist/release/`, ready to be uploaded as a release, and returns
 * the paths of the files. For each target, the release holds `<name>-<target>.tar.gz` with the binary
 * `<name>` in it; Windows gets the plain `<name>-<target>.exe` instead. When package.json names the
 * GitHub repository, `install.sh` installs the CLI from its latest release. `SHA256SUMS` lists the
 * checksums of all these files. Whatever `dist/release/` held before is removed.
 */
export async function releaseCli(config: ResolvedConfig, targets: string[] = RELEASE_TARGETS): Promise<string[]> {
    const { name, projectDir } = config;
    const releaseDir = join(projectDir, RELEASE_DIR);
    await rm(releaseDir, { recursive: true, force: true });
    await mkdir(releaseDir, { recursive: true });

    // Binaries are compiled outside the release, under the CLI's name, and only their archives go in.
    const stagingDir = await mkdtemp(join(tmpdir(), "crew-release-"));
    try {
        const builds = targets.map(withoutBunPrefix).map((target) => ({
            binary: isWindowsTarget(target)
                ? join(releaseDir, binaryName(name, target))
                : join(stagingDir, target, name),
            target,
        }));
        await compileCli(config, builds);

        const files: string[] = [];
        for (const { binary, target } of builds) {
            files.push(
                isWindowsTarget(target) ? binary : await pack(binary, join(releaseDir, `${name}-${target}.tar.gz`)),
            );
        }

        // GitHub serves the files of the latest release under this address.
        const downloadUrl = config.repository && `https://github.com/${config.repository}/releases/latest/download`;
        if (downloadUrl) {
            const script = join(releaseDir, "install.sh");
            await Bun.write(script, generateInstallScript(name, downloadUrl));
            files.push(script);
        }
        await writeChecksums(releaseDir, files);

        console.log(`Release files are in ${RELEASE_DIR}`);
        if (downloadUrl) {
            console.log(
                `Once you have uploaded them as a GitHub release, users install ${name} with:\n` +
                    `  curl -fsSL ${downloadUrl}/install.sh | sh`,
            );
        } else {
            console.log(`Note: Set "repository" in package.json to your GitHub repository to also get an install.sh.`);
        }
        return files;
    } finally {
        await rm(stagingDir, { recursive: true, force: true });
    }
}

/** Packs `binary` into the gzipped tarball `archive`, keeping its name and its executable bit. */
async function pack(binary: string, archive: string) {
    // macOS tar would add the extended attributes of the binary, which tar on Linux warns about.
    // A numeric owner keeps the user name of whoever builds the release out of the archive.
    const proc = Bun.spawn(
        ["tar", "--no-xattrs", "--numeric-owner", "-czf", archive, "-C", dirname(binary), basename(binary)],
        { stdio: ["ignore", "inherit", "inherit"] },
    );
    if ((await proc.exited) !== 0) {
        throw new CrewError(`Error: Packing ${basename(archive)} failed, see the output of tar above.`);
    }

    console.log(`Packed ${basename(archive)}`);
    return archive;
}

/** Writes the checksums of `files` to `SHA256SUMS` in `dir`, in the format `sha256sum --check` reads. */
async function writeChecksums(dir: string, files: string[]) {
    const lines: string[] = [];
    for (const file of files) {
        const hash = new Bun.CryptoHasher("sha256").update(await Bun.file(file).arrayBuffer()).digest("hex");
        lines.push(`${hash}  ${basename(file)}\n`);
    }
    await Bun.write(join(dir, CHECKSUMS_FILE), lines.join(""));
}
