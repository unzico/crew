import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { generateInstallScript } from "../src/install-script";

const CREW_CLI_PATH = join(import.meta.dir, "../dist/cli.js");

async function run(command: string[], { cwd, env }: { cwd?: string; env?: Record<string, string> } = {}) {
    const proc = Bun.spawn(command, { cwd, env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "pipe"] });
    const [output, errorOutput] = await Promise.all([
        new Response(proc.stdout).text(),
        new Response(proc.stderr).text(),
    ]);
    await proc.exited;
    return { exitCode: proc.exitCode, output, errorOutput };
}

async function sha256(file: string) {
    return new Bun.CryptoHasher("sha256").update(await Bun.file(file).arrayBuffer()).digest("hex");
}

describe("release command", () => {
    const fixtureDir = join(import.meta.dir, "fixtures/zero-config");
    const releaseDir = join(fixtureDir, "dist/release");
    const host = `${process.platform === "win32" ? "windows" : process.platform}-${process.arch}`;
    const archive = `zero-cli-${host}.tar.gz`;
    const windowsBinary = "zero-cli-windows-x64.exe";
    let result: Awaited<ReturnType<typeof run>>;

    beforeAll(async () => {
        // Left over from an earlier release, so it has to go.
        mkdirSync(releaseDir, { recursive: true });
        await Bun.write(join(releaseDir, "zero-cli-old.tar.gz"), "old");

        result = await run(["bun", CREW_CLI_PATH, "release", "--target", host, "windows-x64"], { cwd: fixtureDir });
        // The first release on a machine downloads the Windows runtime.
    }, 120_000);

    afterAll(() => {
        rmSync(join(fixtureDir, "dist"), { recursive: true, force: true });
    });

    it("writes an archive per target, the Windows binary, install.sh and their checksums, and nothing else", () => {
        expect(result.exitCode).toBe(0);
        expect(readdirSync(releaseDir).sort()).toEqual(["SHA256SUMS", "install.sh", archive, windowsBinary]);
        expect(existsSync(join(fixtureDir, ".crew"))).toBe(false);
    });

    it("lists the checksums the way sha256sum does", async () => {
        const checksums = await Bun.file(join(releaseDir, "SHA256SUMS")).text();
        const lines = [archive, windowsBinary, "install.sh"].map(
            async (file) => `${await sha256(join(releaseDir, file))}  ${file}\n`,
        );
        expect(checksums).toBe((await Promise.all(lines)).join(""));
    });

    it("packs the binary under the CLI's name, ready to run", async () => {
        const extractDir = mkdtempSync(join(tmpdir(), "crew-release-test-"));
        try {
            expect((await run(["tar", "-xzf", join(releaseDir, archive), "-C", extractDir])).exitCode).toBe(0);
            expect(readdirSync(extractDir)).toEqual(["zero-cli"]);

            const { exitCode, output } = await run([join(extractDir, "zero-cli"), "Ada"]);
            expect(exitCode).toBe(0);
            expect(output).toBe("Hello, Ada!\n");
        } finally {
            rmSync(extractDir, { recursive: true, force: true });
        }
    });

    it("builds a Windows executable", async () => {
        const header = Buffer.from(await Bun.file(join(releaseDir, windowsBinary)).slice(0, 2).arrayBuffer());
        expect(header.toString()).toBe("MZ");
    });

    it("writes an install.sh that downloads from the latest GitHub release", async () => {
        const downloadUrl = "https://github.com/acme/zero-cli/releases/latest/download";
        expect(await Bun.file(join(releaseDir, "install.sh")).text()).toBe(
            generateInstallScript("zero-cli", downloadUrl),
        );
        expect(result.output).toContain(`curl -fsSL ${downloadUrl}/install.sh | sh`);
    });

    it("writes no install.sh without a GitHub repository in package.json", async () => {
        const shellFixtureDir = join(import.meta.dir, "fixtures/shell");
        try {
            const { exitCode, output } = await run(["bun", CREW_CLI_PATH, "release", "--target", host], {
                cwd: shellFixtureDir,
            });
            expect(exitCode).toBe(0);
            expect(output).toContain('Note: Set "repository" in package.json');
            expect(readdirSync(join(shellFixtureDir, "dist/release")).sort()).toEqual([
                "SHA256SUMS",
                `shell-cli-${host}.tar.gz`,
            ]);
        } finally {
            rmSync(join(shellFixtureDir, "dist"), { recursive: true, force: true });
        }
        // Compiling and packing a release takes longer than Bun's default of 5 seconds on CI runners.
    }, 60_000);

    describe("install.sh", () => {
        /** Serves the release under `/release/`; `/tampered/` has wrong checksums, `/missing/` has nothing. */
        let server: ReturnType<typeof Bun.serve>;
        let home: string;
        const installed = () => join(home, ".local/bin/zero-cli");

        beforeAll(() => {
            server = Bun.serve({
                port: 0,
                async fetch(request) {
                    const [, variant, file = ""] = new URL(request.url).pathname.split("/");
                    if (variant === "tampered" && file === "SHA256SUMS") {
                        return new Response(`${"0".repeat(64)}  ${archive}\n`);
                    }
                    const path = join(releaseDir, file);
                    if (variant === "missing" || !(await Bun.file(path).exists())) {
                        return new Response("Not Found", { status: 404 });
                    }
                    return new Response(Bun.file(path));
                },
            });
        });

        afterAll(() => {
            server.stop(true);
        });

        beforeEach(() => {
            home = mkdtempSync(join(tmpdir(), "crew-install-sh-"));
        });

        afterEach(() => {
            rmSync(home, { recursive: true, force: true });
        });

        async function installSh(variant = "release") {
            const script = join(home, "install.sh");
            await Bun.write(script, generateInstallScript("zero-cli", `${server.url}${variant}`));
            return run(["sh", script], { env: { HOME: home } });
        }

        it("installs the binary for this system into ~/.local/bin", async () => {
            const { exitCode, output } = await installSh();
            expect(exitCode).toBe(0);
            expect(output).toContain(`Installed zero-cli to ${installed()}`);
            expect(output).toContain("is not on your PATH");

            expect((await run([installed(), "Ada"])).output).toBe("Hello, Ada!\n");
        });

        it("replaces a binary installed before, and only leaves the binary behind", async () => {
            expect((await installSh()).exitCode).toBe(0);
            expect((await installSh()).exitCode).toBe(0);
            expect(readdirSync(join(home, ".local/bin"))).toEqual(["zero-cli"]);
        });

        it("refuses to replace a file crew did not create", async () => {
            mkdirSync(join(home, ".local/bin"), { recursive: true });
            await Bun.write(installed(), "#!/bin/sh\necho mine\n");

            const { exitCode, errorOutput } = await installSh();
            expect(exitCode).toBe(1);
            expect(errorOutput).toBe(
                `error: ${installed()} already exists and was not created by crew.\n` +
                    "Remove it yourself if you want to replace it.\n",
            );
            expect(await Bun.file(installed()).text()).toBe("#!/bin/sh\necho mine\n");
        });

        it("stops when the checksum does not match", async () => {
            const { exitCode, errorOutput } = await installSh("tampered");
            expect(exitCode).toBe(1);
            expect(errorOutput).toBe(`error: The checksum of ${archive} does not match SHA256SUMS.\n`);
            expect(existsSync(installed())).toBe(false);
        });

        it("stops when the download fails", async () => {
            const { exitCode, errorOutput } = await installSh("missing");
            expect(exitCode).toBe(1);
            expect(errorOutput).toContain(`error: Could not download ${server.url}missing/${archive}.`);
            expect(existsSync(installed())).toBe(false);
        });
    });
});
