import {Func, isDefined, isNotNull, isNull, Nullable} from "@opendaw/lib-std"
import {PluginCatalogue} from "@opendaw/studio-adapters"

// a composite device box hosts a child collection of its own instruments, registered as data like a device box type
export type CompositeSpec = {
    boxType: string, childrenField: number, indexKey: number, excludeKey: number,
    // the cell box's instrument, midi-fx and audio-fx fields, all 0 for direct instruments
    cellInstrumentField: number, cellMidiField: number, cellAudioField: number,
    childEnabledKey: number, // 0 = no per-child enable
    childMuteKey: number, childSoloKey: number, // 0 = unsupported, a muted child gets no note starts
    childVolumeKey: number, childPanKey: number, // 0 = no per-child channel strip
    cellKeyKey: number // a cell's `key` (0 = no pad routing)
}

// WASM CONTRACT: mirrors `EffectCompositeSpec` in crates/engine/src/lib.rs, parallel effect chains mixed back
export type EffectCompositeSpec = {
    boxType: string
    kind: EffectCompositeKind
    distributor: EffectCompositeDistributor
    entriesField: number    // the composite's entry collection (host field)
    indexKey: number        // the entry box's `index` (UI + sum / merge order)
    chainField: number      // the entry box's fx-host collection (audio or midi, per `kind`)
    labelKey: number        // the entry box's `label` (0 = none, only names the node in a graph dump)
    gainKey: number         // the entry's gain (dB); 0 for a midi composite
    panKey: number          // the entry's pan (bipolar); 0 = none
    muteKey: number         // the entry's mute (automatable; an entry has no `enabled`)
    soloKey: number         // the entry's solo (resolved across siblings)
    sendKey: number         // the entry's send, gates its INPUT; 0 = none (always open)
    dryKey: number          // the composite's dry gain (dB); 0 for a midi composite
    wetKey: number          // the composite's wet gain (dB); 0 for a midi composite
    inputTapField: number   // the vertex a nested sidechain taps for the composite's INPUT; 0 = none
    crossoverKeys: [number, number, number] // the Frequency distributor's interior crossover fields; all 0 otherwise
}

// WASM CONTRACT: mirrors abi DEVICE_KIND_* (crates/abi/src/lib.rs).
export enum EffectCompositeKind {AudioEffect = 1, MidiEffect = 2}

// WASM CONTRACT: mirrors `Distributor` in crates/engine/src/lib.rs.
export enum EffectCompositeDistributor {Broadcast = 0, Stereo = 1, Frequency = 2, MidSide = 3}

export type EngineModules = {
    engineModule: WebAssembly.Module
    deviceModules: ReadonlyArray<WebAssembly.Module> // PIC side modules, in load order (device 0, 1, ...)
    deviceBoxTypes: ReadonlyArray<string> // parallel to deviceModules: the device-box type each plugin realizes
    composites: ReadonlyArray<CompositeSpec> // composite box types the engine should host as child collections
    effectComposites: ReadonlyArray<EffectCompositeSpec> // parallel fx / midi stacks the engine hosts itself
}

// non-shared and created where the engine runs, a grow detaches every view over it
export const createEngineMemory = (): WebAssembly.Memory => new WebAssembly.Memory({initial: 256})

// A device module the host serves itself (absolute url), linked after the stock devices.
export type ExtraDevice = { url: string, boxType: string }

// the host's own device modules, every stock plugin's module comes from its manifest
const HOST_DEVICES: ReadonlyArray<ExtraDevice> = [
    {url: "/wasm/plugins/device_wclap.wasm", boxType: "WclapDeviceBox"}, // audio effect (CLAP plugin, via the wclap bridge)
    {url: "/wasm/plugins/device_wclap_instrument.wasm", boxType: "WclapInstrumentBox"}, // instrument (CLAP plugin, via the wclap bridge)
    {url: "/wasm/plugins/device_wclap_midi.wasm", boxType: "WclapMidiEffectBox"}, // midi effect (CLAP note effect, via the wclap bridge)
    {url: "/wasm/plugins/device_playfield_sample.wasm", boxType: "PlayfieldSampleBox"} // composite child (one Playfield slot)
]

