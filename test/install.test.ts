import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import { existsSync } from "node:fs";
import { chmod, copyFile, mkdir, mkdtemp, realpath, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

const CREW_CLI_PATH = join(import.meta.dir, "../dist/cli.js");

/** Each test starts from a fresh project and an empty home directory, so a failing test leaves the others alone. */
describe("crew install", () => {
    let tempDir: string;
    let home: string;
    let projectDir: string;
    let callerDir: string;
    let target: string;
    /** The CLI built once for the file, for tests that need it installed before they start. */
    let builtBinary: string;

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

    const writeProject = async (dir: string, greeting = "Hello") => {
        await Bun.write(join(dir, "package.json"), JSON.stringify({ name: "hello-cli" }));
        await Bun.write(
            join(dir, "src/greet.ts"),
            `export default function (name: string) { console.log("${greeting}, " + name + " in " + process.cwd()); }`,
        );
    };

    /** Puts the CLI into ~/.local/bin the way `crew install` does, without building it again. */
    const preinstall = async () => {
        await mkdir(dirname(target), { recursive: true });
        await copyFile(builtBinary, target);
        await chmod(target, 0o755);
    };

    beforeAll(async () => {
        const buildDir = await realpath(await mkdtemp(join(tmpdir(), "crew-install-build-")));
        await writeProject(buildDir);
        const proc = Bun.spawn(["bun", CREW_CLI_PATH, "build"], {
            cwd: buildDir,
            stdio: ["ignore", "ignore", "inherit"],
        });
        expect(await proc.exited).toBe(0);
        builtBinary = join(buildDir, "hello-cli");
    });

    afterAll(async () => {
        await rm(dirname(builtBinary), { recursive: true, force: true });
    });

    beforeEach(async () => {
        tempDir = await realpath(await mkdtemp(join(tmpdir(), "crew-install-")));
        home = join(tempDir, "home");
        projectDir = join(tempDir, "project");
        callerDir = join(tempDir, "caller");
        target = join(home, ".local/bin/hello-cli");

        await writeProject(projectDir);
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

        expect(await exec([target, "greet", "Ada"], callerDir)).toMatchObject({
            exitCode: 0,
            output: `Hello, Ada in ${callerDir}\n`,
        });
    });

    it("replaces the installed binary with the current source", async () => {
        await preinstall();
        await writeProject(projectDir, "Hi");
        expect((await crew("install")).exitCode).toBe(0);
        expect((await exec([target, "greet", "Ada"], callerDir)).output).toBe(`Hi, Ada in ${callerDir}\n`);
    });

    it("tells installed binaries and linked launchers apart", async () => {
        await preinstall();
        expect((await crew("unlink")).errorOutput).toContain(`${target} is installed, not linked.`);

        expect((await crew("link")).exitCode).toBe(0);
        expect((await crew("uninstall")).errorOutput).toContain(`${target} is linked, not installed.`);

        expect((await crew("install")).exitCode).toBe(0);
        expect((await exec([target, "greet", "Ada"], callerDir)).output).toBe(`Hello, Ada in ${callerDir}\n`);
    });

    it("removes the binary with crew uninstall", async () => {
        await preinstall();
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
