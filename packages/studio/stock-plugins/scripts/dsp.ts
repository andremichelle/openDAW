import {copyFileSync, mkdirSync, readFileSync} from "node:fs"
import {execFileSync} from "node:child_process"
import {homedir} from "node:os"
import * as path from "node:path"
import {isAbsent, isDefined, panic, tryCatch} from "../../../lib/std/src/lang"
import {Catalogue} from "./catalogue"

const CRATES = Catalogue.CRATES
const TARGET = "wasm32-unknown-unknown"
// OPENDAW_ALLOW_UNOPTIMISED=1 builds without wasm-opt (development only), otherwise a missing wasm-opt stops the build
const ALLOW_UNOPTIMISED = process.env.OPENDAW_ALLOW_UNOPTIMISED === "1"

// the flags core-wasm's build-wasm.sh builds device side modules with (PIC, SIMD128, pruned core): read its comments
const PIC_RUSTFLAGS = "-C relocation-model=pic -C target-feature=+simd128 -C link-arg=--experimental-pic -C link-arg=-shared "
    + "-C link-arg=--no-check-features -Zunstable-options -Cpanic=immediate-abort -Zdefault-visibility=hidden"
const WASM_OPT_FEATURES = ["--enable-bulk-memory", "--enable-mutable-globals", "--enable-simd", "--enable-sign-ext",
    "--enable-nontrapping-float-to-int", "--enable-multivalue", "--enable-reference-types"]

type Plugin = { readonly crate: string, readonly id: string, readonly module: string, readonly workers: ReadonlyArray<string> }

// the plugins whose DSP this package builds: every stock plugin with a schema.json, the moved ones
export const pluginCrates = (): ReadonlyArray<Plugin> => Catalogue.entries()
    .filter(({schemas}) => isDefined(schemas))
    .map(entry => {
        const crate = /^name\s*=\s*"([^"]+)"/m.exec(readFileSync(path.join(entry.folder, "Cargo.toml"), "utf8"))?.[1]
        if (isAbsent(crate)) {return panic(`${entry.folder}: no crate name in Cargo.toml`)}
        const id = Catalogue.textOf(entry, "id")
        return {crate, id, module: Catalogue.textOf(entry, "module"), workers: Catalogue.workersOf(entry.manifest)}
    })

const environment = (): NodeJS.ProcessEnv => ({
    ...process.env, PATH: `${path.join(homedir(), ".cargo", "bin")}${path.delimiter}${process.env.PATH ?? ""}`
})

const hasWasmOpt = (): boolean => tryCatch(() => execFileSync(process.platform === "win32" ? "where" : "which", ["wasm-opt"],
    {stdio: "ignore", env: environment()})).status === "success"

// builds each plugin's device module into <outDir>/<id>/<module>, returns the files written
export const buildDsp = (outDir: string = Catalogue.PLUGINS): ReadonlyArray<string> => {
    const plugins = pluginCrates()
    const env = environment()
    const optimise = hasWasmOpt()
    if (!optimise && !ALLOW_UNOPTIMISED) {
        return panic("wasm-opt not found (brew install binaryen), set OPENDAW_ALLOW_UNOPTIMISED=1 for an unoptimised development build")
    }
    if (!optimise) {console.warn("wasm-opt not found, the plugin modules stay unoptimised (OPENDAW_ALLOW_UNOPTIMISED=1)")}
    const place = (built: string, outfile: string): string => {
        mkdirSync(path.dirname(outfile), {recursive: true})
        if (optimise) {
            execFileSync("wasm-opt", ["-Oz", ...WASM_OPT_FEATURES, built, "-o", outfile], {stdio: "inherit", env})
        } else {
            copyFileSync(built, outfile)
        }
        return outfile
    }
    const builtOf = (crate: string): string => path.join(CRATES, "target", TARGET, "release", `${crate.replaceAll("-", "_")}.wasm`)
    return plugins.flatMap(({crate, id, module, workers}) => {
        execFileSync("cargo", ["+nightly", "build", "-p", crate, "--release", "--target", TARGET, "-Zbuild-std=core"],
            {cwd: CRATES, stdio: "inherit", env: {...env, RUSTFLAGS: PIC_RUSTFLAGS}})
        // a worker is a standalone module (its crate named after the file), it runs in a worker, never in the worklet
        const workerFiles = workers.map(worker => {
            const workerCrate = path.basename(worker, ".wasm").replaceAll("_", "-")
            execFileSync("cargo", ["build", "-p", workerCrate, "--release", "--target", TARGET],
                {cwd: CRATES, stdio: "inherit", env: {...env, RUSTFLAGS: "-C target-feature=+simd128"}})
            return place(builtOf(workerCrate), path.join(outDir, id, worker))
        })
        return [place(builtOf(crate), path.join(outDir, id, module)), ...workerFiles]
    })
}
