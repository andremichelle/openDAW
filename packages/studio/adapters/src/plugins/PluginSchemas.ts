import {isNotNull, panic} from "@opendaw/lib-std"
import {Pointers} from "@opendaw/studio-enums"

export namespace PluginSchemas {
    const numberOf = (name: unknown): number => {
        const number: unknown = typeof name === "string" ? Reflect.get(Pointers, name) : undefined
        return typeof number === "number" && !Number.isNaN(number) ? number : panic(`unknown pointer type '${String(name)}'`)
    }

    // a schema.json names pointer types, a box schema holds their numbers (Pointers)
    export const pointerNumbers = (value: unknown, key: string = ""): unknown => {
        if (key === "pointerType") {return numberOf(value)}
        if (key === "accepts" && Array.isArray(value)) {return value.map(numberOf)}
        if (Array.isArray(value)) {return value.map(element => pointerNumbers(element))}
        if (typeof value === "object" && isNotNull(value)) {
            return Object.fromEntries(Object.entries(value).map(([entryKey, entry]) => [entryKey, pointerNumbers(entry, entryKey)]))
        }
        return value
    }
}
