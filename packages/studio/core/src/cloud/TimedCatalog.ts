import {tryCatch} from "@opendaw/lib-std"
import {Workers} from "../Workers"

// a cloud catalogue of id -> storage time beside the deletion times, an entry stored after its deletion is alive again
export namespace TimedCatalog {
    export type Tombstones = Record<string, number>

    export const merge = (a: Tombstones, b: Tombstones): Tombstones =>
        Object.fromEntries(Array.from(new Set([...Object.keys(a), ...Object.keys(b)]))
            .map(id => [id, Math.max(a[id] ?? 0, b[id] ?? 0)]))

    export const parse = (text: string): Tombstones => {
        const parsed = tryCatch(() => JSON.parse(text) as unknown)
        if (parsed.status === "failure" || typeof parsed.value !== "object" || parsed.value === null || Array.isArray(parsed.value)) {return {}}
        return Object.fromEntries(Object.entries(parsed.value).filter(([, time]) => typeof time === "number"))
    }

    export const same = (a: Tombstones, b: Tombstones): boolean =>
        Object.keys(a).length === Object.keys(b).length && Object.entries(a).every(([id, time]) => b[id] === time)

    // id -> storage time, a plain id array (the format before deletions existed) counts as stored at 0
    export const parseCatalog = (text: string): Map<string, number> => {
        const parsed = tryCatch(() => JSON.parse(text) as unknown)
        if (parsed.status === "failure" || typeof parsed.value !== "object" || parsed.value === null) {return new Map()}
        if (Array.isArray(parsed.value)) {
            return new Map(parsed.value.filter((id): id is string => typeof id === "string").map(id => [id, 0]))
        }
        return new Map(Object.entries(parsed.value)
            .filter((entry): entry is [string, number] => typeof entry[1] === "number"))
    }

    export const encodeJson = (value: unknown): ArrayBuffer =>
        new TextEncoder().encode(JSON.stringify(value, null, 2)).buffer as ArrayBuffer

    export const read = (path: string): Promise<Tombstones> => Workers.Opfs.read(path)
        .then(bytes => parse(new TextDecoder().decode(bytes)), () => ({}))

    export const write = (path: string, value: Tombstones): Promise<void> =>
        Workers.Opfs.write(path, new TextEncoder().encode(JSON.stringify(value)))
}
