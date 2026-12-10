import { describe, it, expect } from "bun:test";
import { analyzeCommandFile } from "../src/analyze";

const analyze = (content: string) => analyzeCommandFile("command.ts", content);

describe("analyzeCommandFile", () => {
    it("detects a default export function", () => {
        const meta = analyze(`export default function () {}`);
        expect(meta.hasDefault).toBe(true);
    });

    it("reports no default export for named exports only", () => {
        const meta = analyze(`export function sub() {}`);
        expect(meta.hasDefault).toBe(false);
    });

    it("lists named function exports in source order", () => {
        const meta = analyze(`
            export default function () {}
            export function second() {}
            export function first() {}
            function internal() {}
        `);
        expect(meta.namedExports).toEqual(["second", "first"]);
    });

    it("reads the description from JSDoc without tags", () => {
        const meta = analyze(`
            /**
             * Greets someone.
             * Second line.
             * @param name Who to greet
             */
            export default function (name: string) {}
        `);
        expect(meta.descriptions["default"]).toBe("Greets someone. Second line.");
    });

    it("keys descriptions of named exports by function name", () => {
        const meta = analyze(`
            /** Runs the sub command */
            export function sub() {}
        `);
        expect(meta.descriptions["sub"]).toBe("Runs the sub command");
    });

    it.each([
        ["string", "string"],
        ["number", "number"],
        ["boolean", "boolean"],
    ])("reads a %s argument", (tsType, expected) => {
        const meta = analyze(`export default function (value: ${tsType}) {}`);
        expect(meta.arguments).toEqual([
            {
                functionName: "default",
                name: "value",
                type: expected as "string",
                elementType: undefined,
                tupleTypes: [],
                isRequired: true,
            },
        ]);
    });

    it("marks optional arguments as not required", () => {
        const meta = analyze(`export default function (value?: string) {}`);
        expect(meta.arguments[0]?.isRequired).toBe(false);
    });

    it("reads array arguments in both notations", () => {
        const meta = analyze(`
            export function short(values: number[]) {}
            export function generic(values: Array<boolean>) {}
        `);
        expect(meta.arguments.map((a) => [a.functionName, a.type, a.elementType])).toEqual([
            ["short", "array", "number"],
            ["generic", "array", "boolean"],
        ]);
    });

    it("reads tuple arguments", () => {
        const meta = analyze(`export function pair(values: [string, number, boolean]) {}`);
        expect(meta.arguments[0]?.type).toBe("tuple");
        expect(meta.arguments[0]?.tupleTypes).toEqual(["string", "number", "boolean"]);
    });

    it("reads options from an inline type literal", () => {
        const meta = analyze(`
            export default function (
                _: string,
                options: {
                    /** Print more output */
                    verbose?: boolean;
                    /** How many times */
                    count?: number;
                    name?: string;
                },
            ) {}
        `);
        expect(meta.flags).toEqual([
            { functionName: "default", name: "verbose", type: "boolean", description: "Print more output" },
            { functionName: "default", name: "count", type: "number", description: "How many times" },
            { functionName: "default", name: "name", type: "string", description: "" },
        ]);
    });
});
