export default function (
    env: "dev" | "prod",
    options: {
        /** Where to deploy */
        region?: "eu" | "us";
        level?: 1 | 2;
    },
) {
    console.log(JSON.stringify({ env, ...options }));
}
