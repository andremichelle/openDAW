import css from "./DeviceDialog.sass?inline"
import {
    byte,
    Bytes,
    Color,
    DefaultObservableValue,
    int,
    isDefined,
    MutableObservableOption,
    Nullable,
    Option,
    RuntimeNotifier,
    Terminable,
    Terminator
} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import {Events, Html} from "@opendaw/lib-dom"
import {Colors, IconSymbol} from "@opendaw/studio-enums"
import {ContextMenu, MenuItem, PresetEntry, StudioPreferences} from "@opendaw/studio-core"
import {AudioUnitBoxAdapter, Devices, NoteLifeCycle, NoteStreamReceiver, PluginCatalogue} from "@opendaw/studio-adapters"
import type {StudioService} from "@/service/StudioService"
import {CommunityAPI} from "@/opendaw-api/CommunityAPI"
import {Dialog} from "@/ui/components/Dialog"
import {Button, Checkbox, NumberInput} from "@opendaw/plugin-ui"
import {Icon} from "@/ui/components/Icon"
import {SearchInput} from "@/ui/components/SearchInput"
import {installScrollbars} from "@/ui/components/Scrollbars"
import {Surface} from "@/ui/surface/Surface"
import {ThreeDots} from "@/ui/spinner/ThreeDots"
import {SpotlightCreate} from "@/ui/spotlight/SpotlightCreate"
import {DeviceBundle, DeviceCatalog, DeviceEntry, DeviceEntryKind} from "@/ui/browse/DeviceCatalog"
import {TextTooltip} from "@/ui/surface/TextTooltip"
import {DeviceAudition} from "@/ui/browse/DeviceAudition"
import {DeviceSlot} from "@/ui/browse/DeviceSlot"
import {DeviceTags} from "@/ui/browse/DeviceTags"
import {PresetCategoryKey} from "@/ui/browse/PresetService"
import {DevicePiano} from "@/ui/browse/DevicePiano"
import {DeviceBrowserItem, TutorialTargets} from "@/tutorial/TutorialTargets"
import {CommunityConnection} from "@/community/CommunityConnection"
import {CommunityScriptAPI} from "@/community/CommunityScriptAPI"
import {MidiAccessButton} from "@/ui/header/MidiAccessButton"
import {Runtime} from "@opendaw/lib-runtime"

const className = Html.adoptStyleSheet(css, "DeviceDialog")

const Gap = 16
const MinHeight = 240
const VisibleEntries = 3
const EntryHeight = 19 // a row's height until one is rendered (16px icon, its padding and gap)
const ListPadding = 24
const PickDelayMs = 250

const searchOf: Record<PresetCategoryKey, DefaultObservableValue<string>> = {
    "instrument": new DefaultObservableValue(""),
    "audio-effect": new DefaultObservableValue(""),
    "midi-effect": new DefaultObservableValue("")
}

// the name of the chosen tag, empty for All
const tagOf: Record<PresetCategoryKey, DefaultObservableValue<string>> = {
    "instrument": new DefaultObservableValue(""),
    "audio-effect": new DefaultObservableValue(""),
    "midi-effect": new DefaultObservableValue("")
}

// the list of the last opening, shown at once while it is refreshed
const known = new Map<PresetCategoryKey, DeviceCatalog.Sources>()

const filter = {
    showStock: new DefaultObservableValue(true),
    showUser: new DefaultObservableValue(true),
    showPresets: new DefaultObservableValue(true),
    showScripts: new DefaultObservableValue(true),
    showWclaps: new DefaultObservableValue(true),
    showSoundfonts: new DefaultObservableValue(true),
    // the community's presets and scripts: offered and on in every studio, connected or not (founder, 2026-12-17)
    showCommunity: new DefaultObservableValue(true)
}

const colorOf: Record<PresetCategoryKey, Color> = {
    "instrument": Colors.green, "audio-effect": Colors.blue, "midi-effect": Colors.orange
}

