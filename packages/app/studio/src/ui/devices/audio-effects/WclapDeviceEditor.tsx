import css from "./WclapDeviceEditor.sass?inline"
import {
    AutomatableParameterFieldAdapter,
    DeviceHost,
    InstrumentFactories,
    TrackType,
    WclapAudioPort,
    WclapPluginInfo
} from "@opendaw/studio-adapters"
import {
    asInstanceOf,
    clamp,
    EmptyExec,
    isDefined,
    Lifecycle,
    Option,
    Optional,
    RuntimeNotifier,
    StringComparator,
    Terminator,
    UUID
} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import {AnimationFrame, Events, Files, Html} from "@opendaw/lib-dom"
import {Promises} from "@opendaw/lib-runtime"
import {Colors, IconSymbol, Pointers} from "@opendaw/studio-enums"
import {PointerField} from "@opendaw/lib-box"
import {WclapParameterBox} from "@opendaw/studio-boxes"
import {
    EffectFactories, FilePickerAcceptTypes, MenuItem, WclapBundles, WclapGuis, WclapParameters, WclapStates,
    WclapStorage
} from "@opendaw/studio-core"
import {DeviceEditor} from "@/ui/devices/DeviceEditor.tsx"
import {MenuItems} from "@/ui/devices/menu-items.ts"
import {parameterContextItems} from "@/ui/menu/automation.ts"
import {DevicePeakMeter} from "@/ui/devices/panel/DevicePeakMeter.tsx"
import {DeviceMidiMeter} from "@/ui/devices/panel/DeviceMidiMeter.tsx"
import {Button} from "@opendaw/plugin-ui"
import {FloatingTextInput} from "@/ui/components/FloatingTextInput.tsx"
import {Layers} from "@/ui/surface/Layers.tsx"
import {MenuButton} from "@/ui/components/MenuButton.tsx"
import {Dialogs} from "@/ui/components/dialogs.tsx"
import {StudioService} from "@/service/StudioService"
import {WclapAdapter, WclapWindows} from "@/service/WclapWindows"
import {WclapFrame} from "@/service/WclapFrame"
import {StoredWclapPlugin, WclapDescriber} from "@/service/WclapDescriber"
import {WclapNames} from "@/service/WclapNames"
import {WclapCatalog, WclapIndexFolder} from "@/opendaw-api"
import {ParameterTree, WclapParameterTree} from "@/ui/devices/audio-effects/WclapParameterTree"
import {populateSidechainMenu} from "@/ui/devices/SidechainButton"

const className = Html.adoptStyleSheet(css, "WclapDeviceEditor")

// One editor for both device kinds, the window lives in WclapWindows
type Construct = {
    lifecycle: Lifecycle
    service: StudioService
    adapter: WclapAdapter
    deviceHost: DeviceHost
}

const {kindOf} = WclapDescriber

type LabeledStoredPlugin = StoredWclapPlugin & { label: string }
type CloudPlugin = { uuid: string, label: string, info: WclapPluginInfo }
type CloudFolder = { name: string, folders: ReadonlyArray<CloudFolder>, plugins: ReadonlyArray<CloudPlugin> }

const EmptyCloudFolder: CloudFolder = {name: "", folders: [], plugins: []}
const DEVICE_PANEL_FEATURE = "opendaw:device-panel"
// the panel's width at the device body's height, so the panel opens at its size before the plugin loads
const DEVICE_PANEL_WIDTH_FEATURE = "opendaw:device-panel-width:"
// the device body's content height (mixins.Control: 192px minus its 0.5em padding)
const PANEL_HEIGHT = 176

