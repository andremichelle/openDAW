import {
    ByteArrayInput,
    ByteArrayOutput,
    Editing,
    int,
    isDefined,
    isInstanceOf,
    isNotNull,
    Option,
    Optional,
    Provider,
    RuntimeNotifier,
    UUID
} from "@opendaw/lib-std"
import {Address, Box, BoxGraph, Field, PointerField, Vertex} from "@opendaw/lib-box"
import {Pointers} from "@opendaw/studio-enums"
import {
    ModulationBox,
    NoteEventBox,
    NoteEventChanceBox,
    NoteEventCollectionBox,
    NoteEventGroupBox,
    NoteEventRepeatBox,
    RootBox,
    TrackBox,
    ValueEventBox,
    ValueEventCollectionBox,
    ValueEventCurveBox
} from "@opendaw/studio-boxes"
import {
    AudioEffectDeviceAdapter,
    BoxAdapters,
    DeviceBoxAdapter,
    DeviceBoxUtils,
    DeviceHost,
    Devices,
    EffectDeviceBox,
    FilteredSelection,
    InstrumentCompositeCellBoxAdapter,
    InstrumentDeviceBoxAdapter,
    InstrumentFactories,
    isGrooveBox,
    isModulatorBox,
    TransferUtils,
    MidiEffectDeviceAdapter,
    UnionBoxTypes
} from "@opendaw/studio-adapters"
import {ClipboardEntry, ClipboardHandler} from "../ClipboardManager"
import {BoxGraphCopy} from "../../../BoxGraphCopy"
import {ClipboardUtils} from "../ClipboardUtils"

type ClipboardDevices = ClipboardEntry<"devices">

type InstrumentContent = "notes" | "audio"

// The chain kind an effect device box belongs in.
const effectAccepts = (box: EffectDeviceBox): "audio" | "midi" =>
    box.tags.deviceType === "audio-effect" ? "audio" : "midi"

type DeviceMetadata = {
    hasInstrument: boolean
    instrumentContent: InstrumentContent | ""
    midiEffectCount: int
    midiEffectMaxIndex: int
    audioEffectCount: int
    audioEffectMaxIndex: int
}

export namespace DevicesClipboard {
    export type Context = {
        readonly getEnabled: Provider<boolean>
        readonly editing: Editing
        readonly selection: FilteredSelection<DeviceBoxAdapter>
        readonly boxGraph: BoxGraph
        readonly boxAdapters: BoxAdapters
        readonly getHost: Provider<Option<DeviceHost>>
    }

    const encodeMetadata = (metadata: DeviceMetadata): ArrayBufferLike => {
        const output = ByteArrayOutput.create()
        output.writeBoolean(metadata.hasInstrument)
        output.writeString(metadata.instrumentContent)
        output.writeInt(metadata.midiEffectCount)
        output.writeInt(metadata.midiEffectMaxIndex)
        output.writeInt(metadata.audioEffectCount)
        output.writeInt(metadata.audioEffectMaxIndex)
        return output.toArrayBuffer()
    }

    const decodeMetadata = (buffer: ArrayBufferLike): DeviceMetadata => {
        const input = new ByteArrayInput(buffer)
        return {
            hasInstrument: input.readBoolean(),
            instrumentContent: input.readString() as InstrumentContent | "",
            midiEffectCount: input.readInt(),
            midiEffectMaxIndex: input.readInt(),
            audioEffectCount: input.readInt(),
            audioEffectMaxIndex: input.readInt()
        }
    }

