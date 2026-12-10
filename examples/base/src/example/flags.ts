export default function flags(
    _args: string[],
    flags: {
        /** Output as JSON */
        json: boolean;
        /** Some random flag */
        random?: boolean;
        /** A number */
        num?: number;
        /** A string */
        str?: string;
    },
) {
    console.log("This command accepts arguments and flags:", flags);
}
