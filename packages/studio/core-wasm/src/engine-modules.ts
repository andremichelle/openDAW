import {isDefined, Nullable} from "@opendaw/lib-std"

// The engine boots alone, each stock device module is fetched and linked when the engine first meets its box.

// A COMPOSITE device box (e.g. Playfield): a box that hosts a child collection of its own instruments rather
// than mapping to a single plugin. The engine learns it as data (registered like a device box type): the
// child collection's host field, and the child box field its order / routing reads. No engine code is
// composite-specific. The child plugin (e.g. PlayfieldSampleBox) is a normal entry in DEVICES.
export type CompositeSpec = {
    boxType: string, childrenField: number, indexKey: number, excludeKey: number,
    // When the composite hosts CELLS (a generic wrapper holding one instrument + its own chains), the cell box's
    // fixed field keys: the hosted instrument, its midi-fx host, its audio-fx host. All 0 = direct instruments.
    cellInstrumentField: number, cellMidiField: number, cellAudioField: number,
    // A child's `enabled` BooleanField (0 = no per-child enable). Playfield's slot key is 22, not the base device 4.
    childEnabledKey: number,
    // A child's `mute` / `solo` BooleanFields (0 = unsupported): a muted (or not-soloed while a sibling is
    // soloed) child gets no note STARTS (releases still pass), mirroring TS SampleProcessor.handleEvent.
    childMuteKey: number, childSoloKey: number,
    // A child's volume (dB) / panning Float32Fields (0 = no per-child strip): a ChannelStrip between the
    // child's output (post its own fx chain) and the composite sum. Playfield's slot keys are 50 / 51.
    childVolumeKey: number, childPanKey: number,
    cellKeyKey: number // a cell's `key` (0 = no pad routing)
}

// An EFFECT composite box type: an audio or midi EFFECT hosting a collection of ENTRIES, each its own effect
// chain, run in PARALLEL and mixed back. Registered as data exactly like a CompositeSpec — the engine hardcodes
// no box name or field key, so a new split container is a registration, not engine code.
//
// `kind` is the device kind the composite acts as (audio-effect / midi-effect). `distributor` selects how the
// input reaches the entries. For a MIDI composite (no gain, no dry/wet, no input tap) those keys are 0.
// WASM CONTRACT: mirrors `EffectCompositeSpec` + `Distributor` in crates/engine/src/lib.rs.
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

// The engine's single linear memory: NON-shared, created INSIDE the worklet/worker that runs the engine
// (a non-shared memory cannot be postMessaged). Without the shared flag the runtime may RELOCATE the
// buffer on grow, so no upfront address-space reservation is needed — the reservation ladder that failed
// on constrained devices (#1030, the Riffle Android crash) is gone; talc grows on demand. The price:
// every grow DETACHES existing JS views, so views over the memory must be constructed fresh after any
// allocation (the code does this throughout; long-held broadcast views re-register on buffer change).
export const createEngineMemory = (): WebAssembly.Memory => new WebAssembly.Memory({initial: 256})