    // Every box a set of selected devices OWNS and depends on, for the clipboard. The owned subtree is walked
    // RECURSIVELY through mandatory incoming edges — a composite's entry cells, the effects nested inside them,
    // deeper composites and their chains — and each box in it contributes its mandatory deps and preserved
    // resources (so a nested effect's soundfont / NN model comes along too). A one-level walk that stopped at
    // the entry cells, plus the `isDeviceBox` exclusion, previously dropped everything hosted in a composite
    // entry. Excludes device boxes and the RootBox from the OUTGOING dep walks; the audio-unit timeline is
    // bundled separately (only alongside an instrument).
    export const collectDeviceDependencies = (deviceBoxes: ReadonlyArray<Box>,
                                              boxGraph: BoxGraph): ReadonlyArray<Box> => {
        const strayMacro = TransferUtils.excludeStrayMacros(deviceBoxes)
        const collectOwned = (root: Box): ReadonlyArray<Box> => {
            const owned: Array<Box> = []
            const seen = new Set<Box>()
            const visit = (box: Box): void => box.incomingEdges().forEach(pointer => {
                if (!pointer.mandatory || pointer.box.ephemeral || isDefined(pointer.box.resource)
                    || seen.has(pointer.box) || strayMacro(pointer.box)) {return}
                seen.add(pointer.box)
                owned.push(pointer.box)
                visit(pointer.box)
            })
            visit(root)
            return owned
        }
        return deviceBoxes.flatMap(box => {
            const owned = collectOwned(box)
            // A ModulationBox's `source` leaves the owned subtree: the modulator's `assignments` field is not
            // mandatory, so the dependency walk stops before the modulator. Take the modulator box ALONE (never as
            // a walk root: `dependenciesOf` follows incoming mandatory edges, which would drag in that modulator's
            // assignments to OTHER devices), otherwise a paste into another project has nothing to point at.
            const modulators = owned.flatMap(candidate => isInstanceOf(candidate, ModulationBox)
                ? candidate.source.targetVertex.mapOr(vertex => [vertex.box], []) : [])
            const roots = [box, ...owned]
            const mandatoryDeps = roots.flatMap(root => Array.from(boxGraph.dependenciesOf(root, {
                alwaysFollowMandatory: true,
                stopAtResources: true,
                excludeBox: (dep: Box) => dep.ephemeral || DeviceBoxUtils.isDeviceBox(dep)
                    || dep.name === RootBox.ClassName || strayMacro(dep)
            }).boxes).filter(dep => dep.resource !== "preserved"))
            const preserved = roots.flatMap(root => Array.from(boxGraph.dependenciesOf(root, {
                alwaysFollowMandatory: true,
                excludeBox: (dep: Box) => dep.ephemeral || DeviceBoxUtils.isDeviceBox(dep)
            }).boxes).filter(dep => dep.resource === "preserved"))
            return TransferUtils.withGrooves([box, ...owned, ...modulators, ...mandatoryDeps, ...preserved])
                .filter(dependency => dependency !== box)
        })
    }

    export const findRootBox = (boxGraph: BoxGraph): Option<RootBox> =>
        Option.wrap(boxGraph.boxes().find(box => isInstanceOf(box, RootBox)) as Optional<RootBox>)

    // The bundle carries the modulator so a paste into ANOTHER project gets a copy. Pasting into the project the
    // copy came from must not add a second one: the existing modulator is dropped from the paste here, and
    // `mapModulationPointer` then keeps the assignment pointing at it.
    // an instrument that is not pasted takes what it owns with it, or the mandatory owner pointer dangles
    export const isOwnedByInstrument = (box: Box, visited: Set<Box> = new Set()): boolean => {
        if (visited.has(box)) {return false}
        visited.add(box)
        for (const [pointer, targetAddress] of box.outgoingEdges()) {
            if (!pointer.mandatory) {continue}
            const owner = box.graph.findBox(targetAddress.uuid)
            if (owner.isEmpty()) {continue}
            if (DeviceBoxUtils.isInstrumentDeviceBox(owner.unwrap()) || isOwnedByInstrument(owner.unwrap(), visited)) {
                return true
            }
        }
        return false
    }

    export const isTimelineContent = (box: Box): boolean =>
        isInstanceOf(box, TrackBox)
        || UnionBoxTypes.isRegionBox(box)
        || UnionBoxTypes.isClipBox(box)
        || isInstanceOf(box, NoteEventCollectionBox)
        || isInstanceOf(box, ValueEventCollectionBox)
        || isInstanceOf(box, NoteEventBox)
        || isInstanceOf(box, NoteEventChanceBox)
        || isInstanceOf(box, NoteEventRepeatBox)
        || isInstanceOf(box, NoteEventGroupBox)
        || isInstanceOf(box, ValueEventBox)
        || isInstanceOf(box, ValueEventCurveBox)

