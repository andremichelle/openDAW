import {TrackHeightDefaults} from "../TrackHeightDefaults"
import {Class, int, isInstanceOf, Option, quantizeCeil, quantizeFloor, SortedSet, Terminable, unitValue, UUID} from "@opendaw/lib-std"
import {Interpolation, ppqn, PPQN} from "@opendaw/lib-dsp"
import {Address, Box, BoxGraph} from "@opendaw/lib-box"
import {TrackBox, ValueEventBox, ValueEventCollectionBox, ValueRegionBox} from "@opendaw/studio-boxes"
import {
    AutomatableParameterFieldAdapter,
    ColorCodes,
    InterpolationFieldAdapter,
    ParameterFieldAdapters,
    ParameterWriteEvent,
    TrackBoxAdapter,
    TrackType,
    ValueEventCollectionBoxAdapter
} from "@opendaw/studio-adapters"
import {Project} from "../project"
import {RegionClipResolver} from "../ui"

export namespace RecordAutomation {
    type RecordingState = {
        adapter: AutomatableParameterFieldAdapter
        trackBoxAdapter: TrackBoxAdapter
        regionBox: ValueRegionBox
        collectionBox: ValueEventCollectionBox
        startPosition: ppqn
        floating: boolean
        lastValue: unitValue
        lastRelativePosition: ppqn
        lastEventBox: ValueEventBox
        lastWriteTime: number
    }

    const Epsilon = 0.01
    const HoldMillis = 100 // a longer pause held the value, the next write is a step

    type RecorderContext = {
        project: Project
    }

    const findOrCreateTrack = (
        {project}: RecorderContext,
        adapter: AutomatableParameterFieldAdapter
    ): Option<TrackBoxAdapter> => {
        const tracksOpt = adapter.optTracks()
        if (tracksOpt.isEmpty()) {
            console.warn(`Cannot record automation: no lane owner for '${adapter.name}' (${adapter.address})`)
            return Option.None
        }
        const tracks = tracksOpt.unwrap()
        const existing = tracks.controls(adapter.field)
        if (existing.nonEmpty()) {return existing}
        // The new lane only joins its collection on commit, so take the adapter straight from the box.
        return Option.wrap(project.boxAdapters
            .adapterFor(TrackHeightDefaults.apply(project.userEditingManager.viewStates, tracks.create(TrackType.Value, adapter.field)), TrackBoxAdapter))
    }

    const findCurrent = <B extends Box>(boxGraph: BoxGraph, box: Box, clazz: Class<B>): Option<B> =>
        boxGraph.findBox(box.address.uuid).flatMap(found => isInstanceOf(found, clazz) ? Option.wrap(found) : Option.None)

    // Undo restores a deleted take as new instances under the same uuids (1174), a take gone for good ends its recording.
    const resolve = (
        {boxGraph, boxAdapters}: Project,
        activeRecordings: SortedSet<Address, RecordingState>,
        state: RecordingState
    ): Option<RecordingState> => {
        if (state.regionBox.isAttached()) {return Option.wrap(state)}
        const regionBox = findCurrent(boxGraph, state.regionBox, ValueRegionBox)
        const collectionBox = findCurrent(boxGraph, state.collectionBox, ValueEventCollectionBox)
        const lastEventBox = findCurrent(boxGraph, state.lastEventBox, ValueEventBox)
        const trackBox = regionBox.flatMap(box => box.regions.targetVertex)
            .flatMap(vertex => isInstanceOf(vertex.box, TrackBox) ? Option.wrap(vertex.box) : Option.None)
        if (regionBox.isEmpty() || collectionBox.isEmpty() || lastEventBox.isEmpty() || trackBox.isEmpty()) {
            activeRecordings.removeByKey(state.adapter.address)
            return Option.None
        }
        state.regionBox = regionBox.unwrap()
        state.collectionBox = collectionBox.unwrap()
        state.lastEventBox = lastEventBox.unwrap()
        state.trackBoxAdapter = boxAdapters.adapterFor(trackBox.unwrap(), TrackBoxAdapter)
        return Option.wrap(state)
    }

