import {ByteArrayInput, ByteArrayOutput, Editing, int, isDefined, Option, Optional, Procedure, Provider, RuntimeNotifier, UUID} from "@opendaw/lib-std"
import {Box, BoxGraph, IndexedBox} from "@opendaw/lib-box"
import {AudioUnitType, Pointers} from "@opendaw/studio-enums"
import {
    AudioBusBox,
    AudioUnitBox,
    AuxSendBox,
    CaptureAudioBox,
    CaptureMidiBox,
    MIDIControllerBox,
    RootBox,
    TrackBox
} from "@opendaw/studio-boxes"
import {
    AudioUnitBoxAdapter,
    AudioUnitGroups,
    AudioUnitOrdering,
    RootBoxAdapter,
    TransferUtils,
    UserEditing
} from "@opendaw/studio-adapters"
import {ClipboardEntry, ClipboardHandler} from "../ClipboardManager"
import {ClipboardUtils} from "../ClipboardUtils"
import {BoxGraphCopy} from "../../../BoxGraphCopy"
import {DevicesClipboard} from "./DevicesClipboardHandler"

export type ClipboardAudioUnits = ClipboardEntry<"audio-units">

type AudioUnitMetadata = {
    readonly type: AudioUnitType
}

export namespace AudioUnitsClipboard {
    export type Context = {
        readonly getEnabled: Provider<boolean>
        readonly editing: Editing
        readonly boxGraph: BoxGraph
        readonly rootBoxAdapter: RootBoxAdapter
        readonly audioUnitEditing: UserEditing
        readonly getEditedAudioUnit: Provider<Option<AudioUnitBoxAdapter>>
        readonly placePasted?: Procedure<AudioUnitBox>
    }

    const encodeMetadata = (metadata: AudioUnitMetadata): ArrayBufferLike => {
        const output = ByteArrayOutput.create()
        output.writeString(metadata.type)
        return output.toArrayBuffer()
    }

    const decodeMetadata = (buffer: ArrayBufferLike): AudioUnitMetadata => {
        const input = new ByteArrayInput(buffer)
        return {type: input.readString() as AudioUnitType}
    }

    // Box types that copyAudioUnit never includes (routing/global boxes that stay with the project).
    const isExcludedTargetBox = (box: Box): boolean =>
        box.name === RootBox.ClassName
        || box.name === AudioBusBox.ClassName
        || box.name === AuxSendBox.ClassName
        || box.name === MIDIControllerBox.ClassName

    // The exact box set copyAudioUnit serializes (excluding the audio unit itself). Exported so tests
    // exercise the real exclusion logic rather than a drifting copy.
    export const collectDependencies = (audioUnitBox: AudioUnitBox, isOutput: boolean): ReadonlyArray<Box> =>
        TransferUtils.withModulators(Array.from(audioUnitBox.graph.dependenciesOf(audioUnitBox, {
            alwaysFollowMandatory: true,
            stopAtResources: true,
            excludeBox: (box: Box) => {
                if (box.ephemeral) {return true}
                if (isExcludedTargetBox(box)) {return true}
                if (isOutput && box.name === CaptureAudioBox.ClassName) {return true}
                if (isOutput && box.name === CaptureMidiBox.ClassName) {return true}
                // An automation lane whose target lives in an excluded box (e.g. an aux-send level)
                // can't be pasted standalone: the target box is dropped, leaving the mandatory
                // TrackBox.target unwired (error #983). Drop the orphaned lane from the copy.
                if (box instanceof TrackBox) {
                    const targetBox = box.target.targetVertex.unwrapOrNull()?.box
                    if (isDefined(targetBox) && isExcludedTargetBox(targetBox)) {return true}
                }
                return false
            }
        }).boxes))

    export const entryOf = (boxes: ReadonlyArray<Box>, type: AudioUnitType): ClipboardAudioUnits =>
        ({type: "audio-units", data: ClipboardUtils.serializeBoxes(boxes, encodeMetadata({type})), count: 1})

    export const copyEntry = (audioUnitAdapter: AudioUnitBoxAdapter): Option<ClipboardAudioUnits> => {
        if (audioUnitAdapter.type === AudioUnitType.Output || AudioUnitGroups.isGroup(audioUnitAdapter.box)) {return Option.None}
        const audioUnitBox = audioUnitAdapter.box
        const dependencies = collectDependencies(audioUnitBox, false)
        const metadata: AudioUnitMetadata = {type: audioUnitAdapter.type}
        const data = ClipboardUtils.serializeBoxes([audioUnitBox, ...dependencies], encodeMetadata(metadata))
        return Option.wrap({type: "audio-units", data, count: 1})
    }

    // before a paste outside the clipboard's own handler
    export const prepare = (data: ArrayBufferLike): Promise<void> => BoxGraphCopy.whenPrepared(data)

