import { describe, it, expect } from "bun:test";
import { join } from "node:path";
import { resolveConfig } from "../src/config";
import { CrewError } from "../src/errors";

const FIXTURE_DIR = join(import.meta.dir, "fixtures/base");
const ENTRY_FILE = "crew.entry.ts";

describe("resolveConfig", () => {
    it("uses defaults relative to the working directory without entry file and flags", async () => {
        const config = await resolveConfig(undefined, {}, "/project");
        expect(config).toEqual({ name: "cli", baseDir: "/project/src" });
    });

    it("uses flags relative to the working directory", async () => {
        const config = await resolveConfig(undefined, { name: "my-cli", baseDir: "commands" }, "/project");
        expect(config).toEqual({ name: "my-cli", baseDir: "/project/commands" });
    });

    it("keeps an absolute base directory", async () => {
        const config = await resolveConfig(undefined, { baseDir: "/elsewhere" }, "/project");
        expect(config.baseDir).toBe("/elsewhere");
    });

    it("reads the entry file and resolves its base directory relative to it", async () => {
        const config = await resolveConfig(ENTRY_FILE, {}, FIXTURE_DIR);
        expect(config).toEqual({
            name: "test-cli",
            baseDir: `${FIXTURE_DIR}/.`,
            entryFile: `${FIXTURE_DIR}/${ENTRY_FILE}`,
        });
    });

    it("rejects an entry file combined with flags", async () => {
        const result = resolveConfig(ENTRY_FILE, { name: "other" }, FIXTURE_DIR);
        await expect(result).rejects.toBeInstanceOf(CrewError);
    });

    it("rejects an entry file that cannot be loaded", async () => {
        const result = resolveConfig("missing.ts", {}, FIXTURE_DIR);
        await expect(result).rejects.toThrow("Error loading entry file");
    });
});
