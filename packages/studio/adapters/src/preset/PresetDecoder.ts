import {PluginResolver} from "../plugins/PluginResolver"
import {
    asDefined,
    asInstanceOf,
    Attempt,
    Attempts,
    ByteArrayInput,
    int,
    isAbsent,
    isDefined,
    isInstanceOf,
    Option,
    RuntimeNotifier,
    tryCatch,
    UUID
} from "@opendaw/lib-std"
import {Address, Box, BoxGraph, Field, IndexedBox, PointerField} from "@opendaw/lib-box"
import {EffectPointerType} from "../DeviceAdapter"
import {AudioUnitType, Pointers} from "@opendaw/studio-enums"
import {
    AudioBusBox,
    AudioFileBox,
    AudioFxBundlerBox,
    AudioUnitBox,
    BoxIO,
    BoxVisitor,
    CaptureAudioBox,
    CaptureMidiBox,
    InstrumentCompositeCellBox,
    MidiFxBundlerBox,
    SoundfontFileBox,
    TrackBox
} from "@opendaw/studio-boxes"
import {ProjectSkeleton} from "../project/ProjectSkeleton"
import {TransferUtils} from "../transfer"
import {PresetHeader} from "./PresetHeader"
import {DeviceMigration} from "../migration/DeviceMigration"
import {TrackType} from "../timeline/TrackType"
import {isModulatorBox} from "../modulation/ModulatorBoxAdapter"
import {isGrooveBox} from "../grooves/GrooveBoxAdapter"
import {InstrumentFactories} from "../factories/InstrumentFactories"
import {PluginDeviceKey} from "../plugins/PluginDeviceKey"

export namespace PresetDecoder {
    export const decode = (bytes: ArrayBufferLike,
                           target: ProjectSkeleton,
                           insertIndex?: int, destination?: AudioBusBox): ReadonlyArray<AudioUnitBox> => {
        const header = new ByteArrayInput(bytes.slice(0, 8))
        if (header.readInt() !== PresetHeader.MAGIC_HEADER_OPEN) {
            RuntimeNotifier.notify({message: "Invalid preset file.", icon: "Warning"})
            return []
        }
        const version = header.readInt()
        if (version !== PresetHeader.FORMAT_VERSION) {
            console.warn(`Unsupported preset version ${version} (supports ${PresetHeader.FORMAT_VERSION})`)
            RuntimeNotifier.notify({message: "Unsupported preset version.", icon: "Warning"})
            return []
        }
        const sourceBoxGraph = new BoxGraph<BoxIO.TypeMap>(Option.wrap(BoxIO.create))
        try {
            PluginResolver.resolveOffline(bytes.slice(8))
            sourceBoxGraph.fromArrayBuffer(bytes.slice(8), false)
        } catch (reason) {
            console.warn(reason)
            RuntimeNotifier.notify({message: "Could not import preset.", icon: "Warning"})
            return []
        }
        DeviceMigration.migrate(sourceBoxGraph)
        const summary: Record<string, number> = {}
        for (const box of sourceBoxGraph.boxes()) {
            summary[box.name] = (summary[box.name] ?? 0) + 1
        }
        console.info(`PresetDecoder.decode: source graph boxes`, summary)
        const sourceAudioUnitBoxes = sourceBoxGraph.boxes()
            .filter(box => isInstanceOf(box, AudioUnitBox))
            .filter(box => box.type.getValue() !== AudioUnitType.Output)
        const excludeBox = (box: Box): boolean => TransferUtils.shouldExclude(box)
        const dependencies = TransferUtils.withModulators(Array.from(sourceBoxGraph.dependenciesOf(sourceAudioUnitBoxes, {
            alwaysFollowMandatory: true,
            stopAtResources: true,
            excludeBox
        }).boxes))
        const {mandatoryBoxes: {rootBox, primaryAudioBusBox}} = target
        const uuidMap = TransferUtils.generateMap(
            sourceAudioUnitBoxes, dependencies, rootBox.audioUnits.address.uuid, (destination ?? primaryAudioBusBox).address.uuid)
        const present = TransferUtils.presentIn(uuidMap, target.boxGraph)
        TransferUtils.copyBoxes(uuidMap, target.boxGraph, sourceAudioUnitBoxes, dependencies)
        // A slot is a place among the instruments; a rack that carries buses keeps the by-type placement.
        const allInstruments = sourceAudioUnitBoxes.every(box => box.type.getValue() === AudioUnitType.Instrument)
        TransferUtils.reorderAudioUnits(uuidMap, sourceAudioUnitBoxes, rootBox, allInstruments ? insertIndex : undefined)
        const importedAudioUnits = sourceAudioUnitBoxes
            .map(source => asInstanceOf(rootBox.graph
                .findBox(uuidMap.get(source.address.uuid, "uuid mapping").target)
                .unwrap("Target AudioUnit has not been copied"), AudioUnitBox))
            .filter(box => box.type.getValue() !== AudioUnitType.Output)
        importedAudioUnits.forEach((audioUnitBox) => {
            const inputBox = audioUnitBox.input.pointerHub.incoming().at(0)?.box
            if (!isDefined(inputBox)) {return}
            const existingTrackCount = audioUnitBox.tracks.pointerHub.incoming().length
            console.info(`PresetDecoder.decode: AudioUnit ${UUID.toString(audioUnitBox.address.uuid)} has ${existingTrackCount} pre-copied track(s)`)
            if (existingTrackCount > 0) {return}
            audioUnitBox.capture.targetVertex.ifSome(({box: captureBox}) => {
                if (captureBox instanceof CaptureMidiBox) {
                    TrackBox.create(target.boxGraph, UUID.generate(), box => {
                        box.index.setValue(0)
                        box.type.setValue(TrackType.Notes)
                        box.target.refer(audioUnitBox)
                        box.tracks.refer(audioUnitBox.tracks)
                    })
                } else if (captureBox instanceof CaptureAudioBox) {
                    TrackBox.create(target.boxGraph, UUID.generate(), box => {
                        box.index.setValue(0)
                        box.type.setValue(TrackType.Audio)
                        box.target.refer(audioUnitBox)
                        box.tracks.refer(audioUnitBox.tracks)
                    })
                }
            })
        })
        TransferUtils.normalizeGrooves(target.boxGraph, TransferUtils.createdBy(uuidMap, present))
        return importedAudioUnits
    }

