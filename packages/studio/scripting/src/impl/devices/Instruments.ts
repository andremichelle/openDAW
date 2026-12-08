import {
    ApparatDeviceBox,
    AudioFileBox,
    InstrumentCompositeBox,
    InstrumentCompositeCellBox,
    MIDIOutputDeviceBox,
    MIDIOutputParameterBox,
    PlayfieldDeviceBox,
    SoundfontFileBox,
    TapeDeviceBox,
    NoopInstrumentBox,
    WclapInstrumentBox
} from "@opendaw/studio-boxes"
import {
    BooleanField,
    Box,
    IndexedBox,
    InstrumentDeviceSchemaBox,
    Int32Field,
    PointerField,
    PointerTypes,
    StringField
} from "@opendaw/lib-box"
import {ClassicWaveform} from "@opendaw/lib-dsp"
import {VoicingMode} from "@opendaw/studio-enums"
import {
    CellInstrument,
    InstrumentFactories,
    InstrumentFactory,
    NanoFields,
    PlayfieldPads
} from "@opendaw/studio-adapters"
import {asInstanceOf, bipolar, clamp, float, int, isDefined, isNull, Nullable, Option, panic, unitValue, UUID} from "@opendaw/lib-std"
import {
    AnyAudioEffect,
    AnyGroove,
    AnyMIDIEffect,
    Apparat,
    AudioEffects,
    DeepPartial,
    InstrumentAudioUnit,
    InstrumentComposite,
    InstrumentCompositeLayer,
    Instruments,
    LayerInstruments,
    MIDIEffects,
    MIDIOutput,
    MIDIOutputParameter,
    PadInstruments,
    Playfield,
    PlayfieldPad,
    PlayfieldSlot,
    Sample,
    ScriptParameter,
    ScriptSample,
    SoundfontFile,
    Tape,
    UnsupportedInstrument
} from "../../Api"
import {Context} from "../Context"
import {Accessors, Facade, Props} from "../Common"
import {AnyPrimitiveField, Fields, FieldSpec} from "../Fields"
import {Guard} from "../Guard"
import {GrooveImpls} from "../Grooves"
import {AudioFiles} from "../AudioFiles"
import {EffectChain} from "./EffectChain"
import {DeviceBoxes} from "./DeviceBoxes"
import {AnyMIDIEffectImpl, MIDIEffectImpls} from "./MIDIEffects"
import {AnyAudioEffectImpl, AudioEffectImpls} from "./AudioEffects"
import {ScriptSupport} from "./ScriptDevices"
import {InstrumentDeviceBox, InstrumentFacade} from "./InstrumentFacade"
import {AnyPluginInstrumentImpl, PluginInstrumentImpls} from "./PluginInstrumentImpls"
import {PluginInstrumentImpl} from "./PluginInstrumentImpl"
import {Facades} from "../Facades"
import {TrackImpls} from "../timeline/Tracks"
import {PluginCatalogue, TrackType} from "@opendaw/studio-adapters"

export type AnyInstrumentImpl =
    | PlayfieldImpl | MIDIOutputImpl | TapeImpl
   
   
   
    | ApparatImpl | InstrumentCompositeImpl | UnsupportedInstrumentImpl | AnyPluginInstrumentImpl

type UnsupportedInstrumentBox = WclapInstrumentBox | NoopInstrumentBox

export class UnsupportedInstrumentImpl extends InstrumentFacade<UnsupportedInstrumentBox> implements UnsupportedInstrument {
    readonly key: UnsupportedInstrument["key"]

    constructor(context: Context, box: UnsupportedInstrumentBox) {
        super(context, box)
        this.key = box instanceof WclapInstrumentBox ? "WebCLAP" : "Noop"
    }
}

