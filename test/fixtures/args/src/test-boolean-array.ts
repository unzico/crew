export default function testBooleanArray(args: boolean[]) {
    console.log(args.map((a) => typeof a).join(" "));
}
