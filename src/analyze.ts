import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import * as ts from "typescript";

/** Primitive type a positional argument or an option is coerced to. */
export type ValueType = "string" | "number" | "boolean";

/** The first parameter of the command function: the command's positional arguments. */
export type ArgumentMetadata = {
    name: string;
    /** The text of the parameter's `@param` tag, if it has one. */
    description?: string;
    type: ValueType | "array" | "tuple";
    /** Element type when `type` is `"array"`. */
    elementType?: ValueType;
    /** Element types when `type` is `"tuple"`. */
    tupleTypes: ValueType[];
    /** The only values allowed: those of a literal type or a union of literals; for arrays, those of each element. */
    choices?: string[];
    isRequired: boolean;
    /** Whether it is a rest parameter (`...values`), which receives each value as an argument of its own. */
    isRest: boolean;
};

/** One property of the second parameter of the command function: a command option. */
export type OptionMetadata = {
    name: string;
    /** An `"array"` option can be given repeatedly, each time with one value. */
    type: ValueType | "array";
    /** Element type when `type` is `"array"`. */
    elementType?: ValueType;
    /** The only values allowed: those of a literal type or a union of literals; for arrays, those of each element. */
    choices?: string[];
    description: string;
};

/** How crew reads a single value: its type, and the only values allowed, if any. */
type ValueSpec = { type: ValueType; choices?: string[] };

/** What crew reads from the default export of a command file. */
export type CommandMetadata = {
    hasDefault: boolean;
    /** The JSDoc of the default export, without tags. */
    description?: string;
    argument?: ArgumentMetadata;
    options: OptionMetadata[];
};

export type AnalyzeOptions = {
    /** File contents keyed by file name, used instead of reading those files from disk. */
    sources?: Record<string, string>;
};

const COMPILER_OPTIONS: ts.CompilerOptions = {
    target: ts.ScriptTarget.ESNext,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    allowImportingTsExtensions: true,
    allowJs: true,
    strict: true,
    noEmit: true,
    skipLibCheck: true,
    // Only the ES5 library: it holds the types analysis needs (arrays, utility types) and loads fast.
    lib: ["lib.es5.d.ts"],
    types: [],
};

/**
 * Reads the CLI metadata of the default export of each command file. Types are resolved with the
 * TypeScript type checker, so arguments and options may use type aliases, interfaces and imported types.
 */
export function analyzeCommandFiles(fileNames: string[], options: AnalyzeOptions = {}): Map<string, CommandMetadata> {
    const program = ts.createProgram(fileNames, COMPILER_OPTIONS, createHost(options.sources ?? {}));
    const checker = program.getTypeChecker();

    return new Map(
        fileNames.map((fileName) => {
            const sourceFile = program.getSourceFile(fileName);
            if (!sourceFile) throw new Error(`Could not read ${fileName}`);
            return [fileName, analyzeSourceFile(sourceFile, checker)];
        }),
    );
}

function analyzeSourceFile(sourceFile: ts.SourceFile, checker: ts.TypeChecker): CommandMetadata {
    const moduleSymbol = checker.getSymbolAtLocation(sourceFile);
    const exported = moduleSymbol && checker.getExportsOfModule(moduleSymbol).find((s) => s.escapedName === "default");
    if (!exported) return { hasDefault: false, options: [] };

    const symbol = exported.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(exported) : exported;
    const signature = checker.getTypeOfSymbolAtLocation(symbol, sourceFile).getCallSignatures()[0];
    const [argumentParameter, optionsParameter] = signature?.getParameters() ?? [];

    return {
        hasDefault: true,
        description: documentation(exported, checker) || documentation(symbol, checker) || undefined,
        argument: argumentParameter && readArgument(argumentParameter, checker),
        options: optionsParameter ? readOptions(optionsParameter, checker) : [],
    };
}