// a slot is a Playfield pad cell playing a Nano
export class PlayfieldSlotImpl extends Facade<InstrumentCompositeCellBox> implements PlayfieldSlot {
    static wrap(context: Context, box: InstrumentCompositeCellBox): PlayfieldSlotImpl {
        return context.facade(box, () => new PlayfieldSlotImpl(context, box), slot =>
            !(slot instanceof PlayfieldSlotImpl) || slot.#boundNano !== PlayfieldSlotImpl.#nanoOf(box).unwrapOrNull())
    }

    static isSlot(box: InstrumentCompositeCellBox): boolean {
        return PlayfieldPads.isPad(box) && PlayfieldSlotImpl.#nanoOf(box).nonEmpty()
    }

    static #nanoOf(box: InstrumentCompositeCellBox): Option<InstrumentDeviceSchemaBox> {return PlayfieldPads.nanoBoxOf(box)}

    declare note: int
    declare key: int
    declare icon: string
    declare enabled: boolean
    declare minimized: boolean
    declare mute: boolean
    declare solo: boolean
    declare exclude: boolean
    declare polyphone: boolean
    declare pitch: float
    declare sampleStart: unitValue
    declare sampleEnd: unitValue
    declare attack: float
    declare release: float
    declare volume: float
    declare panning: bipolar
    readonly #midiChain: EffectChain<AnyMIDIEffectImpl>
    readonly #audioChain: EffectChain<AnyAudioEffectImpl>
    readonly #boundNano: Nullable<InstrumentDeviceSchemaBox>

    private constructor(context: Context, box: InstrumentCompositeCellBox) {
        super(context, box)
        const nanoBox = PlayfieldSlotImpl.#nanoOf(box).unwrap("a slot plays a Nano")
        this.#boundNano = nanoBox
        const nano = NanoFields.of(nanoBox)
        this.bind({note: box.index, key: box.key, minimized: box.minimized, mute: box.mute, solo: box.solo,
            exclude: box.exclude, volume: box.gain, panning: box.pan, icon: nanoBox.icon, enabled: nanoBox.enabled,
            polyphone: nano.polyphone, pitch: nano.tune, sampleStart: nano.sampleStart, sampleEnd: nano.sampleEnd,
            attack: nano.attack, release: nano.release})
        this.#midiChain = new EffectChain<AnyMIDIEffectImpl>(context, box.midiEffects, box => MIDIEffectImpls.wrap(context, box))
        this.#audioChain = new EffectChain<AnyAudioEffectImpl>(context, box.audioEffects, box => AudioEffectImpls.wrap(context, box))
    }

    get playfield(): Playfield {
        const deviceBox = this.box.composite.targetVertex.unwrap("slot has no playfield").box
        return InstrumentImpls.wrap(this.context, deviceBox) as PlayfieldImpl
    }
    get sample(): Sample {
        const nano = this.#nano()
        return AudioFiles.toSample(this.context, asInstanceOf(nano.file.targetVertex.unwrap("slot has no file").box, AudioFileBox))
    }
    get gate(): 0 | 1 | 2 {
        const nano = this.#nano()
        return nano.loop.getValue() ? 2 : nano.oneShot.getValue() ? 0 : 1
    }
    set gate(value: 0 | 1 | 2) {
        const gate = Guard.int32({length: 3}, value, "gate")
        const nano = this.#nano()
        this.context.edit(() => {
            nano.loop.setValue(gate === 2)
            nano.oneShot.setValue(gate === 0)
        })
    }
    get midiEffects(): ReadonlyArray<AnyMIDIEffect> {return this.#midiChain.list()}
    get audioEffects(): ReadonlyArray<AnyAudioEffect> {return this.#audioChain.list()}

    addMIDIEffect<K extends keyof MIDIEffects>(key: K, props?: DeepPartial<MIDIEffects[K]>, index?: int): MIDIEffects[K] {
        Guard.oneOf(key, Object.keys(DeviceBoxes.MIDIEffectLabels), "key")
        return this.#midiChain.add(at => DeviceBoxes.createMIDIEffect(this.context.boxGraph, key, this.box.midiEffects, at),
            props, index) as unknown as MIDIEffects[K]
    }

    addAudioEffect<K extends keyof AudioEffects>(key: K, props?: DeepPartial<AudioEffects[K]>, index?: int): AudioEffects[K] {
        Guard.oneOf(key, Object.keys(DeviceBoxes.AudioEffectLabels), "key")
        return this.#audioChain.add(at => DeviceBoxes.createAudioEffect(this.context.boxGraph, key, this.box.audioEffects, at),
            props, index) as unknown as AudioEffects[K]
    }

    #nano(): NanoFields.Fields {return NanoFields.of(PlayfieldSlotImpl.#nanoOf(this.box).unwrap("slot plays no sample"))}
}

export class PlayfieldImpl extends InstrumentFacade<PlayfieldDeviceBox> implements Playfield {
    readonly key = "Playfield" as const

    constructor(context: Context, box: PlayfieldDeviceBox) {super(context, box)}

