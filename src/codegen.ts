import type { CommandMetadata } from "./analyze";

/** A command file in the base directory, with the metadata read from it. */
export type CommandFile = {
    /** Path relative to the base directory, e.g. `db/migrate.ts`. */
    file: string;
    /** Absolute path, used as import specifier. */
    fullPath: string;
    meta: CommandMetadata;
};

/** Generates the source of the CLI entry point, which registers every command with commander. */
export function generateEntry(name: string, commandFiles: CommandFile[]): string {
    const importStatements: string[] = [`import { Command } from "commander";`];
    const setupStatements: string[] = [`const program = new Command();`, `program.name("${name}");`];

    // Helper to track which command variables exist
    // Map<LogicalPath, VariableName>
    // Root is "" -> "program"
    const commandVars = new Map<string, string>();
    commandVars.set("", "program");

    let varCounter = 0;
    const nextVar = () => `cmd_${++varCounter}`;

    // FILE COUNTER for uniqueness of file metadata variables
    let fileCounter = 0;

    for (const { file, fullPath, meta } of commandFiles) {
        fileCounter++; // Increment file counter for each file
        const cleanPath = file.replace(/\.(ts|js)$/, ""); // remove extension
        const parts = cleanPath.split("/");
        const isIndex = parts[parts.length - 1] === "index";
        const dirParts = parts.slice(0, -1);
        let currentPath = "";

        // Create structure for directories
        for (const part of dirParts) {
            const parentPath = currentPath;
            currentPath = currentPath ? `${currentPath}/${part}` : part;

            if (!commandVars.has(currentPath)) {
                const newVar = nextVar();
                commandVars.set(currentPath, newVar);
                const cmdName = toKebabCase(part);
                setupStatements.push(`const ${newVar} = ${commandVars.get(parentPath)}.command("${cmdName}");`);
            }
        }

        const fileVar = `mod_${fileCounter}_${cleanPath.replace(/[^a-zA-Z0-9]/g, "_")}`;

        importStatements.push(`import * as ${fileVar} from "${fullPath}";`);

        // Determine which command variable this file configures
        let targetVar: string;
        if (isIndex) {
            // It configures the directory's command (which might just have been created or exists)
            // If root index.ts
            if (dirParts.length === 0) {
                targetVar = "program";
            } else {
                targetVar = commandVars.get(dirParts.join("/"))!;
            }
        } else {
            // It's a leaf command file (e.g. "migrate.ts" inside "db")
            // We need to create a new command for it
            const name = parts[parts.length - 1];
            const cmdName = toKebabCase(name || "");

            // Parent is the directory command
            const parentPath = dirParts.join("/");
            const pVar = commandVars.get(parentPath)!;

            targetVar = nextVar();
            setupStatements.push(`const ${targetVar} = ${pVar}.command("${cmdName}");`);
        }

        // Now apply the module to the targetVar command
        // 1. Default export (action)
        if (meta.hasDefault) {
            if (meta.descriptions["default"]) {
                setupStatements.push(`${targetVar}.description(${JSON.stringify(meta.descriptions["default"])});`);
            }

            const defaultArgs = meta.arguments.find((a) => a.functionName === "default");

            // Configure argument
            if (defaultArgs && defaultArgs.type !== "array") {
                // Single argument mode
                const argName = defaultArgs.name;
                const argDef = defaultArgs.isRequired ? `<${argName}>` : `[${argName}]`;
                setupStatements.push(`${targetVar}.argument("${argDef}");`);
            } else {
                // Array/Rest mode (default behavior)
                setupStatements.push(`${targetVar}.argument("[args...]");`);
            }

            setupStatements.push(`
${targetVar}.action(async (args, options, command) => {
    let parsedArgs = args;
    // Coercion logic for single argument
    const argMeta = meta_${fileCounter}.arguments.find(a => a.functionName === "default");
    if (argMeta && argMeta.type !== "array") {
         if (argMeta.type === "number") {
             parsedArgs = Number(args);
         } else if (argMeta.type === "boolean") {
             parsedArgs = (args === "true" || args === "1" || args === "on");
         }
    }
    
    // Coercion logic for flags
    const flagMeta = meta_${fileCounter}.flags.filter(f => f.functionName === "default");
    for (const flag of flagMeta) {
         if (flag.type === "number" && options[flag.name] !== undefined) {
             options[flag.name] = Number(options[flag.name]);
         }
    }
    await ${fileVar}.default.call({ options }, parsedArgs, options);
});
`);
        }

        // 2. Flags from default export
        // We need to find flags for "default"
        // We need to find flags for "default"
        const defaultFlags = meta.flags.filter((f) => f.functionName === "default" || f.functionName === "undefined");
        for (const flag of defaultFlags) {
            const flagName = toKebabCase(flag.name);
            const desc = flag.description || "";
            if (flag.type === "boolean") {
                setupStatements.push(`${targetVar}.option("--${flagName}", "${desc}");`);
            } else {
                setupStatements.push(`${targetVar}.option("--${flagName} <value>", "${desc}");`);
            }
        }

        setupStatements.push(`
const meta_${fileCounter} = ${JSON.stringify(meta)};
for (const [key, val] of Object.entries(${fileVar})) {
if (key === "default" || key.startsWith("_")) continue;
if (typeof val === "function") {
            const k = key.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase();

            let subCmd;
            try { subCmd = ${targetVar}.commands.find(c => c.name() === k); } catch (e) { }
            if (!subCmd) subCmd = ${targetVar}.command(k);

            // Set description if available
            if (meta_${fileCounter}.descriptions[key]) {
                subCmd.description(meta_${fileCounter}.descriptions[key]);
            }

            const argMeta = meta_${fileCounter}.arguments.find(a => a.functionName === key);
            if (argMeta && argMeta.type !== "array" && argMeta.type !== "tuple") {
                 const argDef = argMeta.isRequired ? "<" + argMeta.name + ">" : "[" + argMeta.name + "]";
                 subCmd.argument(argDef);
            } else {
                 subCmd.argument("[args...]");
            }

            const flags = meta_${fileCounter}.flags.filter(f => f.functionName === key);
            for (const flag of flags) {
                const flagName = flag.name.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase();
                if (flag.type === "boolean") subCmd.option("--" + flagName, flag.description);
                else subCmd.option("--" + flagName + " <value>", flag.description);
            }

            subCmd.action(async (args, options) => {
                let parsedArgs = args;
                 if (argMeta) {
                    if (argMeta.type === "array" && argMeta.elementType) {
                        if (argMeta.elementType === "number") {
                            parsedArgs = args.map((a: string) => Number(a));
                        } else if (argMeta.elementType === "boolean") {
                            parsedArgs = args.map((a: string) => (a === "true" || a === "1" || a === "on"));
                        }
                    } else if (argMeta.type === "tuple" && argMeta.tupleTypes) {
                        parsedArgs = args.map((a: string, i: number) => {
                            const type = argMeta.tupleTypes[i] || "string";
                            if (type === "number") return Number(a);
                            if (type === "boolean") return (a === "true" || a === "1" || a === "on");
                            return a;
                        });
                    } else if (argMeta.type !== "array" && argMeta.type !== "tuple") {
                         if (argMeta.type === "number") {
                             parsedArgs = Number(args);
                         } else if (argMeta.type === "boolean") {
                             parsedArgs = (args === "true" || args === "1" || args === "on" || args === "true");
                         }
                    }
                }

                // Coerce flags
                const flagMeta = meta_${fileCounter}.flags.filter(f => f.functionName === key);
                for (const flag of flagMeta) {
                     if (flag.type === "number" && options[flag.name] !== undefined) {
                         options[flag.name] = Number(options[flag.name]);
                     }
                }
                await val.call({ options }, parsedArgs, options);
            });
        }
    }
    `);
    }

    setupStatements.push(`program.parse(process.argv); `);

    return `
${importStatements.join("\n")}

${setupStatements.join("\n")}
    `;
}

function toKebabCase(str: string) {
    return str.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase();
}
