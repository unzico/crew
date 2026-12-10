import * as ts from "typescript";

/** Primitive type a positional argument or an option is coerced to. */
export type ValueType = "string" | "number" | "boolean";

/** The first parameter of an exported function: the command's positional arguments. */
export type ArgumentMetadata = {
    /** Name of the exported function, or `"default"` for the default export. */
    functionName: string;
    name: string;
    type: ValueType | "array" | "tuple";
    /** Element type when `type` is `"array"`. */
    elementType?: ValueType;
    /** Element types when `type` is `"tuple"`. */
    tupleTypes: ValueType[];
    isRequired: boolean;
};

/** One property of the second parameter of an exported function: a command option. */
export type FlagMetadata = {
    /** Name of the exported function, or `"default"` for the default export. */
    functionName: string;
    name: string;
    type: ValueType;
    description: string;
};

/** Everything crew reads from a command file to register its commands. */
export type CommandMetadata = {
    flags: FlagMetadata[];
    arguments: ArgumentMetadata[];
    hasDefault: boolean;
    /** Names of exported function declarations other than the default export, in source order. */
    namedExports: string[];
    /** JSDoc descriptions, keyed by function name (`"default"` for the default export). */
    descriptions: Record<string, string>;
};

/** Reads the exported functions of a command file and the CLI metadata they declare. */
export function analyzeCommandFile(fileName: string, content: string): CommandMetadata {
    const sourceFile = ts.createSourceFile(fileName, content, ts.ScriptTarget.Latest, true);
    const meta: CommandMetadata = {
        flags: [],
        arguments: [],
        hasDefault: false,
        namedExports: [],
        descriptions: {},
    };

    function visit(node: ts.Node) {
        if (ts.isExportAssignment(node)) {
            meta.hasDefault = true;
        }
        if (ts.isFunctionDeclaration(node) && node.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)) {
            let functionName = node.name?.text || "default";

            // Check if it's a default export
            if (node.modifiers.some((m) => m.kind === ts.SyntaxKind.DefaultKeyword)) {
                meta.hasDefault = true;
                functionName = "default";
            } else {
                meta.namedExports.push(functionName);
            }

            // Extract Description
            const fullText = sourceFile.getFullText();
            const ranges = ts.getLeadingCommentRanges(fullText, node.getFullStart());
            if (ranges && ranges.length > 0) {
                // Use the last comment range before the node (usually the JSDoc)
                const range = ranges[ranges.length - 1];
                if (range) {
                    const comment = fullText.substring(range.pos, range.end);
                    if (comment.startsWith("/**")) {
                        const cleanDescription = comment
                            .replace(/^\/\*\*/, "")
                            .replace(/\*\/$/, "")
                            .replace(/\* /g, "")
                            // Remove lines starting with @ (JSDoc tags)
                            .split("\n")
                            .map((l) => l.trim())
                            .filter((l) => l && !l.startsWith("@") && l !== "*")
                            .join(" ");

                        if (cleanDescription) {
                            meta.descriptions[functionName] = cleanDescription;
                        }
                    }
                }
            }

            // Extract argument info (first parameter)
            if (node.parameters.length > 0) {
                const firstParam = node.parameters[0]!;
                const paramName = firstParam.name.getText();
                let paramType: ArgumentMetadata["type"] = "string"; // default
                let elementType: ValueType | undefined;
                let tupleTypes: ValueType[] = [];

                if (firstParam.type) {
                    if (firstParam.type.kind === ts.SyntaxKind.NumberKeyword) paramType = "number";
                    else if (firstParam.type.kind === ts.SyntaxKind.BooleanKeyword) paramType = "boolean";
                    else if (firstParam.type.kind === ts.SyntaxKind.ArrayType) {
                        paramType = "array";
                        const arrayType = firstParam.type as ts.ArrayTypeNode;
                        if (arrayType.elementType.kind === ts.SyntaxKind.NumberKeyword) elementType = "number";
                        else if (arrayType.elementType.kind === ts.SyntaxKind.BooleanKeyword) elementType = "boolean";
                        else elementType = "string";
                    } else if (
                        ts.isTypeReferenceNode(firstParam.type) &&
                        firstParam.type.typeName.getText() === "Array"
                    ) {
                        paramType = "array";
                        if (firstParam.type.typeArguments && firstParam.type.typeArguments.length > 0) {
                            const arg = firstParam.type.typeArguments[0];
                            if (arg && arg.kind === ts.SyntaxKind.NumberKeyword) elementType = "number";
                            else if (arg && arg.kind === ts.SyntaxKind.BooleanKeyword) elementType = "boolean";
                            else elementType = "string";
                        } else {
                            elementType = "string";
                        }
                    } else if (ts.isTupleTypeNode(firstParam.type)) {
                        paramType = "tuple";
                        tupleTypes = firstParam.type.elements.map((el) => {
                            if (el.kind === ts.SyntaxKind.NumberKeyword) return "number";
                            if (el.kind === ts.SyntaxKind.BooleanKeyword) return "boolean";
                            return "string";
                        });
                    }
                }

                const isRequired = !firstParam.questionToken && !firstParam.initializer;

                meta.arguments.push({
                    functionName,
                    name: paramName,
                    type: paramType,
                    elementType,
                    tupleTypes,
                    isRequired,
                });
            }

            if (node.parameters.length >= 2) {
                const flagsParam = node.parameters[1]!;
                if (flagsParam.type && ts.isTypeLiteralNode(flagsParam.type)) {
                    flagsParam.type.members.forEach((member) => {
                        if (ts.isPropertySignature(member)) {
                            const flagName = member.name.getText();
                            let flagType: ValueType = "string";
                            if (member.type) {
                                if (member.type.kind === ts.SyntaxKind.BooleanKeyword) flagType = "boolean";
                                else if (member.type.kind === ts.SyntaxKind.NumberKeyword) flagType = "number";
                            }

                            const fullText = sourceFile.getFullText();
                            const memberStart = member.getFullStart();
                            const nameStart = member.name.getStart();
                            const commentRange = fullText.substring(memberStart, nameStart).trim();

                            const description = commentRange
                                .replace(/^\/\*\*/, "")
                                .replace(/\*\/$/, "")
                                .replace(/\*/g, "")
                                .split("\n")
                                .map((l) => l.trim())
                                .filter(Boolean)
                                .join(" ");

                            meta.flags.push({
                                functionName,
                                name: flagName,
                                type: flagType,
                                description,
                            });
                        }
                    });
                }
            }
        }
        ts.forEachChild(node, visit);
    }
    visit(sourceFile);
    return meta;
}
