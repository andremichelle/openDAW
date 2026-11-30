import {isNull, MutableObservableOption, Option, tryCatch} from "@opendaw/lib-std"
import {CommunityLink} from "@/community/CommunityLink"

export namespace CommunityConnection {
    // kept in this browser only, never in a project or bundle
    const StorageKey = "opendaw-community-connection"
    const LegacyTokenKey = "opensound-publish-token"

    const read = (): Option<CommunityLink.Connection> => {
        const result = tryCatch(() => localStorage.getItem(StorageKey))
        return result.status === "success" ? CommunityLink.parse(result.value, import.meta.env.DEV) : Option.None
    }

    export const current = new MutableObservableOption<CommunityLink.Connection>(read().unwrapOrUndefined())

    export const store = (connection: CommunityLink.Connection): boolean => {
        const result = tryCatch(() => localStorage.setItem(StorageKey, JSON.stringify(connection)))
        if (result.status === "failure") {return false}
        current.wrap(connection)
        return true
    }

    export const disconnect = (): void => {
        tryCatch(() => localStorage.removeItem(StorageKey))
        current.clear()
    }

    tryCatch(() => localStorage.removeItem(LegacyTokenKey))
    window.addEventListener("storage", event => {
        if (event.key === StorageKey || isNull(event.key)) {current.wrapOption(read())}
    })
}
