import { describe, it, expect } from "bun:test";
import { analyzeCommandFiles } from "../src/analyze";
import { CrewError } from "../src/errors";
import { createManifest, type AnalyzedFile } from "../src/manifest";

const analyzed = (file: string, content: string): AnalyzedFile => {
    const path = `/project/${file}`;
    return { kind: "module", file, meta: analyzeCommandFiles([path], { sources: { [path]: content } }).get(path)! };
};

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
            kind: "function",
            module: "dbTools/runMigration.ts",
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
        expect(manifest.action).toMatchObject({ kind: "function", argument: { name: "name" } });
        expect(manifest.subcommands).toEqual([]);
    });

    it("uses only the default export and ignores other exports", () => {
        const manifest = createManifest("cli", [
            analyzed(
                "tool.ts",
                `
                /** Runs the tool */
                export default function (_: string, o: { force?: boolean }) {}
                export function check(_: string, o: { strict?: boolean }) {}
                `,
            ),
        ]);
        expect(manifest.subcommands).toEqual([
            {
                name: "tool",
                description: "Runs the tool",
                action: {
                    kind: "function",
                    module: "tool.ts",
                    argument: {
                        name: "_",
                        type: "string",
                        elementType: undefined,
                        tupleTypes: [],
                        isRequired: true,
                        isRest: false,
                    },
                    options: [{ name: "force", type: "boolean", description: "" }],
                },
                subcommands: [],
            },
        ]);
    });

    it("runs shell scripts as a whole, described by their header comment", () => {
        const manifest = createManifest("cli", [
            { kind: "script", file: "db/backup.sh", description: "Back up the database" },
        ]);
        expect(manifest.subcommands[0]?.subcommands[0]).toEqual({
            name: "backup",
            description: "Back up the database",
            action: { kind: "script", module: "db/backup.sh" },
            subcommands: [],
        });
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

    it("rejects a file without a default export", () => {
        expect(build(analyzed("db/helpers.ts", "export function connect() {}"))).toThrow(
            "Error: db/helpers.ts has no default export, so it is no command.",
        );
    });
});