    // An audio unit's tracks with their regions and what those need, the regions' grooves included
    export const collectTimeline = (tracksField: Field, boxGraph: BoxGraph): ReadonlyArray<Box> => {
        const content: Array<Box> = []
        for (const pointer of tracksField.pointerHub.filter(Pointers.TrackCollection)) {
            if (!isInstanceOf(pointer.box, TrackBox)) {continue}
            const track = pointer.box
            content.push(track)
            for (const regionPointer of track.regions.pointerHub.incoming()) {
                content.push(regionPointer.box)
                content.push(...boxGraph.dependenciesOf(regionPointer.box, {
                    alwaysFollowMandatory: true,
                    stopAtResources: true,
                    excludeBox: (dep: Box) => dep.ephemeral
                        || isInstanceOf(dep, TrackBox)
                        || DeviceBoxUtils.isDeviceBox(dep)
                        || isGrooveBox(dep)
                        || dep.name === RootBox.ClassName
                }).boxes)
            }
        }
        return TransferUtils.withGrooves(content)
    }

    // Modulators and grooves keep their uuid, so pasting into the project they came from finds them
    export const keepUuid = (box: Box): boolean => isModulatorBox(box) || isGrooveBox(box)

    export const excludeExistingModulator = (box: Box, boxGraph: BoxGraph): boolean =>
        (keepUuid(box) && boxGraph.findBox(box.address.uuid).nonEmpty())
        || TransferUtils.isEntryOfExistingStack(box, boxGraph)

    // Only reached for a pointer the uuid remap did not answer, i.e. a target outside the pasted set. A `source`
    // whose modulator is already in this graph keeps its address (same project). A `collection` belongs to a
    // modulator copy that just landed in another project and has to join THAT project's root.
    export const mapModulationPointer = (pointer: PointerField,
                                         address: Option<Address>,
                                         boxGraph: BoxGraph): Option<Address> => {
        if (pointer.pointerType === Pointers.ModulatorSource) {
            return address.flatMap(target => boxGraph.findVertex(target).map(() => target))
        }
        if (pointer.pointerType === Pointers.ModulatorCollection) {
            return findRootBox(boxGraph).map(rootBox => rootBox.modulators.address)
        }
        // an empty groove pointer stays empty
        if (pointer.pointerType === Pointers.Groove) {
            return address.flatMap(target => boxGraph.findVertex(target).match({
                some: () => Option.wrap(target),
                none: () => TransferUtils.mapRootPointer(pointer, boxGraph)
            }))
        }
        if (pointer.pointerType === Pointers.GrooveCollection) {
            return TransferUtils.mapRootPointer(pointer, boxGraph)
        }
        return Option.None
    }

    // A pasted lane that joined an EXISTING modulator's collection still carries its copied index (#1155).
    export const reindexModulatorLanes = (pastedBoxes: ReadonlyArray<Box>): void => {
        const pasted = new Set<Box>(pastedBoxes)
        const collections = new Set<Vertex>()
        pastedBoxes.forEach(box => {
            if (!isInstanceOf(box, TrackBox)) {return}
            box.tracks.targetVertex.ifSome(vertex => {
                if (isModulatorBox(vertex.box)) {collections.add(vertex)}
            })
        })
        collections.forEach(field => field.pointerHub.filter(Pointers.TrackCollection)
            .map(pointer => pointer.box)
            .filter((box): box is TrackBox => isInstanceOf(box, TrackBox))
            .sort((laneA, laneB) => {
                const pastedDiff = Number(pasted.has(laneA)) - Number(pasted.has(laneB))
                return pastedDiff !== 0 ? pastedDiff : laneA.index.getValue() - laneB.index.getValue()
            })
            .forEach((lane, index) => lane.index.setValue(index)))
    }

    // Place the freshly pasted effects into the destination chain at the insert index. ONLY top-level effects
    // (hosted by the destination chain field) are re-indexed; effects nested inside a pasted composite entry are
    // hosted by their entry, keep the in-entry index they were copied with, and must NOT compete for a top-level
    // slot — otherwise the composite itself lands at a wrong index (e.g. after the following device).
    export const reindexPastedTopLevelEffects = (pastedBoxes: ReadonlyArray<Box>,
                                                 audioChainAddress: Option<Address>,
                                                 midiChainAddress: Option<Address>,
                                                 audioInsertIndex: int,
                                                 midiInsertIndex: int): void => {
        const hostedByChain = (box: EffectDeviceBox, chain: Option<Address>): boolean =>
            chain.mapOr(address => box.host.targetVertex
                .mapOr(vertex => vertex.address.equals(address), false), false)
        const effects = pastedBoxes.filter(DeviceBoxUtils.isEffectDeviceBox)
        const newMidi = effects
            .filter(box => box.tags.deviceType === "midi-effect" && hostedByChain(box, midiChainAddress))
            .sort((a, b) => a.index.getValue() - b.index.getValue())
        const newAudio = effects
            .filter(box => box.tags.deviceType === "audio-effect" && hostedByChain(box, audioChainAddress))
            .sort((a, b) => a.index.getValue() - b.index.getValue())
        newMidi.forEach((box, idx) => box.index.setValue(midiInsertIndex + idx))
        newAudio.forEach((box, idx) => box.index.setValue(audioInsertIndex + idx))
    }

