import {gzipSync} from "node:zlib"

export type PackedFile = { readonly path: string, readonly bytes: Uint8Array }

// a .tar.gz as @opendaw/stock-plugins packs one (its scripts/pack.ts lies outside this package)
export const archive = (files: ReadonlyArray<PackedFile>): Uint8Array => {
    const blocks = files.flatMap(({path: name, bytes}) => {
        const header = new Uint8Array(512)
        const ascii = (offset: number, text: string) => header.set(new TextEncoder().encode(text), offset)
        ascii(0, name)
        ascii(124, `${bytes.length.toString(8).padStart(11, "0")}\0`)
        ascii(148, " ".repeat(8))
        ascii(156, "0")
        ascii(257, "ustar\u000000")
        ascii(148, `${header.reduce((sum, byte) => sum + byte, 0).toString(8).padStart(6, "0")}\0 `)
        const data = new Uint8Array(Math.ceil(bytes.length / 512) * 512)
        data.set(bytes)
        return [header, data]
    })
    const tar = new Uint8Array(blocks.reduce((sum, block) => sum + block.length, 1024))
    blocks.reduce((offset, block) => {
        tar.set(block, offset)
        return offset + block.length
    }, 0)
    return new Uint8Array(gzipSync(tar))
}

export const bufferOf = (bytes: Uint8Array): ArrayBuffer =>
    bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer

export const encodeJson = (value: unknown): Uint8Array => new TextEncoder().encode(JSON.stringify(value))

// the bytes of a project or graph with one build in its box names replaced by another one (names are UTF-16, both as long)
export const withBuild = (bytes: ArrayBufferLike, from: string, to: string): ArrayBuffer => {
    const wide = (text: string) => Array.from(text).flatMap(char => [0, char.charCodeAt(0)])
    const [source, target, out] = [wide(from), wide(to), new Uint8Array(bytes.slice(0))]
    out.forEach((_, at) => {if (source.every((byte, index) => out[at + index] === byte)) {out.set(target, at)}})
    return bufferOf(out)
}

// an audio effect plugin named after its id, with one device box and a module
export const effectPlugin = (id: string, version: string = "1.0.0", extraFields: Readonly<Record<number, unknown>> = {},
                             boxes: ReadonlyArray<unknown> = [], files: ReadonlyArray<PackedFile> = []): ArrayBuffer => {
    const boxType = `${id}:DeviceBox`
    const manifest = {
        id, key: id, version, kind: "audio-effect", name: `Plugin ${id}`, icon: "Flask", brief: "b",
        description: "d", manual: "m", tags: ["test"], boxType, module: "dsp.wasm"
    }
    const schema = {
        type: "box",
        class: {
            name: boxType, fields: {
                1: {type: "pointer", name: "host", pointerType: "AudioEffectHost", mandatory: true},
                2: {type: "int32", name: "index", constraints: "index", unit: ""},
                3: {type: "string", name: "label"},
                4: {type: "boolean", name: "enabled", value: true},
                5: {type: "boolean", name: "minimized", value: false},
                ...extraFields
            }
        },
        pointerRules: {accepts: ["Device", "Selection", "MetaData", "SideChain"], mandatory: false},
        tags: {type: "device", "device-type": "audio-effect"}
    }
    return bufferOf(archive([
        {path: "plugin.json", bytes: encodeJson(manifest)}, {path: "schema.json", bytes: encodeJson([schema, ...boxes])},
        {path: "dsp.wasm", bytes: new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0])}, ...files
    ]))
}