// The device PIC side modules to load: each wasm plus the device-BOX TYPE it realizes. This is the device
// table the engine uses to instantiate a device box: when the box graph presents e.g. an ArpeggioDeviceBox,
// the engine looks up its type here to find its plugin under /wasm/plugins/. Load order is irrelevant now (the engine reads
// each unit's chains from the box, ordered by the device `index`); only the type mapping matters.
export const DEVICES: ReadonlyArray<{ url: string, boxType: string }> = [
    {url: "/wasm/plugins/device_vaporisateur.wasm", boxType: "VaporisateurDeviceBox"}, // instrument
    {url: "/wasm/plugins/device_neon.wasm", boxType: "NeonDeviceBox"},   // instrument (phase distortion)
    {url: "/wasm/plugins/device_tubular.wasm", boxType: "TubularDeviceBox"}, // instrument (six-operator FM)
    {url: "/wasm/plugins/device_surgeon.wasm", boxType: "SurgeonDeviceBox"}, // instrument (plays FM themes by itself)
    {url: "/wasm/plugins/device_opendrum_kick.wasm", boxType: "OpenDrumKickDeviceBox"}, // instrument (synthesized kick)
    {url: "/wasm/plugins/device_opendrum_perc.wasm", boxType: "OpenDrumPercDeviceBox"}, // instrument (synthesized perc)
    {url: "/wasm/plugins/device_opendrum_bell.wasm", boxType: "OpenDrumBellDeviceBox"}, // instrument (synthesized bell)
    {url: "/wasm/plugins/device_opendrum_cymbal.wasm", boxType: "OpenDrumCymbalDeviceBox"}, // instrument (synthesized cymbal)
    {url: "/wasm/plugins/device_opendrum_shaker.wasm", boxType: "OpenDrumShakerDeviceBox"}, // instrument (synthesized shaker)
    {url: "/wasm/plugins/device_opendrum_hat.wasm", boxType: "OpenDrumHatDeviceBox"}, // instrument (synthesized hat)
    {url: "/wasm/plugins/device_opendrum_rim.wasm", boxType: "OpenDrumRimDeviceBox"}, // instrument (synthesized rim)
    {url: "/wasm/plugins/device_opendrum_tom.wasm", boxType: "OpenDrumTomDeviceBox"}, // instrument (synthesized tom)
    {url: "/wasm/plugins/device_opendrum_clap.wasm", boxType: "OpenDrumClapDeviceBox"}, // instrument (synthesized clap)
    {url: "/wasm/plugins/device_opendrum_snare.wasm", boxType: "OpenDrumSnareDeviceBox"}, // instrument (synthesized snare)
    {url: "/wasm/plugins/device_nano.wasm", boxType: "NanoDeviceBox"},         // instrument (sampler)
    {url: "/wasm/plugins/device_sampler.wasm", boxType: "SamplerDeviceBox"},   // instrument (multi-zone sampler)
    {url: "/wasm/plugins/device_revamp.wasm", boxType: "RevampDeviceBox"},     // audio effect
    {url: "/wasm/plugins/device_tidal.wasm", boxType: "TidalDeviceBox"},       // audio effect
    {url: "/wasm/plugins/device_delay.wasm", boxType: "DelayDeviceBox"},       // audio effect
    {url: "/wasm/plugins/device_gate.wasm", boxType: "GateDeviceBox"},         // audio effect (sidechain)
    {url: "/wasm/plugins/device_arpeggio.wasm", boxType: "ArpeggioDeviceBox"}, // midi effect
    {url: "/wasm/plugins/device_zeitgeist.wasm", boxType: "ZeitgeistDeviceBox"}, // midi effect
    {url: "/wasm/plugins/device_pitch.wasm", boxType: "PitchDeviceBox"},     // midi effect
    {url: "/wasm/plugins/device_note_filter.wasm", boxType: "NoteFilterDeviceBox"}, // midi effect
    {url: "/wasm/plugins/device_scale_matrix.wasm", boxType: "ScaleMatrixDeviceBox"}, // midi effect
    {url: "/wasm/plugins/device_chord_keys.wasm", boxType: "ChordKeysDeviceBox"}, // midi effect
    {url: "/wasm/plugins/device_euclid.wasm", boxType: "EuclidDeviceBox"}, // midi effect
    {url: "/wasm/plugins/device_werkstatt.wasm", boxType: "WerkstattDeviceBox"}, // scriptable audio effect
    {url: "/wasm/plugins/device_apparat.wasm", boxType: "ApparatDeviceBox"},   // scriptable instrument
    {url: "/wasm/plugins/device_spielwerk.wasm", boxType: "SpielwerkDeviceBox"}, // scriptable midi effect
    {url: "/wasm/plugins/device_waveshaper.wasm", boxType: "WaveshaperDeviceBox"}, // audio effect
    {url: "/wasm/plugins/device_crusher.wasm", boxType: "CrusherDeviceBox"},   // audio effect
    {url: "/wasm/plugins/device_corrode.wasm", boxType: "CorrodeDeviceBox"},   // audio effect
    {url: "/wasm/plugins/device_fold.wasm", boxType: "FoldDeviceBox"},         // audio effect (wavefolder)
    {url: "/wasm/plugins/device_stereo_tool.wasm", boxType: "StereoToolDeviceBox"}, // audio effect
    {url: "/wasm/plugins/device_velocity.wasm", boxType: "VelocityDeviceBox"}, // midi effect
    {url: "/wasm/plugins/device_maximizer.wasm", boxType: "MaximizerDeviceBox"}, // audio effect
    {url: "/wasm/plugins/device_compressor.wasm", boxType: "CompressorDeviceBox"}, // audio effect (sidechain)
    {url: "/wasm/plugins/device_reverb.wasm", boxType: "ReverbDeviceBox"},     // audio effect
    {url: "/wasm/plugins/device_dattorro_reverb.wasm", boxType: "DattorroReverbDeviceBox"}, // audio effect
    {url: "/wasm/plugins/device_convolver.wasm", boxType: "ConvolverDeviceBox"}, // audio effect
    {url: "/wasm/plugins/device_soundfont.wasm", boxType: "SoundfontDeviceBox"}, // instrument (preset sampler)
    {url: "/wasm/plugins/device_cubed.wasm", boxType: "CubedDeviceBox"},
    {url: "/wasm/plugins/device_korpus.wasm", boxType: "KorpusDeviceBox"}, // instrument (physical modelling)   // instrument (303-style bassline)
    {url: "/wasm/plugins/device_guitar.wasm", boxType: "GuitarDeviceBox"}, // instrument (strummed Karplus-Strong guitar)
    {url: "/wasm/plugins/device_vocoder.wasm", boxType: "VocoderDeviceBox"},   // audio effect (channel vocoder + sidechain)
    {url: "/wasm/plugins/device_neural_amp.wasm", boxType: "NeuralAmpDeviceBox"}, // audio effect (NAM, via the nam bridge)
    {url: "/wasm/plugins/device_wclap.wasm", boxType: "WclapDeviceBox"}, // audio effect (CLAP plugin, via the wclap bridge)
    {url: "/wasm/plugins/device_wclap_instrument.wasm", boxType: "WclapInstrumentBox"}, // instrument (CLAP plugin, via the wclap bridge)
    {url: "/wasm/plugins/device_tuner.wasm", boxType: "TunerDeviceBox"}, // audio effect (pitch measurement, passthrough)
    {url: "/wasm/plugins/device_wclap_midi.wasm", boxType: "WclapMidiEffectBox"}, // midi effect (CLAP note effect, via the wclap bridge)
    {url: "/wasm/plugins/device_autotune.wasm", boxType: "AutotuneDeviceBox"}, // audio effect (pitch correction, PSOLA)
    {url: "/wasm/plugins/device_playfield_sample.wasm", boxType: "PlayfieldSampleBox"} // composite child (one Playfield slot)
]

