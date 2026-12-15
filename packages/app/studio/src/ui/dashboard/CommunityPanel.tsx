import css from "./CommunityPanel.sass?inline"
import {Html} from "@opendaw/lib-dom"
import {createElement, replaceChildren, RouteLocation} from "@opendaw/lib-jsx"
import {isNull, Lifecycle, Nullable, Terminable} from "@opendaw/lib-std"
import {IconSymbol} from "@opendaw/studio-enums"
import {Icon} from "@/ui/components/Icon"
import {installScrollbars} from "@/ui/components/Scrollbars"
import {ThreeDots} from "@/ui/spinner/ThreeDots"
import {StudioService} from "@/service/StudioService"
import {CommunityDashboardAPI} from "@/community/CommunityDashboardAPI"

const className = Html.adoptStyleSheet(css, "CommunityPanel")

type Construct = {
    lifecycle: Lifecycle
    service: StudioService
}

const time = (seconds: number): string =>
    `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`

const closesIn = (closesAt: string): string => {
    const days = Math.ceil((Date.parse(closesAt) - Date.now()) / 86_400_000)
    return days <= 1 ? "closes today" : `closes in ${days} days`
}

const openPage = (url: string) => window.open(url, "_blank", "noopener")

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
    const trackRow = (track: CommunityDashboardAPI.Track) => {
        const play: HTMLElement = (
            <button className="play" title={`Play ${track.title}`} onclick={() => toggle(track, play)}>
                <Icon symbol={IconSymbol.Play} className="when-stopped"/>
                <Icon symbol={IconSymbol.Stop} className="when-playing"/>
            </button>
        )
        return (
            <div className="row">
                {play}
                <img src={track.coverUrl ?? "./empty.svg"} alt="" crossOrigin="anonymous"/>
                <div className="meta">
                    <div className="title">
                        <span className="name link" title="Open its page on the openDAW Community"
                              onclick={() => openPage(track.url)}>{track.title}</span>
                        <span className="by"> by </span>
                        <span className="artist">{track.artist}</span>
                    </div>
                    <div className="line">{track.feedback !== null
                        ? <span className="feedback">Looking for feedback{track.feedback.length > 0 ? `: ${track.feedback}` : ""}</span>
                        : <span>{time(track.durationSeconds)}</span>}</div>
                </div>
                {track.bundleUrl !== null && (
                    <button className="open" title="Opens its project in the studio (its licence allows it)"
                            onclick={() => open(track)}>Open</button>
                )}
            </div>
        )
    }
    const section = (title: string, rows: ReadonlyArray<HTMLElement>) =>
        rows.length === 0 ? null : (<section><h4>{title}</h4>{rows}</section>)
    const draw = (view: CommunityDashboardAPI.View) => [
        section("Staff picks", [
            ...(view.picks.track !== null ? [trackRow(view.picks.track)] : []),
            ...(view.picks.playlist !== null ? [(
                <div className="row">
                    <img src={view.picks.playlist.coverUrl ?? "./empty.svg"} alt="" crossOrigin="anonymous"/>
                    <div className="meta">
                        <div className="title">
                            <span className="name link" title="Open the playlist on the openDAW Community"
                                  onclick={() => openPage(view.picks.playlist!.url)}>{view.picks.playlist.title}</span>
                            <span className="by"> by </span>
                            <span className="artist">{view.picks.playlist.curator}</span>
                        </div>
                        <div className="line">Playlist, {view.picks.playlist.trackCount} tracks</div>
                    </div>
                </div>
            )] : [])
        ]),
        section("Contests", view.contests.map(contest => (
            <div className="row contest">
                <div className="meta">
                    <div className="title">
                        <span className="name link" title="Open the contest on the openDAW Community"
                              onclick={() => openPage(contest.url)}>{contest.title}</span>
                    </div>
                    <div className="line">{closesIn(contest.closesAt)}</div>
                </div>
            </div>
        ))),
        section("Demos", view.demos.map(trackRow)),
        section("New tracks", view.tracks.map(trackRow))
    ].filter(entry => entry !== null) as Array<HTMLElement>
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
            <h3>Community</h3>
            <div className="scroller" onConnect={element => lifecycle.own(installScrollbars(element))}>{content}</div>
        </div>
    )
}
