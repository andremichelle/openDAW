import {isNull, Nullable, Option, TimeSpan, tryCatch} from "@opendaw/lib-std"
import {network, Promises} from "@opendaw/lib-runtime"
import {CommunityLink} from "@/community/CommunityLink"

// The community on the Dashboard (opendaw-community plans/34): the staff picks, the open contests and the newest
// tracks, in one public request that needs nobody's identity. The Dashboard draws at once and never
// waits for it: the last answer is kept in this browser and shown first, the fresh one replaces it when it comes.
export namespace CommunityDashboardAPI {
    export type Track = {
        id: string
        title: string
        artist: string
        // the patch colour of the artist's name, as the community draws it
        artistColor: string
        url: string
        streamUrl: string
        coverUrl: Nullable<string>
        durationSeconds: number
        // the project to open, when the licence allows it
        bundleUrl: Nullable<string>
    }

    export type Playlist = { title: string, curator: string, curatorColor: string, url: string, coverUrl: Nullable<string>, trackCount: number }

    export type Contest = { title: string, url: string, closesAt: string }

    export type View = {
        picks: { track: Nullable<Track>, playlist: Nullable<Playlist> }
        contests: ReadonlyArray<Contest>
        tracks: ReadonlyArray<Track>
    }

    export type PlaylistTracks = { title: string, url: string, tracks: ReadonlyArray<Track> }

    const Root = import.meta.env.DEV ? CommunityLink.DevOrigin : CommunityLink.ReleaseOrigin
    const Url = `${Root}/api/studio/dashboard`
    export const Home = CommunityLink.ReleaseOrigin
    const Timeout = TimeSpan.seconds(10)
    const StorageKey = "community-dashboard"

    const isString = (value: unknown): value is string => typeof value === "string"
    const isUrl = (value: unknown): value is string => isString(value) && value.startsWith("https://")
        || (import.meta.env.DEV && isString(value) && value.startsWith("http"))
    const record = (value: unknown): Nullable<Record<string, unknown>> =>
        typeof value === "object" && !isNull(value) ? value as Record<string, unknown> : null

    // a name's patch colour as the community sends it (hsl only, so nothing else reaches the style); the community's
    // default colour when it is missing (an answer from before it sent one)
    const DefaultNameColor = "hsl(162, 60%, 62%)"
    const colorOf = (value: unknown): string =>
        isString(value) && /^hsl\(\d{1,3}, \d{1,3}%, \d{1,3}%\)$/.test(value) ? value : DefaultNameColor

    // only what has the expected shape is shown; addresses must be the community's own kind (https)
    const trackOf = (value: unknown): Nullable<Track> => {
        const entry = record(value)
        if (isNull(entry)) {return null}
        const {id, title, artist, artistColor, url, streamUrl, coverUrl, durationSeconds, bundleUrl} = entry
        if (!isString(id) || !isString(title) || !isString(artist) || !isUrl(url) || !isUrl(streamUrl)
            || typeof durationSeconds !== "number") {return null}
        return {
            id, title, artist, url, streamUrl, durationSeconds, artistColor: colorOf(artistColor),
            coverUrl: isUrl(coverUrl) ? coverUrl : null,
            bundleUrl: isUrl(bundleUrl) ? bundleUrl : null
        }
    }
    const tracksOf = (value: unknown): ReadonlyArray<Track> =>
        Array.isArray(value) ? value.map(trackOf).filter((track): track is Track => !isNull(track)) : []

    export const parse = (body: unknown): Option<View> => {
        const view = record(body)
        const picks = record(view?.picks)
        if (isNull(view) || isNull(picks)) {return Option.None}
        const playlist = record(picks.playlist)
        const contests = Array.isArray(view.contests) ? view.contests.map(record).flatMap(entry =>
            !isNull(entry) && isString(entry.title) && isUrl(entry.url) && isString(entry.closesAt)
                ? [{title: entry.title, url: entry.url, closesAt: entry.closesAt}] : []) : []
        return Option.wrap({
            picks: {
                track: trackOf(picks.track),
                playlist: !isNull(playlist) && isString(playlist.title) && isString(playlist.curator)
                && isUrl(playlist.url) && typeof playlist.trackCount === "number"
                    ? {
                        title: playlist.title, curator: playlist.curator, curatorColor: colorOf(playlist.curatorColor),
                        url: playlist.url,
                        coverUrl: isUrl(playlist.coverUrl) ? playlist.coverUrl : null, trackCount: playlist.trackCount
                    } : null
            },
            contests,
            tracks: tracksOf(view.tracks)
        })
    }

    // the answer kept from the last visit, to draw at once
    export const kept = (): Option<View> => {
        const text = tryCatch(() => localStorage.getItem(StorageKey))
        if (text.status === "failure" || isNull(text.value)) {return Option.None}
        const json = tryCatch(() => JSON.parse(text.value as string))
        return json.status === "failure" ? Option.None : parse(json.value)
    }

    export const fetchPlaylist = async (id: string): Promise<PlaylistTracks> => {
        const response = await network.limitFetch(`${Root}/api/studio/playlists/${encodeURIComponent(id)}`,
            {signal: AbortSignal.timeout(Timeout.millis())})
        if (!response.ok) {return Promise.reject(new Error(`The playlist could not be loaded (${response.status}).`))}
        const body = record(await response.json())
        if (isNull(body) || !isString(body.title) || !isUrl(body.url)) {
            return Promise.reject(new Error("The playlist answer is not readable."))
        }
        return {title: body.title, url: body.url, tracks: tracksOf(body.tracks)}
    }

    export const fetchFresh = async (): Promise<Option<View>> => {
        const result = await Promises.tryCatch(network.limitFetch(Url, {signal: AbortSignal.timeout(Timeout.millis())})
            .then(response => response.ok ? response.json() : Promise.reject(new Error(String(response.status)))))
        if (result.status === "rejected") {return Option.None}
        const view = parse(result.value)
        if (view.nonEmpty()) {tryCatch(() => localStorage.setItem(StorageKey, JSON.stringify(view.unwrap())))}
        return view
    }
}
