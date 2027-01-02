import {
    Arrays, asDefined, int, isDefined, Notifier, Observer, Option, RuntimeNotifier, Selection, Subscription, unitValue
} from "@opendaw/lib-std"
import {Dragging} from "@opendaw/lib-dom"
import {ppqn, RegionCollection} from "@opendaw/lib-dsp"
import {
    AnyLoopableRegionBoxAdapter, AnyRegionBoxAdapter, AudioUnitGroups, TrackBoxAdapter, TrackType
} from "@opendaw/studio-adapters"
import {Project, RegionModifyStrategy} from "@opendaw/studio-core"
import {Snapping} from "@/ui/timeline/Snapping.ts"
import type {TracksManager} from "@/ui/timeline/tracks/audio-unit/TracksManager.ts"
import {RegionModifier} from "@/ui/timeline/tracks/audio-unit/regions/RegionModifier"
import {TrackGrouping} from "@/ui/timeline/tracks/audio-unit/TrackGrouping"
import {ListedTracks} from "@/ui/timeline/tracks/audio-unit/ListedTracks.ts"

class SelectedModifyStrategy implements RegionModifyStrategy {
    readonly #tool: RegionMoveModifier

    constructor(tool: RegionMoveModifier) {this.#tool = tool}

    translateTrackIndex(index: int): int {return index - this.#tool.deltaIndex}
    readPosition(region: AnyRegionBoxAdapter): ppqn {return region.position + this.#tool.deltaPosition}
    readComplete(region: AnyRegionBoxAdapter): ppqn {return region.resolveComplete(this.readPosition(region))}
    readLoopDuration(region: AnyLoopableRegionBoxAdapter): ppqn {return region.resolveLoopDuration(this.readPosition(region))}
    readMirror(region: AnyRegionBoxAdapter): boolean {
        return region.canMirror && (this.#tool.copy ? this.#tool.mirroredCopy : region.isMirrowed)
    }
    readLoopOffset(region: AnyLoopableRegionBoxAdapter): ppqn {return region.loopOffset}
    iterateRange<R extends AnyRegionBoxAdapter>(regions: RegionCollection<R>, from: ppqn, to: ppqn): Iterable<R> {
        return regions.iterateRange(from - this.#tool.deltaPosition, to - this.#tool.deltaPosition)
    }
}

class UnselectedStrategy implements RegionModifyStrategy {
    readonly #tool: RegionMoveModifier

    constructor(tool: RegionMoveModifier) {this.#tool = tool}

    translateTrackIndex(index: int): int {return index}
    readPosition(region: AnyRegionBoxAdapter): ppqn {return region.position}
    readComplete(region: AnyRegionBoxAdapter): ppqn {return region.resolveComplete(this.readPosition(region))}
    readLoopDuration(region: AnyLoopableRegionBoxAdapter): ppqn {
        return region.resolveLoopDuration(this.readPosition(region))
    }
    readMirror(region: AnyRegionBoxAdapter): boolean {
        return region.canMirror && (region.isMirrowed || (region.isSelected && this.#tool.mirroredCopy))
    }
    readLoopOffset(region: AnyLoopableRegionBoxAdapter): ppqn {
        return region.loopOffset
    }
    iterateRange<R extends AnyRegionBoxAdapter>(regions: RegionCollection<R>, from: ppqn, to: ppqn): Iterable<R> {
        return regions.iterateRange(from, to)
    }
}

type Construct = Readonly<{
    element: Element
    snapping: Snapping
    pointerPulse: ppqn
    pointerIndex: int
    reference: AnyRegionBoxAdapter
}>

export class RegionMoveModifier implements RegionModifier {
    static create(trackManager: TracksManager, selection: Selection<AnyRegionBoxAdapter>, construct: Construct): Option<RegionMoveModifier> {
        if (selection.selected().some(adapter => adapter.trackBoxAdapter.mapOr(track => track.listIndex < 0, false))) {
            RuntimeNotifier.notify({message: "Expand selected tracks before moving regions.", icon: "Info"})
            return Option.None
        }
        return selection.isEmpty()
            ? Option.None
            : Option.wrap(new RegionMoveModifier(trackManager, selection, construct))
    }

    readonly #manager: TracksManager
    readonly #project: Project
    readonly #selection: Selection<AnyRegionBoxAdapter>
    readonly #element: Element
    readonly #snapping: Snapping
    readonly #pointerPulse: ppqn
    readonly #pointerIndex: int
    readonly #reference: AnyRegionBoxAdapter

    readonly #selectedModifyStrategy: RegionModifyStrategy
    readonly #unselectedModifyStrategy: RegionModifyStrategy
    readonly #notifier: Notifier<RegionMoveModifier>

    #copy: boolean
    #mirroredCopy: boolean
    #newTrack: boolean
    #deltaIndex: int
    #deltaPosition: ppqn

    private constructor(trackManager: TracksManager,
                        selection: Selection<AnyRegionBoxAdapter>,
                        {element, snapping, pointerPulse, pointerIndex, reference}: Construct) {
        this.#manager = trackManager
        this.#project = trackManager.service.project
        this.#selection = selection
        this.#element = element
        this.#snapping = snapping
        this.#pointerPulse = pointerPulse
        this.#pointerIndex = pointerIndex
        this.#reference = reference

        this.#selectedModifyStrategy = new SelectedModifyStrategy(this)
        this.#unselectedModifyStrategy = new UnselectedStrategy(this)
        this.#notifier = new Notifier<RegionMoveModifier>()

        this.#copy = false
        this.#mirroredCopy = false
        this.#newTrack = false
        this.#deltaIndex = 0
        this.#deltaPosition = 0
    }

    get copy(): boolean {return this.#copy}
    get mirroredCopy(): boolean {return this.#mirroredCopy && this.#copy}
    get deltaIndex(): int {return this.#deltaIndex}
    get deltaPosition(): ppqn {return this.#deltaPosition}
    get newTrack(): boolean {return this.#newTrack}
    get selection(): Selection<AnyRegionBoxAdapter> {return this.#selection}

    subscribe(observer: Observer<RegionMoveModifier>): Subscription {return this.#notifier.subscribe(observer)}

    showOrigin(): boolean {return this.#copy}
    previewOpacity(): unitValue {return this.#deltaIndex === 0 && this.#deltaPosition === 0 ? 1.0 : 0.5}
    selectedModifyStrategy(): RegionModifyStrategy {return this.#selectedModifyStrategy}
    unselectedModifyStrategy(): RegionModifyStrategy {return this.#unselectedModifyStrategy}

    update({clientX, clientY, altKey, ctrlKey, shiftKey}: Dragging.Event): void {
        const listed = this.#listedRegions()
        if (listed.length === 0) {return}
        const clientRect = this.#element.getBoundingClientRect()
        const indices = listed.map(([, index]) => index)
        const numTracks = this.#manager.numTracks()
        const canCreateTrack = this.#canCreateTrack(listed)
        const deltaIndex: int = altKey ? 0 : ListedTracks.clampDelta(
            this.#manager.globalToIndex(clientY) - this.#pointerIndex,
            indices, canCreateTrack ? numTracks : numTracks - 1)
        const newTrack = canCreateTrack && indices[0] + deltaIndex === numTracks
        const unsnapped = shiftKey && !ctrlKey
        const deltaPosition: int = listed.reduce((delta, [adapter]) =>
            Math.max(delta, -adapter.position), this.#snapping
            .computeDelta(this.#pointerPulse, clientX - clientRect.left, this.#reference.position, unsnapped))
        let change = this.#moveTo(deltaIndex, deltaPosition, newTrack)
        if (this.#copy !== ctrlKey) {
            this.#copy = ctrlKey
            change = true
        }
        if (this.#mirroredCopy !== shiftKey) {
            this.#mirroredCopy = shiftKey
            change = true
        }
        if (change) {
            this.#dispatchChange()
            this.#notifier.notify(this)
        }
    }

    rest(): void {
        if (this.#moveTo(0, 0, false)) {
            this.#dispatchChange()
            this.#notifier.notify(this)
        }
    }

    approve(): void {
        if (this.#selection.selected().some(adapter => adapter.trackBoxAdapter.mapOr(track => track.listIndex < 0, false))) {
            this.cancel()
            RuntimeNotifier.notify({message: "Expand selected tracks before moving regions.", icon: "Info"})
            return
        }
        if (this.#deltaIndex === 0 && this.#deltaPosition === 0) {
            if (this.#copy) {this.#dispatchChange()} // reset visuals
            return
        }
        if (this.#newTrack) {
            this.#approveOnNewTrack()
            return
        }
        const targets = new Map<AnyRegionBoxAdapter, TrackBoxAdapter>()
        for (const [adapter, index] of this.#listedRegions()) {
            const target = this.#manager.getByIndex(index + this.#deltaIndex)
            if (target.isEmpty()) {
                this.cancel()
                return
            }
            targets.set(adapter, target.unwrap().trackBoxAdapter)
        }
        if (targets.size === 0) {return}
        const adapters: ReadonlyArray<AnyRegionBoxAdapter> = Array.from(targets.keys())
        const targetOf = (adapter: AnyRegionBoxAdapter): TrackBoxAdapter => asDefined(targets.get(adapter), "target")
        if (!adapters.every(adapter => targetOf(adapter).accepts(adapter))) {
            this.cancel()
            RuntimeNotifier.notify({message: "Cannot move region to different track type.", icon: "Info"})
            return
        }
        const modifiedTracks: ReadonlyArray<TrackBoxAdapter> = Arrays.removeDuplicates(Array.from(targets.values()))
        this.#project.overlapResolver.apply(modifiedTracks, adapters, this, this.#deltaIndex, (trackResolver) => {
            if (this.#copy) {
                const copies: ReadonlyArray<AnyRegionBoxAdapter> = adapters.map(original => {
                    const targetTrack = trackResolver(original, targetOf(original))
                    return original.copyTo({
                        position: original.position + this.#deltaPosition,
                        target: targetTrack.box.regions,
                        consolidate: !this.#mirroredCopy
                    })
                })
                this.#selection.deselectAll()
                this.#selection.select(...copies)
            } else {
                if (this.#deltaIndex !== 0) {
                    adapters.forEach(adapter => {
                        const targetTrack = trackResolver(adapter, targetOf(adapter))
                        adapter.box.regions.refer(targetTrack.box.regions)
                    })
                }
                adapters.forEach((adapter) => adapter.position += this.#deltaPosition)
            }
        })
    }

    cancel(): void {this.#dispatchChange()}

    toString(): string {
        return `RegionMoveModifier{deltaIndex: ${this.#deltaIndex}, deltaPosition: ${this.#deltaPosition}, copy: ${this.#copy}, mirroredCopy: ${this.#mirroredCopy}}`
    }

    #moveTo(deltaIndex: int, deltaPosition: ppqn, newTrack: boolean): boolean {
        if (this.#deltaIndex === deltaIndex && this.#deltaPosition === deltaPosition && this.#newTrack === newTrack) {
            return false
        }
        if (this.#deltaIndex !== deltaIndex) {this.#dispatchShiftedTrackChange(this.#deltaIndex)} // removes old preview
        this.#deltaIndex = deltaIndex
        this.#deltaPosition = deltaPosition
        this.#newTrack = newTrack
        return true
    }

    #canCreateTrack(listed: ReadonlyArray<[AnyRegionBoxAdapter, int]>): boolean {
        const [[first, firstIndex]] = listed
        if (!listed.every(([, index]) => index === firstIndex)) {return false}
        return first.trackBoxAdapter.mapOr(({type, box, optAudioUnit}) =>
            (type === TrackType.Notes || type === TrackType.Audio)
            && optAudioUnit.nonEmpty() && box.target.targetVertex.map(vertex => vertex.box).equals(optAudioUnit), false)
    }

    #approveOnNewTrack(): void {
        const adapters = this.#listedRegions().map(([adapter]) => adapter)
        const {type, audioUnit} = asDefined(adapters.at(0), "adapter").trackBoxAdapter.unwrap("track")
        const {api, editing, grouping, userEditingManager} = this.#project
        editing.modify(() => {
            const [unit] = grouping.duplicate([audioUnit], {excludeTimeline: true})
            if (!isDefined(unit)) {return}
            grouping.move([unit], AudioUnitGroups.parent(audioUnit).unwrapOrUndefined())
            const {regions} = type === TrackType.Audio ? api.createAudioTrack(unit) : api.createNoteTrack(unit)
            if (this.#copy) {
                const copies = adapters.map(original => original.copyTo({
                    position: original.position + this.#deltaPosition,
                    target: regions,
                    consolidate: !this.#mirroredCopy
                }))
                this.#selection.deselectAll()
                this.#selection.select(...copies)
            } else {
                adapters.forEach(adapter => {
                    adapter.box.regions.refer(regions)
                    adapter.position += this.#deltaPosition
                })
            }
            userEditingManager.audioUnit.edit(unit.editing)
            TrackGrouping.selectTracks(this.#project, [unit])
        })
    }

    #listedRegions(): ReadonlyArray<[AnyRegionBoxAdapter, int]> {
        return ListedTracks.withIndices(this.#manager, this.#selection.selected(), adapter => adapter.trackBoxAdapter)
    }

    #dispatchChange(): void {
        this.#dispatchSameTrackChange()
        if (this.#deltaIndex !== 0) {
            this.#dispatchShiftedTrackChange(this.#deltaIndex)
        }
    }

    #dispatchSameTrackChange(): void {
        this.#selection.selected().forEach(({trackBoxAdapter}) =>
            trackBoxAdapter.ifSome(adapter => {if (adapter.listIndex >= 0) {adapter.regions.dispatchChange()}}))
    }

    #dispatchShiftedTrackChange(deltaIndex: int): void {
        this.#selection.selected().forEach(({trackBoxAdapter}) =>
            trackBoxAdapter.ifSome(adapter => {
                if (adapter.listIndex < 0) {return}
                this.#manager.getByIndex(adapter.listIndex + deltaIndex).ifSome(track => track.trackBoxAdapter.regions.dispatchChange())
            }))
    }
}