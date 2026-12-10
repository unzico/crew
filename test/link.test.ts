import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { existsSync } from "node:fs";
import { mkdtemp, realpath, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const CREW_CLI_PATH = join(import.meta.dir, "../dist/cli.js");

describe("crew link", () => {
    let tempDir: string;
    let home: string;
    let projectDir: string;
    let callerDir: string;
    let launcher: string;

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

    beforeAll(async () => {
        // The project path contains a quote and a space, to check how the launcher quotes it.
        tempDir = await realpath(await mkdtemp(join(tmpdir(), "crew-link-")));
        home = join(tempDir, "home");
        projectDir = join(tempDir, "it's a project");
        callerDir = join(tempDir, "caller");
        launcher = join(home, ".local/bin/hello-cli");

        await Bun.write(join(projectDir, "package.json"), JSON.stringify({ name: "hello-cli" }));
        await Bun.write(
            join(projectDir, "src/greet.ts"),
            `export default function (name: string) { console.log("Hello, " + name + " from " + process.cwd()); }`,
        );
        await Bun.write(join(callerDir, ".keep"), "");
    });

    afterAll(async () => {
        await rm(tempDir, { recursive: true, force: true });
    });

    it("puts an executable launcher into ~/.local/bin and explains the PATH", async () => {
        const { exitCode, output, errorOutput } = await crew("link");
        expect(exitCode).toBe(0);
        expect(output).toBe(`Linked hello-cli to ${projectDir}\n`);
        expect(errorOutput).toContain(`${join(home, ".local/bin")} is not on your PATH`);
        expect((await stat(launcher)).mode & 0o111).toBe(0o111);
    });

    it("runs the CLI from source in the caller's working directory", async () => {
        const { exitCode, output } = await exec([launcher, "greet", "Ada"], callerDir);
        expect(exitCode).toBe(0);
        expect(output).toBe(`Hello, Ada from ${callerDir}\n`);
    });

    it("links again over its own launcher", async () => {
        expect((await crew("link")).exitCode).toBe(0);
    });

    it("removes the launcher with crew unlink", async () => {
        expect(await crew("unlink")).toMatchObject({ exitCode: 0, output: "Unlinked hello-cli\n" });
        expect(existsSync(launcher)).toBe(false);
        expect(await crew("unlink")).toMatchObject({ exitCode: 0, output: "hello-cli is not linked.\n" });
    });

    it("leaves files alone that crew link did not create", async () => {
        await Bun.write(launcher, "#!/bin/sh\necho mine\n");

        for (const command of ["link", "unlink"]) {
            const { exitCode, errorOutput } = await crew(command);
            expect(exitCode).toBe(1);
            expect(errorOutput).toContain(`${launcher} already exists and was not created by crew link.`);
        }
        expect(await Bun.file(launcher).text()).toBe("#!/bin/sh\necho mine\n");
    });
});