// the stock plugins without a schema, script devices on generated boxes, whose modules this package builds
export const SCRIPT_DEVICES: ReadonlyArray<ExtraDevice> = [
    {url: "/wasm/plugins/device_apparat.wasm", boxType: "ApparatDeviceBox"},
    {url: "/wasm/plugins/device_spielwerk.wasm", boxType: "SpielwerkDeviceBox"},
    {url: "/wasm/plugins/device_werkstatt.wasm", boxType: "WerkstattDeviceBox"}
]

// a stock plugin with a schema is built by @opendaw/stock-plugins instead (pluginDevices)
export const DEVICES: ReadonlyArray<ExtraDevice> = [...SCRIPT_DEVICES, ...HOST_DEVICES]

// the box types whose device modules get the script, WebCLAP and NAM bridges, no other module links against them
export const SCRIPT_BRIDGE_DEVICES: ReadonlyArray<string> = SCRIPT_DEVICES.map(({boxType}) => boxType)
export const WCLAP_BRIDGE_DEVICES: ReadonlyArray<string> = ["WclapDeviceBox", "WclapInstrumentBox", "WclapMidiEffectBox"]
export const NAM_BRIDGE_DEVICES: ReadonlyArray<string> = ["NeuralAmpDeviceBox"]

// the device modules of the served catalogue's plugins with a schema, relative to where the host serves them
export const pluginDevices = (): ReadonlyArray<ExtraDevice> =>
    PluginCatalogue.stock.filter(({schema}) => isDefined(schema)).map(({id, module, boxType}) => ({url: `/${id}/${module}`, boxType}))

// Playfield pads are cells: a pad receives its `index` note (5) as its `key` (45).
export const COMPOSITES: ReadonlyArray<CompositeSpec> = [
    {boxType: "PlayfieldDeviceBox", childrenField: 11, indexKey: 5, excludeKey: 44,
        cellInstrumentField: 2, cellMidiField: 3, cellAudioField: 4, childEnabledKey: 0,
        childMuteKey: 41, childSoloKey: 42, childVolumeKey: 40, childPanKey: 43, cellKeyKey: 45},
    // an instrument bundle of cells, mute and solo silence a cell's strip while its layer keeps running
    {boxType: "InstrumentCompositeBox", childrenField: 10, indexKey: 5, excludeKey: 0,
        cellInstrumentField: 2, cellMidiField: 3, cellAudioField: 4, childEnabledKey: 0,
        childMuteKey: 41, childSoloKey: 42, childVolumeKey: 40, childPanKey: 43, cellKeyKey: 0}
]

