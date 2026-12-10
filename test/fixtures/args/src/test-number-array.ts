export default function testNumberArray(args: number[]) {
    console.log(args.map((a) => typeof a).join(" "));
}
