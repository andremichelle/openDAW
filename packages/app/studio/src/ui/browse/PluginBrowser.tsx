import css from "./PluginBrowser.sass?inline"
import {Bytes, DefaultObservableValue, Lifecycle, Terminator} from "@opendaw/lib-std"
import {createElement, replaceChildren} from "@opendaw/lib-jsx"
import {Html} from "@opendaw/lib-dom"
import {Colors, IconSymbol} from "@opendaw/studio-enums"
import {PluginManifest} from "@opendaw/studio-adapters"
import {ContextMenu, MenuItem} from "@opendaw/studio-core"
import {Button, RadioGroup} from "@opendaw/plugin-ui"
import {StudioService} from "@/service/StudioService"
import {PluginRemoval} from "@/service/PluginRemoval"
import {PluginInstalls} from "@/ui/plugins/PluginInstalls"
import {AssetLocation} from "@/ui/browse/AssetLocation"
import {PluginListing} from "@/ui/browse/PluginListing"
import {Icon} from "@/ui/components/Icon"
import {SearchInput} from "@/ui/components/SearchInput"
import {installScrollbars} from "@/ui/components/Scrollbars"
import {ThreeDots} from "@/ui/spinner/ThreeDots.tsx"

const className = Html.adoptStyleSheet(css, "PluginBrowser")

type Construct = {
    lifecycle: Lifecycle
    service: StudioService
}

const KindLabels: Readonly<Record<PluginManifest["kind"], string>> = {"instrument": "Instrument", "audio-effect": "Audio Effect", "midi-effect": "MIDI Effect"}

const EmptyTexts: Readonly<Record<AssetLocation, string>> = {
    [AssetLocation.OpenDAW]: "No plugins published yet.",
    [AssetLocation.Community]: "No plugins shared on the openDAW Community yet.",
    [AssetLocation.Local]: "No plugins on this device."
}

// kept for the session
const location = new DefaultObservableValue<AssetLocation>(AssetLocation.Community)

const textOf = (text: string): string => text.length > 0 ? text : "-"

