/**
 * Says "hi" with a \ backslash
 */
export default function (
    _: string,
    options: {
        /** Use "quotes" */
        loud?: boolean;
    },
) {
    console.log("quoted ran");
}