const headlineOf = (slot: DeviceSlot): string => {
    switch (slot.type) {
        case "insert":
            return slot.accepts === "midi" ? "Add MIDI Effect" : "Add Audio Effect"
        case "new-entry":
            return "Add Audio Effect"
        case "replace-effect":
            return slot.accepts === "midi" ? "Replace MIDI Effect" : "Replace Audio Effect"
        case "replace-instrument":
            return "Replace Instrument"
        case "new-instrument":
        case "new-layer":
            return "Add Instrument"
        case "new-pad":
            return "Add Pad Instrument"
    }
}

const hintOf = (slot: DeviceSlot): string => {
    const noun = DeviceSlot.categoryOf(slot) === "instrument" ? "an instrument" : "an effect"
    return DeviceSlot.isReplace(slot)
        ? `Select ${noun} to replace and preview it`
        : `Select ${noun} to create and preview it`
}

type PresetCommand = { readonly label: string, readonly run: () => Promise<void> }

const bundleOf: Record<DeviceBundle, { icon: IconSymbol, text: string }> = {
    rack: {icon: IconSymbol.Stack, text: "Rack: a complete track with instrument and effects"},
    chain: {icon: IconSymbol.Chain, text: "Chain: several effects in a row"}
}

const badgeOf: Record<DeviceEntryKind, Nullable<IconSymbol>> = {
    "device": IconSymbol.OpenDAW, "user-preset": IconSymbol.UserFolder, "stock-preset": IconSymbol.CloudFolder,
    "community-preset": IconSymbol.CommunityFolder, "script": IconSymbol.Code, "community-script": IconSymbol.CommunityFolder, "wclap": IconSymbol.WebClap, "soundfont": IconSymbol.SoundFont,
    "community-plugin": IconSymbol.CommunityFolder
}

const isVisible = (entry: DeviceEntry): boolean => {
    switch (entry.kind) {
        case "device":
            return true
        case "user-preset":
            return filter.showPresets.getValue() && filter.showUser.getValue()
        case "stock-preset":
            return filter.showPresets.getValue() && filter.showStock.getValue()
        case "community-preset":
            return filter.showPresets.getValue() && filter.showCommunity.getValue()
        case "script":
            return filter.showScripts.getValue() && filter.showStock.getValue()
        case "community-script":
            return filter.showScripts.getValue() && filter.showCommunity.getValue()
        case "wclap":
            return filter.showWclaps.getValue() && (entry.local ? filter.showUser.getValue() : filter.showStock.getValue())
        case "soundfont":
            return filter.showSoundfonts.getValue() && (entry.local ? filter.showUser.getValue() : filter.showStock.getValue())
        case "community-plugin":
            return filter.showCommunity.getValue()
    }
}

const matches = (entry: DeviceEntry, query: string): boolean => {
    const words = query.toLowerCase().split(/\s+/).filter(word => word.length > 0)
    if (words.length === 0) {return true}
    const text = [entry.name, entry.brief, ...entry.tags, ...entry.facts.map(({value}) => value)].join(" ").toLowerCase()
    return words.every(word => text.includes(word))
}

const relevanceOf = (entry: DeviceEntry, query: string): int => {
    const name = entry.name.toLowerCase()
    const lowered = query.toLowerCase()
    if (name.startsWith(lowered)) {return 0}
    return lowered.split(/\s+/).every(word => name.includes(word)) ? 1 : 2
}

const isItem = (entry: DeviceEntry, {key, preset}: DeviceBrowserItem): boolean => entry.deviceKey === key
    && (isDefined(preset) ? entry.kind === "stock-preset" && entry.name === preset : entry.kind === "device")

const byRelevance = (query: string) => (left: DeviceEntry, right: DeviceEntry): int =>
    Number(right.kind === "device") - Number(left.kind === "device")
    || relevanceOf(left, query) - relevanceOf(right, query)
    || DeviceCatalog.rankOf[left.kind] - DeviceCatalog.rankOf[right.kind]
    || DeviceCatalog.compare(left, right)

