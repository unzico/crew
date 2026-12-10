import type { SharedOptions } from "./_shared/options";

export default function imported(_: string, options: SharedOptions) {
    console.log(JSON.stringify(options));
}
