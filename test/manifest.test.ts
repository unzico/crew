import { describe, it, expect } from "bun:test";
import { analyzeCommandFile } from "../src/analyze";
import { createManifest, type AnalyzedFile } from "../src/manifest";

const analyzed = (file: string, content: string): AnalyzedFile => ({
    file,
    meta: analyzeCommandFile(file, content),
});

describe("createManifest", () => {
    it("names the root command", () => {
        expect(createManifest("my-cli", [])).toEqual({ name: "my-cli", subcommands: [] });
    });

    it("turns files into commands and directories into kebab-case command groups", () => {
        const manifest = createManifest("cli", [analyzed("dbTools/runMigration.ts", "export default function () {}")]);
        const group = manifest.subcommands[0]!;
        expect(group.name).toBe("db-tools");
        expect(group.action).toBeUndefined();
        expect(group.subcommands[0]?.name).toBe("run-migration");
        expect(group.subcommands[0]?.action).toEqual({
            module: "dbTools/runMigration.ts",
            exportName: "default",
            argument: undefined,
            options: [],
        });
    });

    it("lets index files configure their directory's command", () => {
        const manifest = createManifest("cli", [
            analyzed("db/index.ts", "/** Database tools */ export default function () {}"),
            analyzed("db/seed.ts", "export default function () {}"),
        ]);
        expect(manifest.subcommands).toHaveLength(1);
        expect(manifest.subcommands[0]?.description).toBe("Database tools");
        expect(manifest.subcommands[0]?.action?.module).toBe("db/index.ts");
        expect(manifest.subcommands[0]?.subcommands.map((c) => c.name)).toEqual(["seed"]);
    });

    it("lets the root index file configure the root command", () => {
        const manifest = createManifest("cli", [analyzed("index.ts", "export default function (name: string) {}")]);
        expect(manifest.action?.argument?.name).toBe("name");
        expect(manifest.subcommands).toEqual([]);
    });

    it("turns named function exports into subcommands, skipping private ones", () => {
        const manifest = createManifest("cli", [
            analyzed(
                "user.ts",
                `
                /** Adds a user */
                export function addUser(name: string) {}
                export function _helper() {}
                `,
            ),
        ]);
        const user = manifest.subcommands[0]!;
        expect(user.action).toBeUndefined();
        expect(user.subcommands).toEqual([
            {
                name: "add-user",
                description: "Adds a user",
                action: {
                    module: "user.ts",
                    exportName: "addUser",
                    argument: {
                        name: "name",
                        type: "string",
                        elementType: undefined,
                        tupleTypes: [],
                        isRequired: true,
                    },
                    options: [],
                },
                subcommands: [],
            },
        ]);
    });

    it("gives each action only the options of its own function", () => {
        const manifest = createManifest("cli", [
            analyzed(
                "tool.ts",
                `
                export default function (_: string, o: { force?: boolean }) {}
                export function check(_: string, o: { strict?: boolean }) {}
                `,
            ),
        ]);
        const tool = manifest.subcommands[0]!;
        expect(tool.action?.options.map((o) => o.name)).toEqual(["force"]);
        expect(tool.subcommands[0]?.action?.options.map((o) => o.name)).toEqual(["strict"]);
    });
});
