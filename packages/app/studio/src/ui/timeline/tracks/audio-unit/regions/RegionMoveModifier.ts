import {
    Arrays, asDefined, asInstanceOf, int, isDefined, Notifier, Observer, Option, RuntimeNotifier, Selection, Subscription, unitValue
} from "@opendaw/lib-std"
import {Dragging} from "@opendaw/lib-dom"
import {ppqn, RegionCollection} from "@opendaw/lib-dsp"
import {
    AnyLoopableRegionBoxAdapter, AnyRegionBoxAdapter, TrackBoxAdapter, TrackType
} from "@opendaw/studio-adapters"
import {TrackBox} from "@opendaw/studio-boxes"
import {Project, RegionModifyStrategy, StudioPreferences} from "@opendaw/studio-core"
import {Snapping} from "@/ui/timeline/Snapping.ts"
import type {TracksManager} from "@/ui/timeline/tracks/audio-unit/TracksManager.ts"
import {RegionModifier} from "@/ui/timeline/tracks/audio-unit/regions/RegionModifier"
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
    get moved(): boolean {return this.#deltaIndex !== 0 || this.#deltaPosition !== 0}
    get selection(): Selection<AnyRegionBoxAdapter> {return this.#selection}

    subscribe(observer: Observer<RegionMoveModifier>): Subscription {return this.#notifier.subscribe(observer)}

    showOrigin(): boolean {return this.#copy}
    previewOpacity(): unitValue {return this.moved ? 0.5 : 1.0}
    selectedModifyStrategy(): RegionModifyStrategy {return this.#selectedModifyStrategy}
    unselectedModifyStrategy(): RegionModifyStrategy {return this.#unselectedModifyStrategy}

    update({clientX, clientY, altKey, ctrlKey, shiftKey}: Dragging.Event): void {
        const listed = this.#listedRegions()
        if (listed.length === 0) {return}
        const clientRect = this.#element.getBoundingClientRect()
        const indices = listed.map(([, index]) => index)
        const numTracks = this.#manager.numTracks()
        const canCreateTrack = this.#canCreateTrack(listed)
        const snapOnShift = StudioPreferences.settings.editing["snap-bypass-key"] === "shift"
        const unsnapped = snapOnShift ? shiftKey : ctrlKey
        // with Alt, Ctrl makes the copy mirrored instead of locking the track
        const lockTrack = snapOnShift ? ctrlKey && !altKey : shiftKey
        const deltaIndex: int = lockTrack ? 0 : ListedTracks.clampDelta(
            this.#manager.globalToIndex(clientY) - this.#pointerIndex, indices, canCreateTrack ? numTracks : numTracks - 1)
        const newTrack = canCreateTrack && indices[0] + deltaIndex === numTracks
        const deltaPosition: int = listed.reduce((delta, [adapter]) =>
            Math.max(delta, -adapter.position), this.#snapping
            .computeDelta(this.#pointerPulse, clientX - clientRect.left, this.#reference.position, unsnapped))
        let change = false
        if (this.#deltaPosition !== deltaPosition) {
            this.#deltaPosition = deltaPosition
            change = true
        }
        if (this.#deltaIndex !== deltaIndex) {
            this.#dispatchShiftedTrackChange(this.#deltaIndex) // removes old preview
            this.#deltaIndex = deltaIndex
            change = true
        }
        if (this.#newTrack !== newTrack) {
            this.#newTrack = newTrack
            change = true
        }
        const copy = altKey
        if (this.#copy !== copy) {
            this.#copy = copy
            change = true
        }
        const mirroredCopy = altKey && ctrlKey
        if (this.#mirroredCopy !== mirroredCopy) {
            this.#mirroredCopy = mirroredCopy
            change = true
        }
        if (change) {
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
        if (!this.moved) {
            this.#dispatchChange()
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

    cancel(): void {
        this.#newTrack = false
        this.#dispatchChange()
        this.#notifier.notify(this)
    }

    toString(): string {
        return `RegionMoveModifier{deltaIndex: ${this.#deltaIndex}, deltaPosition: ${this.#deltaPosition}, copy: ${this.#copy}, mirroredCopy: ${this.#mirroredCopy}, newTrack: ${this.#newTrack}}`
    }

    #canCreateTrack(listed: ReadonlyArray<[AnyRegionBoxAdapter, int]>): boolean {
        const [first] = listed
        if (!listed.every(([, index]) => index === first[1])) {return false}
        return first[0].trackBoxAdapter.mapOr(track => track.optAudioUnit.nonEmpty()
            && (track.type === TrackType.Notes || track.type === TrackType.Audio), false)
    }

    #approveOnNewTrack(): void {
        const adapters = this.#listedRegions().map(([adapter]) => adapter)
        const source = asDefined(adapters.at(0), "adapter").trackBoxAdapter.unwrap("track")
        const {editing, grouping} = this.#project
        const deltaPosition = this.#deltaPosition
        this.#newTrack = false
        this.#notifier.notify(this)
        editing.modify(() => {
            const [unitCopy] = grouping.duplicate([source.audioUnit])
            if (!isDefined(unitCopy)) {return}
            grouping.move([unitCopy])
            const tracks = unitCopy.tracks.pointerHub.incoming().map(({box}) => asInstanceOf(box, TrackBox))
            tracks.forEach(track => [...track.regions.pointerHub.incoming(), ...track.clips.pointerHub.incoming()]
                .forEach(({box}) => box.delete()))
            const trackBox = tracks.find(track => track.index.getValue() === source.indexField.getValue())
            if (!isDefined(trackBox)) {return}
            if (this.#copy) {
                const copies = adapters.map(original => original.copyTo({
                    position: original.position + deltaPosition,
                    target: trackBox.regions,
                    consolidate: !this.#mirroredCopy
                }))
                this.#selection.deselectAll()
                this.#selection.select(...copies)
            } else {
                adapters.forEach(adapter => {
                    adapter.box.regions.refer(trackBox.regions)
                    adapter.position += deltaPosition
                })
            }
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