    export const peekHasTimeline = (arrayBuffer: ArrayBuffer): boolean => {
        if (arrayBuffer.byteLength < 8) {return false}
        const header = new ByteArrayInput(arrayBuffer.slice(0, 8))
        if (header.readInt() !== PresetHeader.MAGIC_HEADER_OPEN) {return false}
        if (header.readInt() !== PresetHeader.FORMAT_VERSION) {return false}
        const sourceBoxGraph = new BoxGraph<BoxIO.TypeMap>(Option.wrap(BoxIO.create))
        const decoded = tryCatch(() => {
            PluginResolver.resolveOffline(arrayBuffer.slice(8))
            sourceBoxGraph.fromArrayBuffer(arrayBuffer.slice(8), false)
        })
        if (decoded.status === "failure") {return false}
        for (const box of sourceBoxGraph.boxes()) {
            if (isInstanceOf(box, TrackBox)) {return true}
        }
        return false
    }

    export const replaceAudioUnit = (arrayBuffer: ArrayBuffer, targetAudioUnitBox: AudioUnitBox, options?: {
        keepMIDIEffects?: boolean
        keepAudioEffects?: boolean
        keepTimeline?: boolean
    }): Attempt<void, string> => {
        console.debug("ReplaceAudioUnit with preset...")
        const skeleton = ProjectSkeleton.empty({
            createDefaultUser: false,
            createOutputMaximizer: false
        })
        const sourceBoxGraph = skeleton.boxGraph
        const targetBoxGraph = targetAudioUnitBox.graph
        sourceBoxGraph.beginTransaction()
        decode(arrayBuffer, skeleton)
        sourceBoxGraph.endTransaction()

        const sourceAudioUnitBox = skeleton.mandatoryBoxes.rootBox.audioUnits.pointerHub.incoming()
            .map(({box}) => asInstanceOf(box, AudioUnitBox))
            .find((box) => box.type.getValue() !== AudioUnitType.Output)
        if (isAbsent(sourceAudioUnitBox)) {
            return Attempts.err("Preset contains no valid audio unit. Please send the file to the developers.")
        }
        const sourceCaptureBox = sourceAudioUnitBox.capture.targetVertex.mapOr(({box}) => box.name, "")
        const targetCaptureBox = targetAudioUnitBox.capture.targetVertex.mapOr(({box}) => box.name, "")
        if (sourceCaptureBox !== targetCaptureBox) {
            return Attempts.err("Cannot replace incompatible instruments")
        }
        const replaceMIDIEffects = options?.keepMIDIEffects !== true
        const replaceAudioEffects = options?.keepAudioEffects !== true
        const replaceTimeline = options?.keepTimeline !== true

        console.debug("replaceMIDIEffects", replaceMIDIEffects)
        console.debug("replaceAudioEffects", replaceAudioEffects)
        console.debug("replaceTimeline", replaceTimeline)

        asDefined(targetAudioUnitBox.input.pointerHub.incoming().at(0)?.box, "Target has no input").delete()

        if (replaceMIDIEffects) {
            targetAudioUnitBox.midiEffects.pointerHub.incoming().forEach(({box}) => box.delete())
        } else {
            sourceBoxGraph.beginTransaction()
            sourceAudioUnitBox.midiEffects.pointerHub.incoming().forEach(({box}) => box.delete())
            sourceBoxGraph.endTransaction()
        }
        if (replaceAudioEffects) {
            targetAudioUnitBox.audioEffects.pointerHub.incoming().forEach(({box}) => box.delete())
        } else {
            sourceBoxGraph.beginTransaction()
            sourceAudioUnitBox.audioEffects.pointerHub.incoming().forEach(({box}) => box.delete())
            sourceBoxGraph.endTransaction()
        }

        const sourceHasTracks = sourceAudioUnitBox.tracks.pointerHub.incoming().length > 0
        if (sourceHasTracks && replaceTimeline) {
            targetAudioUnitBox.tracks.pointerHub.incoming().forEach(({box}) => box.delete())
        }

        // Capture boxes live on the target's AudioUnit already and must not be duplicated.
        // When the caller wants to keep the target's existing timeline, also exclude TrackBox
        // (and everything reached through it) so source tracks aren't copied in.
        const excludeBox = (box: Box) => {
            if (box.accept<BoxVisitor<boolean>>({
                visitCaptureMidiBox: (_box: CaptureMidiBox): boolean => true,
                visitCaptureAudioBox: (_box: CaptureAudioBox): boolean => true
            }) === true) {return true}
            if (!replaceTimeline && TransferUtils.excludeTimelinePredicate(box)) {return true}
            return false
        }

        type UUIDMapper = { source: UUID.Bytes, target: UUID.Bytes }
        const uuidMap = UUID.newSet<UUIDMapper>(({source}) => source)

        const dependencies = TransferUtils.withModulators(Array.from(sourceBoxGraph.dependenciesOf(sourceAudioUnitBox, {
            excludeBox,
            alwaysFollowMandatory: true,
            stopAtResources: true
        }).boxes))
        const keepsIdentity = (box: Box): boolean =>
            box instanceof AudioFileBox || box instanceof SoundfontFileBox || isModulatorBox(box) || isGrooveBox(box)
        uuidMap.addMany([
            {
                source: sourceAudioUnitBox.address.uuid,
                target: targetAudioUnitBox.address.uuid
            },
            ...dependencies
                .map(box => ({source: box.address.uuid, target: keepsIdentity(box) ? box.address.uuid : UUID.generate()}))
        ])
        // Identity-keeping boxes already in the target graph are shared, not copied
        const existingKeptUuids = UUID.newSet<UUID.Bytes>(uuid => uuid)
        dependencies.forEach((source: Box) => {
            if ((keepsIdentity(source) && targetBoxGraph.findBox(source.address.uuid).nonEmpty())
                || TransferUtils.isEntryOfExistingStack(source, targetBoxGraph)) {
                existingKeptUuids.add(source.address.uuid)
            }
        })
        PointerField.decodeWith({
            map: (pointer: PointerField, newAddress: Option<Address>): Option<Address> =>
                newAddress.flatMap(address => uuidMap.opt(address.uuid).match({
                    some: ({target}) => Option.wrap(address.moveTo(target)),
                    none: () => targetBoxGraph.findBox(address.uuid).nonEmpty()
                        ? Option.wrap(address)
                        : TransferUtils.mapRootPointer(pointer, targetBoxGraph)
                }))
        }, () => {
            dependencies
                .forEach((source: Box) => {
                    if (existingKeptUuids.hasKey(source.address.uuid)) {return}
                    const input = new ByteArrayInput(source.toArrayBuffer())
                    const key = source.name as keyof BoxIO.TypeMap
                    const uuid = uuidMap.get(source.address.uuid, "uuid mapping").target
                    targetBoxGraph.createBox(key, uuid, box => box.read(input))
                })
        })
        TransferUtils.normalizeGrooves(targetBoxGraph, TransferUtils.createdBy(uuidMap, uuid => existingKeptUuids.hasKey(uuid)))
        return Attempts.Ok
    }

