import { describe, it, expect, afterAll } from "bun:test";
import { existsSync, unlinkSync } from "node:fs";
import { join } from "node:path";

const CREW_CLI_PATH = join(import.meta.dir, "../dist/cli.js");

async function crewBuild(cwd: string) {
    const proc = Bun.spawn(["bun", CREW_CLI_PATH, "build"], { cwd, stdio: ["ignore", "ignore", "pipe"] });
    const errorOutput = await new Response(proc.stderr).text();
    await proc.exited;
    return { exitCode: proc.exitCode, errorOutput };
}

async function run(binary: string, ...args: string[]) {
    const proc = Bun.spawn([binary, ...args], { stdio: ["ignore", "pipe", "inherit"] });
    const output = await new Response(proc.stdout).text();
    await proc.exited;
    return { exitCode: proc.exitCode, output };
}

describe("build command", () => {
    const binaries: string[] = [];

    afterAll(() => {
        for (const binary of binaries) {
            if (existsSync(binary)) unlinkSync(binary);
        }
    });

    it("should build a CLI configured by crew.config.ts", async () => {
        const fixtureDir = join(import.meta.dir, "fixtures/base");
        const binary = join(fixtureDir, "test-cli");
        binaries.push(binary);

        expect((await crewBuild(fixtureDir)).exitCode).toBe(0);

        const { exitCode, output } = await run(binary, "Universe");
        expect(exitCode).toBe(0);
        expect(output.trim()).toBe("Hello, Universe!");

        // The configuration file lives in the commands directory here, but is no command.
        expect((await run(binary, "--help")).output).not.toContain("crew.config");
    });

    it("should name the CLI after package.json and read commands from src without configuration", async () => {
        const fixtureDir = join(import.meta.dir, "fixtures/zero-config");
        const binary = join(fixtureDir, "zero-cli");
        binaries.push(binary);

        expect((await crewBuild(fixtureDir)).exitCode).toBe(0);

        const { exitCode, output } = await run(binary, "Ada");
        expect(exitCode).toBe(0);
        expect(output).toBe("Hello, Ada!\n");
    });

    it("should stop with a clear message when two files define the same command", async () => {
        const fixtureDir = join(import.meta.dir, "fixtures/conflict");
        const { exitCode, errorOutput } = await crewBuild(fixtureDir);

        expect(exitCode).toBe(1);
        expect(errorOutput).toBe(
            'Error: The command "conflict-cli db" is defined twice, by db.ts and by the directory db/.\n' +
                'Rename one of them, or prefix it with "_" to exclude it.\n',
        );
        expect(existsSync(join(fixtureDir, "conflict-cli"))).toBe(false);
    });

    it("should find the project root from a subdirectory and clean up its temporary files", async () => {
        const fixtureDir = join(import.meta.dir, "fixtures/zero-config");
        const binary = join(fixtureDir, "zero-cli");
        binaries.push(binary);
        if (existsSync(binary)) unlinkSync(binary);

        expect((await crewBuild(join(fixtureDir, "src"))).exitCode).toBe(0);

        expect(existsSync(binary)).toBe(true);
        expect(existsSync(join(fixtureDir, "src/zero-cli"))).toBe(false);
        expect(existsSync(join(fixtureDir, ".crew"))).toBe(false);
    });
});
