import {copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync} from "node:fs"
import {execFileSync, spawnSync} from "node:child_process"
import {homedir} from "node:os"
import * as path from "node:path"
import {build, Plugin} from "esbuild"
import {compile} from "sass"
import {Archive} from "./Archive.js"
import {PresetFile} from "./PresetFile.js"

// builds a plugin folder (plugin.json, schema.json, Cargo.toml, src/lib.rs, editor/index.tsx) into dist/<id>-<version>.odplug
export namespace PluginBuild {
    export type Manifest = {
        readonly id: string
        readonly version: string
        readonly boxType: string
        readonly module: string
        readonly editor?: string
        readonly migrate?: string
        readonly import?: string
        readonly script?: string
        readonly presets?: string
        readonly workers: ReadonlyArray<string>
    }

    // the libraries the studio hands a plugin editor, bundling them would break the editor's controls
    export const SharedModules: ReadonlyArray<string> = ["@opendaw/lib-std", "@opendaw/lib-jsx", "@opendaw/lib-dom", "@opendaw/plugin-ui"]

    const TARGET = "wasm32-unknown-unknown"
    // a side module linked into the engine's memory: position independent, SIMD128, the engine's link settings
    const RUSTFLAGS = "-C relocation-model=pic -C target-feature=+simd128 -C link-arg=--experimental-pic -C link-arg=-shared "
        + "-C link-arg=--no-check-features -Zunstable-options -Cpanic=immediate-abort -Zdefault-visibility=hidden"
    const WASM_OPT_FEATURES = ["--enable-bulk-memory", "--enable-mutable-globals", "--enable-simd", "--enable-sign-ext",
        "--enable-nontrapping-float-to-int", "--enable-multivalue", "--enable-reference-types"]

    const environment = (): NodeJS.ProcessEnv => ({
        ...process.env, PATH: `${path.join(homedir(), ".cargo", "bin")}${path.delimiter}${process.env.PATH ?? ""}`
    })

    const readJson = (file: string): unknown => {
        if (!existsSync(file)) {throw new Error(`${file} is missing`)}
        return JSON.parse(readFileSync(file, "utf8"))
    }

    const text = (record: Record<string, unknown>, key: string): string => {
        const value = record[key]
        if (typeof value !== "string") {throw new Error(`plugin.json: '${key}' must be a string`)}
        return value
    }

    // a file of the plugin: a plain name in dist/ and in the archive, never a path
    const fileName = (key: string, value: string, extension: "wasm" | "js" | "json"): string => {
        if (!new RegExp(`^[a-z][a-z0-9_]*\\.${extension}$`).test(value)) {
            throw new Error(`plugin.json: '${key}' must name a file like "my_file.${extension}"`)
        }
        return value
    }

    export const manifestOf = (folder: string): Manifest => {
        const record: unknown = readJson(path.join(folder, "plugin.json"))
        if (typeof record !== "object" || record === null || Array.isArray(record)) {throw new Error("plugin.json must be an object")}
        const entries = Object.fromEntries(Object.entries(record))
        const optional = (key: string, extension: "js" | "json" = "js"): string | undefined => {
            const value = entries[key]
            if (value === undefined) {return undefined}
            if (typeof value !== "string") {throw new Error(`plugin.json: '${key}' must be a string`)}
            return fileName(key, value, extension)
        }
        const files = (key: string): ReadonlyArray<string> => {
            const value = entries[key]
            if (value === undefined) {return []}
            if (!Array.isArray(value) || !value.every(file => typeof file === "string" && /^[a-z][a-z0-9_]*\.wasm$/.test(file))) {
                throw new Error(`plugin.json: '${key}' must list files like "my_worker.wasm"`)
            }
            return value
        }
        const id = text(entries, "id")
        if (!/^[a-z][a-z0-9._-]{0,127}$/.test(id)) {throw new Error(`plugin.json: '${id}' is no plugin id (a letter, then lower case, digits, '.', '_', '-')`)}
        const version = text(entries, "version")
        const presets = optional("presets", "json")
        if (presets === "plugin.json" || presets === "schema.json") {throw new Error(`plugin.json: 'presets' cannot be ${presets}`)}
        if (!/^\d{1,9}\.\d{1,9}\.\d{1,9}$/.test(version)) {throw new Error(`plugin.json: version '${version}' must be major.minor.patch`)}
        return {
            workers: [...files("workers"), ...files("editorWorkers")],
            id, version, boxType: text(entries, "boxType"),
            module: fileName("module", text(entries, "module"), "wasm"), editor: optional("editor"), migrate: optional("migrate"),
            import: optional("import"), script: optional("script"), presets
        }
    }

