/**
 * Reads the help text of a shell script from its header: the first paragraph of the comment block
 * at the top, after an optional shebang line, joined into one line. A blank comment line ends the
 * paragraph, and `shellcheck` directives are skipped.
 *
 * ```sh
 * #!/usr/bin/env bash
 * # Back up the database
 * # to a file.             → "Back up the database to a file."
 * #
 * # Usage: backup [file]   (not part of the description)
 * ```
 */
export function readScriptDescription(script: string): string | undefined {
    const lines = script.split(/\r?\n/);
    if (lines[0]?.startsWith("#!")) lines.shift();

    const paragraph: string[] = [];
    for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith("#")) {
            if (trimmed === "" && paragraph.length === 0) continue;
            break;
        }

        const text = trimmed.replace(/^#+\s*/, "");
        if (text.startsWith("shellcheck ")) continue;
        if (text === "") {
            if (paragraph.length > 0) break;
            continue;
        }
        paragraph.push(text);
    }

    return paragraph.join(" ") || undefined;
}
