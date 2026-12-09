import {cpSync, rmSync} from "node:fs"
import * as path from "node:path"
import {fileURLToPath} from "node:url"

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const crates = path.resolve(root, "../../../crates")
rmSync(path.join(root, "crates"), {recursive: true, force: true})
for (const crate of ["abi", "math", "dsp"]) {
    for (const part of ["Cargo.toml", "src"]) {
        cpSync(path.join(crates, crate, part), path.join(root, "crates", crate, part), {recursive: true})
    }
}
