import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { existsSync } from "node:fs";
import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const CREW_CLI_PATH = join(import.meta.dir, "../dist/cli.js");
const FIXTURES_DIR = join(import.meta.dir, "fixtures");

async function crewDev(cwd: string, ...args: string[]) {
    const proc = Bun.spawn(["bun", CREW_CLI_PATH, "dev", ...args], { cwd, stdio: ["ignore", "pipe", "pipe"] });
    const [output, errorOutput] = await Promise.all([
        new Response(proc.stdout).text(),
        new Response(proc.stderr).text(),
    ]);
    await proc.exited;
    return { output, errorOutput, exitCode: proc.exitCode };
}

describe("crew dev", () => {
    let projectDir: string;

    beforeAll(async () => {
        projectDir = await mkdtemp(join(tmpdir(), "crew-dev-"));
        await Bun.write(join(projectDir, "package.json"), JSON.stringify({ name: "hello-cli" }));
    });

    afterAll(async () => {
        await rm(projectDir, { recursive: true, force: true });
    });

    it("runs a command with its arguments and options from source", async () => {
        const { exitCode, output } = await crewDev(
            join(FIXTURES_DIR, "flags"),
            "create-user",
            "Alice",
            "--age",
            "30",
            "--admin",
        );
        expect(exitCode).toBe(0);
        expect(JSON.parse(output)).toEqual({ name: "Alice", age: 30, admin: true });
    });

    it("passes --help to the CLI instead of crew", async () => {
        const { exitCode, output } = await crewDev(join(FIXTURES_DIR, "flags"), "--help");
        expect(exitCode).toBe(0);
        expect(output).toContain("Usage: flags-cli");
        expect(output).toContain("Create a new user in the database");
    });

    it("sees changes to the command files without building", async () => {
        const command = join(projectDir, "src/greet.ts");

        await Bun.write(command, `export default function (name: string) { console.log("Hello, " + name); }`);
        expect((await crewDev(projectDir, "greet", "Ada")).output).toBe("Hello, Ada\n");

        await Bun.write(
            command,
            `export default function (name: string, options: { loud?: boolean }) {
                const greeting = "Hi, " + name;
                console.log(options.loud ? greeting.toUpperCase() : greeting);
            }`,
        );
        expect((await crewDev(projectDir, "greet", "Ada", "--loud")).output).toBe("HI, ADA\n");

        expect(existsSync(join(projectDir, "hello-cli"))).toBe(false);
        expect(existsSync(join(projectDir, ".crew"))).toBe(false);
    });

    it("runs the project given by --project in the caller's working directory", async () => {
        await Bun.write(join(projectDir, "src/where.ts"), `export default function () { console.log(process.cwd()); }`);
        const callerDir = await mkdtemp(join(tmpdir(), "crew-caller-"));

        try {
            const proc = Bun.spawn(["bun", CREW_CLI_PATH, "--project", projectDir, "dev", "where"], {
                cwd: callerDir,
                stdio: ["ignore", "pipe", "inherit"],
            });
            const output = await new Response(proc.stdout).text();
            expect(await proc.exited).toBe(0);
            expect(output).toBe(`${await realpath(callerDir)}\n`);
        } finally {
            await rm(callerDir, { recursive: true, force: true });
        }
    });

    it("reports a failing command like the built CLI does", async () => {
        const { exitCode, errorOutput } = await crewDev(join(FIXTURES_DIR, "runtime"), "fail");
        expect(exitCode).toBe(1);
        expect(errorOutput).toBe("error: Could not reach the server\n");
    });

    it("stops with a clear message when the command tree is invalid", async () => {
        const { exitCode, errorOutput } = await crewDev(join(FIXTURES_DIR, "conflict"));
        expect(exitCode).toBe(1);
        expect(errorOutput).toContain("is defined twice");
    });
});

describe("--version in crew dev", () => {
    const projects: string[] = [];

    async function project(packageJson: object, files: Record<string, string>) {
        const dir = await mkdtemp(join(tmpdir(), "crew-version-"));
        projects.push(dir);
        await Bun.write(join(dir, "package.json"), JSON.stringify(packageJson));
        for (const [path, content] of Object.entries(files)) await Bun.write(join(dir, "src", path), content);
        return dir;
    }

    afterAll(async () => {
        for (const dir of projects) await rm(dir, { recursive: true, force: true });
    });

    it("is unknown when package.json has no version", async () => {
        const dir = await project({ name: "hello-cli" }, { "hello.ts": "export default function () {}" });
        const { exitCode, errorOutput } = await crewDev(dir, "--version");
        expect(exitCode).toBe(1);
        expect(errorOutput).toBe("error: unknown option '--version'\n");
    });

    it("stops when the CLI itself declares an option --version", async () => {
        const dir = await project(
            { name: "hello-cli", version: "1.0.0" },
            { "index.ts": "export default function (_: string, options: { version?: boolean }) {}" },
        );
        const { exitCode, errorOutput } = await crewDev(dir, "--version");
        expect(exitCode).toBe(1);
        expect(errorOutput).toBe(
            "Error: index.ts declares an option --version, but crew adds --version to print the version from " +
                "package.json.\nRename the option.\n",
        );
    });
});