// The plugins of both formats: those of the openDAW cloud and the Community, installed at a click, and those on this device,
// removed from their context menu
export const PluginBrowser = ({lifecycle, service}: Construct) => {
    const entries: HTMLElement = (
        <div className="scrollable" onConnect={scrollable => lifecycle.own(installScrollbars(scrollable))}/>
    )
    const rows = lifecycle.own(new Terminator())
    const filter = new DefaultObservableValue("")
    const loaded: { entries: ReadonlyArray<PluginListing.Entry> } = {entries: []}
    const install = ({source}: PluginListing.Entry): Promise<void> => {
        switch (source.type) {
            case "shared-odplug": return PluginInstalls.installFromCommunity(source.entry)
            case "shared-wclap": return PluginInstalls.installWclap(source.entry)
            case "stored-odplug":
            case "stored-wclap": return Promise.resolve()
        }
    }
    const remove = async ({source, bundle, name, format}: PluginListing.Entry): Promise<void> => {
        if (source.type !== "stored-odplug" && source.type !== "stored-wclap") {return}
        const removed = await PluginRemoval.run(service, {format, id: source.id, name: format === "WebCLAP" ? bundle : name})
        if (removed) {PluginInstalls.notifyChanged()}
    }
    const renderRow = (entry: PluginListing.Entry): HTMLElement => {
        const {name, bundle, kind, format, vendor, link, license, version, size, description, state, source} = entry
        const icon = entry.icon.mapOr(name => IconSymbol.fromName(name), format === "WebCLAP" ? IconSymbol.WebClap : IconSymbol.Waveform)
        const installable = state !== "installed"
        const stored = source.type === "stored-odplug" || source.type === "stored-wclap"
        const element: HTMLElement = (
            <div className={Html.buildClassList("entry", installable && "installable")}
                 title={state === "installed" && !stored ? `${description}\n\nInstalled` : description}
                 onclick={(event: MouseEvent) => {
                     if (!installable || event.target instanceof HTMLAnchorElement) {return}
                     install(entry).catch(console.warn)
                 }}>
                <span className="name"><Icon symbol={icon}/><span>{name}</span></span>
                <span>{kind.mapOr(kind => KindLabels[kind], "-")}</span>
                <span>{format}</span>
                <span>{link.length > 0
                    ? <a href={link} target="_blank" rel="noopener" title={link}>{textOf(vendor)}</a>
                    : textOf(vendor)}</span>
                <span>{textOf(license)}</span>
                <span>{textOf(version)}</span>
                <span className="right">{size > 0 ? Bytes.toString(size) : "-"}</span>
            </div>
        )
        rows.own(ContextMenu.subscribe(element, collector => collector.addItems(
            MenuItem.header({label: format === "WebCLAP" ? bundle : name, icon, color: Colors.blue}),
            MenuItem.default({label: state === "outdated" ? "Update Plugin" : "Install Plugin", icon: IconSymbol.Add, hidden: !installable})
                .setTriggerProcedure(() => install(entry).catch(console.warn)),
            MenuItem.default({label: "Open Page", icon: IconSymbol.CommunityFolder, hidden: link.length === 0})
                .setTriggerProcedure(() => window.open(link, "_blank", "noopener")),
            MenuItem.default({label: "Remove Plugin…", icon: IconSymbol.Delete, hidden: !stored})
                .setTriggerProcedure(() => remove(entry).catch(console.warn)))))
        return element
    }
    const footer: HTMLElement = (
        <div className="install">
            <Button lifecycle={lifecycle}
                    onClick={() => PluginInstalls.installFromFile()}
                    appearance={{framed: true, color: Colors.blue, cursor: "pointer"}}><span>Import Plugin...</span></Button>
            <Button lifecycle={lifecycle}
                    onClick={() => window.open("https://opendaw.community/manuals/create-a-plugin", "_blank", "noopener")}
                    appearance={{framed: true, cursor: "pointer"}}><span>Plugin Docs</span></Button>
        </div>
    )
    const render = (): void => {
        rows.terminate()
        replaceChildren(entries, loaded.entries.length === 0
            ? <div className="empty">{EmptyTexts[location.getValue()]}</div>
            : PluginListing.search(loaded.entries, filter.getValue()).map(renderRow), footer)
    }
    const loads = {generation: 0}
    const load = (): void => {
        const generation = ++loads.generation
        PluginListing.load(location.getValue()).then(entries => {
            if (generation !== loads.generation) {return}
            loaded.entries = entries
            render()
        }, reason => {
            if (generation !== loads.generation) {return}
            console.warn("Plugins", reason)
            rows.terminate()
            replaceChildren(entries, <div className="error" onclick={refresh}>The plugins could not be listed. Click to try again.</div>, footer)
        })
    }
    const refresh = (): void => {
        rows.terminate()
        replaceChildren(entries, <div><ThreeDots/></div>)
        load()
    }
    lifecycle.ownAll(filter.subscribe(render), PluginInstalls.subscribe(load), location.subscribe(refresh),
        {terminate: () => {loads.generation++}})
    refresh()
    return (
        <div className={className}>
            <div className="filter">
                <RadioGroup lifecycle={lifecycle} model={location} elements={[
                    {value: AssetLocation.OpenDAW, element: <Icon symbol={IconSymbol.CloudFolder}/>, tooltip: "Plugins hosted by openDAW"},
                    {value: AssetLocation.Community, element: <Icon symbol={IconSymbol.CommunityFolder}/>, tooltip: "Plugins shared on the openDAW Community"},
                    {value: AssetLocation.Local, element: <Icon symbol={IconSymbol.UserFolder}/>, tooltip: "Plugins on this device"}
                ]} appearance={{framed: true, landscape: true}}/>
                <SearchInput lifecycle={lifecycle} model={filter} style={{gridColumn: "1 / -1"}}/>
            </div>
            <header>
                <span>Plugins</span>
                <span>Type</span>
                <span>Format</span>
                <span>Vendor</span>
                <span>License</span>
                <span>Version</span>
                <span className="right">Size</span>
            </header>
            <div className="content">{entries}</div>
        </div>
    )
}