    export const newAudioUnitPasteOptions = (rootBox: RootBox, primaryBusUuid: UUID.Bytes): BoxGraphCopy.Options => ({
        mapPointer: (pointer, address) => {
            if (address.isEmpty()) {return Option.None}
            if (pointer.pointerType === Pointers.AudioUnits) {
                return Option.wrap(rootBox.audioUnits.address)
            }
            if (pointer.pointerType === Pointers.AudioOutput) {
                return address.map(addr => addr.moveTo(primaryBusUuid))
            }
            if (pointer.pointerType === Pointers.MIDIDevice) {
                return Option.wrap(rootBox.outputMidiDevices.address)
            }
            return DevicesClipboard.mapModulationPointer(pointer, address, rootBox.graph)
        },
        keepUuid: DevicesClipboard.keepUuid,
        excludeBox: box => DevicesClipboard.excludeExistingModulator(box, rootBox.graph)
    })

    export const createHandler = ({
                                      getEnabled,
                                      editing,
                                      boxGraph,
                                      rootBoxAdapter,
                                      audioUnitEditing,
                                      getEditedAudioUnit,
                                      placePasted
                                  }: Context): ClipboardHandler<ClipboardAudioUnits> => {
        const copyAudioUnit = (): Option<ClipboardAudioUnits> => getEditedAudioUnit().flatMap(audioUnit => {
            if (AudioUnitGroups.isGroup(audioUnit.box)) {
                RuntimeNotifier.notify({message: "Group buses cannot be copied. Use Duplicate instead.", icon: "Info"})
                return Option.None
            }
            return copyEntry(audioUnit)
        })
        return {
            canCopy: (): boolean => {
                if (!getEnabled()) {return false}
                const optAudioUnit = getEditedAudioUnit()
                if (optAudioUnit.isEmpty()) {return false}
                return !optAudioUnit.unwrap().isOutput
            },
            canCut: (): boolean => {
                if (!getEnabled()) {return false}
                const optAudioUnit = getEditedAudioUnit()
                if (optAudioUnit.isEmpty()) {return false}
                return !optAudioUnit.unwrap().isOutput && !AudioUnitGroups.isGroup(optAudioUnit.unwrap().box)
            },
            canPaste: (entry: ClipboardEntry): boolean => getEnabled() && entry.type === "audio-units",
            prepare: (entry: ClipboardEntry) => BoxGraphCopy.prepare(entry.data),
            copy: copyAudioUnit,
            cut: (): Option<ClipboardAudioUnits> => {
                const optAudioUnit = getEditedAudioUnit()
                if (optAudioUnit.isEmpty()) {return Option.None}
                const audioUnit = optAudioUnit.unwrap()
                if (audioUnit.isOutput) {return Option.None}
                const result = copyAudioUnit()
                result.ifSome(() => {
                    editing.modify(() => {
                        audioUnit.box.delete()
                        rootBoxAdapter.audioUnits.adapters()
                            .forEach((adapter, index) => adapter.indexField.setValue(index))
                    })
                })
                return result
            },
            paste: (entry: ClipboardEntry): void => {
                if (entry.type !== "audio-units" || !getEnabled()) {return}
                const metadata = decodeMetadata(ClipboardUtils.extractMetadata(entry.data))
                const isOutputPaste = metadata.type === AudioUnitType.Output
                if (isOutputPaste) {
                    // Split into two transactions to ensure deletion notifications fire
                    // before new boxes are created (avoids "already has input" conflict)
                    editing.modify(() => clearOutputContent(rootBoxAdapter))
                    editing.append(() => pasteOutputContent(entry.data, boxGraph, rootBoxAdapter))
                } else {
                    editing.modify(() => {
                        const pastedBox = pasteNewAudioUnit(entry.data, boxGraph, rootBoxAdapter, getEditedAudioUnit())
                        if (pastedBox) {
                            placePasted?.(pastedBox)
                            audioUnitEditing.edit(pastedBox.editing)
                        }
                    })
                }
            }
        }
    }

    const clearOutputContent = (rootBoxAdapter: RootBoxAdapter): void => {
        const outputAdapter = rootBoxAdapter.audioUnits.adapters().find(adapter => adapter.isOutput)
        if (!outputAdapter) {return}
        outputAdapter.tracks.collection.adapters().forEach(track => track.box.delete())
        const inputAdapter = outputAdapter.input.adapter()
        if (inputAdapter.nonEmpty() && inputAdapter.unwrap().type === "instrument") {
            inputAdapter.unwrap().box.delete()
        }
        outputAdapter.midiEffects.unwrap("midiEffects").adapters().forEach(effect => effect.box.delete())
        outputAdapter.audioEffects.unwrap("audioEffects").adapters().forEach(effect => effect.box.delete())
    }