    const createRegion = (
        {project}: RecorderContext,
        trackBoxAdapter: TrackBoxAdapter,
        adapter: AutomatableParameterFieldAdapter,
        startPos: ppqn,
        previousUnitValue: unitValue,
        value: unitValue,
        floating: boolean
    ): RecordingState => {
        const {boxGraph} = project
        const trackBox = trackBoxAdapter.box
        project.selection.deselect(
            ...trackBoxAdapter.regions.collection.asArray()
                .filter(region => region.isSelected)
                .map(region => region.box))
        RegionClipResolver.fromRange(trackBoxAdapter, startPos, startPos + PPQN.SemiQuaver)()
        const collectionBox = ValueEventCollectionBox.create(boxGraph, UUID.generate())
        const regionBox = ValueRegionBox.create(boxGraph, UUID.generate(), box => {
            box.position.setValue(startPos)
            box.duration.setValue(PPQN.SemiQuaver)
            box.loopDuration.setValue(PPQN.SemiQuaver)
            box.hue.setValue(ColorCodes.forTrackType(TrackType.Value))
            box.events.refer(collectionBox.owners)
            box.regions.refer(trackBox.regions)
        })
        project.selection.select(regionBox)
        const interpolation = floating ? Interpolation.Linear : Interpolation.None
        let lastEventBox: ValueEventBox
        if (previousUnitValue !== value) {
            ValueEventBox.create(boxGraph, UUID.generate(), box => {
                box.position.setValue(0)
                box.value.setValue(previousUnitValue)
                box.events.refer(collectionBox.events)
            })
            lastEventBox = ValueEventBox.create(boxGraph, UUID.generate(), box => {
                box.position.setValue(0)
                box.index.setValue(1)
                box.value.setValue(value)
                box.events.refer(collectionBox.events)
            })
            InterpolationFieldAdapter.write(lastEventBox.interpolation, interpolation)
        } else {
            lastEventBox = ValueEventBox.create(boxGraph, UUID.generate(), box => {
                box.position.setValue(0)
                box.value.setValue(value)
                box.events.refer(collectionBox.events)
            })
            InterpolationFieldAdapter.write(lastEventBox.interpolation, interpolation)
        }
        return {
            adapter, trackBoxAdapter, regionBox, collectionBox,
            startPosition: startPos, floating, lastValue: value,
            lastRelativePosition: 0, lastEventBox, lastWriteTime: performance.now()
        }
    }

    const simplifyRecordedEvents = ({boxAdapters}: Project, state: RecordingState): void => {
        if (!state.floating) {return}
        const adapter = boxAdapters.adapterFor(state.collectionBox, ValueEventCollectionBoxAdapter)
        const events = [...adapter.events.asArray()]
        const anchored = (index: int): boolean =>
            events[index].interpolation.type !== "linear"
            || events[index].position === events[index - 1].position
            || events[index].position === events[index + 1].position
        const drop: typeof events = []
        const simplify = (from: int, to: int): void => {
            if (to - from < 2) {return}
            const a = events[from]
            const b = events[to]
            const span = b.position - a.position
            const worst = events.slice(from + 1, to).reduce((worst, event, offset) => {
                const index = from + 1 + offset
                const expected = a.value + (event.position - a.position) / span * (b.value - a.value)
                const error = anchored(index) ? Infinity : Math.abs(event.value - expected)
                return error > worst.error ? {index, error} : worst
            }, {index: -1, error: Epsilon})
            if (worst.index === -1) {
                drop.push(...events.slice(from + 1, to))
            } else {
                simplify(from, worst.index)
                simplify(worst.index, to)
            }
        }
        simplify(0, events.length - 1)
        drop.forEach(event => {
            adapter.events.remove(event)
            event.box.delete()
        })
    }

