import { describe, it, expect, afterAll, beforeAll } from "bun:test";
import { existsSync, unlinkSync } from "node:fs";
import { join } from "node:path";

const FIXTURE_DIR = join(import.meta.dir, "fixtures/flags");
const CREW_CLI_PATH = join(import.meta.dir, "../dist/cli.js");
const TEST_CLI_BIN = join(FIXTURE_DIR, "flags-cli");

describe("flag extraction", () => {
    beforeAll(async () => {
        // Clean previous build if any
        if (existsSync(TEST_CLI_BIN)) {
            unlinkSync(TEST_CLI_BIN);
        }

        const proc = Bun.spawn(["bun", CREW_CLI_PATH, "build"], {
            cwd: FIXTURE_DIR,
            stdio: ["ignore", "inherit", "inherit"],
        });
        await proc.exited;
        if (proc.exitCode !== 0) {
            throw new Error("Build failed");
        }
    });

    afterAll(() => {
        if (existsSync(TEST_CLI_BIN)) {
            unlinkSync(TEST_CLI_BIN);
        }
    });

    it("should extract flags from named default exported function", async () => {
        const proc = Bun.spawn([TEST_CLI_BIN, "named-default", "--help"], { stdio: ["ignore", "pipe", "inherit"] });
        const output = await new Response(proc.stdout).text();
        await proc.exited;
        expect(proc.exitCode).toBe(0);
        expect(output).toContain("--foo <value>");
        expect(output).toContain("A test flag");
    });

    it("should extract flags from unnamed default exported function", async () => {
        const proc = Bun.spawn([TEST_CLI_BIN, "unnamed-default", "--help"], { stdio: ["ignore", "pipe", "inherit"] });
        const output = await new Response(proc.stdout).text();
        await proc.exited;
        expect(proc.exitCode).toBe(0);
        expect(output).toContain("--bar <value>");
        expect(output).toContain("Another test flag");
    });

    async function runCli(...args: string[]) {
        const proc = Bun.spawn([TEST_CLI_BIN, ...args], { stdio: ["ignore", "pipe", "inherit"] });
        const output = await new Response(proc.stdout).text();
        await proc.exited;
        return { exitCode: proc.exitCode, output };
    }

    it("should run the README example whose options are a type alias", async () => {
        const { exitCode, output } = await runCli("create-user", "Alice", "--age", "30", "--admin");
        expect(exitCode).toBe(0);
        expect(JSON.parse(output)).toEqual({ name: "Alice", age: 30, admin: true });

        const help = await runCli("create-user", "--help");
        expect(help.output).toContain("Create a new user in the database");
        expect(help.output).toContain("--age <value>");
        expect(help.output).toContain("User's age");
        expect(help.output).toContain("Grant admin privileges");
    });

    it("should read arrow functions with interface options", async () => {
        const { exitCode, output } = await runCli("arrow", "ab", "--times", "3");
        expect(exitCode).toBe(0);
        expect(output).toBe("ababab\n");
        expect((await runCli("--help")).output).toContain("An arrow function command");
    });

    it("should resolve option types imported from another file", async () => {
        const { exitCode, output } = await runCli("imported", "x", "--dry-run");
        expect(exitCode).toBe(0);
        expect(JSON.parse(output)).toEqual({ dryRun: true });
    });
});