export const WclapDeviceEditor = ({lifecycle, service, adapter, deviceHost}: Construct) => {
    const {project, engine} = service
    const {editing, midiLearning} = project
    const uuid = adapter.uuid
    const uuidString = UUID.toString(uuid)
    const {parameters: parametersField} = adapter.box
    const kind: WclapDescriber.Kind = adapter.type === "midi-effect" ? "note-effect" : adapter.type
    const nameLabel: HTMLElement = <span className="name"/>
    const vendorLabel: HTMLElement = <span className="vendor"/>
    const state: {
        info: Optional<WclapPluginInfo>, catalog: Optional<WclapPluginInfo>, ready: boolean, failed: boolean,
        editor: boolean, panel: boolean, inputs: ReadonlyArray<WclapAudioPort>, credits: string
    } = {info: undefined, catalog: undefined, ready: false, failed: false, editor: false, panel: false, inputs: [], credits: ""}
    const pluginBox: HTMLElement = (
        <div className="plugin" onclick={() => {
            if (state.credits.length > 0) {window.open(state.credits, "_blank", "noopener")}
        }}>{nameLabel}{vendorLabel}</div>
    )
    const showCredits = (url: string): void => {
        state.credits = ""
        pluginBox.classList.remove("linked")
        pluginBox.title = ""
        if (!WclapStorage.isLocal(url)) {return}
        WclapCatalog.get().find(WclapStorage.idOf(url)).then(entry => entry.ifSome(({credits}) => {
            if (adapter.urlField.getValue() !== url || credits.length === 0) {return}
            state.credits = credits
            pluginBox.classList.add("linked")
            pluginBox.title = credits
        }))
    }
    // the cloud index carries the descriptor, known before the bundle is booted to describe it
    const showCatalog = (url: string, clapId: string): void => {
        state.catalog = undefined
        if (!WclapStorage.isLocal(url) || clapId.length === 0) {return}
        WclapCatalog.get().find(WclapStorage.idOf(url)).then(entry => entry.ifSome(({plugins}) => {
            if (adapter.urlField.getValue() !== url || adapter.clapIdField.getValue() !== clapId) {return}
            state.catalog = plugins.find(plugin => plugin.clapId === clapId)
            showStrategy()
        }))
    }
    const describe = (url: string): Promise<ReadonlyArray<WclapPluginInfo>> =>
        url.length === 0 ? Promise.resolve([]) : engine.wclapDescribe(url)
    const select = (url: string, {clapId, name}: WclapPluginInfo): void => {
        const previous = state.info?.name
        editing.modify(() => {
            WclapStates.select(adapter.box, url, clapId)
            WclapStates.name(project, adapter.box, previous, name)
        })
    }
    const showName = (): void => {
        const clapId = adapter.clapIdField.getValue()
        nameLabel.classList.toggle("empty", clapId.length === 0)
        nameLabel.textContent = clapId.length === 0 ? "No plugin loaded" : state.info?.name ?? clapId
    }
    const successor: { plugin: Option<CloudPlugin> } = {plugin: Option.None}
    const updateGroup: HTMLElement = (
        <div className="group hidden">
            <Button lifecycle={lifecycle}
                    onClick={() => successor.plugin.ifSome(({uuid, info}) => useCloud(uuid, info))}
                    appearance={{
                        framed: true,
                        cursor: "pointer",
                        color: Colors.green,
                        tooltip: "Load the newer build of this plugin from the openDAW cloud"
                    }}>
                <span className="button-label">Update</span>
            </Button>
        </div>
    )
    const showUpdate = (url: string, clapId: string): void => {
        successor.plugin = Option.None
        updateGroup.classList.add("hidden")
        if (!WclapStorage.isLocal(url) || clapId.length === 0) {return}
        WclapCatalog.get().successorOf(WclapStorage.idOf(url)).then(entry => entry.ifSome(({uuid, name, plugins}) => {
            const info = plugins.find(plugin => plugin.clapId === clapId)
            if (adapter.urlField.getValue() !== url || !isDefined(info)) {return}
            successor.plugin = Option.wrap({uuid, label: name, info})
            updateGroup.classList.remove("hidden")
        }))
    }
    const showPlugin = (): void => {
        const url = adapter.urlField.getValue()
        const clapId = adapter.clapIdField.getValue()
        state.info = undefined
        vendorLabel.textContent = ""
        vendorLabel.classList.remove("failed")
        showName()
        showCredits(url)
        showUpdate(url, clapId)
        showCatalog(url, clapId)
        showStrategy()
        showLastTouched()
        if (clapId.length === 0) {return}
        describe(url).then(plugins => {
            if (adapter.clapIdField.getValue() !== clapId) {return}
            state.info = plugins.find(plugin => plugin.clapId === clapId)
            showName()
            if (isDefined(state.info) && state.ready) {vendorLabel.textContent = state.info.vendor}
            showStrategy()
        }, () => {})
    }
    // the latest pick wins, a download that finishes after another choice is dropped
    const pick = {generation: 0}
    const useCloud = (uuid: string, info: WclapPluginInfo): void => {
        const generation = ++pick.generation
        const current = (): boolean => generation === pick.generation
        nameLabel.classList.remove("empty")
        nameLabel.textContent = info.name
        vendorLabel.classList.remove("failed")
        // cloud ids are the archive's hash: a stored one is this very version, a newer version has another id
        WclapStorage.exists(uuid)
            .then(stored => {
                if (stored) {return WclapStorage.urlOf(uuid)}
                vendorLabel.textContent = "Downloading…"
                return WclapCatalog.get().load(uuid, progress => {
                    if (current()) {vendorLabel.textContent = `Downloading… ${Math.round(progress * 100)}%`}
                }).then(archive => WclapStorage.store(archive))
            })
            .then(local => {
                if (local !== WclapStorage.urlOf(uuid)) {throw new Error("the download does not match its id")}
                if (!current()) {return}
                engine.wclapRetry(local)
                if (isCurrent(local, info)) {
                    showPlugin()
                    return
                }
                select(local, info)
                refreshStored()
            })
            .catch(error => {
                if (!current()) {return}
                vendorLabel.classList.add("failed")
                vendorLabel.textContent = `Failed: ${error}`
                RuntimeNotifier.notify({message: `Could not download ${info.name}: ${error}`, icon: "Warning"})
            })
    }
    const browse = async (): Promise<void> => {
        const files = await Files.open({...FilePickerAcceptTypes.WclapFiles, multiple: false}).catch(() => [])
        if (files.length === 0) {return}
        const file = files[0]
        // Safari fails to read a file it cannot reach, an iCloud file not downloaded yet for one (error 1184)
        const read = await Promises.tryCatch(file.arrayBuffer())
        if (read.status === "rejected") {
            RuntimeNotifier.notify({message: `Could not read ${file.name}. If it lives in iCloud, download it first.`, icon: "Warning"})
            return
        }
        const archive = read.value
        const url = await WclapStorage.urlFor(archive)
        WclapBundles.register(url, archive).catch(EmptyExec)
        const described: ReadonlyArray<WclapPluginInfo> = await describe(url).catch(error => {
            RuntimeNotifier.notify({message: `${file.name} is not a WebCLAP bundle: ${error}`, icon: "Warning"})
            return []
        })
        const plugins = described.filter(plugin => kindOf(plugin) === kind)
        if (plugins.length === 0) {
            if (described.length > 0) {
                RuntimeNotifier.notify({
                    message: `${file.name} holds no ${kind === "instrument" ? "instrument" : kind === "note-effect" ? "note effect" : "audio effect"}`,
                    icon: "Warning"
                })
            }
            return
        }
        const shortNames = WclapNames.distinct(described.map(({name}) => name))
        const chosen: Option<WclapPluginInfo> = plugins.length === 1
            ? Option.wrap(plugins[0])
            : await Dialogs.select({
                headline: "Choose Plugin", message: `${file.name} holds ${plugins.length} plugins.`, okText: "Load",
                choices: plugins.map(plugin => ({text: shortNames[described.indexOf(plugin)], value: plugin}))
            })
        if (chosen.isEmpty()) {return}
        await WclapStorage.store(archive)
        refreshStored()
        engine.wclapRetry(url)
        select(url, chosen.unwrap())
    }
    // The hub notifies per child, so an earlier child's notification sees later children without an adapter yet
    const parameterOf = (paramBox: WclapParameterBox): Optional<AutomatableParameterFieldAdapter> =>
        adapter.parameters.parameters().find(parameter => parameter.address.equals(paramBox.value.address))
    const tracks = () => adapter.deviceHost().audioUnitBoxAdapter().tracks
    const isHidden = (paramBox: WclapParameterBox): boolean => (paramBox.flags.getValue() & 4) !== 0 // CLAP_PARAM_IS_HIDDEN
    const paramBoxOf = (clapId: number): Optional<WclapParameterBox> => parametersField.pointerHub.incoming()
        .map(({box}) => asInstanceOf(box, WclapParameterBox))
        .find(paramBox => (paramBox.clapId.getValue() >>> 0) === clapId)
    type ParameterEntry = { paramBox: WclapParameterBox, parameter: AutomatableParameterFieldAdapter }
    const parameterEntryOf = (paramBox: WclapParameterBox): Optional<ParameterEntry> => {
        const parameter = parameterOf(paramBox)
        return isDefined(parameter) ? {paramBox, parameter} : undefined
    }
    // The label comes from the box, not the adapter: the adapter seals its name when the box is created (OPEN-8).
    const lastTouched = (): Optional<ParameterEntry> => {
        const [clapId] = WclapParameters.recentOf(uuidString)
        if (!isDefined(clapId)) {return undefined}
        const paramBox = paramBoxOf(clapId)
        return isDefined(paramBox) && !isHidden(paramBox) ? parameterEntryOf(paramBox) : undefined
    }
    const toggleAutomation = (parameter: AutomatableParameterFieldAdapter): void => {
        const controls = tracks().controls(parameter.field)
        editing.modify(() => {
            if (controls.isEmpty()) {
                if (parameter.track.isEmpty()) {tracks().create(TrackType.Value, parameter.field)}
            } else {
                controls.ifSome(track => tracks().delete(track))
            }
        })
    }
    // the input waits for the closing menu, which restores focus and would swallow the typed text
    const pointer = {x: 0, y: 0}
    const enterPercentage = (parameter: AutomatableParameterFieldAdapter): void => {
        const layers = Layers.get(parametersButton)
        const budget = {frames: 30}
        const open = (): void => {
            if (layers.hasFlyout && budget.frames-- > 0) {
                AnimationFrame.once(open)
                return
            }
            const origin = layers.flyout.getBoundingClientRect()
            const resolvers = Promise.withResolvers<string>()
            resolvers.promise.then(text => {
                const value = parseFloat(text)
                if (!isFinite(value)) {return}
                editing.modify(() => parameter.setUnitValue(clamp(value / 100.0, 0.0, 1.0)))
                editing.mark()
            }, EmptyExec)
            layers.flyout.appendChild(
                <FloatingTextInput position={{x: pointer.x - origin.left, y: pointer.y - origin.top}}
                                   value={(parameter.getUnitValue() * 100.0).toFixed(1)}
                                   unit="%"
                                   numeric
                                   resolvers={resolvers}/>
            )
        }
        AnimationFrame.once(open)
    }
    const parameterItems = (parameter: AutomatableParameterFieldAdapter): ReadonlyArray<MenuItem> => [
        MenuItem.default({label: "Enter Percentage..."}).setTriggerProcedure(() => enterPercentage(parameter)),
        ...parameterContextItems(editing, midiLearning, tracks(), parameter)
    ]
    const populateParameters = (parent: MenuItem): void => {
        const entries = parametersField.pointerHub.incoming().flatMap(({box}) => {
            const paramBox = asInstanceOf(box, WclapParameterBox)
            const parameter = parameterOf(paramBox)
            return isDefined(parameter) && !isHidden(paramBox)
                ? [{module: paramBox.module.getValue(), name: paramBox.label.getValue(), value: parameter}] : []
        })
        const recents = WclapParameters.recentOf(uuidString).flatMap(clapId => {
            const paramBox = paramBoxOf(clapId)
            if (!isDefined(paramBox) || isHidden(paramBox)) {return []}
            const entry = parameterEntryOf(paramBox)
            return isDefined(entry) ? [entry] : []
        })
        if (recents.length > 0) {
            parent.addMenuItem(MenuItem.header({label: "Last touched", icon: IconSymbol.WebClap, color: Colors.green}))
            // A menu row cannot be both a trigger and a submenu (a hover opens the submenu and swallows the click).
            // The row creates or removes the lane in one click; the full parameter menu stays on its tree entry.
            parent.addMenuItem(...recents.map(({paramBox, parameter}) =>
                MenuItem.default({
                    label: paramBox.label.getValue(),
                    checked: tracks().controls(parameter.field).nonEmpty()
                }).setTriggerProcedure(() => toggleAutomation(parameter))))
        }
        const populate = (parent: MenuItem, tree: ParameterTree<AutomatableParameterFieldAdapter>, separator: boolean): void => {
            const groups = tree.groups.map(({label, tree: child}) =>
                MenuItem.default({label}).setRuntimeChildrenProcedure(sub => populate(sub, child, false)))
            const items = tree.items.map(({label, value}) => MenuItem.default({label})
                .setRuntimeChildrenProcedure(leaf => leaf.addMenuItem(...parameterItems(value))))
            const first = groups.at(0) ?? items.at(0)
            if (separator && isDefined(first)) {first.addSeparatorBefore()}
            parent.addMenuItem(...groups, ...items)
        }
        populate(parent, WclapParameterTree.build(entries), recents.length > 0)
    }
    const parametersMenu = MenuItem.root().setRuntimeChildrenProcedure(populateParameters)
    const byLabel = (a: { label: string }, b: { label: string }): number =>
        StringComparator(a.label.toLowerCase(), b.label.toLowerCase())
    const isCurrent = (url: string, {clapId}: WclapPluginInfo): boolean =>
        url === adapter.urlField.getValue() && clapId === adapter.clapIdField.getValue()
    const stored: { plugins: ReadonlyArray<LabeledStoredPlugin> } = {plugins: []}
    const refreshStored = (): void => {
        WclapDescriber.stored().then(plugins => {
            const urls = Array.from(new Set(plugins.map(({url}) => url)))
            stored.plugins = urls
                .flatMap(url => {
                    const bundle = plugins.filter(plugin => plugin.url === url)
                    const shortNames = WclapNames.distinct(bundle.map(({info}) => info.name))
                    return bundle.map((plugin, index) => {
                        const {vendor} = plugin.info
                        return {...plugin, label: vendor.length > 0 ? `${shortNames[index]} (${vendor})` : shortNames[index]}
                    })
                })
                .filter(({info}) => kindOf(info) === kind)
                .toSorted(byLabel)
        }, EmptyExec)
    }
    const cloud: { root: CloudFolder, community: CloudFolder, plugins: ReadonlyArray<CloudPlugin>, loaded: boolean } =
        {root: EmptyCloudFolder, community: EmptyCloudFolder, plugins: [], loaded: false}
    // asked again while the catalogue is empty (it could not be fetched): the next menu then lists it
    const refreshCloud = (): void => {
        WclapCatalog.get().trees().then(({cloud: {folders}, community}) => {
            const toFolder = ({name, folders, wclaps}: WclapIndexFolder): CloudFolder => ({
                name,
                folders: (folders ?? []).map(toFolder).filter(folder => folder.folders.length > 0 || folder.plugins.length > 0),
                plugins: (wclaps ?? [])
                    .flatMap(({uuid, name, plugins}) => {
                        const shortNames = WclapNames.distinct(plugins.map(info => info.name))
                        return plugins.map((info, index) => ({uuid, label: plugins.length > 1 ? shortNames[index] : name, info}))
                    })
                    .filter(({info}) => kindOf(info) === kind)
                    .toSorted(byLabel)
            })
            cloud.root = toFolder({name: "", folders})
            // the community index holds one "Community" folder, its content is the menu's Community entry
            const shared = toFolder({name: "", folders: community.folders}).folders
            cloud.community = {
                name: "",
                folders: shared.flatMap(folder => folder.folders),
                plugins: shared.flatMap(folder => folder.plugins).toSorted(byLabel)
            }
            const collect = ({folders, plugins}: CloudFolder): ReadonlyArray<CloudPlugin> => [...plugins, ...folders.flatMap(collect)]
            cloud.plugins = [...collect(cloud.root), ...collect(cloud.community)]
            cloud.loaded = true
        }, EmptyExec)
    }
    refreshCloud()
    const populateCloud = (parent: MenuItem, {folders, plugins}: CloudFolder): void => {
        parent.addMenuItem(...folders.map(folder => MenuItem.default({label: folder.name, icon: IconSymbol.Folder})
            .setRuntimeChildrenProcedure(sub => populateCloud(sub, folder))))
        parent.addMenuItem(...plugins.map(({uuid, label, info}) =>
            MenuItem.default({label, checked: isCurrent(WclapStorage.urlOf(uuid), info)})
                .setTriggerProcedure(() => useCloud(uuid, info))))
    }
    const populatePlugins = (parent: MenuItem): void => {
        if (cloud.plugins.length === 0) {refreshCloud()}
        // a cloud plugin picked once is stored too, it stays listed under Cloud only
        const cloudUrls = new Set(cloud.plugins.map(({uuid}) => WclapStorage.urlOf(uuid)))
        const local = stored.plugins.filter(({url}) => !cloudUrls.has(url))
        const hasPlugins = ({folders, plugins}: CloudFolder): boolean => plugins.length > 0 || folders.some(hasPlugins)
        parent.addMenuItem(
            MenuItem.default({label: "Cloud", icon: IconSymbol.CloudFolder, selectable: !cloud.loaded || hasPlugins(cloud.root)})
                .setRuntimeChildrenProcedure(sub => cloud.loaded
                    ? populateCloud(sub, cloud.root)
                    : sub.addMenuItem(MenuItem.default({label: "Loading...", selectable: false}))),
            MenuItem.default({label: "Community", icon: IconSymbol.Folder, selectable: !cloud.loaded || hasPlugins(cloud.community)})
                .setRuntimeChildrenProcedure(sub => cloud.loaded
                    ? populateCloud(sub, cloud.community)
                    : sub.addMenuItem(MenuItem.default({label: "Loading...", selectable: false}))),
            MenuItem.default({label: "Local", icon: IconSymbol.UserFolder, selectable: local.length > 0})
                .setRuntimeChildrenProcedure(sub => sub.addMenuItem(...local.map(({url, label, info}) =>
                    MenuItem.default({label, checked: isCurrent(url, info)})
                        .setTriggerProcedure(() => {
                            pick.generation++
                            engine.wclapRetry(url)
                            select(url, info)
                        })))),
            MenuItem.default({label: "Import WebCLAP...", separatorBefore: true})
                .setTriggerProcedure(() => {
                    pick.generation++
                    browse()
                })
        )
        refreshStored()
    }
    const pluginMenu = MenuItem.root().setRuntimeChildrenProcedure(populatePlugins)
    const openLabel: HTMLElement = <span>Open UI</span>
    const openButton: HTMLElement = (
        <Button lifecycle={lifecycle}
                onClick={() => WclapWindows.toggle(service, adapter, state.info?.name ?? adapter.labelField.getValue())}
                appearance={{
                    framed: true,
                    cursor: "pointer",
                    color: Colors.blue,
                    tooltip: "Show or hide the plugin's own window"
                }}>
            <span className="button-label">{openLabel}</span>
        </Button>
    )
    const parametersButton: HTMLElement = (
        <MenuButton root={parametersMenu}
                    appearance={{
                        framed: true,
                        color: Colors.shadow,
                        activeColor: Colors.white,
                        tooltip: "Automate, modulate or MIDI learn a parameter"
                    }}>
            <span className="button-label">Parameters</span>
        </MenuButton>
    )
    const pluginButtons: HTMLElement = <div className="group plugin">{openButton}{parametersButton}</div>
    const populateAudioIn = (parent: MenuItem): void => {
        if (adapter.type !== "instrument") {return}
        const fields = adapter.audioInputs
        const count = Math.min(state.inputs.length, fields.length)
        const menuOf = (sideChain: PointerField<Pointers.SideChain>) =>
            ({sideChain, rootBoxAdapter: project.rootBoxAdapter, editing, deviceHost})
        if (count === 1) {
            populateSidechainMenu(parent, menuOf(fields[0]))
            return
        }
        for (let index = 0; index < count; index++) {
            const {name} = state.inputs[index]
            parent.addMenuItem(MenuItem.default({
                label: name.length > 0 ? name : `Input ${index + 1}`,
                checked: fields[index].targetAddress.nonEmpty()
            }).setRuntimeChildrenProcedure(sub => populateSidechainMenu(sub, menuOf(fields[index]))))
        }
    }
    const audioInMenu = MenuItem.root().setRuntimeChildrenProcedure(populateAudioIn)
    const audioInLabel: HTMLElement = <span className="button-label">Audio In</span>
    const audioInGroup: HTMLElement = (
        <div className="group hidden">
            <MenuButton root={audioInMenu}
                        appearance={{
                            framed: true,
                            color: Colors.shadow,
                            activeColor: Colors.white,
                            tooltip: "Route a track into the plugin's audio input"
                        }}>
                {audioInLabel}
            </MenuButton>
        </div>
    )
    const showAudioIn = (): void => {
        const connected = adapter.type === "instrument"
            && adapter.audioInputs.slice(0, state.inputs.length).some(field => field.targetAddress.nonEmpty())
        audioInLabel.classList.toggle("has-source", connected)
        audioInGroup.classList.toggle("hidden", adapter.type !== "instrument" || !state.ready || state.inputs.length === 0)
    }
    if (adapter.type === "instrument") {
        lifecycle.ownAll(...adapter.audioInputs.map(field => field.subscribe(showAudioIn)))
    }
    let panelActive = false
    const showStatus = (): void => {
        // a plugin without a window of its own is played through the Parameters menu
        openLabel.textContent = WclapWindows.isOpen(uuidString) ? "Close UI" : state.ready && !state.editor ? "No UI" : "Open UI"
        openButton.classList.toggle("disabled", !state.ready || !state.editor)
        parametersButton.classList.toggle("disabled", !state.ready)
        showLastTouched()
    }
    const title = (): string => state.info?.name ?? adapter.labelField.getValue()
    const minimized = adapter.minimizedField.getValue()
    const buttonsRow: HTMLElement = (
        <div className="buttons">
            <div className="group">
                <MenuButton root={pluginMenu}
                            appearance={{
                                framed: true, color: Colors.shadow, activeColor: Colors.white,
                                tooltip: "Pick a plugin from the openDAW cloud or this device, or import one"
                            }}>
                    <span className="button-label">Load Plugin</span>
                </MenuButton>
            </div>
            {updateGroup}
            {pluginButtons}
            {audioInGroup}
        </div>
    )
    const aboutText: HTMLElement = (
        <p className="about">
            Hosts a <a href="https://github.com/free-audio/web-clap" target="_blank"
                       rel="noopener">WebCLAP</a> bundle,
            a CLAP plugin compiled to WebAssembly. Pick one from the openDAW cloud or import a
            .wclap.tar.gz or a bare .wasm from disk.
        </p>
    )
    const recentName: HTMLElement = <span className="button-label">None</span>
    const recentMenu = MenuItem.root().setRuntimeChildrenProcedure(parent => {
        const entry = lastTouched()
        if (!isDefined(entry)) {return}
        parent.addMenuItem(
            MenuItem.header({label: entry.paramBox.label.getValue(), icon: IconSymbol.WebClap, color: Colors.green}),
            ...parameterContextItems(editing, midiLearning, tracks(), entry.parameter))
    })
    const recentButton: HTMLElement = (
        <MenuButton root={recentMenu}
                    appearance={{
                        framed: true, color: Colors.shadow, activeColor: Colors.white,
                        tooltip: "Automate, modulate or MIDI learn the last touched parameter"
                    }}>
            {recentName}
        </MenuButton>
    )
    const recentRow: HTMLElement = (
        <div className="recent hidden">
            <span className="recent-label">Recent parameter:</span>
            {recentButton}
        </div>
    )
    function showLastTouched(): void {
        const entry = lastTouched()
        const loaded = adapter.clapIdField.getValue().length > 0
        aboutText.classList.toggle("hidden", loaded || panelActive)
        recentRow.classList.toggle("hidden", !loaded || panelActive)
        recentName.textContent = isDefined(entry) ? entry.paramBox.label.getValue() : "None"
        recentButton.classList.toggle("disabled", !isDefined(entry))
    }
    const panelArea: HTMLElement = <div className="panel hidden" style={{width: `${PANEL_HEIGHT}px`}}/>
    const controls: HTMLElement = <div className={className}>{pluginBox}{buttonsRow}{aboutText}{recentRow}{panelArea}</div>
    // panel strategy: the plugin's own page fills the device body, the device controls move into the menu
    const panel = {active: false, framed: false, generation: 0}
    const panelSession = lifecycle.own(new Terminator())
    const features = (): ReadonlyArray<string> => (state.info ?? state.catalog)?.features ?? []
    const wantsPanel = (): boolean => features().includes(DEVICE_PANEL_FEATURE)
    const declaredWidth = (): number => {
        const feature = features().find(feature => feature.startsWith(DEVICE_PANEL_WIDTH_FEATURE))
        const width = isDefined(feature) ? parseInt(feature.slice(DEVICE_PANEL_WIDTH_FEATURE.length), 10) : NaN
        return Number.isFinite(width) && width > 0 ? width : PANEL_HEIGHT
    }
    const dropPanel = (): void => {
        state.panel = false
        showStrategy()
    }
    const openPanelFrame = async (generation: number): Promise<void> => {
        const current = (): boolean => generation === panel.generation
        const opened = await engine.wclapOpenPanel(uuid, PANEL_HEIGHT)
        if (opened.uri.length === 0) {
            if (current()) {dropPanel()}
            return
        }
        const guiSession = {held: true}
        const release = (): void => {
            if (!guiSession.held) {return}
            guiSession.held = false
            engine.wclapCloseGui(uuid)
        }
        if (!current()) {return release()}
        const bundle = await WclapBundles.fetch(adapter.urlField.getValue()).catch(error => {
            release()
            throw error
        })
        if (!current()) {return release()}
        const frame = panelSession.own(WclapFrame({
            service, adapter, bundle, uri: opened.uri,
            reload: async () => {
                release()
                const {uri} = await engine.wclapOpenPanel(uuid, PANEL_HEIGHT)
                guiSession.held = uri.length > 0
                return uri
            },
            reloaded: () => Promise.resolve(),
            release,
            lost: dropPanel,
            scroll: (deltaX, deltaY, deltaMode) => frame.iframe.dispatchEvent(new WheelEvent("wheel", {
                bubbles: true, cancelable: true, deltaX, deltaY, deltaMode
            })),
            transparent: true
        }))
        panelArea.style.width = `${opened.width > 0 ? opened.width : declaredWidth()}px`
        panelArea.appendChild(frame.iframe)
        panelSession.own(frame.listen(window))
    }
    const showStrategy = (): void => {
        const active = wantsPanel() && !state.failed && (!state.ready || state.panel)
        if (active !== panel.active) {
            panel.active = active
            panelActive = active
            controls.classList.toggle("panel-view", active)
            for (const element of [pluginBox, buttonsRow, aboutText, recentRow]) {element.classList.toggle("hidden", active)}
            panelArea.classList.toggle("hidden", !active)
            showLastTouched()
        }
        if (!panel.framed) {panelArea.style.width = `${declaredWidth()}px`}
        const framed = active && state.ready && !minimized
        if (framed === panel.framed) {return}
        panel.framed = framed
        panel.generation++
        panelSession.terminate()
        panelArea.replaceChildren()
        panelArea.style.width = `${declaredWidth()}px`
        if (framed) {
            openPanelFrame(panel.generation)
                .catch(error => RuntimeNotifier.notify({message: `Could not open the plugin panel: ${error}`, icon: "Warning"}))
        }
    }
    const populatePanelMenu = (parent: MenuItem): void => {
        if (!panel.active) {return}
        parent.addMenuItem(
            MenuItem.default({
                label: WclapWindows.isOpen(uuidString) ? "Close Window" : "Open Window",
                selectable: state.ready && state.editor, separatorBefore: true
            }).setTriggerProcedure(() => WclapWindows.toggle(service, adapter, title(), state.panel)),
            MenuItem.default({label: "Load Plugin"}).setRuntimeChildrenProcedure(populatePlugins),
            MenuItem.default({label: "Update", selectable: successor.plugin.nonEmpty()})
                .setTriggerProcedure(() => successor.plugin.ifSome(({uuid, info}) => useCloud(uuid, info))),
            MenuItem.default({label: "Parameters", selectable: state.ready}).setRuntimeChildrenProcedure(populateParameters)
        )
        if (adapter.type === "instrument" && state.ready && state.inputs.length > 0) {
            parent.addMenuItem(MenuItem.default({label: "Audio In"}).setRuntimeChildrenProcedure(populateAudioIn))
        }
    }
    lifecycle.ownAll(
        Events.subscribe(globalThis, "pointermove", (event: PointerEvent) => {
            pointer.x = event.clientX
            pointer.y = event.clientY
        }, {capture: true}),
        Events.subscribe(globalThis, "pointerdown", (event: PointerEvent) => {
            pointer.x = event.clientX
            pointer.y = event.clientY
        }, {capture: true}),
        adapter.clapIdField.catchupAndSubscribe(field => {
            pluginButtons.classList.toggle("hidden", field.getValue().length === 0)
            showPlugin()
        }),
        adapter.urlField.subscribe(showPlugin),
        engine.subscribeWclapStatus(uuidString, status => {
            state.ready = status.state === "ready"
            state.failed = status.state === "failed"
            state.editor = status.editor === true
            state.panel = status.panel === true
            vendorLabel.classList.toggle("failed", status.state === "failed")
            vendorLabel.textContent = status.state === "ready"
                ? state.info?.vendor ?? ""
                : status.state === "failed" ? `Failed: ${status.message}` : status.message.length > 0 ? status.message : "Loading..."
            vendorLabel.title = status.message
            state.inputs = status.inputs
            showAudioIn()
            showStatus()
            showStrategy()
        }),
        WclapWindows.subscribe(uuidString, showStatus),
        WclapGuis.subscribeShow(uuidString, visible => {if (visible) {WclapWindows.show(service, adapter, title(), state.panel)}}),
        WclapParameters.subscribeTouched(uuidString, showLastTouched)
    )
    showStatus()
    showLastTouched()
    refreshStored()
    return (
        <DeviceEditor lifecycle={lifecycle}
                      service={service}
                      adapter={adapter}
                      populateMenu={parent => {
                          if (adapter.type === "instrument") {
                              MenuItems.forAudioUnitInput(parent, service, deviceHost)
                          } else {
                              MenuItems.forEffectDevice(parent, service, deviceHost, adapter)
                          }
                          populatePanelMenu(parent)
                      }}
                      populateControls={() => controls}
                      populateMeter={() => adapter.type === "midi-effect" ? (
                          <DeviceMidiMeter lifecycle={lifecycle}
                                           receiver={project.liveStreamReceiver}
                                           address={adapter.address}/>
                      ) : (
                          <DevicePeakMeter lifecycle={lifecycle}
                                           receiver={project.liveStreamReceiver}
                                           address={adapter.address}/>
                      )}
                      icon={adapter.type === "instrument" ? InstrumentFactories.Wclap.defaultIcon
                          : adapter.type === "midi-effect" ? EffectFactories.MidiNamed.WclapMidi.defaultIcon
                              : EffectFactories.AudioNamed.Wclap.defaultIcon}/>
    )
}