    get slots(): ReadonlyArray<PlayfieldSlot> {
        return PlayfieldPads.padsOf(this.box)
            .filter(box => PlayfieldSlotImpl.isSlot(box))
            .map(box => PlayfieldSlotImpl.wrap(this.context, box))
            .sort((a, b) => a.note - b.note)
    }

    slot(note: int): Nullable<PlayfieldSlot> {
        const index = Guard.integer(note, "note")
        return this.slots.find(slot => slot.note === index) ?? null
    }

    addSample(sample: Sample, props?: Partial<Omit<PlayfieldSlot, "uuid" | "playfield" | "sample" | "midiEffects" | "audioEffects" | "addMIDIEffect" | "addAudioEffect" | "remove">>): PlayfieldSlot {
        return this.context.edit(() => {
            const fileBox = AudioFiles.use(this.context, sample)
            const note = isDefined(props?.note) ? Guard.int32({min: 0, max: 127}, props.note, "note") : this.#nextFreeNote()
            const slotBox = PlayfieldPads.create(this.context.boxGraph, this.box, fileBox, note)
            const rest = Props.without(props, "note")
            return Props.apply(PlayfieldSlotImpl.wrap(this.context, slotBox), rest)
        })
    }

    get pads(): ReadonlyArray<PlayfieldPad> {
        return PlayfieldPads.padsOf(this.box)
            .filter(box => PlayfieldPadImpl.isPad(box))
            .map(box => PlayfieldPadImpl.wrap(this.context, box))
            .sort((first, second) => first.note - second.note)
    }

    addPad<K extends keyof PadInstruments>(key: K, props?: DeepPartial<PadInstruments[K]>, pad?: PadProps)
        : PlayfieldPad & {readonly instrument: PadInstruments[K]} {
        const factory: InstrumentFactory = InstrumentFactories.Named[guardPadInstrument(key)]
        return this.context.edit(() => {
            const note = isDefined(pad?.note) ? Guard.int32({min: 0, max: 127}, pad.note, "note") : this.#nextFreeNote()
            PlayfieldPads.padAt(this.box, note).ifSome(cell => cell.delete())
            const cellBox = PlayfieldPads.createCell(this.context.boxGraph, this.box, note)
            const instrumentBox = CellInstrument.create(this.context.boxGraph, cellBox, factory).result()
            Props.apply(InstrumentImpls.wrap(this.context, instrumentBox), props)
            return Props.apply(PlayfieldPadImpl.wrap(this.context, cellBox), Props.without(pad, "note")) as unknown as
                PlayfieldPad & {readonly instrument: PadInstruments[K]}
        })
    }

    #nextFreeNote(): int {
        const taken = new Set(PlayfieldPads.padsOf(this.box).map(box => box.index.getValue()))
        for (let note = 60; note < 128; note++) {if (!taken.has(note)) {return note}}
        for (let note = 59; note >= 0; note--) {if (!taken.has(note)) {return note}}
        return panic("All 128 notes are taken")
    }
}

type PadProps = Partial<Pick<PlayfieldPad, "note" | "key" | "gain" | "pan" | "mute" | "solo" | "exclude" | "minimized">>

const guardPadInstrument = (key: string): keyof PadInstruments => {
    Guard.oneOf(key, Object.entries(InstrumentFactories.Named)
        .filter(([, factory]) => InstrumentFactories.isPadInstrument(factory) && factory !== InstrumentFactories.Nano)
        .map(([name]) => name), "key")
    return key as keyof PadInstruments
}

// a pad is a Playfield pad cell playing any instrument but a Nano
export class PlayfieldPadImpl extends Facade<InstrumentCompositeCellBox> implements PlayfieldPad {
    static wrap(context: Context, box: InstrumentCompositeCellBox): PlayfieldPadImpl {
        return context.facade(box, () => new PlayfieldPadImpl(context, box), pad => !(pad instanceof PlayfieldPadImpl))
    }

    static isPad(box: InstrumentCompositeCellBox): boolean {
        return PlayfieldPads.isPad(box) && !PlayfieldSlotImpl.isSlot(box)
    }

    declare note: int
    declare key: int
    declare gain: float
    declare pan: bipolar
    declare mute: boolean
    declare solo: boolean
    declare exclude: boolean
    declare minimized: boolean
    readonly #midiChain: EffectChain<AnyMIDIEffectImpl>
    readonly #audioChain: EffectChain<AnyAudioEffectImpl>