// the effect composite box types, the engine realizes their entries itself
export const EFFECT_COMPOSITES: ReadonlyArray<EffectCompositeSpec> = [
    // The parallel FX stack: the input is BROADCAST to every entry, their outputs mixed into the wet sum.
    {
        boxType: "AudioEffectCompositeBox", kind: EffectCompositeKind.AudioEffect,
        distributor: EffectCompositeDistributor.Broadcast,
        entriesField: 10, indexKey: 3, chainField: 2, labelKey: 0,
        gainKey: 40, panKey: 43, muteKey: 41, soloKey: 42, sendKey: 44, dryKey: 12, wetKey: 13, inputTapField: 11,
        crossoverKeys: [0, 0, 0]
    },
    // The stereo SPLIT: same shape and same entry box, but entry 0 gets left and entry 1 gets right.
    {
        boxType: "StereoCompositeBox", kind: EffectCompositeKind.AudioEffect,
        distributor: EffectCompositeDistributor.Stereo,
        entriesField: 10, indexKey: 3, chainField: 2, labelKey: 0,
        gainKey: 40, panKey: 43, muteKey: 41, soloKey: 42, sendKey: 0, dryKey: 12, wetKey: 13, inputTapField: 11,
        crossoverKeys: [0, 0, 0]
    },
    // The frequency SPLIT: one band per entry, low to high, split at the crossovers 14 / 15 / 16.
    {
        boxType: "FrequencySplitBox", kind: EffectCompositeKind.AudioEffect,
        distributor: EffectCompositeDistributor.Frequency,
        entriesField: 10, indexKey: 3, chainField: 2, labelKey: 0,
        gainKey: 40, panKey: 43, muteKey: 41, soloKey: 42, sendKey: 0, dryKey: 12, wetKey: 13, inputTapField: 11,
        crossoverKeys: [14, 15, 16]
    },
    // The mid/side SPLIT: entry 0 gets the mid on both channels, entry 1 the side in anti phase.
    {
        boxType: "MidSideCompositeBox", kind: EffectCompositeKind.AudioEffect,
        distributor: EffectCompositeDistributor.MidSide,
        entriesField: 10, indexKey: 3, chainField: 2, labelKey: 0,
        gainKey: 40, panKey: 43, muteKey: 41, soloKey: 42, sendKey: 0, dryKey: 12, wetKey: 13, inputTapField: 11,
        crossoverKeys: [0, 0, 0]
    }
]

export const fetchBytes = (url: string): Promise<ArrayBuffer> => fetch(url).then(response => response.ok
    ? response.arrayBuffer()
    : Promise.reject(new Error(`Could not load wasm module '${url}' (${response.status} ${response.statusText})`)))

// the bytes of a loaded plugin's device module, null when no loaded plugin realizes the box type
export type PluginModuleSource = Func<string, Nullable<Promise<ArrayBuffer>>>

// a plugin module source that fetches from where a plugin's module is served
export const pluginModuleAt = (url: Func<string, Nullable<string>>): PluginModuleSource => boxType => {
    const at = url(boxType)
    return isNull(at) ? null : fetchBytes(at)
}

// null when no module realizes the box type, every host looks in the same order
export const fetchDeviceModule = async (base: string, boxType: string, extraDevices: ReadonlyArray<ExtraDevice> = [],
                                        pluginModule: PluginModuleSource = () => null): Promise<Nullable<ArrayBuffer>> => {
    const stock = DEVICES.find(device => device.boxType === boxType)
    if (isDefined(stock)) {return fetchBytes(`${base}${stock.url}`)}
    const plugin = pluginModule(boxType)
    if (isNotNull(plugin)) {return plugin}
    if (PluginCatalogue.byBoxType(boxType).nonEmpty()) {
        return Promise.reject(new Error(`No module is served for the stock plugin '${boxType}'`))
    }
    const extra = extraDevices.find(device => device.boxType === boxType)
    return isDefined(extra) ? fetchBytes(extra.url) : null
}

export const compileDeviceModule = (bytes: Promise<Nullable<ArrayBuffer>>): Promise<Nullable<WebAssembly.Module>> =>
    bytes.then(buffer => isNull(buffer) ? null : WebAssembly.compile(buffer))

// stock devices load when the engine first meets their box (plans/opendaw-plugins.md), devices a host serves itself at boot
export const loadEngineModules = async (base: string = "",
                                        extraDevices: ReadonlyArray<ExtraDevice> = []): Promise<EngineModules> => {
    const urls = [`${base}/wasm/engine.wasm`, ...extraDevices.map(device => device.url)]
    const buffers = await Promise.all(urls.map(fetchBytes))
    const [engineModule, ...deviceModules] = await Promise.all(buffers.map(bytes => WebAssembly.compile(bytes)))
    return {
        engineModule, deviceModules, deviceBoxTypes: extraDevices.map(device => device.boxType),
        composites: COMPOSITES, effectComposites: EFFECT_COMPOSITES
    }
}
