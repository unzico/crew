import { describe, it, expect, afterAll, beforeAll } from "bun:test";
import { mkdtemp, mkdir, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const REPO_DIR = join(import.meta.dir, "..");

async function exec(cmd: string[], cwd: string) {
    const proc = Bun.spawn(cmd, { cwd, stdio: ["ignore", "pipe", "pipe"] });
    const [stdout, stderr] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text()]);
    await proc.exited;
    if (proc.exitCode !== 0) throw new Error(`${cmd.join(" ")} failed:\n${stdout}${stderr}`);
    return stdout;
}

/** Installs the packed crew package into an empty project, the way users install it. */
describe("published package", () => {
    let workDir: string;
    let appDir: string;

    beforeAll(async () => {
        workDir = await mkdtemp(join(tmpdir(), "crew-package-"));
        appDir = join(workDir, "app");
        await mkdir(join(appDir, "src"), { recursive: true });

        await exec(["bun", "pm", "pack", "--destination", workDir], REPO_DIR);
        const tarball = (await readdir(workDir)).find((file) => file.endsWith(".tgz"));
        if (!tarball) throw new Error("bun pm pack produced no tarball");

        await Bun.write(join(appDir, "package.json"), JSON.stringify({ name: "app", private: true }));
        await Bun.write(
            join(appDir, "src/index.ts"),
            "export default function (name: string) { console.log(`Hello, ${name}!`); }",
        );
        await exec(["bun", "add", "--dev", join(workDir, tarball)], appDir);
    });

    afterAll(async () => {
        await rm(workDir, { recursive: true, force: true });
    });

    it("installs without commander or typescript", async () => {
        const packages = (await readdir(join(appDir, "node_modules"))).filter((entry) => entry !== ".bin");
        expect(packages).toEqual(["crew"]);
    });

    it("builds a working CLI", async () => {
        await exec([join(appDir, "node_modules/.bin/crew"), "build"], appDir);
        expect(await exec([join(appDir, "app"), "Ada"], appDir)).toBe("Hello, Ada!\n");
    });

    it("loads a crew.config.ts that imports defineConfig from crew", async () => {
        const configFile = join(appDir, "crew.config.ts");
        await Bun.write(
            configFile,
            `import { defineConfig } from "crew";\nexport default defineConfig({ name: "configured" });\n`,
        );

        try {
            await exec([join(appDir, "node_modules/.bin/crew"), "build"], appDir);
            expect(await exec([join(appDir, "configured"), "Ada"], appDir)).toBe("Hello, Ada!\n");
        } finally {
            await rm(configFile);
        }
    });
});
