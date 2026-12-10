export default function testTuple(args: [string, number, boolean]) {
    console.log(args.map((a) => typeof a).join(" "));
}
