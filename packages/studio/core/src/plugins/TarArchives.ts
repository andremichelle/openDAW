const BLOCK = 512

export type ArchiveFile = { readonly path: string, readonly bytes: Uint8Array<ArrayBuffer> }

// The reader of .tar.gz archives: WebCLAP bundles and openDAW plugins (.odplug).
export namespace TarArchives {
    export const unpack = async (archive: ArrayBuffer): Promise<Array<ArchiveFile>> => {
        const buffer = await new Response(new Blob([archive]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer()
        return untar(new Uint8Array(buffer))
    }

    // ustar reader: regular files and GNU long names, everything else skipped
    export const untar = (bytes: Uint8Array<ArrayBuffer>): Array<ArchiveFile> => {
        const files: Array<ArchiveFile> = []
        const text = (offset: number, length: number): string => {
            const end = bytes.indexOf(0, offset)
            return new TextDecoder().decode(bytes.subarray(offset, Math.min(end === -1 ? offset + length : end, offset + length)))
        }
        const state = {offset: 0, longName: ""}
        while (state.offset + BLOCK <= bytes.length && bytes[state.offset] !== 0) {
            const header = state.offset
            const size = parseInt(text(header + 124, 12).trim() || "0", 8)
            if (!Number.isFinite(size) || size < 0) {throw new Error("malformed tar header")}
            const type = String.fromCharCode(bytes[header + 156])
            const prefix = text(header + 345, 155)
            const name = state.longName.length > 0 ? state.longName : (prefix.length > 0 ? `${prefix}/` : "") + text(header, 100)
            const dataStart = header + BLOCK
            state.longName = ""
            if (type === "L") {
                state.longName = text(dataStart, size)
            } else if (type === "0" || type === "\0") {
                files.push({path: name, bytes: bytes.slice(dataStart, dataStart + size)})
            }
            state.offset = dataStart + Math.ceil(size / BLOCK) * BLOCK
        }
        return files
    }
}
