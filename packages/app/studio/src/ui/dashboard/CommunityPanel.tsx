import css from "./CommunityPanel.sass?inline"
import {Html} from "@opendaw/lib-dom"
import {createElement, replaceChildren, RouteLocation} from "@opendaw/lib-jsx"
import {isNull, Lifecycle, Nullable, Terminable} from "@opendaw/lib-std"
import {IconSymbol} from "@opendaw/studio-enums"
import {Icon} from "@/ui/components/Icon"
import {ThreeDots} from "@/ui/spinner/ThreeDots"
import {StudioService} from "@/service/StudioService"
import {CommunityDashboardAPI} from "@/community/CommunityDashboardAPI"
import {SectionLabel} from "@/ui/dashboard/SectionLabel"

const className = Html.adoptStyleSheet(css, "CommunityPanel")

type Construct = {
    lifecycle: Lifecycle
    service: StudioService
}

const closesIn = (closesAt: string): string => {
    const days = Math.ceil((Date.parse(closesAt) - Date.now()) / 86_400_000)
    return days <= 1 ? "closes today" : `closes in ${days} days`
}

const openPage = (url: string) => window.open(url, "_blank", "noopener")

// the community's generated cover (opendaw-community src/web/components/Cover.tsx): a gradient between two hues of
// the seed, in its dark look
const hueOf = (text: string, salt: number): number => {
    let hash = salt
    for (let index = 0; index < text.length; index++) {hash = (hash * 31 + text.charCodeAt(index)) >>> 0}
    return hash % 360
}
const gradientOf = (seed: string): string => {
    const from = hueOf(seed, 7)
    const to = (from + 40 + hueOf(seed, 13) % 120) % 360
    return `linear-gradient(135deg, hsl(${from} 70% 50%), hsl(${to} 70% 36%))`
}