    // Duplicate the current device selection in place (copy then paste through an internal clipboard entry,
    // leaving the OS clipboard untouched). Paste inserts the copies right after the selection and re-selects them.
    export const duplicate = (context: Context): void => {
        const handler = createHandler(context)
        handler.copy().ifSome(entry => handler.paste(entry))
    }

    export const createHandler = ({
                                      getEnabled,
                                      editing,
                                      selection,
                                      boxGraph,
                                      boxAdapters,
                                      getHost
                                  }: Context): ClipboardHandler<ClipboardDevices> => {
        const isCopyable = (adapter: DeviceBoxAdapter): boolean => adapter.box.tags.copyable !== false
        const copyableSelected = (): ReadonlyArray<DeviceBoxAdapter> => selection.selected().filter(isCopyable)
        const copyDevices = (): Option<ClipboardDevices> => {
            // Seal any pending UI-state (e.g. the editing-chain pointer set when entering a composite branch) as
            // its own history step, so the following PASTE does not fold it into the paste's undo entry — undoing
            // the paste must remove the pasted device without also navigating out of the branch.
            editing.mark()
            const selected = copyableSelected()
            if (selected.length === 0) {return Option.None}
            let instrument: InstrumentDeviceBoxAdapter | null = null
            const midiEffects: Array<MidiEffectDeviceAdapter> = []
            const audioEffects: Array<AudioEffectDeviceAdapter> = []
            for (const adapter of selected) {
                if (adapter.type === "instrument") {
                    instrument = adapter as InstrumentDeviceBoxAdapter
                } else if (adapter.type === "midi-effect") {
                    midiEffects.push(adapter as MidiEffectDeviceAdapter)
                } else if (adapter.type === "audio-effect") {
                    audioEffects.push(adapter as AudioEffectDeviceAdapter)
                }
            }
            if (instrument === null && midiEffects.length === 0 && audioEffects.length === 0) {return Option.None}
            midiEffects.sort((a, b) => a.indexField.getValue() - b.indexField.getValue())
            audioEffects.sort((a, b) => a.indexField.getValue() - b.indexField.getValue())
            const midiEffectMaxIndex = midiEffects.length > 0
                ? midiEffects[midiEffects.length - 1].indexField.getValue()
                : 0
            const audioEffectMaxIndex = audioEffects.length > 0
                ? audioEffects[audioEffects.length - 1].indexField.getValue()
                : 0
            const deviceBoxes = [
                ...(instrument !== null ? [instrument.box] : []),
                ...midiEffects.map(adapter => adapter.box),
                ...audioEffects.map(adapter => adapter.box)
            ]
            const dependencies = collectDeviceDependencies(deviceBoxes, boxGraph)
            const trackContent: Box[] = []
            if (isNotNull(instrument)) {
                // only an audio unit's instrument owns the timeline, a nested one (a layer's) travels alone
                getHost().ifSome(host => {
                    if (!host.isAudioUnit) {return}
                    trackContent.push(...collectTimeline(host.audioUnitBoxAdapter().tracksField, boxGraph))
                })
            }
            const allBoxes = [...deviceBoxes, ...dependencies, ...trackContent]
            const instrumentContent = isNotNull(instrument)
                ? (instrument.box.tags.content as Optional<InstrumentContent>) ?? ""
                : ""
            const metadata: DeviceMetadata = {
                hasInstrument: isNotNull(instrument),
                instrumentContent,
                midiEffectCount: midiEffects.length,
                midiEffectMaxIndex,
                audioEffectCount: audioEffects.length,
                audioEffectMaxIndex
            }
            const data = ClipboardUtils.serializeBoxes(allBoxes, encodeMetadata(metadata))
            return Option.wrap({type: "devices", data, count: selected.length})
        }
        return {
            canCopy: (): boolean => getEnabled() && copyableSelected().length > 0,
            canCut: (): boolean => getEnabled() && copyableSelected().length > 0,
            canPaste: (entry: ClipboardEntry): boolean => getEnabled() && entry.type === "devices",
            prepare: (entry: ClipboardEntry) => BoxGraphCopy.prepare(entry.data),
            copy: copyDevices,
            cut: (): Option<ClipboardDevices> => {
                const result = copyDevices()
                result.ifSome(() => {
                    const optHost = getHost()
                    if (optHost.isEmpty()) {return}
                    const host = optHost.unwrap()
                    const selected = new Set(selection.selected().filter(adapter => adapter.type !== "instrument"))
                    const remainingMidi = host.midiEffects
                        .mapOr(chain => chain.adapters().filter(adapter => !selected.has(adapter)), [])
                    const remainingAudio = host.audioEffects
                        .mapOr(chain => chain.adapters().filter(adapter => !selected.has(adapter)), [])
                    editing.modify(() => {
                        selected.forEach(adapter => adapter.box.delete())
                        remainingMidi.forEach((adapter, index) => adapter.indexField.setValue(index))
                        remainingAudio.forEach((adapter, index) => adapter.indexField.setValue(index))
                    })
                })
                return result
            },
            paste: (entry: ClipboardEntry): void => {
                if (entry.type !== "devices" || !getEnabled()) {return}
                const optHost = getHost()
                if (optHost.isEmpty()) {return}
                const host = optHost.unwrap()
                const metadata = decodeMetadata(ClipboardUtils.extractMetadata(entry.data))
                const selected = selection.selected()
                // the selection outlives a switch of the edited unit, so only the host's own instrument is replaceable
                const selectedInstrument = selected.find(adapter => adapter.type === "instrument"
                    && adapter.deviceHost().inputField.address.equals(host.inputField.address))
                const selectedMidiEffects = selected.filter(adapter => adapter.type === "midi-effect") as MidiEffectDeviceAdapter[]
                const selectedAudioEffects = selected.filter(adapter => adapter.type === "audio-effect") as AudioEffectDeviceAdapter[]
                let replaceInstrument = metadata.hasInstrument && isDefined(selectedInstrument)
                    && selectedInstrument.box.tags.copyable !== false
                if (replaceInstrument && isDefined(selectedInstrument)) {
                    const selectedContent = selectedInstrument.box.tags.content as Optional<InstrumentContent>
                    if (isDefined(selectedContent) && metadata.instrumentContent !== ""
                        && selectedContent !== metadata.instrumentContent) {
                        RuntimeNotifier.info({
                            headline: "Incompatible Instrument",
                            message: `Cannot replace a '${selectedContent}' instrument with a '${metadata.instrumentContent}' instrument.`
                        }).finally()
                        replaceInstrument = false
                    }
                }
                if (replaceInstrument && isInstanceOf(host, InstrumentCompositeCellBoxAdapter)) {
                    const clipboard = BoxGraphCopy.readGraph(entry.data)
                    // the top instrument is hosted outside the clipboard, a nested one inside it
                    const pasted = clipboard.boxes().find(box => DeviceBoxUtils.isInstrumentDeviceBox(box)
                        && box.host.targetAddress.mapOr(address => clipboard.findBox(address.uuid).isEmpty(), true))
                    const pastedKey = isDefined(pasted) ? InstrumentFactories.keyOfBox(pasted) : undefined
                    const pastedFactory = isDefined(pastedKey) ? InstrumentFactories.Named[pastedKey] : undefined
                    if (isDefined(pastedFactory) ? !InstrumentFactories.fitsCell(host.box, pastedFactory) : host.isPad) {
                        RuntimeNotifier.info({
                            headline: "Incompatible Instrument",
                            message: `Cannot replace a ${host.isPad ? "pad" : "layer"}'s instrument with a '${pastedFactory?.defaultName ?? pasted?.name ?? "device"}'.`
                        }).finally()
                        replaceInstrument = false
                    }
                }
                const midiInsertIndex = selectedMidiEffects.length > 0
                    ? selectedMidiEffects.reduce((max, adapter) => Math.max(max, adapter.indexField.getValue()), -1) + 1
                    : 0
                const audioInsertIndex = selectedAudioEffects.length > 0
                    ? selectedAudioEffects.reduce((max, adapter) => Math.max(max, adapter.indexField.getValue()), -1) + 1
                    : 0
                editing.modify(() => {
                    selection.deselectAll()
                    if (replaceInstrument && isDefined(selectedInstrument)) {
                        if (host.isAudioUnit) {
                            const tracksField = host.audioUnitBoxAdapter().tracksField
                            for (const pointer of tracksField.pointerHub.filter(Pointers.TrackCollection)) {
                                if (isInstanceOf(pointer.box, TrackBox)) {
                                    pointer.box.delete()
                                }
                            }
                        }
                        selectedInstrument.box.delete()
                    }
                    host.midiEffects.ifSome(chain => {
                        for (const adapter of chain.adapters()) {
                            const currentIndex = adapter.indexField.getValue()
                            if (currentIndex >= midiInsertIndex) {
                                adapter.indexField.setValue(currentIndex + metadata.midiEffectCount)
                            }
                        }
                    })
                    host.audioEffects.ifSome(chain => {
                        for (const adapter of chain.adapters()) {
                            const currentIndex = adapter.indexField.getValue()
                            if (currentIndex >= audioInsertIndex) {
                                adapter.indexField.setValue(currentIndex + metadata.audioEffectCount)
                            }
                        }
                    })
                    const boxes = ClipboardUtils.deserializeBoxes(
                        entry.data,
                        boxGraph,
                        {
                            mapPointer: (pointer, address) => {
                                if (address.isEmpty()) {return Option.None}
                                if (pointer.pointerType === Pointers.InstrumentHost && replaceInstrument) {
                                    return Option.wrap(host.inputField.address)
                                }
                                if (pointer.pointerType === Pointers.MIDIEffectHost) {
                                    return host.midiEffectsField.map(field => field.address)
                                }
                                if (pointer.pointerType === Pointers.AudioEffectHost) {
                                    return host.audioEffectsField.map(field => field.address)
                                }
                                if (pointer.pointerType === Pointers.TrackCollection) {
                                    return Option.wrap(host.audioUnitBoxAdapter().tracksField.address)
                                }
                                if (pointer.pointerType === Pointers.Automation && replaceInstrument) {
                                    return Option.wrap(host.audioUnitBoxAdapter().address)
                                }
                                if (pointer.pointerType === Pointers.MIDIDevice) {
                                    return findRootBox(boxGraph).map(rootBox => rootBox.outputMidiDevices.address)
                                }
                                return mapModulationPointer(pointer, address, boxGraph)
                            },
                            keepUuid,
                            excludeBox: box => {
                                if (excludeExistingModulator(box, boxGraph)) {return true}
                                // A ONE-SIDED host (a composite entry) takes only ONE chain kind. An effect of the
                                // other kind has nowhere to attach: `mapPointer` finds no host field, so its
                                // mandatory `host` would dangle and reject the whole transaction (as the timeline
                                // subtree below would). Drop it rather than paste a broken box. Checked BEFORE the
                                // replaceInstrument bail: that case must not smuggle an unattachable effect in.
                                if (DeviceBoxUtils.isEffectDeviceBox(box)
                                    && DeviceHost.chainFieldOf(host, effectAccepts(box)).isEmpty()) {return true}
                                if (replaceInstrument) {return !host.isAudioUnit && isTimelineContent(box)}
                                if (DeviceBoxUtils.isInstrumentDeviceBox(box) || isOwnedByInstrument(box)) {return true}
                                // timeline content is bundled for the REPLACE case only: pasted without its track it dangles (#1049, #1128)
                                return metadata.hasInstrument && isTimelineContent(box)
                            }
                        }
                    )
                    TransferUtils.normalizeGrooves(boxGraph, TransferUtils.among(boxes))
                    const deviceBoxes = boxes.filter(box => DeviceBoxUtils.isDeviceBox(box))
                    reindexPastedTopLevelEffects(boxes,
                        host.audioEffectsField.map(field => field.address),
                        host.midiEffectsField.map(field => field.address),
                        audioInsertIndex, midiInsertIndex)
                    const tracksField = host.audioUnitBoxAdapter().tracksField
                    const allTracks = tracksField.pointerHub.filter(Pointers.TrackCollection)
                        .filter(pointer => isInstanceOf(pointer.box, TrackBox))
                        .map(pointer => pointer.box as TrackBox)
                        .sort((trackA, trackB) => trackA.index.getValue() - trackB.index.getValue())
                    allTracks.forEach((track, idx) => track.index.setValue(idx))
                    selection.select(...deviceBoxes.map(box => boxAdapters.adapterFor(box, Devices.isAny)))
                })
            }
        }
    }
}
