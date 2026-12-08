import * as path from "node:path"
import {fileURLToPath} from "node:url"
import {build} from "esbuild"

const root = path.dirname(fileURLToPath(import.meta.url))

// the script worker as one classic script, a sandboxed frame starts it from a blob that may import nothing
await build({
    entryPoints: [path.resolve(root, "../src/ScriptWorker.ts")], outfile: path.resolve(root, "../dist/ScriptWorker.bundle.js"),
    bundle: true, format: "iife", platform: "browser", target: "es2022", minify: true, logLevel: "warning"
})
