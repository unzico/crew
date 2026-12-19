import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { existsSync } from "node:fs";
import { mkdtemp, realpath, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const CREW_CLI_PATH = join(import.meta.dir, "../dist/cli.js");

/** Each test starts from a fresh project and an empty home directory, so a failing test leaves the others alone. */
describe("crew install", () => {
    let tempDir: string;
    let home: string;
    let projectDir: string;
    let callerDir: string;
    let target: string;

    /** Runs `command` with a temporary home directory whose `.local/bin` is not on the PATH. */
    async function exec(command: string[], cwd: string) {
        const proc = Bun.spawn(command, {
            cwd,
            env: { ...process.env, HOME: home },
            stdio: ["ignore", "pipe", "pipe"],
        });
        const [output, errorOutput] = await Promise.all([
            new Response(proc.stdout).text(),
            new Response(proc.stderr).text(),
        ]);
        await proc.exited;
        return { output, errorOutput, exitCode: proc.exitCode };
    }

    const crew = (...args: string[]) => exec(["bun", CREW_CLI_PATH, ...args], projectDir);

    const writeGreeting = (greeting: string) =>
        Bun.write(
            join(projectDir, "src/greet.ts"),
            `export default function (name: string) { console.log("${greeting}, " + name + " in " + process.cwd()); }`,
        );

    beforeEach(async () => {
        tempDir = await realpath(await mkdtemp(join(tmpdir(), "crew-install-")));
        home = join(tempDir, "home");
        projectDir = join(tempDir, "project");
        callerDir = join(tempDir, "caller");
        target = join(home, ".local/bin/hello-cli");

        await Bun.write(join(projectDir, "package.json"), JSON.stringify({ name: "hello-cli" }));
        await writeGreeting("Hello");
        await Bun.write(join(callerDir, ".keep"), "");
    });

    afterEach(async () => {
        await rm(tempDir, { recursive: true, force: true });
    });

    it("builds the CLI, copies the binary into ~/.local/bin and explains the PATH", async () => {
        const { exitCode, output, errorOutput } = await crew("install");
        expect(exitCode).toBe(0);
        expect(output).toContain(`Installed hello-cli to ${target}\n`);
        expect(errorOutput).toContain(`${join(home, ".local/bin")} is not on your PATH`);
        expect((await stat(target)).mode & 0o111).toBe(0o111);
    });

    it("installs a binary that runs in the caller's working directory", async () => {
        expect((await crew("install")).exitCode).toBe(0);
        expect(await exec([target, "greet", "Ada"], callerDir)).toMatchObject({
            exitCode: 0,
            output: `Hello, Ada in ${callerDir}\n`,
        });
    });

    it("replaces the installed binary with the current source", async () => {
        expect((await crew("install")).exitCode).toBe(0);
        await writeGreeting("Hi");
        expect((await crew("install")).exitCode).toBe(0);
        expect((await exec([target, "greet", "Ada"], callerDir)).output).toBe(`Hi, Ada in ${callerDir}\n`);
    });

    it("tells installed binaries and linked launchers apart", async () => {
        expect((await crew("install")).exitCode).toBe(0);
        expect((await crew("unlink")).errorOutput).toContain(`${target} is installed, not linked.`);

        expect((await crew("link")).exitCode).toBe(0);
        expect((await crew("uninstall")).errorOutput).toContain(`${target} is linked, not installed.`);

        expect((await crew("install")).exitCode).toBe(0);
        expect((await exec([target, "greet", "Ada"], callerDir)).output).toBe(`Hello, Ada in ${callerDir}\n`);
    });

    it("removes the binary with crew uninstall", async () => {
        expect((await crew("install")).exitCode).toBe(0);
        expect(await crew("uninstall")).toMatchObject({ exitCode: 0, output: "Uninstalled hello-cli\n" });
        expect(existsSync(target)).toBe(false);
        expect(await crew("uninstall")).toMatchObject({ exitCode: 0, output: "hello-cli is not installed.\n" });
    });

    it("leaves files alone that crew did not create", async () => {
        await Bun.write(target, "not a crew binary");

        for (const command of ["install", "uninstall"]) {
            const { exitCode, errorOutput } = await crew(command);
            expect(exitCode).toBe(1);
            expect(errorOutput).toContain(`${target} already exists and was not created by crew.`);
        }
        expect(await Bun.file(target).text()).toBe("not a crew binary");
    });
});
