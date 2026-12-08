import {isDefined, isRecord, Option, Optional, tryCatch} from "@opendaw/lib-std"

export namespace ClipboardPayload {
    export const write = (content: string, value: unknown): string => JSON.stringify({app: "openDAW", content, value})

    export const read = (data: Optional<string>, content: string): Option<unknown> => {
        if (!isDefined(data) || data.length === 0) {return Option.None}
        const {status, value} = tryCatch((): unknown => JSON.parse(data))
        if (status === "failure" || !isRecord(value)) {return Option.None}
        return value.app === "openDAW" && value.content === content ? Option.wrap(value.value) : Option.None
    }

    // whether `value` has the shape of `template`: the same keys and array lengths, the same type at every leaf
    export const sameShape = (template: unknown, value: unknown): boolean => {
        if (!isDefined(template)) {return !isDefined(value)}
        if (typeof template === "number") {return typeof value === "number" && Number.isFinite(value)}
        if (Array.isArray(template)) {
            return Array.isArray(value) && value.length === template.length
                && template.every((entry, index) => sameShape(entry, value[index]))
        }
        if (isRecord(template)) {
            return isRecord(value) && !Array.isArray(value)
                && Object.keys(template).every(key => sameShape(template[key], value[key]))
        }
        return typeof template === typeof value
    }
}