    const readSourceUnit = (bytes: ArrayBufferLike): Attempt<AudioUnitBox, string> => {
        if (bytes.byteLength < 8) {return Attempts.err("Invalid preset header")}
        const headerInput = new ByteArrayInput(bytes.slice(0, 8))
        if (headerInput.readInt() !== PresetHeader.MAGIC_HEADER_OPEN) {
            return Attempts.err("Invalid preset header")
        }
        const version = headerInput.readInt()
        if (version !== PresetHeader.FORMAT_VERSION) {
            return Attempts.err(
                `Unsupported preset version ${version} (this build supports ${PresetHeader.FORMAT_VERSION}).`)
        }
        const sourceGraph = new BoxGraph<BoxIO.TypeMap>(Option.wrap(BoxIO.create))
        const loaded = tryCatch(() => {
            PluginResolver.resolveOffline(bytes.slice(8))
            sourceGraph.fromArrayBuffer(bytes.slice(8), false)
        })
        if (loaded.status === "failure") {
            return Attempts.err(`Failed to decode preset: ${String(loaded.error)}`)
        }
        DeviceMigration.migrate(sourceGraph)
        const sourceAudioUnit = sourceGraph.boxes()
            .filter(box => isInstanceOf(box, AudioUnitBox))
            .map(box => asInstanceOf(box, AudioUnitBox))
            .find(box => box.type.getValue() !== AudioUnitType.Output)
        return isAbsent(sourceAudioUnit) ? Attempts.err("Preset contains no audio unit") : Attempts.ok(sourceAudioUnit)
    }