    private constructor(context: Context, box: InstrumentCompositeCellBox) {
        super(context, box)
        this.bind({note: box.index, key: box.key, gain: box.gain, pan: box.pan, mute: box.mute, solo: box.solo,
            exclude: box.exclude, minimized: box.minimized})
        this.#midiChain = new EffectChain<AnyMIDIEffectImpl>(context, box.midiEffects, box => MIDIEffectImpls.wrap(context, box))
        this.#audioChain = new EffectChain<AnyAudioEffectImpl>(context, box.audioEffects, box => AudioEffectImpls.wrap(context, box))
    }

    get playfield(): Playfield {
        const deviceBox = this.box.composite.targetVertex.unwrap("pad has no playfield").box
        return InstrumentImpls.wrap(this.context, deviceBox) as PlayfieldImpl
    }
    get instrument(): PadInstruments[keyof PadInstruments] {
        const instrumentBox = this.box.instrument.pointerHub.incoming().at(0)?.box ?? panic("Pad has no instrument")
        return InstrumentImpls.wrap(this.context, instrumentBox) as unknown as PadInstruments[keyof PadInstruments]
    }
    get midiEffects(): ReadonlyArray<AnyMIDIEffect> {return this.#midiChain.list()}
    get audioEffects(): ReadonlyArray<AnyAudioEffect> {return this.#audioChain.list()}

    addMIDIEffect<K extends keyof MIDIEffects>(key: K, props?: DeepPartial<MIDIEffects[K]>, index?: int): MIDIEffects[K] {
        Guard.oneOf(key, Object.keys(DeviceBoxes.MIDIEffectLabels), "key")
        return this.#midiChain.add(at => DeviceBoxes.createMIDIEffect(this.context.boxGraph, key, this.box.midiEffects, at),
            props, index) as unknown as MIDIEffects[K]
    }

    addAudioEffect<K extends keyof AudioEffects>(key: K, props?: DeepPartial<AudioEffects[K]>, index?: int): AudioEffects[K] {
        Guard.oneOf(key, Object.keys(DeviceBoxes.AudioEffectLabels), "key")
        return this.#audioChain.add(at => DeviceBoxes.createAudioEffect(this.context.boxGraph, key, this.box.audioEffects, at),
            props, index) as unknown as AudioEffects[K]
    }
}

type LayerProps = Partial<Pick<InstrumentCompositeLayer, "gain" | "pan" | "mute" | "solo" | "minimized">>

const guardLayerInstrument = (key: string): keyof LayerInstruments => {
    Guard.oneOf(key, Object.entries(InstrumentFactories.Named)
        .filter(([, factory]) => InstrumentFactories.isLayerInstrument(factory)).map(([name]) => name), "key")
    return key as keyof LayerInstruments
}

export class InstrumentCompositeLayerImpl extends Facade<InstrumentCompositeCellBox> implements InstrumentCompositeLayer {
    static wrap(context: Context, box: InstrumentCompositeCellBox): InstrumentCompositeLayerImpl {
        return context.facade(box, () => new InstrumentCompositeLayerImpl(context, box),
            layer => !(layer instanceof InstrumentCompositeLayerImpl))
    }

    declare gain: float
    declare pan: bipolar
    declare mute: boolean
    declare solo: boolean
    declare minimized: boolean
    readonly #midiChain: EffectChain<AnyMIDIEffectImpl>
    readonly #audioChain: EffectChain<AnyAudioEffectImpl>

    private constructor(context: Context, box: InstrumentCompositeCellBox) {
        super(context, box)
        this.bind({gain: box.gain, pan: box.pan, mute: box.mute, solo: box.solo, minimized: box.minimized})
        this.#midiChain = new EffectChain<AnyMIDIEffectImpl>(context, box.midiEffects, box => MIDIEffectImpls.wrap(context, box))
        this.#audioChain = new EffectChain<AnyAudioEffectImpl>(context, box.audioEffects, box => AudioEffectImpls.wrap(context, box))
    }