    const pasteOutputContent = (data: ArrayBufferLike,
                                boxGraph: BoxGraph,
                                rootBoxAdapter: RootBoxAdapter): void => {
        const outputAdapter = rootBoxAdapter.audioUnits.adapters().find(adapter => adapter.isOutput)
        if (!outputAdapter) {return}
        const outputBox = outputAdapter.box
        const primaryBusAddress = rootBoxAdapter.audioBusses.adapters().find(bus => bus.audioUnitBoxAdapter().isOutput)?.address
        if (!primaryBusAddress) {return}
        const boxes = ClipboardUtils.deserializeBoxes(
            data,
            boxGraph,
            {
                mapPointer: (pointer, address) => {
                    if (address.isEmpty()) {return Option.None}
                    if (pointer.pointerType === Pointers.TrackCollection) {
                        return Option.wrap(outputBox.tracks.address)
                    }
                    if (pointer.pointerType === Pointers.InstrumentHost) {
                        return Option.wrap(outputBox.input.address)
                    }
                    if (pointer.pointerType === Pointers.MIDIEffectHost) {
                        return Option.wrap(outputBox.midiEffects.address)
                    }
                    if (pointer.pointerType === Pointers.AudioEffectHost) {
                        return Option.wrap(outputBox.audioEffects.address)
                    }
                    if (pointer.pointerType === Pointers.AudioOutput) {
                        return address.map(addr => addr.moveTo(primaryBusAddress.uuid))
                    }
                    if (pointer.pointerType === Pointers.MIDIDevice) {
                        return Option.wrap(rootBoxAdapter.box.outputMidiDevices.address)
                    }
                    return DevicesClipboard.mapModulationPointer(pointer, address, boxGraph)
                },
                keepUuid: DevicesClipboard.keepUuid,
                excludeBox: box => box.name === AudioUnitBox.ClassName
                    || box.name === AudioBusBox.ClassName
                    || box.name === RootBox.ClassName
                    || DevicesClipboard.excludeExistingModulator(box, boxGraph)
            }
        )
        DevicesClipboard.reindexModulatorLanes(boxes)
        TransferUtils.normalizeGrooves(boxGraph, TransferUtils.among(boxes))
    }

    const pasteNewAudioUnit = (data: ArrayBufferLike,
                               boxGraph: BoxGraph,
                               rootBoxAdapter: RootBoxAdapter,
                               currentAudioUnit: Option<AudioUnitBoxAdapter>): Optional<AudioUnitBox> => {
        const rootBox = rootBoxAdapter.box
        const primaryBusAddress = rootBoxAdapter.audioBusses.adapters().find(bus => bus.audioUnitBoxAdapter().isOutput)?.address
        if (!primaryBusAddress) {return undefined}
        const boxes = ClipboardUtils.deserializeBoxes(
            data, boxGraph, newAudioUnitPasteOptions(rootBox, primaryBusAddress.uuid))
        const pastedAudioUnit = boxes.find(box => box.name === AudioUnitBox.ClassName) as AudioUnitBox | undefined
        if (!pastedAudioUnit) {return undefined}
        DevicesClipboard.reindexModulatorLanes(boxes)
        TransferUtils.normalizeGrooves(boxGraph, TransferUtils.among(boxes))
        const insertAfterIndex = currentAudioUnit
            .map(adapter => adapter.indexField.getValue())
            .unwrapOrElse(() => -1)
        reorderAudioUnitsAfterPaste(pastedAudioUnit, insertAfterIndex, rootBoxAdapter)
        return pastedAudioUnit
    }

    const reorderAudioUnitsAfterPaste = (pastedAudioUnit: AudioUnitBox,
                                         insertAfterIndex: int,
                                         rootBoxAdapter: RootBoxAdapter): void => {
        const rootBox = rootBoxAdapter.box
        const existing = AudioUnitGroups.ordered(rootBox).filter(unit => unit !== pastedAudioUnit)
        let position = insertAfterIndex < 0 ? existing.findIndex(unit => AudioUnitGroups.parent(unit).isEmpty()
            && (AudioUnitGroups.isGroup(unit) ? AudioUnitOrdering[AudioUnitType.Instrument] : AudioUnitOrdering[unit.type.getValue()])
            >= AudioUnitOrdering[pastedAudioUnit.type.getValue()]) : existing.findIndex(unit => unit.index.getValue() > insertAfterIndex
            && !isDefined(AudioUnitGroups.parent(unit).unwrapOrUndefined()))
        if (position === -1) {position = existing.length}
        const output = existing.findIndex(unit => unit.type.getValue() === AudioUnitType.Output)
        if (output >= 0) {position = Math.min(position, output)}
        existing.splice(position, 0, pastedAudioUnit)
        existing.forEach((unit, index) => unit.index.setValue(index))
    }
}