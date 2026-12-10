import { describe, it, expect } from "bun:test";
import { generateEntry } from "../src/codegen";
import type { CommandManifest } from "../src/manifest";

const manifest: CommandManifest = {
    name: "cli",
    subcommands: [
        {
            name: "greet",
            description: 'Say "hi" to \\ everyone',
            action: { module: "greet.ts", exportName: "default", options: [] },
            subcommands: [],
        },
    ],
};

describe("generateEntry", () => {
    const code = generateEntry(manifest, { "greet.ts": "/project/src/greet.ts" }, "/crew/dist/runtime.js");

    it("runs the CLI through the runtime's entry point", () => {
        expect(code).toContain(`import { main } from "/crew/dist/runtime.js";`);
        expect(code).toContain("await main(manifest, {");
    });

    it("loads each module with a dynamic import of a literal path", () => {
        expect(code).toContain(`"greet.ts": () => import("/project/src/greet.ts"),`);
        expect(code).not.toContain(`import * as`);
    });

    it("embeds the manifest so that it evaluates to the same data", async () => {
        const start = code.indexOf("const manifest = ") + "const manifest = ".length;
        const json = code.slice(start, code.indexOf(";\n", start));
        expect(JSON.parse(json)).toEqual(manifest);
    });

    it("is valid TypeScript even with quotes in descriptions", () => {
        const transpiler = new Bun.Transpiler({ loader: "ts" });
        expect(() => transpiler.transformSync(code)).not.toThrow();
    });
});