function readArgument(parameter: ts.Symbol, checker: ts.TypeChecker): ArgumentMetadata {
    const declaration =
        parameter.valueDeclaration && ts.isParameter(parameter.valueDeclaration)
            ? parameter.valueDeclaration
            : undefined;
    const type = checker.getNonNullableType(checker.getTypeOfSymbol(parameter));
    const isOptional = declaration !== undefined && checker.isOptionalParameter(declaration);
    const name = declaration && ts.isIdentifier(declaration.name) ? parameter.name : "args";
    const isRest = declaration?.dotDotDotToken !== undefined;
    // TypeScript reads `@param name - text` with the dash, which is a common way to write it.
    const description = documentation(parameter, checker).replace(/^-\s*/, "") || undefined;
    const base = { name, description, tupleTypes: [], isRequired: !isOptional, isRest };

    if (checker.isTupleType(type)) {
        return {
            ...base,
            type: "tuple",
            tupleTypes: checker.getTypeArguments(type as ts.TypeReference).map((element) => readValue(element).type),
        };
    }
    if (checker.isArrayType(type)) {
        const element = readElement(type, checker);
        return { ...base, type: "array", elementType: element.type, choices: element.choices };
    }
    return { ...base, ...readValue(type) };
}

function readOptions(parameter: ts.Symbol, checker: ts.TypeChecker): OptionMetadata[] {
    const type = checker.getNonNullableType(checker.getTypeOfSymbol(parameter));

    return checker.getPropertiesOfType(type).map((property) => {
        const propertyType = checker.getNonNullableType(checker.getTypeOfSymbol(property));
        const description = documentation(property, checker);
        if (checker.isArrayType(propertyType)) {
            const element = readElement(propertyType, checker);
            return {
                name: property.name,
                type: "array",
                elementType: element.type,
                choices: element.choices,
                description,
            };
        }
        return { name: property.name, ...readValue(propertyType), description };
    });
}

/** How crew reads each element of an array type. */
function readElement(arrayType: ts.Type, checker: ts.TypeChecker): ValueSpec {
    const [element] = checker.getTypeArguments(arrayType as ts.TypeReference);
    return element ? readValue(element) : { type: "string" };
}

/** A literal type, or a union of literals of one kind, such as `"dev" | "prod"`, only allows its own values. */
function readValue(type: ts.Type): ValueSpec {
    const members = type.isUnion() ? type.types : [type];
    if (members.every((member) => member.isStringLiteral())) {
        return { type: "string", choices: members.map((member) => member.value) };
    }
    if (members.every((member) => member.isNumberLiteral())) {
        return { type: "number", choices: members.map((member) => String(member.value)) };
    }
    return { type: valueType(type) };
}

/** Numbers and booleans are coerced; every other type is passed on as the string the user typed. */
function valueType(type: ts.Type): ValueType {
    if (type.flags & ts.TypeFlags.NumberLike) return "number";
    if (type.flags & ts.TypeFlags.BooleanLike) return "boolean";
    return "string";
}

/** The JSDoc text of a symbol without tags, on one line. */
function documentation(symbol: ts.Symbol, checker: ts.TypeChecker) {
    return ts
        .displayPartsToString(symbol.getDocumentationComment(checker))
        .replace(/\s*\n\s*/g, " ")
        .trim();
}

/** A compiler host that reads the given sources from memory and TypeScript's own library from `LIB_DIR`. */
function createHost(sources: Record<string, string>): ts.CompilerHost {
    const host = ts.createCompilerHost(COMPILER_OPTIONS);
    const libDir = findLibDir();
    const { fileExists, readFile, directoryExists } = host;

    host.getDefaultLibLocation = () => libDir;
    host.getDefaultLibFileName = () => join(libDir, "lib.es5.d.ts");
    host.fileExists = (fileName) => fileName in sources || fileExists(fileName);
    host.readFile = (fileName) => sources[fileName] ?? readFile(fileName);
    host.directoryExists = (dir) =>
        Object.keys(sources).some((fileName) => fileName.startsWith(`${dir}/`)) || (directoryExists?.(dir) ?? true);
    host.getSourceFile = (fileName, languageVersion) => {
        const text = host.readFile(fileName);
        return text === undefined ? undefined : ts.createSourceFile(fileName, text, languageVersion, true);
    };

    return host;
}

/**
 * TypeScript's library files: copied to `dist/typescript-lib` by crew's build, because the bundled
 * compiler cannot find them in its own package; taken from the `typescript` package when running from source.
 */
function findLibDir() {
    const bundled = join(import.meta.dir, "typescript-lib");
    return existsSync(bundled) ? bundled : dirname(Bun.resolveSync("typescript/lib/lib.es5.d.ts", import.meta.dir));
}
