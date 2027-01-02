import {Arrays, isNull, Nullable, Option, TimeSpan, tryCatch} from "@opendaw/lib-std"
import {network, Promises} from "@opendaw/lib-runtime"
import {CommunityLink} from "@/community/CommunityLink"

// The community on the Dashboard (opendaw-community plans/34): the demo tracks, the newest plugins and the open
// contests, in two public requests that need nobody's identity. The Dashboard draws at once and never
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

    export type Contest = { title: string, url: string, closesAt: string }

    export type Plugin = {
        name: string
        description: string
        author: string
        authorColor: string
        url: string
        imageUrl: Nullable<string>
    }

    export type View = {
        demos: ReadonlyArray<Track>
        plugins: ReadonlyArray<Plugin>
        contests: ReadonlyArray<Contest>
    }

    export type PlaylistTracks = { title: string, url: string, tracks: ReadonlyArray<Track> }

    const Root = import.meta.env.DEV ? CommunityLink.DevOrigin : CommunityLink.ReleaseOrigin
    const Url = `${Root}/api/studio/dashboard`
    export const Home = CommunityLink.ReleaseOrigin
    const Timeout = TimeSpan.seconds(10)
    const StorageKey = "community-dashboard"
    const DemoPlaylistId = "b1SZlmvW-e1R"
    const Empty: View = {demos: Arrays.empty(), plugins: Arrays.empty(), contests: Arrays.empty()}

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

    // a server from before it listed plugins sends none
    const pluginsOf = (value: unknown): ReadonlyArray<Plugin> => Array.isArray(value) ? value.map(record).flatMap(entry =>
        !isNull(entry) && isString(entry.name) && isString(entry.description) && isString(entry.author) && isUrl(entry.url)
            ? [{
                name: entry.name, description: entry.description, author: entry.author,
                authorColor: colorOf(entry.authorColor), url: entry.url,
                imageUrl: isUrl(entry.imageUrl) ? entry.imageUrl : null
            }] : []) : Arrays.empty()

    export const parse = (body: unknown): Option<View> => {
        const view = record(body)
        if (isNull(view)) {return Option.None}
        const contests = Array.isArray(view.contests) ? view.contests.map(record).flatMap(entry =>
            !isNull(entry) && isString(entry.title) && isUrl(entry.url) && isString(entry.closesAt)
                ? [{title: entry.title, url: entry.url, closesAt: entry.closesAt}] : []) : []
        return Option.wrap({
            demos: tracksOf(view.demos),
            plugins: pluginsOf(view.plugins),
            contests
        })
    }

    // the answer kept from the last visit, to draw at once
    export const kept = (): Option<View> => {
        const text = tryCatch(() => localStorage.getItem(StorageKey))
        if (text.status === "failure" || isNull(text.value)) {return Option.None}
        const json = tryCatch(() => JSON.parse(text.value as string))
        if (json.status === "failure") {return Option.None}
        // an answer kept from before the demo tracks were part of it has nothing to draw
        return parse(json.value).flatMap(view => view.demos.length === 0 ? Option.None : Option.wrap(view))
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

    const fetchDemos = async (): Promise<ReadonlyArray<Track>> =>
        (await fetchPlaylist(DemoPlaylistId)).tracks.filter(({bundleUrl}) => !isNull(bundleUrl))

    const fetchView = async (): Promise<View> => {
        const response = await network.limitFetch(Url, {signal: AbortSignal.timeout(Timeout.millis())})
        if (!response.ok) {return Promise.reject(new Error(`The community could not be loaded (${response.status}).`))}
        return parse(await response.json()).match({
            none: () => Promise.reject(new Error("The community's answer is not readable.")),
            some: view => Promise.resolve(view)
        })
    }

    // one failed request leaves its part as it was kept
    export const fetchFresh = async (): Promise<Option<View>> => {
        const [view, demos] = await Promise.all([Promises.tryCatch(fetchView()), Promises.tryCatch(fetchDemos())])
        if (view.status === "rejected") {console.warn("Community", view.error)}
        if (demos.status === "rejected") {console.warn("Demo tracks", demos.error)}
        if (view.status === "rejected" && demos.status === "rejected") {return Option.None}
        const last = kept().unwrapOrElse(Empty)
        const fresh: View = {
            ...(view.status === "resolved" ? view.value : last),
            demos: demos.status === "resolved" ? demos.value : last.demos
        }
        tryCatch(() => localStorage.setItem(StorageKey, JSON.stringify(fresh)))
        return Option.wrap(fresh)
    }
}
