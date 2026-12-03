import {copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync} from "node:fs"
import {execFileSync} from "node:child_process"
import {homedir} from "node:os"
import * as path from "node:path"
import {fileURLToPath} from "node:url"
import {tryCatch} from "../../../lib/std/src/lang"

const root = path.dirname(fileURLToPath(import.meta.url))
const CRATES = path.resolve(root, "../../../../crates")
const STOCK_DEVICES = path.join(CRATES, "stock-devices")
const DIST = path.resolve(root, "../dist/plugins")
const TARGET = "wasm32-unknown-unknown"

// the flags core-wasm's build-wasm.sh builds device side modules with (PIC, SIMD128, pruned core): read its comments
const PIC_RUSTFLAGS = "-C relocation-model=pic -C target-feature=+simd128 -C link-arg=--experimental-pic -C link-arg=-shared "
    + "-C link-arg=--no-check-features -Zunstable-options -Cpanic=immediate-abort -Zdefault-visibility=hidden"
const WASM_OPT_FEATURES = ["--enable-bulk-memory", "--enable-mutable-globals", "--enable-simd", "--enable-sign-ext",
    "--enable-nontrapping-float-to-int", "--enable-multivalue", "--enable-reference-types"]

type Plugin = { readonly crate: string, readonly id: string, readonly module: string }

// the plugins whose DSP this package builds: every stock plugin with a schema.json, the moved ones
export const pluginCrates = (): ReadonlyArray<Plugin> => readdirSync(STOCK_DEVICES)
    .map(folder => path.join(STOCK_DEVICES, folder))
    .filter(folder => existsSync(path.join(folder, "plugin.json")) && existsSync(path.join(folder, "schema.json")))
    .map(folder => {
        const manifest = JSON.parse(readFileSync(path.join(folder, "plugin.json"), "utf8"))
        const crate = /^name\s*=\s*"([^"]+)"/m.exec(readFileSync(path.join(folder, "Cargo.toml"), "utf8"))?.[1]
        if (crate === undefined) {throw new Error(`${folder}: no crate name in Cargo.toml`)}
        return {crate, id: String(manifest.id), module: String(manifest.module)}
    })

const environment = (): NodeJS.ProcessEnv => ({
    ...process.env, PATH: `${path.join(homedir(), ".cargo", "bin")}${path.delimiter}${process.env.PATH ?? ""}`
})

const hasWasmOpt = (): boolean => tryCatch(() => execFileSync(process.platform === "win32" ? "where" : "which", ["wasm-opt"],
    {stdio: "ignore", env: environment()})).status === "success"

// builds each plugin's device module into <outDir>/<id>/<module>, returns the files written
export const buildDsp = (outDir: string = DIST): ReadonlyArray<string> => {
    const plugins = pluginCrates()
    const env = environment()
    const optimise = hasWasmOpt()
    if (!optimise) {console.warn("wasm-opt not found (brew install binaryen), the plugin modules stay unoptimised")}
    return plugins.map(({crate, id, module}) => {
        execFileSync("cargo", ["+nightly", "build", "-p", crate, "--release", "--target", TARGET, "-Zbuild-std=core"],
            {cwd: CRATES, stdio: "inherit", env: {...env, RUSTFLAGS: PIC_RUSTFLAGS}})
        const built = path.join(CRATES, "target", TARGET, "release", `${crate.replaceAll("-", "_")}.wasm`)
        const outfile = path.join(outDir, id, module)
        mkdirSync(path.dirname(outfile), {recursive: true})
        if (optimise) {
            execFileSync("wasm-opt", ["-Oz", ...WASM_OPT_FEATURES, built, "-o", outfile], {stdio: "inherit", env})
        } else {
            copyFileSync(built, outfile)
        }
        return outfile
    })
}
