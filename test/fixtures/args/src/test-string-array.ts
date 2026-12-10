export default function testStringArray(args: string[]) {
    console.log(args.map((a) => typeof a).join(" "));
}