    const handleWriteUpdate = (
        {boxGraph}: Project,
        state: RecordingState,
        position: ppqn,
        value: unitValue
    ): void => {
        if (position < state.startPosition) {return}
        const relativePosition = Math.trunc(position - state.startPosition)
        if (relativePosition < state.lastRelativePosition) {return}
        const now = performance.now()
        const held = now - state.lastWriteTime > HoldMillis
        state.lastWriteTime = now
        if (relativePosition === state.lastRelativePosition) {
            state.lastEventBox.value.setValue(value)
            state.lastValue = value
        } else {
            const interpolation = state.floating ? Interpolation.Linear : Interpolation.None
            const step = state.floating && held && state.lastValue !== value
            if (step) {
                ValueEventBox.create(boxGraph, UUID.generate(), box => {
                    box.position.setValue(relativePosition)
                    box.value.setValue(state.lastValue)
                    box.events.refer(state.collectionBox.events)
                })
            }
            state.lastEventBox = ValueEventBox.create(boxGraph, UUID.generate(), box => {
                box.position.setValue(relativePosition)
                box.index.setValue(step ? 1 : 0)
                box.value.setValue(value)
                box.events.refer(state.collectionBox.events)
            })
            InterpolationFieldAdapter.write(state.lastEventBox.interpolation, interpolation)
            state.lastValue = value
            state.lastRelativePosition = relativePosition
        }
    }

    const finalizeState = (project: Project, state: RecordingState, finalPosition: ppqn): void => {
        const {boxGraph} = project
        if (!state.regionBox.isAttached()) {return}
        const finalDuration = Math.max(0,
            quantizeCeil(finalPosition - state.startPosition, PPQN.SemiQuaver))
        if (finalDuration <= 0) {
            state.regionBox.delete()
            return
        }
        const oldDuration = state.regionBox.duration.getValue()
        if (finalDuration > oldDuration) {
            RegionClipResolver.fromRange(
                state.trackBoxAdapter,
                state.startPosition + oldDuration,
                state.startPosition + finalDuration)()
        }
        if (finalDuration > state.lastRelativePosition) {
            ValueEventBox.create(boxGraph, UUID.generate(), box => {
                box.position.setValue(finalDuration)
                box.value.setValue(state.lastValue)
                box.events.refer(state.collectionBox.events)
            })
        }
        state.regionBox.duration.setValue(finalDuration)
        state.regionBox.loopDuration.setValue(finalDuration)
        simplifyRecordedEvents(project, state)
    }

    const updateRegionDurations = (
        project: Project,
        activeRecordings: SortedSet<Address, RecordingState>,
        currentPosition: ppqn,
        loopEnabled: boolean,
        loopTo: ppqn
    ): void => {
        const editing = project.recordingSession.editing
        const durationOf = (state: RecordingState): ppqn => Math.max(PPQN.SemiQuaver,
            quantizeCeil(Math.min(loopEnabled ? loopTo - state.startPosition : Infinity,
                currentPosition - state.startPosition), PPQN.SemiQuaver))
        const changed = activeRecordings.values().filter(state =>
            state.regionBox.isAttached() && durationOf(state) !== state.regionBox.duration.getValue())
        if (changed.length === 0) {return}
        editing.modify(() => {
            for (const state of changed) {
                const oldDuration = state.regionBox.duration.getValue()
                const newDuration = durationOf(state)
                if (newDuration > oldDuration) {
                    RegionClipResolver.fromRange(
                        state.trackBoxAdapter,
                        state.startPosition + oldDuration,
                        state.startPosition + newDuration)()
                }
                state.regionBox.duration.setValue(newDuration)
                state.regionBox.loopDuration.setValue(newDuration)
            }
        }, false)
    }

    const handleLoopWrap = (
        project: Project,
        ctx: RecorderContext,
        activeRecordings: SortedSet<Address, RecordingState>,
        loopFrom: ppqn,
        loopTo: ppqn
    ): void => {
        const {boxGraph} = project
        const editing = project.recordingSession.editing
        editing.modify(() => {
            const snapshot = [...activeRecordings.values()]
            for (const state of snapshot) {
                if (!state.regionBox.isAttached()) {continue}
                const finalDuration = Math.max(PPQN.SemiQuaver,
                    quantizeCeil(loopTo - state.startPosition, PPQN.SemiQuaver))
                const oldDuration = state.regionBox.duration.getValue()
                if (finalDuration > oldDuration) {
                    RegionClipResolver.fromRange(
                        state.trackBoxAdapter,
                        state.startPosition + oldDuration,
                        state.startPosition + finalDuration)()
                }
                if (finalDuration > state.lastRelativePosition) {
                    ValueEventBox.create(boxGraph, UUID.generate(), box => {
                        box.position.setValue(finalDuration)
                        box.value.setValue(state.lastValue)
                        box.events.refer(state.collectionBox.events)
                    })
                }
                state.regionBox.duration.setValue(finalDuration)
                state.regionBox.loopDuration.setValue(finalDuration)
                simplifyRecordedEvents(project, state)
                project.selection.deselect(state.regionBox)
                const newStartPos = quantizeFloor(loopFrom, PPQN.SemiQuaver)
                const newState = createRegion(
                    ctx, state.trackBoxAdapter, state.adapter, newStartPos,
                    state.lastValue, state.lastValue, state.floating)
                activeRecordings.removeByKey(state.adapter.address)
                activeRecordings.add(newState)
            }
        }, false)
    }

