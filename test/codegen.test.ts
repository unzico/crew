import { describe, it, expect } from "bun:test";
import { analyzeCommandFile } from "../src/analyze";
import { generateEntry, type CommandFile } from "../src/codegen";

const commandFile = (file: string, content: string): CommandFile => {
    const fullPath = `/project/src/${file}`;
    return { file, fullPath, meta: analyzeCommandFile(fullPath, content) };
};

describe("generateEntry", () => {
    it("names the program", () => {
        const code = generateEntry("my-cli", []);
        expect(code).toContain(`program.name("my-cli");`);
        expect(code).toContain("program.parse(process.argv);");
    });

    it("imports every command file by its absolute path", () => {
        const code = generateEntry("cli", [commandFile("greet.ts", "export default function () {}")]);
        expect(code).toContain(`from "/project/src/greet.ts";`);
    });

    it("registers directories and files as kebab-case commands", () => {
        const code = generateEntry("cli", [commandFile("dbTools/runMigration.ts", "export default function () {}")]);
        expect(code).toContain(`program.command("db-tools");`);
        expect(code).toContain(`.command("run-migration");`);
    });

    it("lets index files configure their directory command", () => {
        const code = generateEntry("cli", [
            commandFile("db/index.ts", "/** Database tools */ export default function () {}"),
        ]);
        expect(code).toContain(`cmd_1.description("Database tools");`);
    });

    it("registers options with a value placeholder unless they are boolean", () => {
        const code = generateEntry("cli", [
            commandFile("greet.ts", "export default function (_: string, o: { loud?: boolean; name?: string }) {}"),
        ]);
        expect(code).toContain(`.option("--loud", "");`);
        expect(code).toContain(`.option("--name <value>", "");`);
    });
});