    export const insertEffectChain = (
        bytes: ArrayBufferLike,
        targetField: Field<EffectPointerType>,
        insertIndex: int,
        kind: PresetHeader.ChainKind
    ): Attempt<void, string> => {
        const source = readSourceUnit(bytes)
        if (source.isFailure()) {return Attempts.err(source.failureReason())}
        const sourceAudioUnit = source.result()
        const sourceField = kind === PresetHeader.ChainKind.Audio
            ? sourceAudioUnit.audioEffects
            : sourceAudioUnit.midiEffects
        const effects = IndexedBox.collectIndexedBoxes(sourceField)
        if (effects.length === 0) {return Attempts.err("Preset contains no effects of the requested kind")}
        if (effects.length > 1) {
            // a chain preset arrives as one FX Bundler holding the chain
            IndexedBox.collectIndexedBoxes(targetField)
                .filter(box => box.index.getValue() >= insertIndex)
                .forEach(box => box.index.setValue(box.index.getValue() + 1))
            const graph = targetField.box.graph
            const chain: Field<EffectPointerType> = kind === PresetHeader.ChainKind.Audio
                ? AudioFxBundlerBox.create(graph, UUID.generate(), box => {
                    box.host.targetAddress = Option.wrap(targetField.address)
                    box.index.setValue(insertIndex)
                    box.label.setValue("FX Bundler")
                }).audioEffects
                : MidiFxBundlerBox.create(graph, UUID.generate(), box => {
                    box.host.targetAddress = Option.wrap(targetField.address)
                    box.index.setValue(insertIndex)
                    box.label.setValue("FX Bundler")
                }).midiEffects
            return insertEffects(sourceAudioUnit, effects, chain, 0, kind)
        }
        return insertEffects(sourceAudioUnit, effects, targetField, insertIndex, kind)
    }

