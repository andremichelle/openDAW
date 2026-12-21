import {isDefined, panic} from "@opendaw/lib-std"

const BLOCK = 512

export type ArchiveFile = { readonly path: string, readonly bytes: Uint8Array<ArrayBuffer> }

// The reader of .tar.gz archives: WebCLAP bundles and openDAW plugins (.odplug).
export namespace TarArchives {
    export const MAX_BYTES = 256 * 1024 * 1024

    export const unpack = async (archive: ArrayBuffer): Promise<Array<ArchiveFile>> => {
        const reader = new Blob([archive]).stream().pipeThrough(new DecompressionStream("gzip")).getReader()
        const chunks: Array<Uint8Array> = []
        const state = {total: 0, done: false}
        while (!state.done) {
            const {done, value} = await reader.read()
            state.done = done
            if (isDefined(value)) {
                state.total += value.length
                if (state.total > MAX_BYTES) {
                    await reader.cancel()
                    return panic(`The archive unpacks to more than ${MAX_BYTES >> 20} MB`)
                }
                chunks.push(value)
            }
        }
        const bytes = new Uint8Array(state.total)
        chunks.reduce((offset, chunk) => {
            bytes.set(chunk, offset)
            return offset + chunk.length
        }, 0)
        return untar(bytes)
    }

    // ustar reader: regular files and GNU long names, everything else skipped
    export const untar = (bytes: Uint8Array<ArrayBuffer>): Array<ArchiveFile> => {
        const files: Array<ArchiveFile> = []
        const text = (offset: number, length: number): string => {
            const field = bytes.subarray(offset, offset + length)
            const end = field.indexOf(0)
            return new TextDecoder().decode(end === -1 ? field : field.subarray(0, end))
        }
        const state = {offset: 0, longName: ""}
        while (state.offset + BLOCK <= bytes.length && bytes[state.offset] !== 0) {
            const header = state.offset
            const size = parseInt(text(header + 124, 12).trim() || "0", 8)
            if (!Number.isFinite(size) || size < 0 || header + BLOCK + size > bytes.length) {return panic("malformed tar header")}
            const type = String.fromCharCode(bytes[header + 156])
            const prefix = text(header + 345, 155)
            const name = state.longName.length > 0 ? state.longName : (prefix.length > 0 ? `${prefix}/` : "") + text(header, 100)
            const dataStart = header + BLOCK
            state.longName = ""
            if (type === "L") {
                state.longName = text(dataStart, size)
            } else if (type === "0" || type === "\0") {
                if (files.some(({path}) => path === name)) {return panic(`The archive holds '${name}' twice`)}
                files.push({path: name, bytes: bytes.slice(dataStart, dataStart + size)})
            }
            state.offset = dataStart + Math.ceil(size / BLOCK) * BLOCK
        }
        return files
    }
}
