import {existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync} from "node:fs"
import * as path from "node:path"
import {fileURLToPath} from "node:url"
import {gzipSync} from "node:zlib"

const root = path.dirname(fileURLToPath(import.meta.url))
const STOCK_DEVICES = path.resolve(root, "../../../../crates/stock-devices")
const PLUGINS = path.resolve(root, "../dist/plugins")
const PACKAGES = path.resolve(root, "../dist/odplug")
const BLOCK = 512

export type PackedFile = { readonly path: string, readonly bytes: Uint8Array }

const ascii = (header: Uint8Array, offset: number, length: number, text: string): void => {
    if (text.length > length) {throw new Error(`'${text}' exceeds ${length} bytes in a tar header`)}
    header.set(new TextEncoder().encode(text), offset)
}
const octal = (value: number, length: number): string => `${value.toString(8).padStart(length - 1, "0")}\0`

// one ustar header: a regular file, mode 644, owner 0, no time, so equal files pack to equal bytes
const headerOf = ({path: name, bytes}: PackedFile): Uint8Array => {
    const header = new Uint8Array(BLOCK)
    ascii(header, 0, 100, name)
    ascii(header, 100, 8, octal(0o644, 8))
    ascii(header, 108, 8, octal(0, 8))
    ascii(header, 116, 8, octal(0, 8))
    ascii(header, 124, 12, octal(bytes.length, 12))
    ascii(header, 136, 12, octal(0, 12))
    ascii(header, 148, 8, " ".repeat(8))
    ascii(header, 156, 1, "0")
    ascii(header, 257, 8, "ustar\u000000")
    const checksum = header.reduce((sum, byte) => sum + byte, 0)
    ascii(header, 148, 8, `${checksum.toString(8).padStart(6, "0")}\0 `)
    return header
}

const duplicate = (name: string): never => {throw new Error(`'${name}' is in the archive twice`)}

// a .tar.gz of the files, sorted by path, every path once
export const archive = (files: ReadonlyArray<PackedFile>): Uint8Array => {
    const sorted = [...files].sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : duplicate(a.path))
    const size = sorted.reduce((sum, {bytes}) => sum + BLOCK + Math.ceil(bytes.length / BLOCK) * BLOCK, 2 * BLOCK)
    const tar = new Uint8Array(size)
    sorted.reduce((offset, file) => {
        tar.set(headerOf(file), offset)
        tar.set(file.bytes, offset + BLOCK)
        return offset + BLOCK + Math.ceil(file.bytes.length / BLOCK) * BLOCK
    }, 0)
    return new Uint8Array(gzipSync(tar, {level: 9}))
}

// the files of one plugin's .odplug: its manifest and schema as written, the built files its manifest names
export const pluginFiles = (folder: string, built: string): ReadonlyArray<PackedFile> => {
    const manifest = JSON.parse(readFileSync(path.join(folder, "plugin.json"), "utf8"))
    const read = (directory: string, name: string): PackedFile => {
        const file = path.join(directory, name)
        if (!existsSync(file)) {throw new Error(`${file} is missing, build the plugin first`)}
        return {path: name, bytes: readFileSync(file)}
    }
    const workers: ReadonlyArray<string> = [manifest.workers, manifest.editorWorkers]
        .flatMap((list: unknown) => Array.isArray(list) ? list.map(String) : [])
    return [
        read(folder, "plugin.json"),
        read(folder, "schema.json"),
        read(built, String(manifest.module)),
        ...(typeof manifest.editor === "string" ? [read(built, manifest.editor)] : []),
        ...(typeof manifest.script === "string" ? [read(built, manifest.script)] : []),
        ...(typeof manifest.migrate === "string" ? [read(built, manifest.migrate)] : []),
        ...(typeof manifest.import === "string" ? [read(built, manifest.import)] : []),
        read(built, "types.d.ts"),
        ...workers.map(worker => read(built, worker))
    ]
}

// every stock plugin with a schema: <outDir>/<id>-<version>.odplug from its built files, returns the files written
export const buildPackages = (outDir: string = PACKAGES, plugins: string = PLUGINS): ReadonlyArray<string> => readdirSync(STOCK_DEVICES)
    .map(folder => path.join(STOCK_DEVICES, folder))
    .filter(folder => existsSync(path.join(folder, "plugin.json")) && existsSync(path.join(folder, "schema.json")))
    .map(folder => {
        const {id, version} = JSON.parse(readFileSync(path.join(folder, "plugin.json"), "utf8"))
        const outfile = path.join(outDir, `${id}-${version}.odplug`)
        mkdirSync(outDir, {recursive: true})
        writeFileSync(outfile, archive(pluginFiles(folder, path.join(plugins, String(id)))))
        return outfile
    })
