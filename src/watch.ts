import { watch } from "node:fs";

/**
 * Runs `build` once, then again whenever a file below the working directory that matches `globPattern` changes.
 * Changes during a build queue exactly one more build. Runs until SIGINT or SIGTERM.
 */
export async function watchAndBuild(globPattern: string, build: () => Promise<void>) {
    await build();

    console.log(`\nWatching for changes matching: ${globPattern}`);
    console.log("Press Ctrl+C to stop.\n");

    const glob = new Bun.Glob(globPattern);
    let isBuilding = false;
    let pendingBuild = false;

    const triggerBuild = async () => {
        if (isBuilding) {
            pendingBuild = true;
            return;
        }

        isBuilding = true;
        console.log("Change detected, rebuilding...");
        try {
            await build();
        } catch (e) {
            console.error("Build failed:", e);
        } finally {
            isBuilding = false;
            if (pendingBuild) {
                pendingBuild = false;
                triggerBuild();
            }
        }
    };

    const debouncedBuild = debounce(triggerBuild, 200);

    const watcher = watch(process.cwd(), { recursive: true }, (_, filename) => {
        if (filename && glob.match(filename)) {
            debouncedBuild();
        }
    });

    const teardown = () => {
        console.log("\nStopping watch mode...");
        watcher.close();
        process.exit(0);
    };

    process.on("SIGINT", teardown);
    process.on("SIGTERM", teardown);
}

function debounce(func: () => void, wait: number) {
    let timeout: Timer;

    return () => {
        clearTimeout(timeout);
        timeout = setTimeout(func, wait);
    };
}
