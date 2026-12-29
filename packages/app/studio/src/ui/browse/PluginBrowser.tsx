import css from "./PluginBrowser.sass?inline"
import {DefaultObservableValue, Lifecycle, Option, StringComparator, Terminator} from "@opendaw/lib-std"
import {createElement, replaceChildren} from "@opendaw/lib-jsx"
import {Html} from "@opendaw/lib-dom"
import {Colors, IconSymbol} from "@opendaw/studio-enums"
import {PluginCatalogue, PluginManifest} from "@opendaw/studio-adapters"
import {ContextMenu, MenuItem} from "@opendaw/studio-core"
import {RadioGroup} from "@opendaw/plugin-ui"
import {PluginInstalls} from "@/ui/plugins/PluginInstalls"
import {CommunityAPI} from "@/opendaw-api/CommunityAPI"
import {OdplugIndex, OdplugIndexEntry} from "@/opendaw-api/OdplugIndex"
import {OdplugUpdates} from "@/service/OdplugUpdates"
import {AssetLocation} from "@/ui/browse/AssetLocation"
import {Icon} from "@/ui/components/Icon"
import {SearchInput} from "@/ui/components/SearchInput"
import {installScrollbars} from "@/ui/components/Scrollbars"
import {ThreeDots} from "@/ui/spinner/ThreeDots.tsx"

const className = Html.adoptStyleSheet(css, "PluginBrowser")

type Construct = {
    lifecycle: Lifecycle
}

const KindLabels: Readonly<Record<PluginManifest["kind"], string>> = {"instrument": "Instrument", "audio-effect": "Audio Effect", "midi-effect": "MIDI Effect"}
const kindLabelOf = (kind: string): string => Reflect.get(KindLabels, kind) ?? "-"

// the community's odPlugs or the installed ones, kept for the session
const location = new DefaultObservableValue<AssetLocation>(AssetLocation.Community)

