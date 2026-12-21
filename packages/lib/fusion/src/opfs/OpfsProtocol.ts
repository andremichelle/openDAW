export namespace OpfsProtocol {
    export type Kind = "file" | "directory"
    export type Entry = { name: string, kind: Kind }
}

export interface OpfsProtocol {
    // writes a copy of `data`, the caller keeps its bytes
    write(path: string, data: Uint8Array): Promise<void>
    // takes `data` over (transferred, the caller's buffer is empty afterwards) and holds it for `path` until `release`
    hold(path: string, data: ArrayBuffer): Promise<void>
    // writes the bytes held for `path`, as often as needed, a failed write keeps them held
    writeHeld(path: string): Promise<void>
    // drops the bytes held for `path`, nothing held is fine
    release(path: string): Promise<void>
    read(path: string): Promise<Uint8Array>
    exists(path: string): Promise<boolean>
    delete(path: string): Promise<void>
    list(path: string): Promise<ReadonlyArray<OpfsProtocol.Entry>>
    isAvailable(): Promise<boolean>
}
