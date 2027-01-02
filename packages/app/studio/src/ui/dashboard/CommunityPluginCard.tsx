import css from "./CommunityPluginCard.sass?inline"
import {Html} from "@opendaw/lib-dom"
import {isDefined, isNotNull, Lifecycle, ObservableValue} from "@opendaw/lib-std"
import {createElement, replaceChildren} from "@opendaw/lib-jsx"
import {CommunityDashboardAPI} from "@/community/CommunityDashboardAPI"
import {MemberName} from "@/ui/dashboard/MemberName"
import {PluginListing} from "@/ui/browse/PluginListing"
import {PluginInstalls} from "@/ui/plugins/PluginInstalls"

const className = Html.adoptStyleSheet(css, "CommunityPluginCard")

type Construct = {
    lifecycle: Lifecycle
    plugin: CommunityDashboardAPI.Plugin
    listing: ObservableValue<ReadonlyArray<PluginListing.Entry>>
}

const StateLabels: Readonly<Record<PluginListing.State, string>> = {
    available: "Install", outdated: "Update", installed: "Installed"
}

export const CommunityPluginCard = ({lifecycle, plugin, listing}: Construct) => {
    const {name, description, author, authorColor, url, imageUrl} = plugin
    const openPage = () => window.open(url, "_blank", "noopener")
    const button: HTMLButtonElement = <button/>
    const kind: HTMLElement = <div className="kind"/>
    lifecycle.own(listing.catchupAndSubscribe(owner => {
        const entry = owner.getValue().find(({link}) => link === url)
        button.disabled = !isDefined(entry) || entry.state === "installed"
        button.textContent = StateLabels[entry?.state ?? "available"]
        button.onclick = () => {if (isDefined(entry)) {PluginInstalls.installListed(entry).catch(console.warn)}}
        replaceChildren(kind, isDefined(entry) && entry.kind.mapOr<HTMLElement | false>(value =>
            <span className={value}>{PluginListing.KindLabels[value]}</span>, false), isDefined(entry) && ` · ${entry.format}`)
    }))
    return (
        <div className={className}>
            <div className="picture" title={`${name} on the openDAW Community`} onclick={openPage}>
                {isNotNull(imageUrl) && <img src={imageUrl} alt="" crossOrigin="anonymous" draggable={false}/>}
            </div>
            <div className="head">
                <div className="title">
                    <span className="name" onclick={openPage}>{name}</span>
                    <span className="by"> by </span>
                    <MemberName name={author} color={authorColor}/>
                </div>
                {button}
            </div>
            {kind}
            <div className="description" title={description}>{description}</div>
        </div>
    )
}
