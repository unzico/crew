import { describe, it, expect } from "bun:test";
import type { CommandAction, CommandManifest } from "../src/manifest";
import { run } from "../src/runtime";

type Call = { args: unknown; options: unknown; thisOptions: unknown };

/** A single command `cli greet` backed by a recording handler. */
function greetCli(action: Partial<CommandAction> = {}) {
    const calls: Call[] = [];
    const loaded: string[] = [];
    const manifest: CommandManifest = {
        name: "cli",
        subcommands: [
            {
                name: "greet",
                action: { kind: "function", module: "greet.ts", options: [], ...action },
                subcommands: [],
            },
        ],
    };
    const loaders = {
        "greet.ts": async () => {
            loaded.push("greet.ts");
            return {
                default(this: { options: unknown }, args: unknown, options: unknown) {
                    calls.push({ args, options, thisOptions: this.options });
                },
            };
        },
        "other.ts": async () => {
            loaded.push("other.ts");
            return {};
        },
    };
    const invoke = (...argv: string[]) => run(manifest, loaders, ["bun", "cli", ...argv]);
    return { calls, loaded, invoke };
}

describe("run", () => {
    it("calls the handler with the argument and options", async () => {
        const cli = greetCli({
            argument: { name: "name", type: "string", tupleTypes: [], isRequired: true, isRest: false },
            options: [{ name: "loud", type: "boolean", description: "" }],
        });
        await cli.invoke("greet", "Alice", "--loud");
        expect(cli.calls).toEqual([{ args: "Alice", options: { loud: true }, thisOptions: { loud: true } }]);
    });

    it("loads only the module of the invoked command", async () => {
        const cli = greetCli();
        await cli.invoke("greet");
        expect(cli.loaded).toEqual(["greet.ts"]);
    });

    it("passes all values when the function declares no argument", async () => {
        const cli = greetCli();
        await cli.invoke("greet", "a", "b");
        expect(cli.calls[0]?.args).toEqual(["a", "b"]);
    });

    it.each([
        ["number", "42", 42],
        ["boolean", "true", true],
        ["boolean", "no", false],
    ] as const)("coerces a %s argument", async (type, value, expected) => {
        const cli = greetCli({ argument: { name: "value", type, tupleTypes: [], isRequired: true, isRest: false } });
        await cli.invoke("greet", value);
        expect(cli.calls[0]?.args).toBe(expected);
    });

    it("leaves a missing optional argument undefined", async () => {
        const cli = greetCli({
            argument: { name: "count", type: "number", tupleTypes: [], isRequired: false, isRest: false },
        });
        await cli.invoke("greet");
        expect(cli.calls[0]?.args).toBeUndefined();
    });

    it("coerces array elements", async () => {
        const cli = greetCli({
            argument: {
                name: "values",
                type: "array",
                elementType: "number",
                tupleTypes: [],
                isRequired: true,
                isRest: false,
            },
        });
        await cli.invoke("greet", "1", "2");
        expect(cli.calls[0]?.args).toEqual([1, 2]);
    });

    it("spreads the values into a rest parameter", async () => {
        const calls: unknown[][] = [];
        const manifest: CommandManifest = {
            name: "cli",
            action: {
                kind: "function",
                module: "sum.ts",
                argument: {
                    name: "values",
                    type: "array",
                    elementType: "number",
                    tupleTypes: [],
                    isRequired: false,
                    isRest: true,
                },
                options: [],
            },
            subcommands: [],
        };
        const loaders = { "sum.ts": async () => ({ default: (...values: unknown[]) => calls.push(values) }) };
        await run(manifest, loaders, ["bun", "cli", "1", "2"]);
        expect(calls).toEqual([[1, 2]]);
    });

    it("coerces tuple elements by position", async () => {
        const cli = greetCli({
            argument: {
                name: "pair",
                type: "tuple",
                tupleTypes: ["string", "number", "boolean"],
                isRequired: true,
                isRest: false,
            },
        });
        await cli.invoke("greet", "a", "2", "on");
        expect(cli.calls[0]?.args).toEqual(["a", 2, true]);
    });

    it("collects repeated array options into a list of their element type", async () => {
        const cli = greetCli({ options: [{ name: "ids", type: "array", elementType: "number", description: "" }] });
        await cli.invoke("greet", "--ids", "1", "--ids", "2");
        await cli.invoke("greet");
        expect(cli.calls.map((call) => call.options)).toEqual([{ ids: [1, 2] }, {}]);
    });

    it("coerces number options and accepts kebab-case flags", async () => {
        const cli = greetCli({ options: [{ name: "maxCount", type: "number", description: "" }] });
        await cli.invoke("greet", "--max-count", "3");
        expect(cli.calls[0]?.options).toEqual({ maxCount: 3 });
    });

    it("runs nested subcommands", async () => {
        const calls: string[] = [];
        const manifest: CommandManifest = {
            name: "cli",
            subcommands: [
                {
                    name: "db",
                    subcommands: [
                        {
                            name: "migrate",
                            action: { kind: "function", module: "db/migrate.ts", options: [] },
                            subcommands: [],
                        },
                    ],
                },
            ],
        };
        const loaders = { "db/migrate.ts": async () => ({ default: () => calls.push("migrate") }) };
        await run(manifest, loaders, ["bun", "cli", "db", "migrate"]);
        expect(calls).toEqual(["migrate"]);
    });

    it("rejects when the default export is not a function", async () => {
        const cli = greetCli({ module: "other.ts" });
        await expect(cli.invoke("greet")).rejects.toThrow("The default export of other.ts is not a function");
    });
});
