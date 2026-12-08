import {gzipSync} from "node:zlib"

// an .odplug: a gzipped ustar archive, files sorted by path, mode 644, no owner and no time, so equal files pack equal
export namespace Archive {
    export type File = { readonly path: string, readonly bytes: Uint8Array }

    const BLOCK = 512

    const ascii = (header: Uint8Array, offset: number, length: number, text: string): void => {
        const bytes = new TextEncoder().encode(text)
        if (bytes.length > length) {throw new Error(`'${text}' exceeds ${length} bytes in a tar header`)}
        header.set(bytes, offset)
    }

    const octal = (value: number, length: number): string => `${value.toString(8).padStart(length - 1, "0")}\0`

    const headerOf = ({path, bytes}: File): Uint8Array => {
        const header = new Uint8Array(BLOCK)
        ascii(header, 0, 100, path)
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

    const padded = (length: number): number => Math.ceil(length / BLOCK) * BLOCK

    export const pack = (files: ReadonlyArray<File>): Uint8Array => {
        const sorted = [...files].sort((left, right) => {
            if (left.path === right.path) {throw new Error(`'${left.path}' is in the plugin twice`)}
            return left.path < right.path ? -1 : 1
        })
        const tar = new Uint8Array(sorted.reduce((sum, {bytes}) => sum + BLOCK + padded(bytes.length), 2 * BLOCK))
        sorted.reduce((offset, file) => {
            tar.set(headerOf(file), offset)
            tar.set(file.bytes, offset + BLOCK)
            return offset + BLOCK + padded(file.bytes.length)
        }, 0)
        return new Uint8Array(gzipSync(tar, {level: 9}))
    }
}