    const insertEffects = (sourceAudioUnit: AudioUnitBox,
                           effects: ReadonlyArray<IndexedBox>,
                           targetField: Field<EffectPointerType>,
                           insertIndex: int,
                           kind: PresetHeader.ChainKind): Attempt<void, string> => {
        const targetFieldAddress = targetField.address
        const hostPointerType: Pointers = kind === PresetHeader.ChainKind.Audio
            ? Pointers.AudioEffectHost
            : Pointers.MIDIEffectHost
        const targetGraph = targetField.box.graph
        const count = effects.length
        const existing = IndexedBox.collectIndexedBoxes(targetField)
        for (let i = existing.length - 1; i >= 0; i--) {
            const box = existing[i]
            const current = box.index.getValue()
            if (current >= insertIndex) {
                box.index.setValue(current + count)
            }
        }
        const excludeBox = (box: Box): boolean =>
            TransferUtils.shouldExclude(box)
            || TransferUtils.excludeTimelinePredicate(box)
            || box instanceof AudioUnitBox
        const effectSet = new Set<Box>(effects)
        const dependencies = TransferUtils.withModulators([...effects, ...sourceAudioUnit.graph.dependenciesOf(effects, {
            alwaysFollowMandatory: true,
            stopAtResources: true,
            excludeBox
        }).boxes]).filter(box => !effectSet.has(box))
        const existingKeptUuids = UUID.newSet<UUID.Bytes>(uuid => uuid)
        dependencies.forEach(source => {
            if ((TransferUtils.keepsIdentity(source) && targetGraph.findBox(source.address.uuid).nonEmpty())
                || TransferUtils.isEntryOfExistingStack(source, targetGraph)) {
                existingKeptUuids.add(source.address.uuid)
            }
        })
        const uuidMap = UUID.newSet<TransferUtils.UUIDMapper>(({source}) => source)
        uuidMap.addMany([
            ...effects.map(box => ({source: box.address.uuid, target: UUID.generate()})),
            ...dependencies.map(box => ({
                source: box.address.uuid,
                target: TransferUtils.keepsIdentity(box) ? box.address.uuid : UUID.generate()
            }))
        ])
        PointerField.decodeWith({
            map: (pointer: PointerField, address: Option<Address>): Option<Address> => {
                // An INTERNAL target (a box inserted along with the chain) always re-targets to its copy —
                // checked FIRST, and including host pointers: an effect nested inside a composite entry is
                // hosted BY THAT ENTRY, and re-targeting it onto the destination chain would rip it out and
                // flatten the composite.
                const internal = address.flatMap(addr =>
                    uuidMap.opt(addr.uuid).map(({target}) => addr.moveTo(target)))
                if (internal.nonEmpty()) {return internal}
                // A host pointing OUTSIDE the inserted set is a chain ROOT: re-target it onto the destination.
                if (pointer.pointerType === hostPointerType) {
                    return Option.wrap(targetFieldAddress)
                }
                return address.flatMap(addr =>
                    targetGraph.findBox(addr.uuid).nonEmpty()
                        ? Option.wrap(addr)
                        : TransferUtils.mapRootPointer(pointer, targetGraph))
            }
        }, () => {
            effects.forEach((source, i) => {
                const input = new ByteArrayInput(source.toArrayBuffer())
                const uuid = uuidMap.get(source.address.uuid, "uuid mapping").target
                targetGraph.createBox(source.name as keyof BoxIO.TypeMap, uuid, box => {
                    box.read(input)
                    if (IndexedBox.isIndexedBox(box)) {box.index.setValue(insertIndex + i)}
                })
            })
            dependencies.forEach(source => {
                if (existingKeptUuids.hasKey(source.address.uuid)) {return}
                const input = new ByteArrayInput(source.toArrayBuffer())
                const uuid = uuidMap.get(source.address.uuid, "uuid mapping").target
                targetGraph.createBox(source.name as keyof BoxIO.TypeMap, uuid, box => box.read(input))
            })
        })
        TransferUtils.normalizeGrooves(targetGraph, TransferUtils.createdBy(uuidMap, uuid => existingKeptUuids.hasKey(uuid)))
        return Attempts.Ok
    }

