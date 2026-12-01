import {isNull, Nullable, Option, tryCatch} from "@opendaw/lib-std"

export namespace CommunityLink {
    export type Connection = { token: string, apiBase: string, handle: string }

    export const ReleaseOrigin = "https://community.opendaw.studio"
    export const DevOrigin = "https://localhost:8090"

    export const allowedOrigins = (dev: boolean): ReadonlyArray<string> =>
        dev ? [ReleaseOrigin, DevOrigin] : [ReleaseOrigin]

    export const acceptOrigin = (from: Nullable<string>, dev: boolean): Option<string> =>
        isNull(from) ? Option.None : Option.wrap(allowedOrigins(dev).find(origin => origin === from))

    export const isCode = (code: Nullable<string>): code is string =>
        !isNull(code) && /^[A-Za-z0-9_-]{16,128}$/.test(code)

    export const readString = (body: unknown, key: string): Nullable<string> => {
        if (typeof body !== "object" || isNull(body)) {return null}
        const value: unknown = Reflect.get(body, key)
        return typeof value === "string" && value.length > 0 ? value : null
    }

    export const fromAnswer = (body: unknown, apiBase: string): Option<Connection> => {
        const token = readString(body, "token")
        const handle = readString(body, "handle")
        if (isNull(token) || isNull(handle)) {return Option.None}
        return Option.wrap({token, apiBase, handle})
    }

    export const parse = (text: Nullable<string>, dev: boolean): Option<Connection> => {
        if (isNull(text)) {return Option.None}
        const result = tryCatch(() => JSON.parse(text))
        if (result.status === "failure") {return Option.None}
        const apiBase = readString(result.value, "apiBase")
        return acceptOrigin(apiBase, dev).flatMap(origin => fromAnswer(result.value, origin))
    }
}
