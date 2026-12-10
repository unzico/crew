import { describe, it, expect } from "bun:test";
import { join } from "node:path";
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
});
