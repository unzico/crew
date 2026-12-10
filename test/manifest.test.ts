import { describe, it, expect } from "bun:test";
import { analyzeCommandFile } from "../src/analyze";
import { CrewError } from "../src/errors";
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

describe("createManifest validation", () => {
    const command = (file: string) => analyzed(file, "export default function () {}");
    const build =
        (...files: AnalyzedFile[]) =>
        () =>
            createManifest("cli", files);

    it("rejects a file and a directory with the same name", () => {
        expect(build(command("db.ts"), command("db/migrate.ts"))).toThrow(
            'Error: The command "cli db" is defined twice, by db.ts and by the directory db/.',
        );
    });

    it("rejects names that are equal in kebab-case", () => {
        expect(build(command("tools/fooBar.ts"), command("tools/foo-bar.ts"))).toThrow(
            'The command "cli tools foo-bar" is defined twice, by tools/fooBar.ts and by tools/foo-bar.ts.',
        );
    });

    it("rejects a named export and a file with the same name", () => {
        const index = analyzed("db/index.ts", "export function seed() {}");
        expect(build(index, command("db/seed.ts"))).toThrow(
            'The command "cli db seed" is defined twice, by the export seed in db/index.ts and by db/seed.ts.',
        );
    });

    it("rejects two index files for the same directory", () => {
        expect(build(command("index.js"), command("index.ts"))).toThrow(
            'The command "cli" is defined twice, by index.js and by index.ts.',
        );
    });

    it("throws a CrewError so the build stops with the message", () => {
        expect(build(command("a.ts"), command("a.js"))).toThrow(CrewError);
    });

    it.each(["my tool.ts", "tool+.ts", "sub dir/run.ts", "-flag.ts"])("rejects the invalid name in %s", (file) => {
        expect(build(command(file))).toThrow("is not a valid command name");
    });

    it("names the invalid part of the path", () => {
        expect(build(command("db tools/migrate.ts"))).toThrow(
            'Error: "db tools" in db tools/migrate.ts is not a valid command name.',
        );
    });

    it("accepts letters, digits, dashes and underscores", () => {
        expect(build(command("v2/run_all.ts"), command("v2/kebab-case.ts"))).not.toThrow();
    });
});
