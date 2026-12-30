import {TrackHeightDefaults} from "../TrackHeightDefaults"
import {
    Arrays,
    asInstanceOf,
    assert,
    Attempt,
    Attempts,
    clamp,
    float,
    int,
    isAbsent,
    isDefined,
    isInstanceOf,
    Observer,
    Option,
    panic,
    Provider,
    quantizeRound,
    Strings,
    Subscription,
    unitValue,
    UUID
} from "@opendaw/lib-std"
import {Interpolation, ppqn, PPQN} from "@opendaw/lib-dsp"
import {Address, Box, BoxGraph, Field, IndexedBox, PointerField} from "@opendaw/lib-box"
import {AudioUnitType, Pointers} from "@opendaw/studio-enums"
import {
    AudioClipBox,
    AudioEffectCompositeBox,
    FrequencySplitBox,
    AudioFxBundlerBox,
    MidiFxBundlerBox,
    AudioEffectCompositeCellBox,
    AudioRegionBox,
    AudioUnitBox,
    CaptureAudioBox,
    CaptureMidiBox,
    InstrumentCompositeBox,
    InstrumentCompositeCellBox,
    NoteClipBox,
    NoteEventBox,
    NoteEventCollectionBox,
    NoteRegionBox,
    PlayfieldDeviceBox,
    TrackBox,
    ValueClipBox,
    ValueEventBox,
    ValueEventCollectionBox,
    ValueRegionBox
} from "@opendaw/studio-boxes"
import {
    AnyRegionBox,
    AnyRegionBoxAdapter,
    CellInstrument,
    PlayfieldPads,
    AudioClipBoxAdapter,
    AudioRegionBoxAdapter,
    AudioUnitBoxAdapter,
    AudioUnitFactory,
    AudioUnitGroups,
    CaptureBox,
    DeviceAccepts,
    DeviceHost,
    Devices,
    DeviceBoxUtils,
    EffectPointerType,
    FrequencySplitBoxAdapter,
    IndexedAdapterCollectionListener,
    InstrumentBox,
    InstrumentFactories,
    InstrumentFactory,
    InstrumentOptions,
    InstrumentProduct,
    InterpolationFieldAdapter,
    NoteEventBoxAdapter,
    NoteEventCollectionBoxAdapter,
    NoteEventFeatures,
    PresetDecoder,
    ProjectQueries,
    RegionAdapters,
    RegionOverlap,
    TrackBoxAdapter,
    TrackType,
    TransferUtils
} from "@opendaw/studio-adapters"
import {Project} from "./Project"
import {ProjectModulation} from "./ProjectModulation"
import {EffectFactory} from "../EffectFactory"
import {RegionColorDefaults} from "../RegionColorDefaults"
import {EffectFactories} from "../EffectFactories"
import {EffectBox} from "../EffectBox"
import {EffectChains} from "../EffectChains"
import {AudioContentFactory} from "./audio"
import {NoteMidiExport} from "./NoteMidiExport"
import {AudioWavExport} from "./AudioWavExport"
import {AudioUnitAsLayer} from "./AudioUnitAsLayer"
import {PlayfieldPadToUnit} from "./PlayfieldPadToUnit"
import {BoxGraphCopy} from "../BoxGraphCopy"
import {DevicesClipboard} from "../ui/clipboard/types/DevicesClipboardHandler"

export type AudioUnitInsertion = {
    readonly before: Option<UUID.Bytes>
    readonly parent: Option<UUID.Bytes>
}

export type CompositeLayerProduct<INST extends InstrumentBox> = {
    cellBox: InstrumentCompositeCellBox
    instrumentBox: INST
}

export type ClipRegionOptions = {
    name?: string
    hue?: number
}

export type NoteEventParams = {
    owner: { events: PointerField<Pointers.NoteEventCollection> }
    position: ppqn
    duration: ppqn
    pitch: int
    cent?: number
    velocity?: float
    chance?: int
}

export type NoteRegionParams = {
    trackBox: TrackBox
    position: ppqn
    duration: ppqn
    loopOffset?: ppqn
    loopDuration?: ppqn
    eventCollection?: NoteEventCollectionBox
    mute?: boolean
    name?: string
    hue?: number
}

export type AutomationSeed = {
    value: unitValue
    interpolation: InterpolationFieldAdapter.Plain
}

export type QuantiseNotesOptions = {
    positionQuantisation?: ppqn
    durationQuantisation?: ppqn
    offset?: ppqn
}

// noinspection JSUnusedGlobalSymbols
export class ProjectApi {
    readonly modulation: ProjectModulation

    readonly #project: Project

    constructor(project: Project) {
        this.#project = project
        this.modulation = new ProjectModulation(project)
    }

    setBpm(value: number): void {
        if (isNaN(value)) {return}
        this.#project.timelineBoxAdapter.box.bpm.setValue(clamp(value, 30, 1000))
    }

    catchupAndSubscribeBpm(observer: Observer<number>): Subscription {
        return this.#project.timelineBoxAdapter.box.bpm.catchupAndSubscribe(owner => observer(owner.getValue()))
    }

    catchupAndSubscribeAudioUnits(listener: IndexedAdapterCollectionListener<AudioUnitBoxAdapter>): Subscription {
        return this.#project.rootBoxAdapter.audioUnits.catchupAndSubscribe(listener)
    }

