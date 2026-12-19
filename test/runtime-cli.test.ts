import { describe, it, expect, afterAll, beforeAll } from "bun:test";
import { existsSync, unlinkSync } from "node:fs";
import { join } from "node:path";

const FIXTURE_DIR = join(import.meta.dir, "fixtures/runtime");
const CREW_CLI_PATH = join(import.meta.dir, "../dist/cli.js");
const TEST_CLI_BIN = join(FIXTURE_DIR, "runtime-cli");

async function runCli(...args: string[]) {
    return runCliWithEnv({}, ...args);
}

async function runCliWithEnv(env: Record<string, string>, ...args: string[]) {
    const proc = Bun.spawn([TEST_CLI_BIN, ...args], {
        env: { ...process.env, ...env },
        stdio: ["ignore", "pipe", "pipe"],
    });
    const [output, errorOutput] = await Promise.all([
        new Response(proc.stdout).text(),
        new Response(proc.stderr).text(),
    ]);
    await proc.exited;
    return { output, errorOutput, exitCode: proc.exitCode };
}

describe("generated CLI", () => {
    beforeAll(async () => {
        if (existsSync(TEST_CLI_BIN)) unlinkSync(TEST_CLI_BIN);

        const proc = Bun.spawn(["bun", CREW_CLI_PATH, "build"], {
            cwd: FIXTURE_DIR,
            stdio: ["ignore", "inherit", "inherit"],
        });
        await proc.exited;
        if (proc.exitCode !== 0) throw new Error("Build failed");
    });

    afterAll(() => {
        if (existsSync(TEST_CLI_BIN)) unlinkSync(TEST_CLI_BIN);
    });

    it("prints the version from package.json with --version", async () => {
        const { output, exitCode } = await runCli("--version");
        expect(exitCode).toBe(0);
        expect(output).toBe("1.2.3\n");
        expect((await runCli("--help")).output).toMatch(/--version +output the version number/);
    });

    it("shows descriptions containing quotes and backslashes", async () => {
        const { output, exitCode } = await runCli("quoted", "--help");
        expect(exitCode).toBe(0);
        expect(output).toContain('Says "hi" with a \\ backslash');
        expect(output).toContain('Use "quotes"');
    });

    it("does not load the modules of other commands", async () => {
        const { output, exitCode } = await runCli("quoted", "x");
        expect(exitCode).toBe(0);
        expect(output).toBe("quoted ran\n");
    });

    it("loads the module of the invoked command", async () => {
        const { output } = await runCli("side-effect");
        expect(output).toBe("side-effect.ts was loaded\nside-effect ran\n");
    });

    it("coerces tuple arguments of default exports", async () => {
        const { output, exitCode } = await runCli("pair", "a", "1", "true");
        expect(exitCode).toBe(0);
        expect(output).toBe("string number boolean\n");
    });

    it("accepts numbers and booleans in their usual spellings", async () => {
        expect((await runCli("wait", "1.5", "--times", "-2")).output).toBe("1.5 -2\n");
        for (const [value, expected] of [
            ["true", "true"],
            ["on", "true"],
            ["yes", "true"],
            ["1", "true"],
            ["false", "false"],
            ["off", "false"],
            ["no", "false"],
            ["0", "false"],
        ]) {
            expect((await runCli("toggle", value!)).output).toBe(`${expected}\n`);
        }
    });

    it("takes array options repeatedly and marks them in the help", async () => {
        const { output } = await runCli("tag", "x", "--tags", "a", "--ids", "1", "--tags", "b", "--ids", "2");
        expect(JSON.parse(output)).toEqual({ name: "x", tags: ["a", "b"], ids: [1, 2] });

        const help = (await runCli("tag", "--help")).output;
        expect(help).toMatch(/--tags <value>\s+Tags to add \(repeatable\)/);
        expect(help).toMatch(/--ids <value>\s+\(repeatable\)/);
    });

    it("takes literal unions as choices and lists them in the help", async () => {
        const { output } = await runCli("deploy", "prod", "--region", "eu", "--level", "2");
        expect(JSON.parse(output)).toEqual({ env: "prod", region: "eu", level: 2 });

        const help = (await runCli("deploy", "--help")).output;
        expect(help).toContain('--region <value>  Where to deploy (choices: "eu", "us")');
        expect(help).toContain('--level <value>   (choices: "1", "2")');
        expect(help).toMatch(/Arguments:\n  env +The environment to deploy to \(choices: "dev", "prod"\)\n/);
    });

    it.each([
        [["wait", "abc"], "command-argument value 'abc' is invalid for argument 'seconds'. Expected a number."],
        [["wait", ""], "command-argument value '' is invalid for argument 'seconds'. Expected a number."],
        [["wait", "1", "--times", "x"], "option '--times <value>' argument 'x' is invalid. Expected a number."],
        [["pair", "a", "x", "true"], "command-argument value 'x' is invalid for argument 'pair'. Expected a number."],
        [
            ["tag", "x", "--ids", "1", "--ids", "z"],
            "option '--ids <value>' argument 'z' is invalid. Expected a number.",
        ],
        [
            ["deploy", "staging"],
            "command-argument value 'staging' is invalid for argument 'env'. Allowed choices are dev, prod.",
        ],
        [
            ["deploy", "dev", "--level", "3"],
            "option '--level <value>' argument '3' is invalid. Allowed choices are 1, 2.",
        ],
        [["toggle", "maybe"], "command-argument value 'maybe' is invalid for argument 'on'. Expected true or false."],
    ])("rejects %p before running the command", async (args, message) => {
        const { output, errorOutput, exitCode } = await runCli(...args);
        expect(exitCode).toBe(1);
        expect(errorOutput).toBe(`error: ${message}\n`);
        expect(output).toBe("");
    });

    it("reports a failing command as a single error line with exit code 1", async () => {
        const { errorOutput, exitCode } = await runCli("fail");
        expect(exitCode).toBe(1);
        expect(errorOutput).toBe("error: Could not reach the server\n");
    });

    it("reports thrown values that are not errors", async () => {
        const { errorOutput, exitCode } = await runCli("fail-with-value");
        expect(exitCode).toBe(1);
        expect(errorOutput).toBe("error: plain string\n");
    });

    it("adds the stack trace when CREW_DEBUG is set", async () => {
        const { errorOutput, exitCode } = await runCliWithEnv({ CREW_DEBUG: "1" }, "fail");
        expect(exitCode).toBe(1);
        expect(errorOutput).toStartWith("error: Could not reach the server\nError: Could not reach the server\n");
        expect(errorOutput).toContain("    at ");
    });
});