// below the app header down to the device panel, so the auditioned device stays in sight, at least three entries
// high (then over the panel, within the window), placed again whenever the window, header or panel resizes
const followLayout = (dialog: HTMLDialogElement, list: HTMLElement): Terminable => {
    const chrome = {height: MinHeight - ListPadding - VisibleEntries * EntryHeight}
    const place = (): void => {
        const panel = document.querySelector<HTMLElement>("[data-device-panel]")
        const header = document.querySelector<HTMLElement>("[data-app-header]")
        const entry = list.querySelector<HTMLElement>(".entry")
        const entryHeight = isDefined(entry) ? entry.getBoundingClientRect().height + 1 : EntryHeight
        const minimum = ListPadding + VisibleEntries * entryHeight
        const listHeight = list.getBoundingClientRect().height
        if (dialog.open && listHeight >= minimum) {chrome.height = dialog.getBoundingClientRect().height - listHeight}
        const top = (isDefined(header) ? header.getBoundingClientRect().bottom : 0) + Gap
        const panelTop = isDefined(panel) && panel.getBoundingClientRect().height > 0
            ? panel.getBoundingClientRect().top : window.innerHeight
        const height = Math.max(0, Math.min(window.innerHeight - Gap - top, Math.max(panelTop - Gap - top, chrome.height + minimum)))
        dialog.style.height = `${height}px`
        dialog.style.maxHeight = `${height}px`
        dialog.style.top = `${top}px`
        dialog.style.transform = "translate(-50%, 0)"
    }
    const observer = new ResizeObserver(place)
    for (const element of [document.querySelector<HTMLElement>("[data-device-panel]"), document.querySelector<HTMLElement>("[data-app-header]"), list]) {
        if (isDefined(element)) {observer.observe(element)}
    }
    const resize = Events.subscribe(window, "resize", place)
    place()
    return {
        terminate: () => {
            observer.disconnect()
            resize.terminate()
        }
    }
}