    get index(): int {return this.box.index.getValue()}
    get composite(): InstrumentComposite {
        const deviceBox = this.box.composite.targetVertex.unwrap("layer has no composite").box
        if (deviceBox instanceof PlayfieldDeviceBox) {return panic("a Playfield pad belongs to no Instrument Composite")}
        return InstrumentImpls.wrap(this.context, deviceBox) as InstrumentCompositeImpl
    }
    get instrument(): LayerInstruments[keyof LayerInstruments] {
        const instrumentBox = this.box.instrument.pointerHub.incoming().at(0)?.box ?? panic("Layer has no instrument")
        return InstrumentImpls.wrap(this.context, instrumentBox) as unknown as LayerInstruments[keyof LayerInstruments]
    }
    get midiEffects(): ReadonlyArray<AnyMIDIEffect> {return this.#midiChain.list()}
    get audioEffects(): ReadonlyArray<AnyAudioEffect> {return this.#audioChain.list()}

    setInstrument<K extends keyof LayerInstruments>(key: K, props?: DeepPartial<LayerInstruments[K]>): LayerInstruments[K] {
        const factory: InstrumentFactory = InstrumentFactories.Named[guardLayerInstrument(key)]
        if (!InstrumentFactories.fitsCell(this.box, factory)) {return panic(new TypeError(`${key} cannot be used as a pad`))}
        return this.context.edit(() => {
            const label = this.box.instrument.pointerHub.incoming().at(0)?.box
            const previousLabel = isDefined(label) && InstrumentImpls.isBox(label) ? label.label.getValue() : undefined
            const instrumentBox = CellInstrument.replace(this.context.boxGraph, this.box, factory, previousLabel).result()
            return Props.apply(InstrumentImpls.wrap(this.context, instrumentBox), props) as unknown as LayerInstruments[K]
        })
    }

    addMIDIEffect<K extends keyof MIDIEffects>(key: K, props?: DeepPartial<MIDIEffects[K]>, index?: int): MIDIEffects[K] {
        Guard.oneOf(key, Object.keys(DeviceBoxes.MIDIEffectLabels), "key")
        return this.#midiChain.add(at => DeviceBoxes.createMIDIEffect(this.context.boxGraph, key, this.box.midiEffects, at),
            props, index) as unknown as MIDIEffects[K]
    }

    addAudioEffect<K extends keyof AudioEffects>(key: K, props?: DeepPartial<AudioEffects[K]>, index?: int): AudioEffects[K] {
        Guard.oneOf(key, Object.keys(DeviceBoxes.AudioEffectLabels), "key")
        return this.#audioChain.add(at => DeviceBoxes.createAudioEffect(this.context.boxGraph, key, this.box.audioEffects, at),
            props, index) as unknown as AudioEffects[K]
    }

    remove(): void {
        this.context.edit(() => {
            const compositeBox = asInstanceOf(this.box.composite.targetVertex.unwrap("layer has no composite").box, InstrumentCompositeBox)
            const survivors = IndexedBox.collectIndexedBoxes(compositeBox.cells).filter(box => box !== this.box)
            this.box.delete()
            survivors.forEach((box, index) => box.index.setValue(index))
        })
    }
}

export class InstrumentCompositeImpl extends InstrumentFacade<InstrumentCompositeBox> implements InstrumentComposite {
    readonly key = "InstrumentComposite" as const

    constructor(context: Context, box: InstrumentCompositeBox) {super(context, box)}

    get layers(): ReadonlyArray<InstrumentCompositeLayer> {
        return this.box.cells.pointerHub.incoming()
            .map(({box}) => InstrumentCompositeLayerImpl.wrap(this.context, asInstanceOf(box, InstrumentCompositeCellBox)))
            .sort((left, right) => left.index - right.index)
    }

    addLayer<K extends keyof LayerInstruments>(key: K, props?: DeepPartial<LayerInstruments[K]>, layer?: LayerProps)
        : InstrumentCompositeLayer & {readonly instrument: LayerInstruments[K]} {
        const guarded = guardLayerInstrument(key)
        return this.context.edit(() => {
            const index = this.box.cells.pointerHub.incoming().length
            const cellBox = InstrumentCompositeCellBox.create(this.context.boxGraph, UUID.generate(), box => {
                box.composite.refer(this.box.cells)
                box.index.setValue(index)
            })
            const instrumentBox = CellInstrument.create(this.context.boxGraph, cellBox, InstrumentFactories.Named[guarded] as InstrumentFactory).result()
            Props.apply(InstrumentImpls.wrap(this.context, instrumentBox), props)
            return Props.apply(InstrumentCompositeLayerImpl.wrap(this.context, cellBox), layer) as unknown as
                InstrumentCompositeLayer & {readonly instrument: LayerInstruments[K]}
        })
    }
}

export class MIDIOutputParameterImpl extends Facade<MIDIOutputParameterBox> implements MIDIOutputParameter {
    static wrap(context: Context, box: MIDIOutputParameterBox): MIDIOutputParameterImpl {
        return context.facade(box, () => new MIDIOutputParameterImpl(context, box))
    }