    // the preset's instrument, or its only effect of the requested kind
    export const readDevice = (bytes: ArrayBufferLike, kind: "instrument" | "audio-effect" | "midi-effect"): Option<Box> => {
        const source = readSourceUnit(bytes)
        if (source.isFailure()) {return Option.None}
        const {input, audioEffects, midiEffects} = source.result()
        if (kind === "instrument") {return Option.wrap(input.pointerHub.incoming().at(0)?.box)}
        const effects = IndexedBox.collectIndexedBoxes(kind === "audio-effect" ? audioEffects : midiEffects)
        return effects.length === 1 ? Option.wrap(effects[0]) : Option.None
    }

    // only the instrument travels: the layer keeps its strip and chains
    export const replaceLayerInstrument = (bytes: ArrayBufferLike, cellBox: InstrumentCompositeCellBox): Attempt<void, string> => {
        const source = readSourceUnit(bytes)
        if (source.isFailure()) {return Attempts.err(source.failureReason())}
        const sourceAudioUnit = source.result()
        const instrument = sourceAudioUnit.input.pointerHub.incoming().at(0)?.box
        if (isAbsent(instrument) || instrument.tags.deviceType !== "instrument") {
            return Attempts.err("Preset contains no instrument")
        }
        const factoryKey = InstrumentFactories.keyOfBox(instrument)
        const fits = isDefined(factoryKey)
            ? InstrumentFactories.fitsCell(cellBox, InstrumentFactories.Named[factoryKey])
            // an added plugin that plays notes fits every cell
            : PluginDeviceKey.ofBox(instrument).nonEmpty() && instrument.tags.content !== "audio"
        if (!fits) {
            return Attempts.err(`${instrument.name} cannot be used here`)
        }
        const targetGraph = cellBox.graph
        const targetFieldAddress = cellBox.instrument.address
        const dependencies = TransferUtils.deviceDependencies(instrument)
        const uuidMap = TransferUtils.mapUuids([instrument, ...dependencies])
        const fresh = dependencies.filter(source =>
            (!TransferUtils.keepsIdentity(source) || targetGraph.findBox(source.address.uuid).isEmpty())
            && !TransferUtils.isEntryOfExistingStack(source, targetGraph))
        cellBox.instrument.pointerHub.incoming().forEach(({box}) => box.delete())
        const present = TransferUtils.presentIn(uuidMap, targetGraph)
        PointerField.decodeWith({
            map: (pointer: PointerField, address: Option<Address>): Option<Address> => {
                const internal = address.flatMap(addr =>
                    uuidMap.opt(addr.uuid).map(({target}) => addr.moveTo(target)))
                if (internal.nonEmpty()) {return internal}
                if (pointer.pointerType === Pointers.InstrumentHost) {
                    return Option.wrap(targetFieldAddress)
                }
                return address.flatMap(addr =>
                    targetGraph.findBox(addr.uuid).nonEmpty()
                        ? Option.wrap(addr)
                        : TransferUtils.mapRootPointer(pointer, targetGraph))
            }
        }, () => TransferUtils.cloneBoxes([instrument, ...fresh], uuidMap, targetGraph))
        TransferUtils.normalizeGrooves(targetGraph, TransferUtils.createdBy(uuidMap, present))
        return Attempts.Ok
    }
}