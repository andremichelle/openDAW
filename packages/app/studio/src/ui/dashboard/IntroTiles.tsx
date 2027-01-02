import css from "./IntroTiles.sass?inline"
import {Html} from "@opendaw/lib-dom"
import {createElement, RouteLocation} from "@opendaw/lib-jsx"
import {IconSymbol} from "@opendaw/studio-enums"
import {Icon} from "@/ui/components/Icon"
import {openManual} from "@/ui/manuals"
import {isManualsPath} from "@opendaw/studio-markdown/links"
const className = Html.adoptStyleSheet(css, "IntroTiles")

type Target = { type: "route", path: string } | { type: "external", href: string }

type Tile = {
    icon: IconSymbol
    title: string
    text: string
    target: Target
}

const communityTiles: ReadonlyArray<Tile> = [
    {
        icon: IconSymbol.Code,
        title: "Open Source",
        text: "The source code of openDAW is public. You can read it, change it and run openDAW on your own "
            + "server.",
        target: {type: "route", path: "/manuals/open-source"}
    },
    {
        icon: IconSymbol.Broadcast,
        title: "openDAW Stage",
        text: "Your own website for your music. You publish tracks from the studio, and visitors can listen "
            + "and comment.",
        target: {type: "external", href: "https://github.com/andremichelle/opendaw-stage"}
    },
    {
        icon: IconSymbol.Share,
        title: "openDAW Community",
        text: "Members share their tracks, plugins, presets and samples. You can use them in the studio and "
            + "share your own.",
        target: {type: "external", href: "https://opendaw.community"}
    },
    {
        icon: IconSymbol.WebClap,
        title: "Write Your Own Plugins",
        text: "For programmers. Write instruments and effects as WebCLAP plugins and use them in openDAW.",
        target: {type: "external", href: "https://github.com/andremichelle/open-webclap"}
    },
    {
        icon: IconSymbol.Robot,
        title: "Create Plugins with AI",
        text: "Describe an instrument or effect, and an AI assistant writes the plugin. You do not need to know "
            + "how to program.",
        target: {type: "route", path: "/manuals/custom-plugins"}
    }
]

const tiles: ReadonlyArray<Tile> = [
    {
        icon: IconSymbol.Timeline,
        title: "Your Studio",
        text: "Make a complete track with instruments, effects and a mixer. You can record audio and MIDI too.",
        target: {type: "route", path: "/manuals/"}
    },
    {
        icon: IconSymbol.Connected,
        title: "Live Rooms",
        text: "Open a room and send the link to your friends. You all work on the same project at the same "
            + "time.",
        target: {type: "route", path: "/manuals/live-rooms"}
    },
    {
        icon: IconSymbol.Book,
        title: "Education",
        text: "Learn how to make music, alone or in class. openDAW is free and needs no account.",
        target: {type: "route", path: "/manuals/education"}
    },
    {
        icon: IconSymbol.Lock,
        title: "Privacy",
        text: "You need no account, and we do not track you. Your projects stay on your computer until you "
            + "share them or back them up.",
        target: {type: "route", path: "/privacy"}
    },
    {
        icon: IconSymbol.FileList,
        title: "Manuals",
        text: "Read how to make your first project, and what every device and editor does.",
        target: {type: "route", path: "/manuals/"}
    }
]

const open = (target: Target): void => {
    switch (target.type) {
        case "route":
            if (isManualsPath(target.path)) {
                openManual(target.path)
            } else {
                RouteLocation.get().navigateTo(target.path)
            }
            return
        case "external":
            window.open(target.href, "_blank", "noopener,noreferrer")
            return
    }
}

const renderTile = ({icon, title, text, target}: Tile) => (
    <div className="tile" onclick={() => open(target)}>
        <div className="tile-icon"><Icon symbol={icon}/></div>
        <div className="tile-title">{title}</div>
        <div className="tile-text">{text}</div>
    </div>
)

export const IntroTiles = () => (
    <div className={className}>{[...tiles, ...communityTiles].map(renderTile)}</div>
)
