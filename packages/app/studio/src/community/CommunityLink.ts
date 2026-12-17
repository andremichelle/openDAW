import {isNull, Nullable, Option, tryCatch} from "@opendaw/lib-std"

export namespace CommunityLink {
    export type Connection = { token: string, apiBase: string, handle: string }

    // The community moved to opendaw.community. Its former address still answers the API (for connections made
    // before the move) and forwards every page, so both are accepted: a connection keeps the address it was made with.
    export const ReleaseOrigin = "https://opendaw.community"
    export const FormerOrigins: ReadonlyArray<string> = ["https://community.opendaw.studio"]
    export const DevOrigin = "https://localhost:8090"
    // where an unconnected studio reads what members shared (founder, 2026-12-17: shown in every studio, connected or not)
    export const SiteOrigin: string = import.meta.env.DEV ? DevOrigin : ReleaseOrigin
    // a connected studio asks its own address with its token, any other the site's, anonymously
    export const apiBaseOf = (connection: Nullable<Connection>): string => connection?.apiBase ?? SiteOrigin
    export const requestOf = (connection: Nullable<Connection>): RequestInit => isNull(connection)
        ? {credentials: "omit"}
        : {headers: {Authorization: `Bearer ${connection.token}`}, credentials: "omit"}

    export const allowedOrigins = (dev: boolean): ReadonlyArray<string> =>
        dev ? [ReleaseOrigin, ...FormerOrigins, DevOrigin] : [ReleaseOrigin, ...FormerOrigins]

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
