import {defineConfig} from "vitest/config"
import * as path from "node:path"

export default defineConfig({
    test: {
        setupFiles: ["vitest.setup.ts"],
        // tests that load a whole project need more than the default 5 s when several suites share the machine
        testTimeout: 30_000,
        globals: true,
        environment: "jsdom"
    },
    esbuild: {
        target: "ESNext"
    },
    resolve: {
        alias: {
            "@test-files": path.resolve(__dirname, "../../../test-files")
        }
    }
})