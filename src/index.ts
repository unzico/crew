/** Contents of an optional `crew.config.ts` in the project root. Every field has a default. */
export type Config = {
    /** Name of the CLI and of its binary. Defaults to the `name` in `package.json`, without its npm scope. */
    name?: string;
    /** Directory of the command files, relative to the project root. Defaults to `src`. */
    commandsDir?: string;
};

/**
 * Declares the configuration in `crew.config.ts` with type checking:
 *
 * ```ts
 * import { defineConfig } from "crew";
 *
 * export default defineConfig({ name: "my-cli", commandsDir: "commands" });
 * ```
 */
export function defineConfig(config: Config): Config {
    return config;
}
