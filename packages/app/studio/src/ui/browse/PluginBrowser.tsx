import css from "./PluginBrowser.sass?inline"
import {DefaultObservableValue, Lifecycle, StringComparator, Terminator} from "@opendaw/lib-std"
import {createElement, replaceChildren} from "@opendaw/lib-jsx"
import {Html} from "@opendaw/lib-dom"
import {Colors, IconSymbol} from "@opendaw/studio-enums"
import {PluginManifest} from "@opendaw/studio-adapters"
import {ContextMenu, MenuItem} from "@opendaw/studio-core"
import {PluginInstalls} from "@/ui/plugins/PluginInstalls"
import {Icon} from "@/ui/components/Icon"
import {SearchInput} from "@/ui/components/SearchInput"
import {installScrollbars} from "@/ui/components/Scrollbars"

const className = Html.adoptStyleSheet(css, "PluginBrowser")

type Construct = {
    lifecycle: Lifecycle
}

const KindLabels: Readonly<Record<PluginManifest["kind"], string>> = {"instrument": "Instrument", "audio-effect": "Audio Effect", "midi-effect": "MIDI Effect"}

// the openDAW plugins installed from a file, removed from their context menu
export const PluginBrowser = ({lifecycle}: Construct) => {
    const entries: HTMLElement = (
        <div className="scrollable" onConnect={scrollable => lifecycle.own(installScrollbars(scrollable))}/>
    )
    const rows = lifecycle.own(new Terminator())
    const filter = new DefaultObservableValue("")
    const renderRow = ({file, id, manifest}: PluginInstalls.Kept): HTMLElement => {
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
    const install: HTMLElement = (
        <div className="install">
            <span className="empty-cta" onclick={() => PluginInstalls.installFromFile()}>Install openDAW Plugin...</span>
            <a className="empty-cta" href="/docs/plugins/" target="_blank" rel="noopener noreferrer">Plugin Docs</a>
        </div>
    )
    const render = (): void => {
        rows.terminate()
        const query = filter.getValue().toLowerCase()
        const kept = PluginInstalls.kept()
        if (kept.length === 0) {
            replaceChildren(entries, <div className="empty">No plugins installed.</div>, install)
            return
        }
        replaceChildren(entries, ...kept
            .filter(({id, manifest}) => `${manifest.mapOr(({name}) => name, "")} ${id}`.toLowerCase().includes(query))
            .toSorted((left, right) => StringComparator(left.id, right.id))
            .map(renderRow), install)
    }
    lifecycle.ownAll(filter.subscribe(render), PluginInstalls.subscribe(render))
    render()
    return (
        <div className={className}>
            <div className="filter">
                <SearchInput lifecycle={lifecycle} model={filter}/>
            </div>
            <header>
                <span>Plugins</span>
                <span>Type</span>
                <span>Id</span>
                <span className="right">Version</span>
            </header>
            <div className="content">{entries}</div>
        </div>
    )
}
