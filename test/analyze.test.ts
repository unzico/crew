import { describe, it, expect } from "bun:test";
import { analyzeCommandFiles, type ArgumentMetadata, type OptionMetadata } from "../src/analyze";

/** Analyzes `/project/command.ts` with the given content; `files` adds more in-memory files to `/project`. */
function analyze(content: string, files: Record<string, string> = {}) {
    const sources: Record<string, string> = { "/project/command.ts": content };
    for (const [name, text] of Object.entries(files)) sources[`/project/${name}`] = text;
    return analyzeCommandFiles(["/project/command.ts"], { sources }).get("/project/command.ts")!;
}

const stringArgument = (name: string): ArgumentMetadata => ({
    name,
    type: "string",
    tupleTypes: [],
    isRequired: true,
    isRest: false,
});

describe("analyzeCommandFiles", () => {
    describe("default export", () => {
        it("detects a default function", () => {
            expect(analyze(`export default function () {}`).hasDefault).toBe(true);
        });

        it("reports a file without default export", () => {
            expect(analyze(`export function helper() {}`)).toEqual({ hasDefault: false, options: [] });
        });

        it("reads a default exported arrow function", () => {
            const meta = analyze(`export default (name: string, options: { loud?: boolean }) => {};`);
            expect(meta.argument).toEqual(stringArgument("name"));
            expect(meta.options).toEqual([{ name: "loud", type: "boolean", description: "" }]);
        });

        it("reads a function exported by name as default", () => {
            const meta = analyze(`
                /** Greets */
                function greet(name: string) {}
                export default greet;
            `);
            expect(meta.description).toBe("Greets");
            expect(meta.argument).toEqual(stringArgument("name"));
        });

        it("reads the description from JSDoc on one line and without tags", () => {
            const meta = analyze(`
                /**
                 * Greets someone.
                 * Says "hi".
                 * @param name Who to greet
                 */
                export default function (name: string) {}
            `);
            expect(meta.description).toBe('Greets someone. Says "hi".');
        });
    });

    describe("argument", () => {
        it.each([
            ["string", "string"],
            ["number", "number"],
            ["boolean", "boolean"],
        ])("reads %s as %s", (tsType, expected) => {
            const meta = analyze(`export default function (value: ${tsType}) {}`);
            expect(meta.argument).toEqual({
                name: "value",
                type: expected as "string",
                tupleTypes: [],
                isRequired: true,
                isRest: false,
            });
        });

        it("reads its description from @param", () => {
            const description = (code: string) => analyze(code).argument?.description;

            expect(description(`/** @param name Who to\n *   greet */ export default function (name: string) {}`)).toBe(
                "Who to greet",
            );
            expect(description(`/** @param name - Who to greet */ export default (name: string) => {};`)).toBe(
                "Who to greet",
            );
            expect(description(`/** @param values Numbers */ export default function (...values: number[]) {}`)).toBe(
                "Numbers",
            );
            expect(description(`/** Greets. */ export default function (name: string) {}`)).toBeUndefined();
        });

        it("reads literal types and their unions as choices", () => {
            const argument = (declaration: string) => analyze(`export default function (${declaration}) {}`).argument;

            expect(argument(`env: "dev" | "prod"`)).toMatchObject({ type: "string", choices: ["dev", "prod"] });
            expect(argument(`level: 1 | 2 | 3`)).toMatchObject({ type: "number", choices: ["1", "2", "3"] });
            expect(argument(`answer: 42`)).toMatchObject({ type: "number", choices: ["42"] });
            expect(argument(`envs: ("dev" | "prod")[]`)).toMatchObject({
                type: "array",
                elementType: "string",
                choices: ["dev", "prod"],
            });

            const meta = analyze(`
                enum Mode { Fast = "fast", Slow = "slow" }
                export default function (mode: Mode) {}
            `);
            expect(meta.argument).toMatchObject({ type: "string", choices: ["fast", "slow"] });
        });

        it("reads mixed unions as strings without choices", () => {
            const meta = analyze(`export default function (value: "auto" | 42) {}`);
            expect(meta.argument?.type).toBe("string");
            expect(meta.argument?.choices).toBeUndefined();
        });

        it("marks optional arguments and arguments with defaults as not required", () => {
            expect(analyze(`export default function (value?: number) {}`).argument).toEqual({
                name: "value",
                type: "number",
                tupleTypes: [],
                isRequired: false,
                isRest: false,
            });
            expect(analyze(`export default function (value = 1) {}`).argument?.isRequired).toBe(false);
        });

        it("reads arrays in every notation", () => {
            for (const tsType of ["number[]", "Array<number>", "ReadonlyArray<number>", "readonly number[]"]) {
                const meta = analyze(`export default function (values: ${tsType}) {}`);
                expect([meta.argument?.type, meta.argument?.elementType]).toEqual(["array", "number"]);
            }
        });

        it("reads rest parameters as arrays and marks them", () => {
            const meta = analyze(`export default function (...values: boolean[]) {}`);
            expect([meta.argument?.type, meta.argument?.elementType]).toEqual(["array", "boolean"]);
            expect(meta.argument?.isRest).toBe(true);
            expect(analyze(`export default function (values: boolean[]) {}`).argument?.isRest).toBe(false);
        });

        it("reads tuples", () => {
            const meta = analyze(`export default function (pair: [string, number, boolean]) {}`);
            expect(meta.argument?.type).toBe("tuple");
            expect(meta.argument?.tupleTypes).toEqual(["string", "number", "boolean"]);
        });

        it("names destructured arguments args", () => {
            const meta = analyze(`export default function ([email, password]: [string, string]) {}`);
            expect(meta.argument?.name).toBe("args");
        });

        it("resolves type aliases", () => {
            const meta = analyze(`
                type Ids = number[];
                export default function (ids: Ids) {}
            `);
            expect([meta.argument?.type, meta.argument?.elementType]).toEqual(["array", "number"]);
        });
    });

    describe("options", () => {
        const expected: OptionMetadata[] = [
            { name: "verbose", type: "boolean", description: "Print more output" },
            { name: "count", type: "number", description: "How many times" },
            { name: "name", type: "string", description: "" },
        ];
        const members = `
            /** Print more output */
            verbose?: boolean;
            /** How many times */
            count?: number;
            name?: string;
        `;

        it("reads an inline type literal", () => {
            const meta = analyze(`export default function (_: string, options: { ${members} }) {}`);
            expect(meta.options).toEqual(expected);
        });

        it("resolves a type alias", () => {
            const meta = analyze(`
                type Options = { ${members} };
                export default function (_: string, options: Options) {}
            `);
            expect(meta.options).toEqual(expected);
        });

        it("resolves an interface", () => {
            const meta = analyze(`
                interface Options { ${members} }
                export default function (_: string, options: Options) {}
            `);
            expect(meta.options).toEqual(expected);
        });

        it("resolves a type imported from another file", () => {
            const meta = analyze(
                `
                import type { Options } from "./_options";
                export default function (_: string, options: Options) {}
                `,
                { "_options.ts": `export type Options = { ${members} };` },
            );
            expect(meta.options).toEqual(expected);
        });

        it("resolves utility types", () => {
            const meta = analyze(`
                type All = { force: boolean; retries: number; tag: string };
                export default function (_: string, options: Partial<Pick<All, "force" | "retries">>) {}
            `);
            expect(meta.options.map((o) => [o.name, o.type])).toEqual([
                ["force", "boolean"],
                ["retries", "number"],
            ]);
        });

        it("reads array options with their element type", () => {
            const meta = analyze(
                `export default function (_: string, options: { tags?: string[]; ids?: ReadonlyArray<number> }) {}`,
            );
            expect(meta.options).toEqual([
                { name: "tags", type: "array", elementType: "string", description: "" },
                { name: "ids", type: "array", elementType: "number", description: "" },
            ]);
        });

        it("reads literal unions as choices", () => {
            const meta = analyze(
                `export default function (_: string, options: { env?: "dev" | "prod"; levels?: (1 | 2)[] }) {}`,
            );
            expect(meta.options).toEqual([
                { name: "env", type: "string", choices: ["dev", "prod"], description: "" },
                { name: "levels", type: "array", elementType: "number", choices: ["1", "2"], description: "" },
            ]);
        });

        it("accepts an optional options parameter", () => {
            const meta = analyze(`export default function (_: string, options?: { dryRun?: boolean }) {}`);
            expect(meta.options).toEqual([{ name: "dryRun", type: "boolean", description: "" }]);
        });
    });

    it("analyzes several files in one program", () => {
        const result = analyzeCommandFiles(["/project/a.ts", "/project/b.ts"], {
            sources: {
                "/project/a.ts": `export default function (n: number) {}`,
                "/project/b.ts": `export const value = 1;`,
            },
        });
        expect(result.get("/project/a.ts")?.argument?.type).toBe("number");
        expect(result.get("/project/b.ts")?.hasDefault).toBe(false);
    });
});
