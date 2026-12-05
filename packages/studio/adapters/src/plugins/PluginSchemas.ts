import {isNotNull, panic} from "@opendaw/lib-std"
import {BoxSchema, PointerTypes} from "@opendaw/lib-box"
import {Pointers} from "@opendaw/studio-enums"
import {DeviceBaseSchemas} from "@opendaw/studio-boxes"

export namespace PluginSchemas {
    // a device box of the kind: tagged with it and holding the kind's base fields unchanged (a placeholder reads them)
    export const checkDevice = (schema: BoxSchema<PointerTypes>, kind: "instrument" | "audio-effect" | "midi-effect"): void => {
        const name = schema.class.name
        if (schema.tags?.type !== "device" || schema.tags?.["device-type"] !== kind) {return panic(`${name} is tagged as no ${kind}`)}
        const base: Readonly<Record<string, unknown>> = DeviceBaseSchemas[kind].class.fields
        const fields: Readonly<Record<string, unknown>> = schema.class.fields
        Object.keys(base).forEach(key => {
            if (JSON.stringify(fields[key]) !== JSON.stringify(base[key])) {panic(`${name}: field ${key} differs from the ${kind} base`)}
        })
    }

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
