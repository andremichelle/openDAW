import {isNull, MutableObservableOption, Option, panic, Terminable, Terminator, TimeSpan} from "@opendaw/lib-std"
import {Events} from "@opendaw/lib-dom"
import {network, Promises} from "@opendaw/lib-runtime"
import {CommunityConnection} from "@/community/CommunityConnection"
import {CommunityLink} from "@/community/CommunityLink"
import {CommunityPresetAPI} from "@/community/CommunityPresetAPI"

export namespace CommunityStatus {
    export type Status = { handle: string, displayName: string, unread: number }

    const Interval = TimeSpan.minutes(3)
    const Timeout = TimeSpan.seconds(10)

    export const current = new MutableObservableOption<Status>()

    const parse = (body: unknown): Option<Status> => {
        const handle = CommunityLink.readString(body, "handle")
        const displayName = CommunityLink.readString(body, "displayName")
        const unread: unknown = typeof body === "object" && !isNull(body) ? Reflect.get(body, "unread") : null
        if (isNull(handle) || isNull(displayName) || typeof unread !== "number") {return Option.None}
        return Option.wrap({handle, displayName, unread})
    }

    const isCurrent = (connection: CommunityLink.Connection): boolean =>
        CommunityConnection.current.mapOr(({token}) => token === connection.token, false)

    export const refresh = async (): Promise<void> => {
        const connection = CommunityConnection.current.unwrapOrNull()
        if (isNull(connection)) {return}
        const result = await Promises.tryCatch(network.limitFetch(`${connection.apiBase}/api/publish/status`, {
            ...CommunityPresetAPI.headersOf(connection), signal: AbortSignal.timeout(Timeout.millis())
        }))
        if (result.status === "rejected" || !isCurrent(connection)) {return}
        const response = result.value
        if (response.status === 401) {
            console.info("The openDAW Community revoked this browser's connection.")
            CommunityConnection.disconnect()
            return
        }
        if (!response.ok) {return}
        const body = await Promises.tryCatch(response.json())
        if (body.status === "rejected" || !isCurrent(connection)) {return}
        current.wrapOption(parse(body.value))
    }

    export const start = (): Terminable => {
        const terminator = new Terminator()
        const timer = setInterval(() => void refresh(), Interval.millis())
        terminator.ownAll(
            Terminable.create(() => clearInterval(timer)),
            Events.subscribe(window, "focus", () => void refresh()),
            CommunityConnection.current.catchupAndSubscribe(() => {
                current.clear()
                void refresh()
            }))
        return terminator
    }

    // the connected account's notifications; the community asks for that account if another one is logged in there
    export const notificationsUrl = ({apiBase, handle}: CommunityLink.Connection): string =>
        `${apiBase}/notifications?for=${encodeURIComponent(current.mapOr(status => status.handle, handle))}`

    // the connected member's profile on the community
    export const profileUrl = ({apiBase, handle}: CommunityLink.Connection): string =>
        `${apiBase}/@${encodeURIComponent(current.mapOr(status => status.handle, handle))}`

    // ends the token on the community; false when the community could not be reached
    export const revoke = async (connection: CommunityLink.Connection): Promise<boolean> => {
        const result = await Promises.tryCatch(network.limitFetch(`${connection.apiBase}/api/publish/token`, {
            ...CommunityPresetAPI.headersOf(connection), method: "DELETE", signal: AbortSignal.timeout(Timeout.millis())
        }).then(response => response.ok || response.status === 401 ? true : panic(`${response.status}`)))
        return result.status === "resolved"
    }
}