    const hasWasmOpt = (): boolean =>
        spawnSync(process.platform === "win32" ? "where" : "which", ["wasm-opt"], {stdio: "ignore", env: environment()}).status === 0

    export const buildDsp = (folder: string, outfile: string): void => {
        const crate = /^name\s*=\s*"([^"]+)"/m.exec(readFileSync(path.join(folder, "Cargo.toml"), "utf8"))?.[1]
        if (crate === undefined) {throw new Error("Cargo.toml has no crate name")}
        const env = environment()
        execFileSync("cargo", ["+nightly", "build", "--release", "--target", TARGET, "-Zbuild-std=core"],
            {cwd: folder, stdio: "inherit", env: {...env, RUSTFLAGS}})
        const targetDir = path.resolve(folder, env.CARGO_TARGET_DIR ?? "target")
        const built = path.join(targetDir, TARGET, "release", `${crate.replaceAll("-", "_")}.wasm`)
        mkdirSync(path.dirname(outfile), {recursive: true})
        if (hasWasmOpt()) {
            execFileSync("wasm-opt", ["-O3", ...WASM_OPT_FEATURES, built, "-o", outfile], {stdio: "inherit", env})
        } else {
            console.warn("wasm-opt not found (binaryen), the module stays unoptimised")
            copyFileSync(built, outfile)
        }
    }

    // worker `my_worker.wasm` is the crate workers/my-worker, a standalone module that gets no imports
    export const buildWorker = (folder: string, file: string, outfile: string): void => {
        const crate = path.basename(file, ".wasm").replaceAll("_", "-")
        const cwd = path.join(folder, "workers", crate)
        if (!existsSync(path.join(cwd, "Cargo.toml"))) {throw new Error(`plugin.json names ${file}, but workers/${crate}/Cargo.toml is missing`)}
        const env = environment()
        const targetDir = path.resolve(folder, env.CARGO_TARGET_DIR ?? "target")
        execFileSync("cargo", ["build", "--release", "--target", TARGET],
            {cwd, stdio: "inherit", env: {...env, CARGO_TARGET_DIR: targetDir, RUSTFLAGS: "-C target-feature=+simd128"}})
        mkdirSync(path.dirname(outfile), {recursive: true})
        copyFileSync(path.join(targetDir, TARGET, "release", `${crate.replaceAll("-", "_")}.wasm`), outfile)
    }

    // `import css from "./X.sass?inline"`: the compiled css as the module's default export
    const sassInline: Plugin = {
        name: "sass-inline",
        setup(builder) {
            builder.onResolve({filter: /\.sass\?inline$/}, ({path: file, resolveDir}) =>
                ({path: path.resolve(resolveDir, file.replace(/\?inline$/, "")), namespace: "sass-inline"}))
            builder.onLoad({filter: /.*/, namespace: "sass-inline"}, ({path: file}) =>
                ({contents: `export default ${JSON.stringify(compile(file, {style: "compressed"}).css)}`, loader: "js"}))
        }
    }

    // the editor and the import module run in frames that hand them the shared modules
    export const buildEditor = async (folder: string, outfile: string, source: string = "editor"): Promise<void> => {
        const entry = ["index.tsx", "index.ts"].map(name => path.join(folder, source, name)).find(file => existsSync(file))
        if (entry === undefined) {throw new Error(`plugin.json names ${source === "editor" ? "an editor" : "an import"}, but ${source}/index.ts is missing`)}
        await build({
            entryPoints: [entry], outfile, bundle: true, format: "esm", platform: "browser", target: "es2022", minify: true,
            jsx: "transform", jsxFactory: "createElement", jsxFragment: "Fragment",
            external: [...SharedModules], plugins: [sassInline], logLevel: "warning"
        })
    }

    // script.js runs in the script worker, which hands it lib-std
    export const buildScript = async (folder: string, outfile: string): Promise<void> => {
        const entry = ["index.ts", "index.js"].map(name => path.join(folder, "script", name)).find(file => existsSync(file))
        if (entry === undefined) {throw new Error("plugin.json names a script, but script/index.ts is missing")}
        await build({
            entryPoints: [entry], outfile, bundle: true, format: "esm", platform: "browser", target: "es2022", minify: true,
            external: ["@opendaw/lib-std"], logLevel: "warning"
        })
    }

    // migrate.js runs in a sandbox without the studio's libraries, everything it imports is bundled
    export const buildMigrate = async (folder: string, outfile: string): Promise<void> => {
        const entry = ["index.ts", "index.js"].map(name => path.join(folder, "migrate", name)).find(file => existsSync(file))
        if (entry === undefined) {throw new Error("plugin.json names a migration, but migrate/index.ts is missing")}
        await build({
            entryPoints: [entry], outfile, bundle: true, format: "esm", platform: "browser", target: "es2022", minify: true,
            logLevel: "warning"
        })
    }

    export const pack = (folder: string, manifest: Manifest, dist: string): string => {
        const read = (directory: string, name: string): Archive.File => ({path: name, bytes: readFileSync(path.join(directory, name))})
        const files = [
            read(folder, "plugin.json"),
            read(folder, "schema.json"),
            read(dist, manifest.module),
            ...(manifest.editor === undefined ? [] : [read(dist, manifest.editor)]),
            ...(manifest.migrate === undefined ? [] : [read(dist, manifest.migrate)]),
            ...(manifest.import === undefined ? [] : [read(dist, manifest.import)]),
            ...(manifest.script === undefined ? [] : [read(dist, manifest.script)]),
            ...(manifest.presets === undefined ? [] : [read(dist, manifest.presets)]),
            ...manifest.workers.map(worker => read(dist, worker))
        ]
        const outfile = path.join(dist, `${manifest.id}-${manifest.version}.odplug`)
        writeFileSync(outfile, Archive.pack(files))
        return outfile
    }

    export const run = async (folder: string): Promise<string> => {
        const manifest = manifestOf(folder)
        const schema: unknown = readJson(path.join(folder, "schema.json"))
        if (!Array.isArray(schema)) {throw new Error("schema.json must be a list of box schemas")}
        const dist = path.join(folder, "dist")
        if (manifest.presets !== undefined) {
            const checked = PresetFile.check(readJson(path.join(folder, manifest.presets)), schema, manifest.boxType)
            mkdirSync(dist, {recursive: true})
            writeFileSync(path.join(dist, manifest.presets), JSON.stringify(checked))
        }
        buildDsp(folder, path.join(dist, manifest.module))
        manifest.workers.forEach(worker => buildWorker(folder, worker, path.join(dist, worker)))
        if (manifest.editor !== undefined) {await buildEditor(folder, path.join(dist, manifest.editor))}
        if (manifest.migrate !== undefined) {await buildMigrate(folder, path.join(dist, manifest.migrate))}
        if (manifest.import !== undefined) {await buildEditor(folder, path.join(dist, manifest.import), "import")}
        if (manifest.script !== undefined) {await buildScript(folder, path.join(dist, manifest.script))}
        return pack(folder, manifest, dist)
    }
}
