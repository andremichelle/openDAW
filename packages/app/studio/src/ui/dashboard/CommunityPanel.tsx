import css from "./CommunityPanel.sass?inline"
import {Html} from "@opendaw/lib-dom"
import {createElement, replaceChildren} from "@opendaw/lib-jsx"
import {Arrays, DefaultObservableValue, isNotNull, Lifecycle, Nullable, Terminable, Terminator} from "@opendaw/lib-std"
import {IconSymbol} from "@opendaw/studio-enums"
import {Icon} from "@/ui/components/Icon"
import {ThreeDots} from "@/ui/spinner/ThreeDots"
import {StudioService} from "@/service/StudioService"
import {CommunityDashboardAPI} from "@/community/CommunityDashboardAPI"
import {DemoProjects} from "@/ui/dashboard/DemoProjects"
import {SectionLabel} from "@/ui/dashboard/SectionLabel"
import {AssetLocation} from "@/ui/browse/AssetLocation"
import {PluginListing} from "@/ui/browse/PluginListing"
import {CommunityPluginCard} from "@/ui/dashboard/CommunityPluginCard"
import {MemberName} from "@/ui/dashboard/MemberName"
import {ScrollFade} from "@/ui/components/ScrollFade"
import {installScrollbars} from "@/ui/components/Scrollbars"
import {PluginInstalls} from "@/ui/plugins/PluginInstalls"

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

// The community next to Your work, the same in priority (opendaw-community plans/34, founder 2026-12-15): the demo
// tracks, the newest plugins and the open contests. It draws at once, from the last answer kept in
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
    const openDemo = (bundleUrl: string) => {DemoProjects.load(service, bundleUrl).catch(console.warn)}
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
    const openButton = (bundleUrl: string) => (
        <button className="open" title="Opens its project in the studio"
                onclick={() => {
                    stop()
                    openDemo(bundleUrl)
                }}>Open</button>
    )
    const demoRow = (track: CommunityDashboardAPI.Track) => (
        <div className="demo">
            <div className="art">{cover(track.id, track.coverUrl)}{playButton(track)}</div>
            <div className="text">
                <div className="name link" title={`${track.title} on the openDAW Community`}
                     onclick={() => openPage(track.url)}>{track.title}</div>
                <div className="artist"><MemberName name={track.artist} color={track.artistColor}/></div>
            </div>
            {isNotNull(track.bundleUrl) && openButton(track.bundleUrl)}
        </div>
    )
    const drawn = lifecycle.own(new Terminator())
    const listing = new DefaultObservableValue<ReadonlyArray<PluginListing.Entry>>(Arrays.empty())
    const draw = (view: CommunityDashboardAPI.View): Array<HTMLElement> => {
        const parts: Array<HTMLElement> = []
        view.contests.forEach(contest => parts.push(
            <section className="contest link" title="The contest on the openDAW Community"
                     onclick={() => openPage(contest.url)}>
                <SectionLabel title="Contest"/>
                <span className="title">{contest.title}</span>
                <span className="when">{closesIn(contest.closesAt)}</span>
            </section>
        ))
        if (view.demos.length > 0) {
            parts.push(<section><SectionLabel title="Demo tracks"/><div className="demos">{view.demos.map(demoRow)}</div></section>)
        }
        if (view.plugins.length > 0) {
            parts.push(
                <section>
                    <SectionLabel title="New plugins"/>
                    <div className="plugins">{view.plugins.map(plugin =>
                        <CommunityPluginCard lifecycle={drawn} plugin={plugin} listing={listing}/>)}</div>
                </section>
            )
        }
        return parts
    }
    const content: HTMLElement = <div className="content"/>
    const show = (view: CommunityDashboardAPI.View) => {
        // a track playing keeps playing; its row is drawn again, so it shows as stopped and plays on until it ends
        if (playing !== null) {stop()}
        drawn.terminate()
        replaceChildren(content, draw(view))
    }
    const kept = CommunityDashboardAPI.kept()
    if (kept.nonEmpty()) {show(kept.unwrap())} else {replaceChildren(content, <div className="waiting">{ThreeDots()}</div>)}
    let alive = true
    lifecycle.own(Terminable.create(() => {alive = false}))
    const list = () => PluginListing.load(AssetLocation.Community)
        .then(entries => {if (alive) {listing.setValue(entries)}}, reason => console.warn("Plugins", reason))
    lifecycle.own(PluginInstalls.subscribe(list))
    list().finally()
    CommunityDashboardAPI.fetchFresh().then(fresh => {
        if (!alive) {return}
        if (fresh.nonEmpty()) {show(fresh.unwrap())}
        else if (kept.isEmpty()) {
            replaceChildren(content, <p className="note">The openDAW Community could not be reached. It shows here
                again next time.</p>)
        }
    })
    return (
        <div className={className} onInit={element => ScrollFade.install(lifecycle, element)}
             onConnect={element => lifecycle.own(installScrollbars(element))}>
            {content}
        </div>
    )
}
