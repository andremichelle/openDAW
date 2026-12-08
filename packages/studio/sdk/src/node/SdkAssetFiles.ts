import {copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync} from "node:fs"
import {createRequire} from "node:module"
import {dirname, join, relative} from "node:path"

// where the SDK's runtime files come from in node_modules and where they go below the served folder
export namespace SdkAssetFiles {
    export type File = { readonly source: string, readonly path: string }

    // written first and completed last, a copy that broke off is still recognised as the SDK's folder
    const STAMP = ".opendaw-sdk"

    const resolveFrom = (from: string, specifier: string): string => createRequire(join(from, "package.json")).resolve(specifier)

    const walk = (folder: string): Array<string> => readdirSync(folder).flatMap(name => {
        const path = join(folder, name)
        return statSync(path).isDirectory() ? walk(path) : [path]
    })

    const under = (folder: string, prefix: string): Array<File> =>
        walk(folder).map(source => ({source, path: `${prefix}/${relative(folder, source).split("\\").join("/")}`}))

    // every file the app serves, `root` is the app's folder, its node_modules hold the SDK
    export const list = (root: string): ReadonlyArray<File> => {
        const workers = resolveFrom(root, "@opendaw/studio-core/workers-main.js")
        const nam = createRequire(workers).resolve("@opendaw/nam-wasm/nam.wasm")
        const processor = resolveFrom(root, "@opendaw/studio-core-wasm/wasm-processor.js")
        const engine = dirname(processor)
        const jobWorker = createRequire(processor).resolve("@opendaw/lib-wasm-worker/worker.js")
        const plugins = join(dirname(resolveFrom(root, "@opendaw/stock-plugins/package.json")), "dist", "plugins")
        if (!existsSync(join(plugins, "catalogue.json"))) {throw new Error(`No stock plugins at ${plugins}`)}
        return [
            {source: workers, path: "workers-main.js"},
            {source: nam, path: "nam.wasm"},
            {source: join(engine, "wasm-processor.js"), path: "engine/wasm-processor.js"},
            {source: join(engine, "wasm-offline-worker.js"), path: "engine/wasm-offline-worker.js"},
            {source: jobWorker, path: "engine/wasm-job-worker.js"},
            ...under(join(engine, "wasm"), "engine/wasm"),
            ...under(plugins, "plugins")
        ]
    }

    // a file of each package the assets come from, resolvable through its exports
    const Entries: ReadonlyArray<readonly [string, string]> = [
        ["@opendaw/studio-core", "@opendaw/studio-core/workers-main.js"],
        ["@opendaw/studio-core-wasm", "@opendaw/studio-core-wasm/wasm-processor.js"],
        ["@opendaw/stock-plugins", "@opendaw/stock-plugins/package.json"]
    ]

    const packageFolder = (file: string): string =>
        existsSync(join(file, "package.json")) ? file : packageFolder(dirname(file))

    // the versions of the packages the files come from, changes whenever the SDK is updated
    export const version = (root: string): string => Entries.map(([name, entry]) => {
        const {version} = JSON.parse(readFileSync(join(packageFolder(dirname(resolveFrom(root, entry))), "package.json"), "utf-8"))
        return `${name}@${version}`
    }).join(" ")

    // copies the files into `target`, only when the SDK changed since the last copy, returns whether it copied
    export const copy = (root: string, target: string): boolean => {
        const stamp = join(target, STAMP)
        const files = list(root)
        const bytes = files.reduce((sum, {source}) => sum + statSync(source).size, 0)
        const current = `${version(root)} ${files.length} ${bytes}`
        if (existsSync(stamp) && readFileSync(stamp, "utf-8") === current) {return false}
        if (!existsSync(stamp) && existsSync(target) && readdirSync(target).length > 0) {
            throw new Error(`${target} is not empty and was not written by the openDAW SDK, choose another folder`)
        }
        rmSync(target, {recursive: true, force: true})
        mkdirSync(target, {recursive: true})
        writeFileSync(stamp, "copying")
        files.forEach(({source, path}) => {
            const destination = join(target, path)
            mkdirSync(dirname(destination), {recursive: true})
            copyFileSync(source, destination)
        })
        writeFileSync(stamp, current)
        return true
    }

    // the headers the engine needs: a cross-origin isolated page for its SharedArrayBuffer
    export const IsolationHeaders: Readonly<Record<string, string>> = {
        "Cross-Origin-Opener-Policy": "same-origin",
        "Cross-Origin-Embedder-Policy": "require-corp"
    }

    export const contentType = (path: string): string => path.endsWith(".js") ? "text/javascript"
        : path.endsWith(".wasm") ? "application/wasm"
            : path.endsWith(".json") ? "application/json" : "application/octet-stream"
}