export namespace DeviceDialog {
    export const open = (service: StudioService, slot: DeviceSlot): void => {
        if (!service.hasProfile) {return}
        const lifecycle = new Terminator()
        const audition = lifecycle.own(new DeviceAudition(service, slot))
        const category = DeviceSlot.categoryOf(slot)
        const color = colorOf[category]
        const searchText = searchOf[category]
        const tagName = tagOf[category]
        const sources = new DefaultObservableValue<DeviceCatalog.Sources>({presets: [], scripts: [], communityScripts: [], wclaps: [], odplugs: [], soundfonts: []})
        const selected = new MutableObservableOption<DeviceEntry>()
        const elements = new Map<string, HTMLElement>()
        const visible: Array<DeviceEntry> = []
        const available: Array<DeviceEntry> = []
        const approved = {value: false}
        const cancelledKeys = new Set<string>()
        const currentKey = DeviceSlot.currentDeviceKey(slot)
        const autoLoadLimit = lifecycle.own(StudioPreferences.createMutableObservableValue("device-browser", "auto-load-limit"))
        const storedKeys = new Set<string>()
        const requestedKeys = new Set<string>()
        const loadingKeys = new Set<string>()
        const briefs = new Map<string, HTMLElement>()
        const rows: HTMLElement = <div className="rows"/>
        const list: HTMLElement = (
            <div className="list" onConnect={element => lifecycle.own(installScrollbars(element))}>{rows}</div>
        )
        const tagList: HTMLElement = (
            <div className="tag-list" onConnect={element => lifecycle.own(installScrollbars(element))}/>
        )
        const renderTags = (): void => {
            const entries = DeviceCatalog.entriesFor(slot, sources.getValue())
            const shown = entries.filter(isVisible)
            const totalOf = (name: string): int => entries.filter(entry => DeviceTags.accepts(name, entry.tags)).length
            const names = [
                ...DeviceTags.List.filter(({name}) => DeviceTags.isListedIn(category, name))
                    .map(({name}) => ({name, total: totalOf(name)}))
                    .filter(({total}) => total > 0)
                    .toSorted((left, right) => right.total - left.total)
                    .map(({name}) => name),
                ...(totalOf(DeviceTags.Untagged) > 0 ? [DeviceTags.Untagged] : [])
            ]
            const tags = names.map(name => ({name, count: shown.filter(entry => DeviceTags.accepts(name, entry.tags)).length}))
            tagList.replaceChildren(...[{name: "", count: shown.length}, ...tags].map(({name, count}) => (
                <button className={name === tagName.getValue() ? "selected" : ""} onclick={() => tagName.setValue(name)}>
                    <span>{name.length > 0 ? name : "All"}</span>
                    <span className="count">{count}</span>
                </button>
            )))
        }
        const card: HTMLElement = (
            <div className="card" onConnect={element => lifecycle.own(installScrollbars(element))}/>
        )
        const search: HTMLElement = <SearchInput lifecycle={lifecycle} model={searchText} placeholder="Search names and tags"/>
        const count: HTMLElement = <span className="count"/>
        const toggle = (model: DefaultObservableValue<boolean>, tooltip: string, symbol: IconSymbol) => (
            <Checkbox lifecycle={lifecycle} model={model}
                      appearance={{tooltip, activeColor: Colors.blue, framed: true, landscape: true}}>
                <Icon symbol={symbol}/>
            </Checkbox>
        )
        const renderCard = (): void => {
            const entry = selected.unwrapOrNull()
            if (!isDefined(entry)) {
                card.replaceChildren(<p className="placeholder">{hintOf(slot)}</p>)
                return
            }
            const loading = audition.loading.getValue() && selected.contains(entry)
            const parts: ReadonlyArray<Nullable<Node>> = [
                <h2>{entry.name}</h2>,
                <span className="caption">{loading ? "Loading..." : entry.caption}</span>,
                entry.description.length > 0 ? <p className="description">{entry.description}</p> : null,
                entry.facts.length > 0 ? (
                    <div className="facts">
                        {entry.facts.map(({label, value, href}) => [<span>{label}</span>, isDefined(href)
                            ? <a href={href} target="_blank" rel="noopener">{value}</a>
                            : <span>{value}</span>])}
                    </div>
                ) : null,
                entry.tags.length > 0 ? (
                    <div className="tags">
                        {entry.tags.map(tag => <button className="tag" onclick={() => searchText.setValue(tag)}>{tag}</button>)}
                    </div>
                ) : null,
                entry.preset.mapOr(preset => preset.source === "user" ? presetActions(preset) : null, null)
            ]
            card.replaceChildren(...parts.filter(isDefined))
        }
        const cardLifecycle = lifecycle.own(new Terminator())
        const presetCommands = (preset: PresetEntry): ReadonlyArray<PresetCommand> => {
            const presets = service.presets
            return [
                {label: "Edit…", run: () => presets.editPreset(preset)},
                {label: "Duplicate", run: () => presets.duplicatePreset(preset)},
                {label: "Delete", run: () => presets.deletePreset(preset)},
                {label: "Save to Disk…", run: () => presets.savePresetToDisk(preset)},
                // connected: the community takes presets straight from the studio; else the commons route via GitHub
                ...(CommunityConnection.current.nonEmpty()
                    ? [{label: "Share on the community…", run: () => presets.sharePresetOnCommunity(preset)}]
                    : [{label: "Save for Community…", run: () => presets.savePresetForCommunity(preset)}])
            ]
        }
        const presetActions = (preset: PresetEntry): HTMLElement => {
            cardLifecycle.terminate()
            return (
                <div className="actions">
                    {presetCommands(preset).map(({label, run}) => (
                        <Button lifecycle={cardLifecycle} onClick={() => run().catch(console.warn)}
                                appearance={{color: Colors.shadow, framed: true}}>{label}</Button>
                    ))}
                </div>
            )
        }
        const elementOf = (entry: DeviceEntry): HTMLElement => {
            const existing = elements.get(entry.key)
            if (isDefined(existing)) {return existing}
            const badge = badgeOf[entry.kind]
            const bundle: HTMLElement = (
                <span className="bundle">{entry.bundle.mapOr(bundle => <Icon symbol={bundleOf[bundle].icon}/>, null)}</span>
            )
            entry.bundle.ifSome(kind => lifecycle.own(TextTooltip.default(bundle, () => bundleOf[kind].text)))
            const brief: HTMLElement = <span className="brief"/>
            briefs.set(entry.key, brief)
            const element: HTMLElement = (
                <div className="entry" onclick={() => choose(entry)} ondblclick={() => approve().catch(console.warn)}>
                    {entry.iconUrl.match({
                        none: () => <div className="icon"><Icon symbol={entry.icon}/></div>,
                        some: url => <div className="icon external"><img src={url} alt=""/></div>
                    })}
                    <span className="name">{entry.name}</span>
                    {brief}
                    {bundle}
                    <span className="badge">{isDefined(badge) ? <Icon symbol={badge}/> : null}</span>
                </div>
            )
            entry.preset.ifSome(preset => {
                if (preset.source !== "user") {return}
                lifecycle.own(ContextMenu.subscribe(element, collector => collector.addItems(...presetCommands(preset)
                    .map(({label, run}) => MenuItem.default({label}).setTriggerProcedure(() => run().catch(console.warn))))))
            })
            elements.set(entry.key, element)
            renderBrief(entry)
            return element
        }
        const needsLoad = (entry: DeviceEntry): boolean =>
            DeviceCatalog.exceedsLimit(entry, autoLoadLimit.getValue()) && !storedKeys.has(entry.key) && !requestedKeys.has(entry.key)
        const isSelected = (entry: DeviceEntry): boolean => selected.mapOr(({key}) => key === entry.key, false)
        const renderBrief = (entry: DeviceEntry): void => {
            const brief = briefs.get(entry.key)
            if (!isDefined(brief)) {return}
            const loading = loadingKeys.has(entry.key)
            const offersLoad = !loading && isSelected(entry) && needsLoad(entry)
            brief.classList.toggle("missing", !loading && !offersLoad && entry.brief.length === 0)
            brief.classList.toggle("offers-load", offersLoad)
            brief.replaceChildren(loading ? "Loading..." : offersLoad
                ? <button className="load" onclick={(event: MouseEvent) => {
                    event.stopPropagation()
                    pick(entry)
                }}>{entry.download.mapOr(({size}) => size > 0 ? `Load ${Bytes.toString(size)}` : "Load", "Load")}</button>
                : entry.brief.length > 0 ? entry.brief : "No description")
        }
        const markSelection = (): void => {
            elements.forEach((element, key) =>
                element.classList.toggle("selected", selected.mapOr(entry => entry.key === key, false)))
            visible.forEach(renderBrief)
        }
        const ready = {value: false}
        const render = (): void => {
            if (!ready.value) {
                rows.replaceChildren(<div className="loading"><ThreeDots/></div>)
                return
            }
            const query = searchText.getValue().trim()
            const entries = DeviceCatalog.entriesFor(slot, sources.getValue())
            available.splice(0, available.length, ...entries)
            visible.splice(0, visible.length, ...entries
                .filter(entry => isVisible(entry) && matches(entry, query) && DeviceTags.accepts(tagName.getValue(), entry.tags))
                .toSorted(query.length > 0 ? byRelevance(query) : () => 0))
            count.textContent = `${visible.length} / ${entries.length}`
            const next = visible.map(elementOf)
            // an unchanged list keeps its scroll position
            if (next.length !== rows.children.length || next.some((element, index) => rows.children[index] !== element)) {
                rows.replaceChildren(...next)
            }
            if (visible.length === 0) {rows.appendChild(<span className="empty">Nothing matches.</span>)}
            markSelection()
            if (!selected.mapOr(entry => visible.some(({key}) => key === entry.key), false)) {pendingPick.terminate()}
            if (query.length > 0 && visible.length === 1 && !cancelledKeys.has(visible[0].key)
                && !selected.mapOr(entry => entry.key === visible[0].key, false)) {
                choose(visible[0])
            }
        }
        const select = (entry: DeviceEntry): void => {
            selected.wrap(entry)
            elementOf(entry).scrollIntoView({block: "nearest"})
        }
        const accept = (loaded: DeviceCatalog.Sources): void => {
            ready.value = true
            known.set(category, loaded)
            sources.setValue(loaded)
            Promise.all(DeviceCatalog.entriesFor(slot, loaded)
                .filter(DeviceCatalog.isLarge)
                .map(entry => entry.download.unwrap().stored()
                    .then(stored => {if (stored) {storedKeys.add(entry.key)}}, (reason: unknown) => console.warn(reason))))
                .then(() => {if (dialog.open) {visible.forEach(renderBrief)}})
            if (selected.nonEmpty()) {return}
            currentKey.ifSome(key => Option.wrap(visible.find(entry => entry.kind === "device" && entry.deviceKey === key))
                .ifSome(select))
        }
        const notInstalled = (plugins: DeviceCatalog.Sources["odplugs"]): DeviceCatalog.Sources["odplugs"] =>
            plugins.filter(plugin => !PluginCatalogue.added.some(({id}) => id === plugin.id))
        const pendingPick = lifecycle.own(new Terminator())
        const pick = (entry: DeviceEntry): void => {
            pendingPick.terminate()
            select(entry)
            const large = DeviceCatalog.isLarge(entry)
            if (large) {
                requestedKeys.add(entry.key)
                loadingKeys.add(entry.key)
                renderBrief(entry)
            }
            audition.pick(entry).then(cancelled => {
                if (large) {
                    loadingKeys.delete(entry.key)
                    if (!audition.applied.mapOr(({key}) => key === entry.key, false)) {requestedKeys.delete(entry.key)}
                    renderBrief(entry)
                }
                if (!cancelled) {return}
                cancelledKeys.add(entry.key)
                audition.applied.match({none: () => selected.clear(), some: select})
            })
        }
        const choose = (entry: DeviceEntry): void => {
            if (needsLoad(entry)) {
                pendingPick.terminate()
                select(entry)
            } else {
                pick(entry)
            }
        }
        const step = (delta: number): void => {
            if (visible.length === 0) {return}
            const index = selected.mapOr(entry => visible.findIndex(({key}) => key === entry.key), -1)
            const next = index < 0 ? (delta > 0 ? 0 : visible.length - 1) : Math.max(0, Math.min(visible.length - 1, index + delta))
            if (next === index) {return}
            const entry = visible[next]
            select(entry)
            pendingPick.terminate()
            pendingPick.own(Runtime.scheduleTimeout(() => choose(entry), PickDelayMs))
        }
        const approve = async (): Promise<void> => {
            selected.ifSome(entry => {
                if (pendingPick.nonEmpty() || (needsLoad(entry) && !audition.applied.mapOr(({key}) => key === entry.key, false))) {
                    pick(entry)
                }
            })
            await audition.approve()
            approved.value = true
            dialog.close("approve")
        }
        const togglePlayback = (): void => {
            const {engine} = service
            if (engine.isPlaying.getValue()) {engine.stop()} else {engine.play()}
        }
        const {engine, userEditingManager, boxAdapters, liveStreamReceiver} = service.project
        const playedUnit = new MutableObservableOption<AudioUnitBoxAdapter>()
        const notes = lifecycle.own(new NoteStreamReceiver(liveStreamReceiver))
        const noteBinding = lifecycle.own(new Terminator())
        const followUnit = (): void => (slot.type === "new-instrument"
            ? userEditingManager.audioUnit.get().map(vertex => boxAdapters.adapterFor(vertex.box, Devices.isHost))
            : Option.wrap(slot.host)).ifSome(host => {
            const audioUnit = host.audioUnitBoxAdapter()
            noteBinding.terminate()
            noteBinding.own(notes.bind(liveStreamReceiver, audioUnit.address))
            playedUnit.wrap(audioUnit)
        })
        const startNote = (pitch: byte): Terminable => playedUnit.mapOr(({uuid}) =>
            NoteLifeCycle.start(signal => engine.noteSignal(signal), uuid, pitch), Terminable.Empty)
        const piano: Nullable<SVGElement> = DeviceSlot.takesNotes(slot)
            ? <DevicePiano lifecycle={lifecycle} notes={notes} playedKey={DeviceSlot.padKey(slot)} startNote={startNote}/> : null
        const onKeyDown = (event: KeyboardEvent): void => {
            const typing = Events.isTextInput(event.target) && searchText.getValue().length > 0
            if (event.code === "ArrowDown" || event.code === "ArrowUp") {
                step(event.code === "ArrowDown" ? 1 : -1)
            } else if (event.code === "Enter" || event.code === "NumpadEnter") {
                if (pendingPick.isEmpty() && searchText.getValue().trim().length > 0 && visible.length > 0
                    && !audition.applied.mapOr(entry => visible.some(({key}) => key === entry.key), false)) {
                    pick(visible[0])
                }
                approve().catch(console.warn)
            } else if (event.code === "Space" && !typing) {
                togglePlayback()
            } else {
                return
            }
            event.preventDefault()
            event.stopPropagation()
        }
        // in every studio, connected or not (display: contents keeps it one of the toggles' row)
        const communityToggle: HTMLElement = (
            <span style={{display: "contents"}}>
                {toggle(filter.showCommunity, "Show what members shared on the openDAW Community", IconSymbol.CommunityFolder)}
            </span>
        )
        const toggles: HTMLElement = (
            <div className="toggles">
                {toggle(filter.showStock, "Show what comes from the openDAW cloud", IconSymbol.CloudFolder)}
                {/* the sample browser's order: cloud, community, this device */}
                {communityToggle}
                {toggle(filter.showUser, "Show what is stored on this device", IconSymbol.UserFolder)}
                <div className="separator"/>
                {toggle(filter.showPresets, "Show presets", IconSymbol.Folder)}
                {toggle(filter.showScripts, "Show scripts", IconSymbol.Code)}
                {toggle(filter.showWclaps, "Show WebCLAP plugins", IconSymbol.WebClap)}
                {category === "instrument" && toggle(filter.showSoundfonts, "Show soundfonts", IconSymbol.SoundFont)}
            </div>
        )
        const content: HTMLElement = (
            <div className={className} style={{"--color": color.toString()}}>
                <div className="filter-bar">
                    {toggles}
                    <div className="query">
                        {search}
                        {count}
                    </div>
                </div>
                {tagList}
                {list}
                {card}
                {piano}
            </div>
        )
        const autoLoadField: HTMLElement = (
            <div style={{display: "flex", alignItems: "center", columnGap: "0.5em", color: Colors.shadow.toString()}}>
                <span>Auto load up to</span>
                <NumberInput lifecycle={lifecycle} model={autoLoadLimit} maxChars={4} guard={{guard: value => Math.max(0, Math.round(value))}}/>
                <span>MB</span>
            </div>
        )
        const footer = new MutableObservableOption<HTMLElement>()
        const dialog: HTMLDialogElement = (
            <Dialog headline={headlineOf(slot)}
                    footer={element => footer.wrap(element)}
                    icon={IconSymbol.Add}
                    cancelable={true}
                    growWidth={true}
                    leading={
                        <div style={{display: "flex", alignItems: "center", columnGap: "1em"}}>
                            {isDefined(piano) && <MidiAccessButton lifecycle={lifecycle} style={{fontSize: "16px"}}/>}
                            {autoLoadField}
                        </div>
                    }
                    style={{width: "min(78em, 90vw)", minWidth: "min-content", height: "min(30em, 70vh)"}}
                    buttons={[
                        {text: "Cancel", onClick: () => dialog.close()},
                        {text: "Ok", primary: true, onClick: () => {approve().catch(console.warn)}}
                    ]}>
                <div style={{height: "1em"}}/>
                {content}
            </Dialog>
        )
        lifecycle.ownAll(
            Events.subscribe(dialog, "keydown", onKeyDown),
            searchText.subscribe(render),
            tagName.subscribe(render),
            tagName.subscribe(renderTags),
            sources.subscribe(renderTags),
            filter.showStock.subscribe(render),
            filter.showUser.subscribe(render),
            filter.showPresets.subscribe(render),
            filter.showScripts.subscribe(render),
            filter.showWclaps.subscribe(render),
            filter.showSoundfonts.subscribe(render),
            filter.showCommunity.subscribe(render),
            CommunityConnection.current.subscribe(() => {
                render()
                renderCard()
            }),
            ...Object.values(filter).map(model => model.subscribe(renderTags)),
            sources.subscribe(render),
            service.presets.userIndex.subscribe(() => sources.setValue({...sources.getValue(), presets: service.presets.presets()})),
            service.presets.cloudIndex.subscribe(() => sources.setValue({...sources.getValue(), presets: service.presets.presets()})),
            service.presets.communityIndex.subscribe(() => sources.setValue({...sources.getValue(), presets: service.presets.presets()})),
            // the openDAW Community's device scripts, connected or not (asked again at most once a minute)
            CommunityConnection.current.catchupAndSubscribe(option => {
                const connection = option.unwrapOrNull()
                CommunityScriptAPI.get().list(connection).then(communityScripts => {
                    if (CommunityConnection.current.unwrapOrNull()?.token === connection?.token) {
                        sources.setValue({...sources.getValue(), communityScripts})
                    }
                })
            }),
            selected.subscribe(() => {
                markSelection()
                renderCard()
            }),
            audition.applied.subscribe(() => {if (isDefined(piano)) {followUnit()}}),
            audition.loading.subscribe(renderCard),
            autoLoadLimit.subscribe(() => {
                selected.ifSome(entry => {
                    if (DeviceCatalog.isLarge(entry) && !needsLoad(entry) && !storedKeys.has(entry.key)
                        && !requestedKeys.has(entry.key)) {pick(entry)}
                })
                visible.forEach(renderBrief)
            }),
            service.projectProfileService.subscribe(() => dialog.close()),
            audition.subscribeInvalidated(() => {
                RuntimeNotifier.notify({message: "Another participant changed what you were previewing.", icon: "Info"})
                dialog.close()
            })
        )
        render()
        renderTags()
        renderCard()
        // the community's newest presets while connected (asked again at most once a minute)
        service.presets.refreshCommunity()
        Promise.all([
            service.presets.cloudReady,
            CommunityAPI.get().scripts().then(index => index.scripts, (reason: unknown) => {
                console.warn(reason)
                return []
            }),
            SpotlightCreate.wclaps(),
            category === "instrument" ? DeviceCatalog.loadSoundfonts() : Promise.resolve([]),
            // the community's odPlugs not installed yet (an installed one is listed as its device)
            CommunityAPI.get().odplugs().then(({plugins}) => notInstalled(plugins), (reason: unknown) => {
                console.warn(reason)
                return sources.getValue().odplugs
            })
        ]).then(([_, scripts, wclaps, soundfonts, odplugs]) => {
            if (!dialog.open) {return}
            accept({...sources.getValue(), presets: service.presets.presets(), scripts, wclaps, odplugs, soundfonts})
        })
        if (isDefined(piano)) {followUnit()}
        dialog.addEventListener("close", () => {
            if (!approved.value) {audition.cancel()}
            lifecycle.terminate()
        }, {once: true})
        Surface.get().body.appendChild(dialog)
        dialog.showModal()
        lifecycle.own(followLayout(dialog, list))
        const [cancel, ok] = Array.from(footer.unwrap("footer").children).slice(-2)
        TutorialTargets.offer(lifecycle, TutorialTargets.deviceBrowser, {
            dialog, slot, list, search, ok, cancel,
            placeOf: item => {
                if (!ready.value) {return {type: "loading"}}
                const entry = available.find(other => isItem(other, item))
                if (!isDefined(entry)) {return {type: "unknown"}}
                if (visible.includes(entry)) {return {type: "visible", element: elementOf(entry)}}
                if (!isVisible(entry)) {return {type: "hidden", by: "toggle", element: toggles}}
                return DeviceTags.accepts(tagName.getValue(), entry.tags)
                    ? {type: "hidden", by: "search", element: search}
                    : {type: "hidden", by: "tag", element: tagList}
            },
            isPicked: item => audition.applied.mapOr(entry => isItem(entry, item), false),
            showAll: () => {
                Object.values(filter).forEach(model => model.setValue(true))
                tagName.setValue("")
                searchText.setValue("")
            }
        })
        const last = known.get(category) ?? (category === "instrument" ? undefined : known.get("instrument"))
        if (isDefined(last)) {
            accept({...last, presets: service.presets.presets(), odplugs: notInstalled(last.odplugs)})
        }
        search.focus()
        search.querySelector("input")?.select()
    }
}