    declare label: string
    declare controller: int
    declare value: unitValue

    private constructor(context: Context, box: MIDIOutputParameterBox) {
        super(context, box)
        this.bind({label: box.label, controller: box.controller, value: box.value})
    }

    remove(): void {
        this.context.edit(() => {
            const tracks = Facades.audioUnitBoxOf(this.box).tracks
            this.box.delete()
            TrackImpls.reindex(tracks)
        })
    }
}

export class MIDIOutputImpl extends InstrumentFacade<MIDIOutputDeviceBox> implements MIDIOutput {
    readonly key = "MIDIOutput" as const
    declare channel: int

    constructor(context: Context, box: MIDIOutputDeviceBox) {
        super(context, box)
        this.bind({channel: box.channel})
    }

    get parameters(): ReadonlyArray<MIDIOutputParameter> {
        return this.box.parameters.pointerHub.incoming()
            .map(({box}) => MIDIOutputParameterImpl.wrap(this.context, asInstanceOf(box, MIDIOutputParameterBox)))
    }

    addParameter(props?: Partial<Pick<MIDIOutputParameter, "label" | "controller" | "value">>): MIDIOutputParameter {
        return this.context.edit(() => {
            const box = MIDIOutputParameterBox.create(this.context.boxGraph, UUID.generate(), box => {
                box.owner.refer(this.box.parameters)
                box.label.setValue("CC")
            })
            const audioUnitBox = Facades.audioUnitBoxOf(this.box)
            TrackImpls.create(this.context, audioUnitBox.tracks, TrackType.Value, box.value, null)
            return Props.apply(MIDIOutputParameterImpl.wrap(this.context, box), props)
        })
    }
}

export class TapeImpl extends InstrumentFacade<TapeDeviceBox> implements Tape {
    readonly key = "Tape" as const
    declare flutter: unitValue
    declare wow: unitValue
    declare noise: unitValue
    declare saturation: unitValue

    constructor(context: Context, box: TapeDeviceBox) {
        super(context, box)
        this.bind({flutter: box.flutter, wow: box.wow, noise: box.noise, saturation: box.saturation})
    }
}



export class ApparatImpl extends InstrumentFacade<ApparatDeviceBox> implements Apparat {
    readonly key = "Apparat" as const
    readonly #script: ScriptSupport

    constructor(context: Context, box: ApparatDeviceBox) {
        super(context, box)
        this.#script = new ScriptSupport(context, box, "apparat")
    }

    get code(): string {return this.#script.code}
    set code(source: string) {this.#script.code = source}
    get parameters(): ReadonlyArray<ScriptParameter> {return this.#script.parameters}
    get samples(): ReadonlyArray<ScriptSample> {return this.#script.samples}
    parameter(label: string): ScriptParameter {return this.#script.parameter(label)}
    sample(label: string): ScriptSample {return this.#script.sample(label)}
}

export namespace InstrumentImpls {
    export const wrap = (context: Context, box: Box): AnyInstrumentImpl => context.facade(box, () => {
        if (box instanceof InstrumentDeviceSchemaBox) {
            const plugin = PluginInstrumentImpls.create(context, box)
            if (plugin.nonEmpty()) {return plugin.unwrap()}
            const added = PluginCatalogue.byBoxType(box.name)
            if (added.nonEmpty()) {return new PluginInstrumentImpl(context, box, added.unwrap().key)}
        }
        if (box instanceof PlayfieldDeviceBox) {return new PlayfieldImpl(context, box)}
        if (box instanceof MIDIOutputDeviceBox) {return new MIDIOutputImpl(context, box)}
        if (box instanceof TapeDeviceBox) {return new TapeImpl(context, box)}
        if (box instanceof ApparatDeviceBox) {return new ApparatImpl(context, box)}
        if (box instanceof InstrumentCompositeBox) {return new InstrumentCompositeImpl(context, box)}
        if (InstrumentImpls.isUnsupportedBox(box)) {return new UnsupportedInstrumentImpl(context, box)}
        return panic(`${box.name} is not a supported instrument`)
    }) as AnyInstrumentImpl

    export const isBox = (box: Box): box is InstrumentDeviceBox => DeviceBoxes.isInstrumentBox(box.name)

    export const isUnsupportedBox = (box: Box): box is UnsupportedInstrumentBox =>
        box instanceof WclapInstrumentBox || box instanceof NoopInstrumentBox

}
