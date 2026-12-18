export default function (
    name: string,
    options: {
        /** Tags to add */
        tags?: string[];
        ids?: number[];
    },
) {
    console.log(JSON.stringify({ name, ...options }));
}