    createInstrument<A, INST extends InstrumentBox>(
        {create, defaultIcon, defaultName, trackType}: InstrumentFactory<A, INST>,
        options: InstrumentOptions<A> = {} as any): InstrumentProduct<INST> {
        const {name, icon, index, destination} = options
        const {boxGraph, rootBox, userEditingManager} = this.#project
        assert(rootBox.isAttached(), "rootBox not attached")
        const existingNames = ProjectQueries.existingInstrumentNames(rootBox)
        const audioUnitBox = AudioUnitFactory.create(this.#project.skeleton,
            AudioUnitType.Instrument, this.#trackTypeToCapture(boxGraph, trackType), index, destination)
        const uniqueName = Strings.getUniqueName(existingNames, name ?? defaultName)
        const iconSymbol = icon ?? defaultIcon
        const instrumentBox = create(boxGraph, audioUnitBox.input, uniqueName, iconSymbol, options.attachment)
        const trackBox = TrackBox.create(boxGraph, UUID.generate(), box => {
            box.index.setValue(0)
            box.type.setValue(trackType)
            box.tracks.refer(audioUnitBox.tracks)
            box.target.refer(audioUnitBox)
        })
        TrackHeightDefaults.apply(userEditingManager.viewStates, trackBox)
        userEditingManager.audioUnit.edit(audioUnitBox.editing)
        this.#selectUnits([audioUnitBox])
        return {audioUnitBox, instrumentBox, trackBox}
    }

    createAnyInstrument(factory: InstrumentFactory<any, any>): InstrumentProduct<InstrumentBox> {
        return this.createInstrument(factory)
    }

    createInstrumentAfterSelection(factory: InstrumentFactory): InstrumentProduct<InstrumentBox> {
        return this.createInstrumentAt(factory, this.insertionAfterSelection())
    }

    insertionAfterSelection(): AudioUnitInsertion {
        const {audioUnitSelection, audioUnitLayout} = this.#project
        const selected = AudioUnitGroups.roots(audioUnitSelection.selected())
        const anchor = audioUnitLayout.snapshot.visibleRows.findLast(row => selected.includes(row.unit))?.unit
        return this.insertionAfter(Option.wrap(anchor))
    }

    insertionAfterEditing(): AudioUnitInsertion {
        return this.insertionAfter(this.#project.userEditingManager.audioUnit.get()
            .flatMap(vertex => vertex.box instanceof AudioUnitBox ? Option.wrap(vertex.box) : Option.None))
    }

    insertionAfter(anchor: Option<AudioUnitBox>): AudioUnitInsertion {
        const parent = anchor.flatMap(AudioUnitGroups.parent)
        const siblings = AudioUnitGroups.children(this.#project.rootBox, parent.unwrapOrUndefined())
        const before = anchor.flatMap(unit => Option.wrap(siblings[siblings.indexOf(unit) + 1]))
        return {before: before.map(unit => unit.address.uuid), parent: parent.map(unit => unit.address.uuid)}
    }

    insertionBefore(anchor: Option<UUID.Bytes>): AudioUnitInsertion {
        return {before: anchor, parent: anchor.flatMap(uuid => this.#audioUnit(uuid))
            .flatMap(AudioUnitGroups.parent).map(unit => unit.address.uuid)}
    }

    createInstrumentAt(factory: InstrumentFactory, insertion: AudioUnitInsertion): InstrumentProduct<InstrumentBox> {
        const parent = insertion.parent.flatMap(uuid => this.#audioUnit(uuid))
            .flatMap(unit => AudioUnitGroups.isGroup(unit) ? Option.wrap(unit) : Option.None)
        const destination = parent.flatMap(AudioUnitGroups.bus).unwrapOrUndefined()
        const product = this.createInstrument(factory, {destination})
        this.placeAudioUnitsAt([product.audioUnitBox], insertion)
        return product
    }

    importAudioUnitsAt(bytes: ArrayBuffer, insertion: AudioUnitInsertion): ReadonlyArray<AudioUnitBox> {
        const parent = insertion.parent.flatMap(uuid => this.#audioUnit(uuid))
            .flatMap(unit => AudioUnitGroups.isGroup(unit) ? Option.wrap(unit) : Option.None)
        const destination = parent.flatMap(AudioUnitGroups.bus).unwrapOrUndefined()
        const imported = PresetDecoder.decode(bytes, this.#project.skeleton, undefined, destination)
        const roots = AudioUnitGroups.roots(imported)
        this.placeAudioUnitsAt(roots, insertion)
        this.#selectUnits(roots)
        imported.forEach(unit => TrackHeightDefaults.applyUnit(this.#project.userEditingManager.viewStates, unit))
        return imported
    }

    placeAudioUnitsAt(units: ReadonlyArray<AudioUnitBox>, insertion: AudioUnitInsertion): void {
        if (insertion.parent.isEmpty() && insertion.before.isEmpty()) {return}
        const parent = insertion.parent.flatMap(uuid => this.#audioUnit(uuid)).flatMap(unit => AudioUnitGroups.isGroup(unit) ? Option.wrap(unit) : Option.None)
        const before = insertion.before.flatMap(uuid => this.#audioUnit(uuid))
            .flatMap(unit => AudioUnitGroups.parent(unit).equals(parent) ? Option.wrap(unit) : Option.None)
        this.#project.grouping.move(units, parent.unwrapOrUndefined(), before.unwrapOrUndefined())
    }

    #selectUnits(units: ReadonlyArray<AudioUnitBox>): void {
        const {audioUnitSelection} = this.#project
        audioUnitSelection.deselectAll()
        audioUnitSelection.select(...units)
    }

    #audioUnit(uuid: UUID.Bytes): Option<AudioUnitBox> {
        return this.#project.boxGraph.findBox(uuid).flatMap(box => box instanceof AudioUnitBox ? Option.wrap(box) : Option.None)
    }

    // Moves a unit to `slot`, an index among the units BEFORE the move (as a drop between two units names it).
    placeAudioUnit(audioUnitBox: AudioUnitBox, slot: int): void {
        const start = audioUnitBox.index.getValue()
        const delta = slot - start
        if (delta < 0 || delta > 1) {IndexedBox.moveIndex(this.#project.rootBox.audioUnits, start, delta)}
    }

    // A drop names the unit it lands BEFORE, not an index: resolved when the new unit exists, which may be after
    // an async load. No anchor, or one deleted meanwhile, leaves the unit where it was created.
    placeAudioUnitBefore(audioUnitBox: AudioUnitBox, anchor: Option<UUID.Bytes>): void {
        anchor.flatMap(uuid => this.audioUnitIndex(uuid)).ifSome(slot => this.placeAudioUnit(audioUnitBox, slot))
    }

    audioUnitIndex(uuid: UUID.Bytes): Option<int> {
        return this.#project.boxGraph.findBox(uuid)
            .map(box => asInstanceOf(box, AudioUnitBox).index.getValue())
    }

    replaceMIDIInstrument<A>(target: InstrumentBox,
                             fromFactory: InstrumentFactory<A>,
                             attachment?: A): Attempt<InstrumentBox, string> {
        const replacedInstrumentName = target.label.getValue()
        const hostBox = target.host.targetVertex.unwrap("Is not connect to AudioUnitBox").box
        const audioUnitBox = asInstanceOf(hostBox, AudioUnitBox)
        if (audioUnitBox.type.getValue() !== AudioUnitType.Instrument) {
            return Attempts.err("AudioUnitBox does not hold an instrument")
        }
        const captureBox = audioUnitBox.capture.targetVertex.unwrap("AudioUnitBox does not hold a capture").box
        if (!isInstanceOf(captureBox, CaptureMidiBox)) {
            return Attempts.err("Cannot replace instrument without CaptureMidiBox")
        }
        if (fromFactory.trackType !== TrackType.Notes) {
            return Attempts.err("Cannot replace instrument with track type " + TrackType[fromFactory.trackType] + "")
        }
        console.debug(`Replace instrument '${replacedInstrumentName}' with ${fromFactory.defaultName}`)
        target.delete()
        const {boxGraph} = this.#project
        const {create, defaultIcon, defaultName}: InstrumentFactory = fromFactory
        return Attempts.ok(create(boxGraph, audioUnitBox.input, defaultName, defaultIcon, attachment))
    }

    createCompositeLayer<A, INST extends InstrumentBox>(composite: InstrumentCompositeBox,
                                                        factory: InstrumentFactory<A, INST>,
                                                        attachment?: A,
                                                        atIndex: int = Number.MAX_SAFE_INTEGER): Attempt<CompositeLayerProduct<INST>, string> {
        if (!InstrumentFactories.isLayerInstrument(factory)) {
            return Attempts.err(`${factory.defaultName} cannot be used as a layer`)
        }
        const {boxGraph} = this.#project
        const layers = IndexedBox.collectIndexedBoxes(composite.cells)
        const index = clamp(atIndex, 0, layers.length)
        layers.slice(index).forEach((box, offset) => box.index.setValue(index + offset + 1))
        const cellBox = InstrumentCompositeCellBox.create(boxGraph, UUID.generate(), box => {
            box.composite.refer(composite.cells)
            box.index.setValue(index)
        })
        return Attempts.ok({cellBox, instrumentBox: this.#createInCell(cellBox, factory, attachment)})
    }

    #createInCell<A, INST extends InstrumentBox>(cellBox: InstrumentCompositeCellBox, factory: InstrumentFactory<A, INST>,
                                                 attachment?: A): INST {
        return CellInstrument.create(this.#project.boxGraph, cellBox, factory, undefined, attachment).result()
    }

    createPlayfieldPad<A, INST extends InstrumentBox>(playfield: PlayfieldDeviceBox, key: int,
                                                     factory: InstrumentFactory<A, INST>,
                                                     attachment?: A): Attempt<CompositeLayerProduct<INST>, string> {
        if (!InstrumentFactories.isPadInstrument(factory)) {
            return Attempts.err(`${factory.defaultName} cannot be used as a pad`)
        }
        if (!Number.isInteger(key) || key < 0 || key > 127) {return Attempts.err(`${key} is no MIDI key`)}
        if (PlayfieldPads.padAt(playfield, key).nonEmpty()) {
            return Attempts.err(`Key ${key} already holds a pad`)
        }
        const cellBox = PlayfieldPads.createCell(this.#project.boxGraph, playfield, key)
        return Attempts.ok({cellBox, instrumentBox: this.#createInCell(cellBox, factory, attachment)})
    }

    // the pad's instrument, chains, mix, automation and notes on a new unit next to the Playfield
    movePadToUnit(cellBox: InstrumentCompositeCellBox,
                  insertion: Option<AudioUnitInsertion> = Option.None): Attempt<AudioUnitBox, string> {
        const attempt = PlayfieldPadToUnit.extract(this.#project, cellBox, insertion)
        if (attempt.isSuccess()) {this.#selectUnits([attempt.result()])}
        return attempt
    }

    setLayerInstrument<A>(cellBox: InstrumentCompositeCellBox, factory: InstrumentFactory<A>, attachment?: A): Attempt<InstrumentBox, string> {
        return CellInstrument.replace(this.#project.boxGraph, cellBox, factory, undefined, attachment)
    }

    moveCompositeLayer(composite: InstrumentCompositeBox, fromIndex: int, toIndex: int): void {
        const layers = IndexedBox.collectIndexedBoxes(composite.cells).slice()
        if (fromIndex === toIndex || fromIndex < 0 || toIndex < 0 || fromIndex >= layers.length || toIndex >= layers.length) {return}
        const [moved] = layers.splice(fromIndex, 1)
        layers.splice(toIndex, 0, moved)
        layers.forEach((box, index) => box.index.setValue(index))
    }

    // re-hosts by pointer, nothing is copied: automation lanes keep their targets
    wrapInstrumentIntoComposite(instrumentBox: InstrumentBox): Attempt<CompositeLayerProduct<InstrumentBox>, string> {
        const factoryKey = InstrumentFactories.keyOfBox(instrumentBox)
        if (!isDefined(factoryKey) || !InstrumentFactories.isLayerInstrument(InstrumentFactories.Named[factoryKey])) {
            return Attempts.err(`${instrumentBox.name} cannot be used as a layer`)
        }
        const hostBox = instrumentBox.host.targetVertex.unwrap("instrument.host").box
        if (!isInstanceOf(hostBox, AudioUnitBox)) {return Attempts.err("The instrument is not hosted by an audio unit")}
        const {boxGraph} = this.#project
        const {create, defaultIcon, defaultName} = InstrumentFactories.InstrumentComposite
        const midiEffects = IndexedBox.collectIndexedBoxes(hostBox.midiEffects) as ReadonlyArray<EffectBox>
        const audioEffects = IndexedBox.collectIndexedBoxes(hostBox.audioEffects) as ReadonlyArray<EffectBox>
        instrumentBox.host.defer()
        const composite = create(boxGraph, hostBox.input, defaultName, defaultIcon)
        const cellBox = InstrumentCompositeCellBox.create(boxGraph, UUID.generate(), box => {
            box.composite.refer(composite.cells)
            box.index.setValue(0)
        })
        instrumentBox.host.refer(cellBox.instrument)
        this.moveEffects(cellBox.midiEffects, midiEffects, 0)
        this.moveEffects(cellBox.audioEffects, audioEffects, 0)
        return Attempts.ok({cellBox, instrumentBox})
    }

    createAudioCompositeLayer(composite: AudioEffectCompositeBox,
                              atIndex: int = Number.MAX_SAFE_INTEGER): AudioEffectCompositeCellBox {
        const layers = IndexedBox.collectIndexedBoxes(composite.entries)
        const index = clamp(atIndex, 0, layers.length)
        layers.slice(index).forEach((box, offset) => box.index.setValue(index + offset + 1))
        return AudioEffectCompositeCellBox.create(this.#project.boxGraph, UUID.generate(), box => {
            box.composite.refer(composite.entries)
            box.index.setValue(index)
        })
    }

    moveAudioCompositeLayer(composite: AudioEffectCompositeBox, fromIndex: int, toIndex: int): void {
        const layers = IndexedBox.collectIndexedBoxes(composite.entries).slice()
        if (fromIndex === toIndex || fromIndex < 0 || toIndex < 0 || fromIndex >= layers.length || toIndex >= layers.length) {return}
        const [moved] = layers.splice(fromIndex, 1)
        layers.splice(toIndex, 0, moved)
        layers.forEach((box, index) => box.index.setValue(index))
    }

    // the layer's effects go with it, the layers of a split are fixed
    deleteAudioCompositeLayer(cellBox: AudioEffectCompositeCellBox): void {
        const composite = cellBox.composite.targetVertex.unwrap("composite.target").box
        if (!isInstanceOf(composite, AudioEffectCompositeBox)) {return panic(`The layers of ${composite.name} are fixed`)}
        const survivors = IndexedBox.collectIndexedBoxes(composite.entries).filter(box => box !== cellBox)
        cellBox.delete()
        survivors.forEach((box, index) => box.index.setValue(index))
    }

    // a new band splits the space above the highest crossover, a removed band takes its effects with it
    setFrequencySplitBandCount(box: FrequencySplitBox, count: int): void {
        const adapter = this.#project.boxAdapters.adapterFor(box, FrequencySplitBoxAdapter)
        const {MIN_BANDS, MAX_BANDS, CROSSOVER_GAP} = FrequencySplitBoxAdapter
        const target = clamp(Math.round(count), MIN_BANDS, MAX_BANDS)
        const current = adapter.entries.adapters().length
        if (target < current) {
            adapter.entries.adapters()
                .filter(entry => entry.indexField.getValue() >= target)
                .forEach(entry => entry.box.delete())
        }
        Array.from({length: Math.max(0, target - current)}, (_, step) => current + step).forEach(index => {
            const previousUnit = index > 1 ? adapter.crossover[index - 2].getUnitValue() : 0.0
            adapter.crossover[index - 1]
                .setUnitValue(clamp((previousUnit + 1.0) / 2.0, previousUnit + CROSSOVER_GAP, 1.0 - CROSSOVER_GAP))
            AudioEffectCompositeCellBox.create(this.#project.boxGraph, UUID.generate(), cell => {
                cell.composite.refer(box.entries)
                cell.index.setValue(index)
            })
        })
    }

    // re-hosts by pointer, nothing is copied: automation lanes keep their targets
    wrapEffectsIntoComposite(effects: ReadonlyArray<EffectBox>): Attempt<AudioEffectCompositeBox, string> {
        if (effects.length === 0) {return Attempts.err("No effects to wrap")}
        if (!effects.every(box => box.tags.deviceType === "audio-effect")) {return Attempts.err("Only audio effects can be wrapped")}
        const field = effects[0].host.targetVertex.unwrap("effect.host") as Field<EffectPointerType>
        if (!effects.every(box => box.host.targetVertex.mapOr(vertex => vertex === field, false))) {
            return Attempts.err("The effects are not in the same chain")
        }
        const index = Math.min(...effects.map(box => box.index.getValue()))
        const composite = asInstanceOf(EffectFactories.AudioEffectComposite.create(this.#project, field, index), AudioEffectCompositeBox)
        const cellBox = AudioEffectCompositeCellBox.create(this.#project.boxGraph, UUID.generate(), box => {
            box.composite.refer(composite.entries)
            box.index.setValue(0)
        })
        this.moveEffects(cellBox.audioEffects, effects, 0)
        return Attempts.ok(composite)
    }

    // re-hosts by pointer, nothing is copied: automation lanes keep their targets
    wrapEffectsIntoBundler(effects: ReadonlyArray<EffectBox>): Attempt<AudioFxBundlerBox | MidiFxBundlerBox, string> {
        if (effects.length === 0) {return Attempts.err("No effects to wrap")}
        const audio = effects[0].tags.deviceType === "audio-effect"
        if (!effects.every(box => box.tags.deviceType === effects[0].tags.deviceType)) {
            return Attempts.err("Audio and MIDI effects cannot be wrapped together")
        }
        const host = effects[0].host.targetVertex.unwrap("effect.host")
        if (!effects.every(box => box.host.targetVertex.mapOr(vertex => vertex === host, false))) {
            return Attempts.err("The effects are not in the same chain")
        }
        const chainField = DeviceHost.chainFieldOf(
            this.#project.boxAdapters.adapterFor(effects[0], Devices.isEffect).deviceHost(), audio ? "audio" : "midi")
        if (chainField.isEmpty()) {return Attempts.err("The effects have no host")}
        const index = Math.min(...effects.map(box => box.index.getValue()))
        const factory = audio ? EffectFactories.AudioNamed.AudioFxBundler : EffectFactories.MidiNamed.MidiFxBundler
        const bundler = factory.create(this.#project, chainField.unwrap(), index)
        if (bundler instanceof AudioFxBundlerBox) {
            this.moveEffects(bundler.audioEffects, effects, 0)
            return Attempts.ok(bundler)
        }
        if (bundler instanceof MidiFxBundlerBox) {
            this.moveEffects(bundler.midiEffects, effects, 0)
            return Attempts.ok(bundler)
        }
        return Attempts.err("Unknown bundler")
    }

    pasteAudioUnitAsLayer(composite: InstrumentCompositeBox, data: ArrayBufferLike,
                          notes: AudioUnitAsLayer.Notes = "append"): Attempt<CompositeLayerProduct<InstrumentBox>, string> {
        return AudioUnitAsLayer.paste(this.#project, composite, data, notes)
    }

    pasteAudioUnitAsPad(playfield: PlayfieldDeviceBox, key: int,
                        data: ArrayBufferLike): Attempt<CompositeLayerProduct<InstrumentBox>, string> {
        return AudioUnitAsLayer.pasteAsPad(this.#project, playfield, key, data)
    }

    // automation lanes are not copied
    duplicateCompositeLayer(cellBox: InstrumentCompositeCellBox): InstrumentCompositeCellBox {
        const composite = asInstanceOf(cellBox.composite.targetVertex.unwrap("composite.target").box, InstrumentCompositeBox)
        const insertIndex = cellBox.index.getValue() + 1
        IndexedBox.collectIndexedBoxes(composite.cells)
            .filter(box => box.index.getValue() >= insertIndex)
            .forEach(box => box.index.setValue(box.index.getValue() + 1))
        const copy = this.#cloneCell(cellBox)
        copy.index.setValue(insertIndex)
        return copy
    }

    // a copy of a Playfield pad (its instrument and chains) on another key, automation lanes are not copied
    copyPlayfieldPad(cellBox: InstrumentCompositeCellBox, key: int): InstrumentCompositeCellBox {
        const copy = this.#cloneCell(cellBox)
        copy.index.setValue(key)
        return copy
    }

    #cloneCell(cellBox: InstrumentCompositeCellBox): InstrumentCompositeCellBox {
        const {boxGraph} = this.#project
        const composite = cellBox.composite.targetVertex.unwrap("composite.target").box
        const dependencies = TransferUtils.deviceDependencies(cellBox, box => box === composite)
        const uuidMap = TransferUtils.mapUuids([cellBox, ...dependencies])
        PointerField.decodeWith({
            map: (_pointer: PointerField, address: Option<Address>): Option<Address> =>
                address.map(addr => uuidMap.opt(addr.uuid).mapOr(({target}) => addr.moveTo(target), addr))
        }, () => TransferUtils.cloneBoxes([cellBox, ...dependencies]
            .filter(source => !TransferUtils.keepsIdentity(source)), uuidMap, boxGraph))
        return asInstanceOf(boxGraph.findBox(uuidMap.get(cellBox.address.uuid, "cell copy").target)
            .unwrap("cell copy"), InstrumentCompositeCellBox)
    }

    deleteCompositeLayer(cellBox: InstrumentCompositeCellBox): void {
        const composite = cellBox.composite.targetVertex.unwrap("composite.target").box
        const survivors = isInstanceOf(composite, InstrumentCompositeBox)
            ? IndexedBox.collectIndexedBoxes(composite.cells).filter(box => box !== cellBox)
            : Arrays.empty<IndexedBox>()
        cellBox.delete()
        survivors.forEach((box, index) => box.index.setValue(index))
    }

    insertEffect(field: Field<EffectPointerType>, factory: EffectFactory, insertIndex: int = Number.MAX_SAFE_INTEGER): EffectBox {
        return factory.create(this.#project, field, IndexedBox.insertOrder(field, insertIndex))
    }

    // Copies of the effects (with everything they own) placed in the target chain at the insert index.
    copyEffects(targetField: Field<EffectPointerType>, boxes: ReadonlyArray<EffectBox>, insertIndex: int): ReadonlyArray<EffectBox> {
        if (boxes.length === 0) {return Arrays.empty()}
        const {boxGraph} = this.#project
        const sorted = boxes.toSorted((left, right) => left.index.getValue() - right.index.getValue())
        const data = BoxGraphCopy.serializeBoxes([...sorted, ...DevicesClipboard.collectDeviceDependencies(sorted, boxGraph)])
        const existing = IndexedBox.collectIndexedBoxes(targetField)
        const at = clamp(insertIndex, 0, existing.length)
        existing.forEach(box => {
            if (box.index.getValue() >= at) {box.index.setValue(box.index.getValue() + sorted.length)}
        })
        const targetTracks: Provider<Field<Pointers.TrackCollection>> = () =>
            this.#project.boxAdapters.adapterFor(targetField.box, Devices.isHost).audioUnitBoxAdapter().tracksField
        const copies = BoxGraphCopy.deserializeBoxes(data, boxGraph, {
            mapPointer: (pointer, address) => {
                if (address.isEmpty()) {return Option.None}
                if (pointer.pointerType === Pointers.MIDIEffectHost || pointer.pointerType === Pointers.AudioEffectHost) {
                    return Option.wrap(targetField.address)
                }
                // an automation lane of a copied effect joins the unit the copy lands in
                if (pointer.pointerType === Pointers.TrackCollection) {return Option.wrap(targetTracks().address)}
                return DevicesClipboard.mapModulationPointer(pointer, address, boxGraph)
            },
            keepUuid: DevicesClipboard.keepUuid,
            excludeBox: box => DevicesClipboard.excludeExistingModulator(box, boxGraph)
        })
        const lanes = copies
            .filter((box): box is TrackBox => isInstanceOf(box, TrackBox))
            .toSorted((left, right) => left.index.getValue() - right.index.getValue())
        if (lanes.length > 0) {
            const kept = targetTracks().pointerHub.filter(Pointers.TrackCollection)
                .map(({box}) => box)
                .filter((box): box is TrackBox => isInstanceOf(box, TrackBox) && !lanes.includes(box))
                .toSorted((left, right) => left.index.getValue() - right.index.getValue())
            kept.concat(lanes).forEach((track, index) => track.index.setValue(index))
        }
        const topLevel = copies
            .filter((box): box is EffectBox => DeviceBoxUtils.isEffectDeviceBox(box)
                && box.host.targetVertex.mapOr(vertex => vertex === targetField, false))
            .toSorted((left, right) => left.index.getValue() - right.index.getValue())
        topLevel.forEach((box, index) => box.index.setValue(at + index))
        return topLevel
    }

    moveEffects(targetField: Field<EffectPointerType>, boxes: ReadonlyArray<EffectBox>, insertIndex: int): void {
        if (boxes.length === 0 || EffectChains.wouldCycle(targetField, boxes)) {return}
        const movedSet = new Set<Box>(boxes)
        // The chains the boxes currently live in, captured BEFORE re-homing so they can be reindexed afterwards.
        const sourceFields = new Set<Field<EffectPointerType>>()
        boxes.forEach(box => box.host.targetVertex.ifSome(vertex => sourceFields.add(vertex as Field<EffectPointerType>)))
        const moved = boxes.slice().sort((left, right) => left.index.getValue() - right.index.getValue())
        const kept = IndexedBox.collectIndexedBoxes(targetField).filter(box => !movedSet.has(box))
        const at = clamp(insertIndex, 0, kept.length)
        const finalOrder: ReadonlyArray<IndexedBox> = [...kept.slice(0, at), ...moved, ...kept.slice(at)]
        moved.forEach(box => box.host.refer(targetField))
        finalOrder.forEach((box, index) => box.index.setValue(index))
        sourceFields.forEach(field => {
            if (field === targetField) {return}
            IndexedBox.collectIndexedBoxes(field).forEach((box, index) => box.index.setValue(index))
        })
        EffectChains.removeStrayMappings(boxes)
    }

    createNoteTrack(audioUnitBox: AudioUnitBox, insertIndex: int = Number.MAX_SAFE_INTEGER): TrackBox {
        return this.#createTrack({field: audioUnitBox.tracks, trackType: TrackType.Notes, insertIndex})
    }

    createAudioTrack(audioUnitBox: AudioUnitBox, insertIndex: int = Number.MAX_SAFE_INTEGER): TrackBox {
        return this.#createTrack({field: audioUnitBox.tracks, trackType: TrackType.Audio, insertIndex})
    }

    createAutomationTrack(audioUnitBox: AudioUnitBox, target: Field<Pointers.Automation>, insertIndex: int = Number.MAX_SAFE_INTEGER): TrackBox {
        return this.#createTrack({field: audioUnitBox.tracks, target, trackType: TrackType.Value, insertIndex})
    }

    // Packs the audio unit's main tracks (Notes for MIDI units, Audio for audio
    // units) onto as few lanes as possible. Iterates tracks top-down; for each
    // region in a non-top track, scans the higher tracks left-to-right and moves
    // the region to the first one where it doesn't overlap an existing region.
    // Empty main tracks are then deleted, but at least one is kept; clips and
    // automation tracks are never moved or deleted.
    compactTracks(audioUnitBox: AudioUnitBox): void {
        const adapter = this.#project.boxAdapters.adapterFor(audioUnitBox, AudioUnitBoxAdapter)
        const inputAdapter = adapter.input.adapter()
        if (inputAdapter.isEmpty()) {return}
        const accepts = inputAdapter.unwrap().accepts
        if (accepts === false) {return}
        const targetType = DeviceAccepts.toTrackType(accepts)
        const tracks = adapter.tracks.values()
            .filter(track => track.type === targetType)
            .toSorted((a, b) => a.indexField.getValue() - b.indexField.getValue())
        if (tracks.length < 2) {return}
        // Reads regions live from the pointerHub (not from track.regions.collection),
        // because the cached collection isn't updated within the running transaction
        // and would miss regions just moved here in a previous iteration.
        const {boxAdapters} = this.#project
        const fits = (track: TrackBoxAdapter, position: ppqn, complete: ppqn): boolean =>
            RegionOverlap.hasSpace(boxAdapters, track.box, position, complete)
        for (let i = 1; i < tracks.length; i++) {
            // Snapshot the region list before mutating; moving via `refer` will
            // remove the region from this track's collection mid-iteration.
            const regions = [...tracks[i].box.regions.pointerHub.incoming().map(({box}) => box as AnyRegionBox)]
            for (const region of regions) {
                for (let j = 0; j < i; j++) {
                    const position = region.position.getValue()
                    const complete = RegionAdapters.for(boxAdapters, region).resolveComplete(position)
                    if (fits(tracks[j], position, complete)) {
                        region.regions.refer(tracks[j].box.regions)
                        break
                    }
                }
            }
        }
        for (let i = tracks.length - 1; i >= 1; i--) {
            const track = tracks[i]
            if (track.box.regions.pointerHub.isEmpty() && track.box.clips.pointerHub.isEmpty()) {
                adapter.deleteTrack(track)
            }
        }
    }

    createTimeStretchedClip(props: AudioContentFactory.TimeStretchedProps & AudioContentFactory.Clip): AudioClipBox {
        return AudioContentFactory.createTimeStretchedClip(props)
    }

    createTimeStretchedRegion(props: AudioContentFactory.TimeStretchedProps & AudioContentFactory.Region): AudioRegionBox {
        return AudioContentFactory.createTimeStretchedRegion(props)
    }

    createPitchStretchedClip(props: AudioContentFactory.PitchStretchedProps & AudioContentFactory.Clip): AudioClipBox {
        return AudioContentFactory.createPitchStretchedClip(props)
    }

    createPitchStretchedRegion(props: AudioContentFactory.PitchStretchedProps & AudioContentFactory.Region): AudioRegionBox {
        return AudioContentFactory.createPitchStretchedRegion(props)
    }

    createNotStretchedClip(props: AudioContentFactory.NotStretchedProps & AudioContentFactory.Clip): AudioClipBox {
        return AudioContentFactory.createNotStretchedClip(props)
    }

    createNotStretchedRegion(props: AudioContentFactory.NotStretchedProps & AudioContentFactory.Region): AudioRegionBox {
        return AudioContentFactory.createNotStretchedRegion(props)
    }

    createNoteClip(trackBox: TrackBox, clipIndex: int, {name, hue}: ClipRegionOptions = {}): NoteClipBox {
        const {boxGraph} = this.#project
        const type = trackBox.type.getValue()
        if (type !== TrackType.Notes) {return panic("Incompatible track type for note-clip creation: " + type.toString())}
        const events = NoteEventCollectionBox.create(boxGraph, UUID.generate())
        return NoteClipBox.create(boxGraph, UUID.generate(), box => {
            box.index.setValue(clipIndex)
            box.label.setValue(name ?? "")
            box.hue.setValue(hue ?? RegionColorDefaults.forTrack(trackBox))
            box.mute.setValue(false)
            box.duration.setValue(PPQN.Bar)
            box.clips.refer(trackBox.clips)
            box.events.refer(events.owners)
        })
    }

    duplicateRegion<R extends AnyRegionBoxAdapter>(region: R,
                                                   options?: { findFreeSpace?: boolean, position?: ppqn }): Option<R> {
        if (region.trackBoxAdapter.isEmpty()) {return Option.None}
        const track = region.trackBoxAdapter.unwrap()
        const explicitPosition = options?.position
        // `position` is Int32, but `complete` is fractional for regions with a float32 duration (musical audio
        // converted from seconds). Round UP, so the stored position is the one masked, never truncated into the
        // region before it (#1164).
        if (!isDefined(explicitPosition) && options?.findFreeSpace === true) {
            let insert = Math.ceil(region.complete)
            for (const {position, complete} of track.regions.collection.iterateFrom(region.complete)) {
                if (insert + region.duration <= position) {break}
                insert = Math.ceil(complete)
            }
            return Option.wrap(region.copyTo({
                position: insert,
                consolidate: true
            }) as R)
        }
        const position = Math.ceil(explicitPosition ?? region.complete)
        const complete = position + region.duration
        const targetTrack = this.#project.overlapResolver.resolveTargetTrack(track, position, complete)
        const solver = this.#project.overlapResolver.fromRange(targetTrack, position, complete)
        const duplicate = region.copyTo({
            position,
            target: targetTrack.box.regions,
            consolidate: true
        }) as R
        solver()
        return Option.wrap(duplicate)
    }

    async exportMIDI(collection: NoteEventCollectionBoxAdapter, suggestedName: string = "notes.mid") {
        return NoteMidiExport.toFile(collection, suggestedName)
    }

    async exportAudio(owner: AudioRegionBoxAdapter | AudioClipBoxAdapter, suggestedName: string = "audio.wav") {
        return AudioWavExport.toFile(owner, suggestedName)
    }

    quantiseNotes(notes: NoteEventCollectionBox | ReadonlyArray<NoteEventBox>,
                  {positionQuantisation, durationQuantisation, offset}: QuantiseNotesOptions): void {
        if (isAbsent(positionQuantisation) && isAbsent(durationQuantisation)) {
            console.warn("Nothing to quantise: both quantisation parameters are absent")
            return
        }
        const array = notes instanceof NoteEventCollectionBox
            ? notes.events.pointerHub.incoming().map(({box}) => asInstanceOf(box, NoteEventBox))
            : notes
        offset ??= 0.0
        array.forEach(event => {
            let position = event.position.getValue()
            let duration = event.duration.getValue()
            if (isDefined(positionQuantisation)) {
                position = quantizeRound(position + offset, positionQuantisation) - offset
            }
            if (isDefined(durationQuantisation)) {
                duration = Math.max(quantizeRound(duration, durationQuantisation), durationQuantisation)
            }
            event.position.setValue(Math.max(position, 0))
            event.duration.setValue(duration)
        })
    }

    createValueClip(trackBox: TrackBox, clipIndex: int, {name, hue}: ClipRegionOptions = {}): ValueClipBox {
        const {boxGraph} = this.#project
        const type = trackBox.type.getValue()
        if (type !== TrackType.Value) {return panic("Incompatible track type for value-clip creation: " + type.toString())}
        const events = ValueEventCollectionBox.create(boxGraph, UUID.generate())
        return ValueClipBox.create(boxGraph, UUID.generate(), box => {
            box.index.setValue(clipIndex)
            box.label.setValue(name ?? "")
            box.hue.setValue(hue ?? RegionColorDefaults.forTrack(trackBox))
            box.mute.setValue(false)
            box.duration.setValue(PPQN.Bar)
            box.events.refer(events.owners)
            box.clips.refer(trackBox.clips)
        })
    }

    createNoteRegion({
                         trackBox, position, duration, loopOffset, loopDuration,
                         eventCollection, mute, name, hue
                     }: NoteRegionParams): NoteRegionBox {
        if (trackBox.type.getValue() !== TrackType.Notes) {
            console.warn("You should not create a note-region in mismatched track")
        }
        const {boxGraph} = this.#project
        const events = eventCollection ?? NoteEventCollectionBox.create(boxGraph, UUID.generate())
        return NoteRegionBox.create(boxGraph, UUID.generate(), box => {
            box.position.setValue(position)
            box.label.setValue(name ?? "")
            box.hue.setValue(hue ?? RegionColorDefaults.forTrack(trackBox))
            box.mute.setValue(mute ?? false)
            box.duration.setValue(duration)
            box.loopOffset.setValue(loopOffset ?? 0)
            box.loopDuration.setValue(loopDuration ?? duration)
            box.events.refer(events.owners)
            box.regions.refer(trackBox.regions)
        })
    }

    createTrackRegion(trackBox: TrackBox,
                      position: ppqn,
                      duration: ppqn,
                      {name, hue}: ClipRegionOptions = {}): Option<AnyRegionBox> {
        if (duration <= 0.0) {return Option.None}
        const {boxGraph} = this.#project
        const type = trackBox.type.getValue()
        const startPosition = Math.max(position, 0)
        // Resolve overlaps against existing regions BEFORE creating (mirrors duplicateRegion): drawing a region
        // over an existing one must clip / push / keep per the setting, never STACK a second region at the same
        // position. A raw create left two regions overlapping, which a later validateTracks hard-asserts on and
        // crashes the app (live errors 1086/1087).
        const trackAdapter = this.#project.boxAdapters.adapterFor(trackBox, TrackBoxAdapter)
        const solver = this.#project.overlapResolver.fromRange(trackAdapter, startPosition, startPosition + duration)
        const created: Option<AnyRegionBox> = (() => {
            switch (type) {
                case TrackType.Notes: {
                    const events = NoteEventCollectionBox.create(boxGraph, UUID.generate())
                    return Option.wrap(NoteRegionBox.create(boxGraph, UUID.generate(), box => {
                        box.position.setValue(startPosition)
                        box.label.setValue(name ?? "")
                        box.hue.setValue(hue ?? RegionColorDefaults.forTrack(trackBox))
                        box.mute.setValue(false)
                        box.duration.setValue(duration)
                        box.loopDuration.setValue(duration)
                        box.events.refer(events.owners)
                        box.regions.refer(trackBox.regions)
                    }))
                }
                case TrackType.Value: {
                    // #271: a new automation region inherits a single node from its surroundings — the preceding
                    // region's held (outgoing) value, else the following region's incoming value, else the
                    // parameter's current dial value. Computed BEFORE creating the region so the scan sees only
                    // the existing regions.
                    const seed = this.#automationSeed(trackBox, trackAdapter, startPosition)
                    const events = ValueEventCollectionBox.create(boxGraph, UUID.generate())
                    const region = ValueRegionBox.create(boxGraph, UUID.generate(), box => {
                        box.position.setValue(startPosition)
                        box.label.setValue(name ?? "")
                        box.hue.setValue(hue ?? RegionColorDefaults.forTrack(trackBox))
                        box.mute.setValue(false)
                        box.duration.setValue(duration)
                        box.loopDuration.setValue(duration)
                        box.events.refer(events.owners)
                        box.regions.refer(trackBox.regions)
                    })
                    seed.ifSome(({value, interpolation}) => ValueEventBox.create(boxGraph, UUID.generate(), box => {
                        box.position.setValue(0)
                        box.value.setValue(value)
                        box.events.refer(events.events)
                        InterpolationFieldAdapter.write(box.interpolation, interpolation)
                    }))
                    return Option.wrap(region)
                }
            }
            return Option.None
        })()
        if (created.nonEmpty()) {solver()}
        return created
    }

    // #271: the node a freshly drawn automation region should hold. Hold-from-left: the preceding region's
    // outgoing (held) value wins; else the following region's incoming value; else the parameter's current dial
    // value. Returns None only when the track's target parameter cannot be resolved (a bug — seed no node then).
    #automationSeed(trackBox: TrackBox, trackAdapter: TrackBoxAdapter, position: ppqn): Option<AutomationSeed> {
        return trackBox.target.targetVertex
            .flatMap(vertex => this.#project.parameterFieldAdapters.opt(vertex.address))
            .map(parameter => {
                const dial = parameter.getControlledUnitValue()
                const interpolation = parameter.valueMapping.floating() ? Interpolation.Linear : Interpolation.None
                const preceding = trackAdapter.regions.collection.lowerEqual(position)
                if (isDefined(preceding) && preceding.isValueRegion()) {
                    return {value: preceding.outgoingValue(dial), interpolation}
                }
                const following = trackAdapter.regions.collection.greaterEqual(position)
                if (isDefined(following) && following.isValueRegion()) {
                    return {value: following.incomingValue(dial), interpolation}
                }
                return {value: dial, interpolation}
            })
    }

    createNoteEvent({owner, position, duration, velocity, pitch, chance, cent}: NoteEventParams): NoteEventBox {
        const {boxGraph} = this.#project
        const note = NoteEventBox.create(boxGraph, UUID.generate(), box => {
            box.position.setValue(position)
            box.duration.setValue(duration)
            box.velocity.setValue(velocity ?? 1.0)
            box.pitch.setValue(pitch)
            box.cent.setValue(cent ?? 0.0)
            box.events.refer(owner.events.targetVertex
                .unwrap("Owner has no event-collection").box
                .asBox(NoteEventCollectionBox).events)
        })
        if (isDefined(chance) && chance !== 100) {NoteEventFeatures.writeChance(note, chance)}
        return note
    }

    deleteAudioUnit(audioUnitBox: AudioUnitBox): void {
        // The output unit is mandatory; deleting it desyncs the engine (it rejects the transaction).
        if (audioUnitBox.type.getValue() === AudioUnitType.Output) {return}
        if (AudioUnitGroups.isGroup(audioUnitBox)) {this.#project.grouping.deleteGroup(audioUnitBox); return}
        const {rootBox} = this.#project
        IndexedBox.removeOrder(rootBox.audioUnits, audioUnitBox.index.getValue())
        audioUnitBox.delete()
    }

    /**
     * Duplicate a set of notes so that the copies land flush after the
     * source block: each copy is shifted by `max(position + duration) −
     * min(position)` over the input. Returns the newly created note
     * adapters in the same order as `notes`, so the caller can swap its
     * selection in one pass. Returns an empty array when the input is
     * empty or the computed shift is zero. The caller is responsible for
     * wrapping the call in `editing.modify(...)`.
     */
    duplicateNotes(notes: ReadonlyArray<NoteEventBoxAdapter>): ReadonlyArray<NoteEventBoxAdapter> {
        if (notes.length === 0) {return []}
        const blockStart = notes.reduce((min, {position}) => Math.min(min, position), Infinity)
        const blockEnd = notes.reduce((max, {position, duration}) => Math.max(max, position + duration), -Infinity)
        const shift = blockEnd - blockStart
        if (shift <= 0) {return []}
        const groups = NoteEventFeatures.createGroupMapping()
        return notes.map(adapter => adapter.copyTo({position: adapter.position + shift, groups}))
    }

    #createTrack({field, target, trackType, insertIndex}: {
        field: Field<Pointers.TrackCollection>,
        target?: Field<Pointers.Automation>,
        insertIndex: int
        trackType: TrackType,
    }): TrackBox {
        const index = IndexedBox.insertOrder(field, insertIndex)
        return TrackHeightDefaults.apply(this.#project.userEditingManager.viewStates,
            TrackBox.create(this.#project.boxGraph, UUID.generate(), box => {
                box.index.setValue(index)
                box.type.setValue(trackType)
                box.tracks.refer(field)
                box.target.refer(target ?? field.box)
            }))
    }

    #trackTypeToCapture(boxGraph: BoxGraph, trackType: TrackType): Option<CaptureBox> {
        switch (trackType) {
            case TrackType.Audio:
                return Option.wrap(CaptureAudioBox.create(boxGraph, UUID.generate()))
            case TrackType.Notes:
                return Option.wrap(CaptureMidiBox.create(boxGraph, UUID.generate()))
            default:
                return Option.None
        }
    }
}