    export const start = (project: Project): Terminable => {
        const {engine, parameterFieldAdapters, timelineBox} = project
        const editing = project.recordingSession.editing
        const ctx: RecorderContext = {project}
        const activeRecordings: SortedSet<Address, RecordingState> =
            Address.newSet<RecordingState>(state => state.adapter.address)
        let lastPosition: ppqn = engine.position.getValue()
        // a write that takes effect later opens its take at the bar it was made in, or where the last region ends
        const deferredStart = (track: TrackBoxAdapter, position: ppqn): ppqn => track.regions.collection.asArray()
            .reduce((start, region) => region.complete <= position ? Math.max(start, region.complete) : start,
                project.timelineBoxAdapter.signatureTrack.floorToBar(position))
        // Latch: any write while recording opens the take, and only the transport (or a loop wrap) ever closes
        // it. The producer stays out of it, so a knob, a MIDI controller and a checkbox all record alike.
        const handleWrite = ({adapter, previousUnitValue, position: writtenAt}: ParameterWriteEvent): void => {
            if (!engine.isRecording.getValue()) {return}
            const position = engine.position.getValue()
            const at = Math.max(position, writtenAt.unwrapOrElse(position))
            const value = adapter.getUnitValue()
            const existingState = activeRecordings.opt(adapter.address)
                .flatMap(state => resolve(project, activeRecordings, state))
            if (existingState.isEmpty()) {
                editing.modify(() => {
                    const trackOpt = findOrCreateTrack(ctx, adapter)
                    if (trackOpt.isEmpty()) {return}
                    const deferred = at > position
                    const startPos = deferred ? deferredStart(trackOpt.unwrap(), position) : quantizeFloor(position, PPQN.SemiQuaver)
                    const floating = adapter.valueMapping.floating()
                    const state = createRegion(ctx, trackOpt.unwrap(), adapter, startPos, previousUnitValue,
                        deferred ? previousUnitValue : value, floating)
                    if (deferred) {handleWriteUpdate(project, state, at, value)}
                    activeRecordings.add(state)
                })
            } else {
                editing.modify(() => handleWriteUpdate(project, existingState.unwrap(), at, value), false)
            }
        }
        const handlePosition = (): void => {
            if (!engine.isRecording.getValue()) {return}
            if (activeRecordings.size() === 0) {return}
            for (const state of [...activeRecordings.values()]) {resolve(project, activeRecordings, state)}
            const currentPosition = engine.position.getValue()
            const loopEnabled = timelineBox.loopArea.enabled.getValue()
            const loopFrom = timelineBox.loopArea.from.getValue()
            const loopTo = timelineBox.loopArea.to.getValue()
            if (loopEnabled && currentPosition < lastPosition) {
                handleLoopWrap(project, ctx, activeRecordings, loopFrom, loopTo)
            }
            lastPosition = currentPosition
            updateRegionDurations(project, activeRecordings, currentPosition, loopEnabled, loopTo)
        }
        const handleTermination = (): void => {
            if (activeRecordings.size() === 0) {return}
            const finalPosition = engine.position.getValue()
            editing.modify(() => {
                for (const state of [...activeRecordings.values()]) {
                    resolve(project, activeRecordings, state)
                        .ifSome(current => finalizeState(project, current, finalPosition))
                }
            })
        }
        return Terminable.many(
            parameterFieldAdapters.subscribeWrites(handleWrite),
            engine.position.subscribe(handlePosition),
            Terminable.create(handleTermination))
    }

}
