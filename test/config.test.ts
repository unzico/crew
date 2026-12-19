import { describe, it, expect, afterEach } from "bun:test";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { findProjectDir, githubRepository, resolveConfig } from "../src/config";
import { CrewError } from "../src/errors";

let projectDir: string | undefined;

/** Creates a project directory with the given files; directories end with `/`. */
async function project(files: Record<string, string>) {
    projectDir = await mkdtemp(join(tmpdir(), "crew-config-"));
    for (const [path, content] of Object.entries(files)) {
        if (path.endsWith("/")) await mkdir(join(projectDir, path), { recursive: true });
        else await Bun.write(join(projectDir, path), content);
    }
    return projectDir;
}

afterEach(async () => {
    if (projectDir) await rm(projectDir, { recursive: true, force: true });
    projectDir = undefined;
});

describe("resolveConfig", () => {
    it("uses the package name and src without a configuration file", async () => {
        const dir = await project({ "package.json": `{ "name": "my-cli" }`, "src/": "" });
        expect(await resolveConfig(dir)).toEqual({ name: "my-cli", projectDir: dir, commandsDir: join(dir, "src") });
    });

    it("reads the version from package.json", async () => {
        const dir = await project({ "package.json": `{ "name": "tool", "version": "1.2.3" }`, "src/": "" });
        expect((await resolveConfig(dir)).version).toBe("1.2.3");
    });

    it("ignores a version that is no string", async () => {
        const dir = await project({ "package.json": `{ "name": "tool", "version": 2 }`, "src/": "" });
        expect((await resolveConfig(dir)).version).toBeUndefined();
    });

    it("drops the npm scope from the package name", async () => {
        const dir = await project({ "package.json": `{ "name": "@acme/tool" }`, "src/": "" });
        expect((await resolveConfig(dir)).name).toBe("tool");
    });

    it("prefers name and commands directory from crew.config.ts", async () => {
        const dir = await project({
            "package.json": `{ "name": "package-name" }`,
            "crew.config.ts": `export default { name: "configured", commandsDir: "commands" };`,
            "commands/": "",
        });
        expect(await resolveConfig(dir)).toEqual({
            name: "configured",
            projectDir: dir,
            commandsDir: join(dir, "commands"),
        });
    });

    it("works without package.json when crew.config.ts names the CLI", async () => {
        const dir = await project({ "crew.config.ts": `export default { name: "solo" };`, "src/": "" });
        expect((await resolveConfig(dir)).name).toBe("solo");
    });

    it("rejects a project without a name", async () => {
        const dir = await project({ "src/": "" });
        await expect(resolveConfig(dir)).rejects.toThrow(
            'Error: The CLI has no name. Set "name" in package.json or in crew.config.ts.',
        );
    });

    it("rejects names that cannot be file names", async () => {
        const dir = await project({ "crew.config.ts": `export default { name: "my cli" };`, "src/": "" });
        await expect(resolveConfig(dir)).rejects.toThrow('Error: "my cli" is not a valid CLI name.');
    });

    it("rejects a missing commands directory", async () => {
        const dir = await project({ "package.json": `{ "name": "my-cli" }` });
        await expect(resolveConfig(dir)).rejects.toThrow("Error: The commands directory src does not exist.");
    });

    it("rejects a configuration that is not exported as default object", async () => {
        const dir = await project({ "crew.config.ts": `export const name = "x";`, "src/": "" });
        await expect(resolveConfig(dir)).rejects.toThrow("crew.config.ts must export its configuration as default");
    });

    it("rejects options of the wrong type", async () => {
        const dir = await project({ "crew.config.ts": `export default { name: 42 };`, "src/": "" });
        await expect(resolveConfig(dir)).rejects.toThrow('Error: "name" in crew.config.ts must be a string.');
    });

    it("reports a configuration file that cannot be loaded as CrewError", async () => {
        const dir = await project({ "crew.config.ts": `export default {`, "src/": "" });
        await expect(resolveConfig(dir)).rejects.toBeInstanceOf(CrewError);
    });
});

describe("githubRepository", () => {
    it.each([
        "acme/tool",
        "github:acme/tool",
        "https://github.com/acme/tool",
        "https://github.com/acme/tool/",
        "git+https://github.com/acme/tool.git",
        "git@github.com:acme/tool.git",
        "git+ssh://git@github.com/acme/tool.git",
        "https://www.github.com/acme/tool",
    ])("reads %s", (url) => {
        expect(githubRepository(url)).toBe("acme/tool");
        expect(githubRepository({ type: "git", url })).toBe("acme/tool");
    });

    it.each([
        undefined,
        42,
        {},
        "gitlab:acme/tool",
        "https://gitlab.com/acme/tool",
        "https://notgithub.com/acme/tool",
        "https://github.com/acme/tool/tree/main",
    ])("ignores %p", (repository) => {
        expect(githubRepository(repository)).toBeUndefined();
    });

    it("is read from package.json", async () => {
        const dir = await project({
            "package.json": `{ "name": "tool", "repository": "github:acme/tool" }`,
            "src/": "",
        });
        expect((await resolveConfig(dir)).repository).toBe("acme/tool");
    });
});

describe("findProjectDir", () => {
    it("returns the closest directory with package.json", async () => {
        const dir = await project({ "package.json": "{}", "src/db/": "" });
        expect(await findProjectDir(join(dir, "src/db"))).toBe(dir);
    });

    it("stops at a directory with crew.config.ts", async () => {
        const dir = await project({
            "package.json": "{}",
            "tools/crew.config.ts": "export default {};",
            "tools/src/": "",
        });
        expect(await findProjectDir(join(dir, "tools/src"))).toBe(join(dir, "tools"));
    });
});
