import { describe, expect, it } from "bun:test";
import { readScriptDescription } from "../src/script";

describe("readScriptDescription", () => {
    it("reads the comment at the top, joined into one line", () => {
        expect(readScriptDescription("# Back up the database\n# to a file.\npg_dump > out.sql\n")).toBe(
            "Back up the database to a file.",
        );
    });

    it("skips the shebang line and blank lines before the comment", () => {
        expect(readScriptDescription("#!/usr/bin/env bash\n\n# Deploy the app\nset -e\n")).toBe("Deploy the app");
    });

    it("stops at the end of the first paragraph", () => {
        const script = "#!/bin/bash\n# Deploy the app\n#\n# Usage: deploy [env]\necho deploying\n";
        expect(readScriptDescription(script)).toBe("Deploy the app");
    });

    it("ignores decoration lines and shellcheck directives", () => {
        const script = "#############\n# shellcheck disable=SC2086\n## Clean up   \n#############\nrm -rf tmp\n";
        expect(readScriptDescription(script)).toBe("Clean up");
    });

    it("reads Windows line endings", () => {
        expect(readScriptDescription("# Line one\r\n# line two\r\necho\r\n")).toBe("Line one line two");
    });

    it("has no description without a comment before the first command", () => {
        expect(readScriptDescription("echo hi\n# Not a header\n")).toBeUndefined();
        expect(readScriptDescription("#!/bin/sh\n")).toBeUndefined();
        expect(readScriptDescription("")).toBeUndefined();
    });
});