// the odPlugs shared on the openDAW Community (installed with a click, updated the same way) and the ones installed
// on this device (removed from their context menu)
export const PluginBrowser = ({lifecycle}: Construct) => {
    const entries: HTMLElement = (
        <div className="scrollable" onConnect={scrollable => lifecycle.own(installScrollbars(scrollable))}/>
    )
    const rows = lifecycle.own(new Terminator())
    const filter = new DefaultObservableValue("")
    const community: { index: Option<OdplugIndex>, failed: boolean } = {index: Option.None, failed: false}
    const updates: Map<string, OdplugUpdates.Outdated> = new Map()
    const third: HTMLElement = <span>Id</span>
    const renderKept = ({file, id, manifest}: PluginInstalls.Kept): HTMLElement => {
        const name = manifest.mapOr(({name}) => name, id)
        const icon = manifest.mapOr(({icon}) => IconSymbol.fromName(icon), IconSymbol.Waveform)
        const element: HTMLElement = (
            <div className="entry">
                <span className="name">
                    <Icon symbol={icon}/>{name}
                </span>
                <span>{manifest.mapOr(({kind}) => KindLabels[kind], "-")}</span>
                <span>{id}</span>
                <span className="right">{manifest.mapOr(({version}) => version, "-")}</span>
            </div>
        )
        rows.own(ContextMenu.subscribe(element, collector => collector.addItems(
            MenuItem.header({label: name, icon, color: Colors.blue}),
            MenuItem.default({label: "Remove Plugin…", icon: IconSymbol.Delete})
                .setTriggerProcedure(() => PluginInstalls.remove(file)))))
        return element
    }
    // a click installs it, or updates an older version, nothing asked; the installed version is shown before the shared one
    const renderShared = (entry: OdplugIndexEntry): HTMLElement => {
        const installed = Option.wrap(PluginCatalogue.added.find(({id}) => id === entry.id))
        const update = Option.wrap(updates.get(entry.id))
        const current = installed.nonEmpty() && update.isEmpty()
        const icon = installed.mapOr(({icon}) => IconSymbol.fromName(icon), IconSymbol.Waveform)
        const action = current ? "" : installed.isEmpty() ? "Install Plugin" : "Update Plugin"
        const element: HTMLElement = (
            <div className={Html.buildClassList("entry", !current && "installable")}
                 title={current ? `${entry.description}\n\nInstalled` : entry.description}
                 onclick={(event: MouseEvent) => {
                     if (current || event.target instanceof HTMLAnchorElement) {return}
                     PluginInstalls.installFromCommunity(entry).finally()
                 }}>
                <span className="name">
                    <Icon symbol={icon}/>{entry.name}
                </span>
                <span>{kindLabelOf(entry.kind)}</span>
                <span>{entry.url.length > 0
                    ? <a href={entry.url} target="_blank" rel="noopener" title={entry.url}>{entry.vendor}</a>
                    : entry.vendor}</span>
                <span className="right">{update.mapOr(OdplugUpdates.labelOf, installed.mapOr(({version}) => version ?? "-", entry.version))}</span>
            </div>
        )
        rows.own(ContextMenu.subscribe(element, collector => collector.addItems(
            MenuItem.header({label: entry.name, icon, color: Colors.blue}),
            ...(action.length > 0 ? [MenuItem.default({label: action, icon: IconSymbol.Add})
                .setTriggerProcedure(() => PluginInstalls.installFromCommunity(entry))] : []),
            MenuItem.default({label: "Open Page", icon: IconSymbol.CommunityFolder, selectable: entry.url.length > 0})
                .setTriggerProcedure(() => window.open(entry.url, "_blank", "noopener")))))
        return element
    }
    const install: HTMLElement = (
        <div className="install">
            <span className="empty-cta" onclick={() => PluginInstalls.installFromFile()}>Install openDAW Plugin...</span>
            <a className="empty-cta" href="https://opendaw.community/manuals/create-a-plugin" target="_blank" rel="noopener noreferrer">Plugin Docs</a>
        </div>
    )
    const matches = (query: string, ...texts: ReadonlyArray<string>): boolean => texts.join(" ").toLowerCase().includes(query)
    const render = (): void => {
        rows.terminate()
        const query = filter.getValue().toLowerCase()
        if (location.getValue() === AssetLocation.Community) {
            third.textContent = "Vendor"
            community.index.match({
                none: () => community.failed
                    ? replaceChildren(entries, <div className="error" onclick={refresh}>
                        The openDAW Community did not answer. Click to try again.
                    </div>, install)
                    : replaceChildren(entries, <div><ThreeDots/></div>),
                some: ({plugins}) => plugins.length === 0
                    ? replaceChildren(entries, <div className="empty">No plugins shared on the openDAW Community yet.</div>, install)
                    : replaceChildren(entries, ...plugins
                        .filter(({name, vendor, id}) => matches(query, name, vendor, id))
                        .toSorted((left, right) => StringComparator(left.name.toLowerCase(), right.name.toLowerCase()))
                        .map(renderShared), install)
            })
            return
        }
        third.textContent = "Id"
        const kept = PluginInstalls.kept()
        if (kept.length === 0) {
            replaceChildren(entries, <div className="empty">No plugins installed.</div>, install)
            return
        }
        replaceChildren(entries, ...kept
            .filter(({id, manifest}) => matches(query, manifest.mapOr(({name}) => name, ""), id))
            .toSorted((left, right) => StringComparator(left.id, right.id))
            .map(renderKept), install)
    }
    // the community's list is fetched once a session (CommunityAPI keeps it), a failed fetch is tried again on click
    const loads = {generation: 0}
    const refresh = (): void => {
        if (location.getValue() !== AssetLocation.Community || community.index.nonEmpty()) {return render()}
        const generation = ++loads.generation
        community.failed = false
        render()
        CommunityAPI.get().odplugs().then(index => {
            if (generation !== loads.generation) {return}
            community.index = Option.wrap(index)
            render()
            checkUpdates()
        }, reason => {
            if (generation !== loads.generation) {return}
            console.warn("Community odPlugs", reason)
            community.failed = true
            render()
        })
    }
    // the installed plugins whose file is not the one the community shares
    const checkUpdates = (): void => {
        const generation = ++checks.generation
        OdplugUpdates.find().then(outdated => {
            if (generation !== checks.generation) {return}
            updates.clear()
            outdated.forEach(update => updates.set(update.entry.id, update))
            render()
        }, reason => console.warn("odPlug updates", reason))
    }
    const checks = {generation: 0}
    lifecycle.ownAll(filter.subscribe(render), PluginInstalls.subscribe(() => {
        render()
        if (community.index.nonEmpty()) {checkUpdates()}
    }), location.subscribe(refresh))
    refresh()
    return (
        <div className={className}>
            <div className="filter">
                <RadioGroup lifecycle={lifecycle} model={location} elements={[
                    {value: AssetLocation.Community, element: <Icon symbol={IconSymbol.CommunityFolder}/>, tooltip: "openDAW plugins shared on the openDAW Community"},
                    {value: AssetLocation.Local, element: <Icon symbol={IconSymbol.UserFolder}/>, tooltip: "openDAW plugins installed on this device"}
                ]} appearance={{framed: true, landscape: true}}/>
                <SearchInput lifecycle={lifecycle} model={filter} style={{gridColumn: "1 / -1"}}/>
            </div>
            <header>
                <span>Plugins</span>
                <span>Type</span>
                {third}
                <span className="right">Version</span>
            </header>
            <div className="content">{entries}</div>
        </div>
    )
}
