import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { cp, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const CREW_CLI_PATH = join(import.meta.dir, "../dist/cli.js");
const FIXTURE_DIR = join(import.meta.dir, "fixtures/shell");

type Run = (
    cwd: string,
    ...args: string[]
) => Promise<{ output: string; errorOutput: string; exitCode: number | null }>;

async function exec(command: string[], cwd: string) {
    const proc = Bun.spawn(command, { cwd, stdio: ["ignore", "pipe", "pipe"] });
    const [output, errorOutput] = await Promise.all([
        new Response(proc.stdout).text(),
        new Response(proc.stderr).text(),
    ]);
    await proc.exited;
    return { output, errorOutput, exitCode: proc.exitCode };
}

let tempDir: string;
let binary: string;

beforeAll(async () => {
    tempDir = await realpath(await mkdtemp(join(tmpdir(), "crew-shell-")));

    // Build a copy of the fixture, then delete its sources: the binary has to carry the scripts itself.
    const projectDir = join(tempDir, "project");
    await cp(FIXTURE_DIR, projectDir, { recursive: true });
    const build = await exec(["bun", CREW_CLI_PATH, "build"], projectDir);
    if (build.exitCode !== 0) throw new Error(`Build failed: ${build.errorOutput}`);

    binary = join(tempDir, "shell-cli");
    await cp(join(projectDir, "shell-cli"), binary);
    await rm(projectDir, { recursive: true });
});

afterAll(async () => {
    await rm(tempDir, { recursive: true, force: true });
});

const runners: [string, Run][] = [
    ["crew dev", (cwd, ...args) => exec(["bun", CREW_CLI_PATH, "--project", FIXTURE_DIR, "dev", ...args], cwd)],
    ["the built binary", (cwd, ...args) => exec([binary, ...args], cwd)],
];

describe.each(runners)("shell commands through %s", (_, run) => {
    it("pass every argument unchanged, options and --help included", async () => {
        const { exitCode, output } = await run(tempDir, "args", "a", "b c", "--flag", "-x", "--help");
        expect(exitCode).toBe(0);
        expect(output).toBe("5\n[a]\n[b c]\n[--flag]\n[-x]\n[--help]\n");

        expect((await run(tempDir, "args", "x", "--", "--y")).output).toBe("3\n[x]\n[--]\n[--y]\n");
    });

    it("end with the script's exit code and leave error output to the script", async () => {
        const { exitCode, errorOutput } = await run(tempDir, "fail");
        expect(exitCode).toBe(3);
        expect(errorOutput).toBe("something went wrong\n");
    });

    it("run in the caller's working directory, also inside a command group", async () => {
        const { exitCode, output } = await run(tempDir, "db", "backup", "out.sql");
        expect(exitCode).toBe(0);
        expect(output).toBe(`backing up to out.sql from ${tempDir}\n`);
    });

    it("sit next to TypeScript commands", async () => {
        expect((await run(tempDir, "greet", "Ada", "--loud")).output).toBe("HELLO, ADA!\n");

        const help = (await run(tempDir, "--help")).output;
        for (const command of ["args", "db", "fail", "greet"]) {
            expect(help).toContain(`  ${command}`);
        }
    });

    it("are described by their header comment in the help", async () => {
        expect((await run(tempDir, "--help")).output).toMatch(
            /args \[args\.\.\.\] +Prints the number of arguments and each argument\.\n/,
        );
        expect((await run(tempDir, "help", "db")).output).toMatch(
            /backup \[args\.\.\.\] +Back up the database into a file\.\n/,
        );
    });
});
