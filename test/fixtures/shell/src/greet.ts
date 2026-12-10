/** A TypeScript command next to the scripts */
export default function (name: string, options: { loud?: boolean }) {
    console.log(options.loud ? `HELLO, ${name.toUpperCase()}!` : `Hello, ${name}`);
}
