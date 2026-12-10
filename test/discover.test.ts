import { describe, it, expect, afterAll, beforeAll } from "bun:test";
import { mkdtemp, mkdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { discoverCommandFiles } from "../src/discover";

const FIXTURE_DIR = join(import.meta.dir, "fixtures/discover");

describe("discoverCommandFiles", () => {
    it("returns command files sorted and relative to the base directory", async () => {
        const files = await discoverCommandFiles(FIXTURE_DIR);
        expect(files).toEqual(["nested/index.ts", "nested/leaf.js", "root.ts"]);
    });

    it("skips files and directories starting with an underscore", async () => {
        const files = await discoverCommandFiles(FIXTURE_DIR);
        expect(files).not.toContain("_private.ts");
        expect(files).not.toContain("_helpers/util.ts");
        expect(files).not.toContain("nested/_internal/hidden.ts");
    });

    it("skips type declarations and non-script files", async () => {
        const files = await discoverCommandFiles(FIXTURE_DIR);
        expect(files).not.toContain("types.d.ts");
        expect(files).not.toContain("README.md");
    });

    describe("in a project directory", () => {
        let projectDir: string;

        beforeAll(async () => {
            // node_modules cannot be committed as a fixture, so the project is created on the fly.
            projectDir = await mkdtemp(join(tmpdir(), "crew-discover-"));
            const files = [
                "deploy.ts",
                "backup.sh",
                "backup.test.sh",
                "deploy.test.ts",
                "deploy.spec.js",
                "deploy.config.ts",
                "crew.config.ts",
                ".hidden.ts",
                ".cache/build.ts",
                "node_modules/pkg/index.js",
                "tools/node_modules/pkg/index.ts",
            ];
            for (const file of files) {
                await mkdir(join(projectDir, dirname(file)), { recursive: true });
                await Bun.write(join(projectDir, file), "export default function () {}");
            }
        });

        afterAll(async () => {
            await rm(projectDir, { recursive: true, force: true });
        });

        it("skips node_modules, dotfiles and files with a second extension", async () => {
            expect(await discoverCommandFiles(projectDir)).toEqual(["backup.sh", "deploy.ts"]);
        });
    });
});
