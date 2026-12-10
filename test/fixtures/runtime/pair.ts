export default function (pair: [string, number, boolean]) {
    console.log(pair.map((value) => typeof value).join(" "));
}
