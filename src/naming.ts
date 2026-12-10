/** Turns `camelCase` and `PascalCase` names into the `kebab-case` used for commands and options. */
export function toKebabCase(name: string) {
    return name.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase();
}