// The community next to Your work, the same in priority (opendaw-community plans/34, founder 2026-12-15): the staff
// picks, the open contests, the newest demos and the newest tracks. It draws at once, from the last answer kept in
// this browser when there is one, and fills in when the community answers; the Dashboard never waits for it. Tracks
// play here; a remixable one opens in the studio. Nothing asks to connect or join (founder: "We do not pressure users
// to join the community").
export const CommunityPanel = ({lifecycle, service}: Construct) => {
    // one player for the whole section; it stops when the Dashboard closes or the studio plays
    const audio = new Audio()
    audio.preload = "none"
    let playing: Nullable<{ id: string, button: HTMLElement }> = null
    const stop = () => {
        audio.pause()
        playing?.button.classList.remove("playing")
        playing = null
    }
    audio.onended = () => stop()
    lifecycle.own(Terminable.create(() => {
        stop()
        audio.removeAttribute("src")
    }))
    lifecycle.own(service.engine.isPlaying.subscribe(owner => {if (owner.getValue()) {stop()}}))
    const toggle = (track: CommunityDashboardAPI.Track, button: HTMLElement) => {
        if (playing?.id === track.id) {
            stop()
            return
        }
        stop()
        audio.src = track.streamUrl
        audio.play().then(() => {
            playing = {id: track.id, button}
            button.classList.add("playing")
        }, () => stop())
    }
    const open = (track: CommunityDashboardAPI.Track) => {
        if (isNull(track.bundleUrl)) {return}
        stop()
        RouteLocation.get().navigateTo(`/open-stage?url=${encodeURIComponent(track.bundleUrl)}`)
    }
    // the cover, or the community's own generated picture for a track without one (the same hues as there)
    const cover = (seed: string, url: Nullable<string>) => url !== null
        ? <img className="cover" src={url} alt="" crossOrigin="anonymous"/>
        : <div className="cover" onInit={element => element.style.setProperty("--cover", gradientOf(seed))}/>
    const playButton = (track: CommunityDashboardAPI.Track) => {
        const button: HTMLElement = (
            <button className="play" title={`Play “${track.title}”`} onclick={() => toggle(track, button)}>
                <Icon symbol={IconSymbol.Play} className="when-stopped"/>
                <Icon symbol={IconSymbol.Stop} className="when-playing"/>
            </button>
        )
        return button
    }
    const openButton = (track: CommunityDashboardAPI.Track) => track.bundleUrl === null ? null : (
        <button className="open" title="Opens its project in the studio (its licence allows it)"
                onclick={() => open(track)}>Open in studio</button>
    )
    // a track as the community shows it: the cover with play on it, the title, the artist
    const tile = (track: CommunityDashboardAPI.Track) => (
        <div className="tile">
            <div className="art">{cover(track.id, track.coverUrl)}{playButton(track)}</div>
            <div className="name link" title="Its page on the openDAW Community"
                 onclick={() => openPage(track.url)}>{track.title}</div>
            <div className="artist">{track.artist}</div>
            {track.feedback !== null && (
                <div className="feedback">{track.feedback.length > 0 ? `“${track.feedback}”` : "Looking for feedback"}</div>
            )}
            {openButton(track)}
        </div>
    )
    const draw = (view: CommunityDashboardAPI.View): Array<HTMLElement> => {
        const parts: Array<HTMLElement> = []
        const {track, playlist} = view.picks
        if (track !== null || playlist !== null) {
            parts.push(
                <section className="picks">
                    {track !== null && (
                        <div className="feature">
                            <div className="art">{cover(track.id, track.coverUrl)}{playButton(track)}</div>
                            <div className="about">
                                <SectionLabel title="Staff pick"/>
                                <div className="title link" title="Its page on the openDAW Community"
                                     onclick={() => openPage(track.url)}>{track.title}</div>
                                <div className="artist">{track.artist}</div>
                                {openButton(track)}
                            </div>
                        </div>
                    )}
                    {playlist !== null && (
                        <div className="feature small">
                            <div className="art">{cover(playlist.url, playlist.coverUrl)}</div>
                            <div className="about">
                                <SectionLabel title="Staff pick · playlist"/>
                                <div className="title link" title="The playlist on the openDAW Community"
                                     onclick={() => openPage(playlist.url)}>{playlist.title}</div>
                                <div className="artist">{playlist.curator} · {playlist.trackCount} tracks</div>
                            </div>
                        </div>
                    )}
                </section>
            )
        }
        view.contests.forEach(contest => parts.push(
            <section className="contest link" title="The contest on the openDAW Community"
                     onclick={() => openPage(contest.url)}>
                <SectionLabel title="Contest"/>
                <span className="title">{contest.title}</span>
                <span className="when">{closesIn(contest.closesAt)}</span>
            </section>
        ))
        if (view.demos.length > 0) {
            parts.push(<section><SectionLabel title="Demos"/><p className="hint">The artists ask for your feedback.</p>
                <div className="tiles">{view.demos.map(tile)}</div></section>)
        }
        if (view.tracks.length > 0) {
            parts.push(<section><SectionLabel title="New tracks"/><div className="tiles">{view.tracks.map(tile)}</div></section>)
        }
        return parts
    }
    const content: HTMLElement = <div className="content"/>
    const show = (view: CommunityDashboardAPI.View) => {
        // a track playing keeps playing; its row is drawn again, so it shows as stopped and plays on until it ends
        if (playing !== null) {stop()}
        replaceChildren(content, draw(view))
    }
    const kept = CommunityDashboardAPI.kept()
    if (kept.nonEmpty()) {show(kept.unwrap())} else {replaceChildren(content, <div className="waiting">{ThreeDots()}</div>)}
    let alive = true
    lifecycle.own(Terminable.create(() => {alive = false}))
    CommunityDashboardAPI.fetchFresh().then(fresh => {
        if (!alive) {return}
        if (fresh.nonEmpty()) {show(fresh.unwrap())}
        else if (kept.isEmpty()) {
            replaceChildren(content, <p className="note">The openDAW Community could not be reached. It shows here
                again next time.</p>)
        }
    })
    return (
        <div className={className}>
            <header>
                <h3>Community</h3>
                <span className="source link" onclick={() => openPage(CommunityDashboardAPI.Home)}>openDAW.community</span>
            </header>
            {content}
        </div>
    )
}
