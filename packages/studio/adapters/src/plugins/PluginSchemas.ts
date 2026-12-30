import {isDefined, isNotNull, Optional, panic} from "@opendaw/lib-std"
import {BoxSchema, PointerTypes} from "@opendaw/lib-box"
import {Pointers} from "@opendaw/studio-enums"
import {DeviceBaseSchemas} from "@opendaw/studio-boxes"

export namespace PluginSchemas {
    type Kind = "instrument" | "audio-effect" | "midi-effect"

    // the host reads tags to tell a box's kind, a plugin's other boxes carry none, its device only those of its kind
    export const checkTags = (schema: BoxSchema<PointerTypes>, kind: Optional<Kind>): void => {
        const name = schema.class.name
        Object.entries(schema.tags ?? {}).forEach(([key, value]) => {
            if (!isDefined(kind)) {return panic(`${name}: a plugin's own box carries no tag ('${key}')`)}
            const valid = key === "type" ? value === "device"
                : key === "device-type" ? value === kind
                    : key === "content" ? kind === "instrument" && (value === "notes" || value === "audio")
                        : key === "copyable" ? typeof value === "boolean" : false
            if (!valid) {panic(`${name}: a ${kind} cannot be tagged '${key}' ${JSON.stringify(value)}`)}
        })
    }

    // a device box of the kind: tagged with it and holding the kind's base fields unchanged (a placeholder reads them)
    export const checkDevice = (schema: BoxSchema<PointerTypes>, kind: Kind): void => {
        const name = schema.class.name
        if (schema.tags?.type !== "device" || schema.tags?.["device-type"] !== kind) {return panic(`${name} is tagged as no ${kind}`)}
        checkTags(schema, kind)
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

    // the way back to the names of a schema.json
    export const pointerNames = (value: unknown, key: string = ""): unknown => {
        if (key === "pointerType") {return Pointers[Number(value)]}
        if (key === "accepts" && Array.isArray(value)) {return value.map(entry => Pointers[Number(entry)])}
        if (Array.isArray(value)) {return value.map(element => pointerNames(element))}
        return typeof value === "object" && isNotNull(value)
            ? Object.fromEntries(Object.entries(value).map(([entryKey, entry]) => [entryKey, pointerNames(entry, entryKey)])) : value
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