// Playfield pads are cells: a pad receives its `index` note (5) as its `key` (45).
export const COMPOSITES: ReadonlyArray<CompositeSpec> = [
    {boxType: "PlayfieldDeviceBox", childrenField: 11, indexKey: 5, excludeKey: 44,
        cellInstrumentField: 2, cellMidiField: 3, cellAudioField: 4, childEnabledKey: 0,
        childMuteKey: 41, childSoloKey: 42, childVolumeKey: 40, childPanKey: 43, cellKeyKey: 45},
    // A generic instrument bundle: children are CELLS (InstrumentCompositeCellBox) at field 10, each wrapping one
    // instrument (field 2) plus its midi-fx (3) and audio-fx (4) chains, ordered by the cell's own `index`
    // (field 5, UI position + engine sort). No note routing, no choke. A cell has its own strip: gain 40,
    // pan 43, and mute 41 / solo 42 silence at the STRIP (the layer keeps running), unlike a Playfield pad.
    {boxType: "InstrumentCompositeBox", childrenField: 10, indexKey: 5, excludeKey: 0,
        cellInstrumentField: 2, cellMidiField: 3, cellAudioField: 4, childEnabledKey: 0,
        childMuteKey: 41, childSoloKey: 42, childVolumeKey: 40, childPanKey: 43, cellKeyKey: 0}
]

// The EFFECT composite box types (parallel fx / midi stacks). Each hosts its ENTRIES at field 10, ordered by the
// entry's own `index` (3); an entry holds its chain at field 2 (its label at 4 is deprecated, labelKey 0), and its gain / mute / solo at
// 40 / 41 / 42. An audio composite additionally has its input tap at 11 and dry / wet at 12 / 13. The entry
// boxes are NOT plugins — the engine realizes them itself, so nothing is added to DEVICES for them.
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
    // The frequency SPLIT: the input is separated into bands (one per entry, low to high) by the Frequency
    // distributor's Linkwitz-Riley crossovers at fields 14 / 15 / 16.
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

// A device module the host serves itself (absolute url), linked after the stock devices.
export type ExtraDevice = { url: string, boxType: string }

const fetchBytes = (url: string): Promise<ArrayBuffer> => fetch(url).then(response => response.ok
    ? response.arrayBuffer()
    : Promise.reject(new Error(`Could not load wasm module '${url}' (${response.status} ${response.statusText})`)))

// The module bytes of one device box type, null when no module realizes it.
export const fetchDeviceModule = async (base: string, boxType: string,
                                        extraDevices: ReadonlyArray<ExtraDevice> = []): Promise<Nullable<ArrayBuffer>> => {
    const stock = DEVICES.find(device => device.boxType === boxType)
    if (isDefined(stock)) {return fetchBytes(`${base}${stock.url}`)}
    const extra = extraDevices.find(device => device.boxType === boxType)
    return isDefined(extra) ? fetchBytes(extra.url) : null
}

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
