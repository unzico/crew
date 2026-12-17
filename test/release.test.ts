import { describe, it, expect, beforeAll, afterAll } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const CREW_CLI_PATH = join(import.meta.dir, "../dist/cli.js");

async function run(command: string[], cwd?: string) {
    const proc = Bun.spawn(command, { cwd, stdio: ["ignore", "pipe", "pipe"] });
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

        result = await run(["bun", CREW_CLI_PATH, "release", "--target", host, "windows-x64"], fixtureDir);
        // The first release on a machine downloads the Windows runtime.
    }, 120_000);

    afterAll(() => {
        rmSync(join(fixtureDir, "dist"), { recursive: true, force: true });
    });

    it("writes an archive per target, the Windows binary and their checksums, and nothing else", () => {
        expect(result.exitCode).toBe(0);
        expect(readdirSync(releaseDir).sort()).toEqual(["SHA256SUMS", archive, windowsBinary]);
        expect(existsSync(join(fixtureDir, ".crew"))).toBe(false);
    });

    it("lists the checksums the way sha256sum does", async () => {
        const checksums = await Bun.file(join(releaseDir, "SHA256SUMS")).text();
        const lines = [archive, windowsBinary].map(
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
});
