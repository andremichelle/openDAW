import {
    Arrays,
    asDefined,
    assert,
    BinarySearch,
    DefaultObservableValue,
    int,
    isDefined,
    isNotNull,
    Lifecycle,
    MutableObservableOption,
    NumberComparator,
    ObservableOption,
    Option,
    Predicate,
    SortedSet,
    Terminable,
    Terminator,
    UUID
} from "@opendaw/lib-std"
import {TimeSelection} from "@/ui/timeline/TimeSelection"
import {Dragging} from "@opendaw/lib-dom"
import {
    AudioCompositeAdapter, AudioEffectCompositeCellBoxAdapter, FxBundler, AudioRegionBoxAdapter, AudioUnitBoxAdapter,
    AudioUnitInputAdapter, ColorCodes, IndexComparator, IndexedBoxAdapter, IndexedBoxAdapterCollection,
    InstrumentCompositeBoxAdapter, InstrumentCompositeCellBoxAdapter, ModulatorBoxAdapter, PlayfieldDeviceBoxAdapter,
    TrackBoxAdapter, TrackType
} from "@opendaw/studio-adapters"
import {AudioUnitBox} from "@opendaw/studio-boxes"
import {Project, StudioPreferences} from "@opendaw/studio-core"
import {Pointers} from "@opendaw/studio-enums"
import {TrackListLayout} from "./TrackListLayout"
import {GroupClipSelection} from "./clips/GroupClipSelection"
import {ClipModifier} from "./clips/ClipModifier"
import {StudioService} from "@/service/StudioService.ts"
import {ScrollModel} from "@/ui/components/ScrollModel.ts"
import {AudioUnitTracks} from "@/ui/timeline/tracks/audio-unit/AudioUnitTracks.tsx"
import {ExtraSpace} from "@/ui/timeline/tracks/audio-unit/Constants"
import {GroupRails} from "@/ui/timeline/tracks/audio-unit/GroupRails"
import {ModulatorLanes} from "@/ui/timeline/tracks/audio-unit/ModulatorLanes.tsx"
import {ModulatorsLane} from "@/ui/timeline/tracks/audio-unit/ModulatorsLane.tsx"
import {TrackContext} from "@/ui/timeline/tracks/audio-unit/TrackContext.ts"
import {TrackOrder} from "@/ui/timeline/tracks/audio-unit/TrackOrder"
import {TrackGrouping} from "@/ui/timeline/tracks/audio-unit/TrackGrouping"
import {UnitLane} from "@/ui/timeline/tracks/audio-unit/UnitLane.tsx"
import {RegionModifier} from "@/ui/timeline/tracks/audio-unit/regions/RegionModifier.ts"
import {AudioFadeReveal} from "@/ui/timeline/tracks/audio-unit/regions/AudioFadeReveal.ts"

type AudioUnitEntry = {
    uuid: UUID.Bytes
    adapter: AudioUnitBoxAdapter
    unitTracks: HTMLElement
    lifecycle: Terminable
    synthetic: Option<HTMLElement>
}

type RowContent = {kind: "track", track: TrackContext} | {kind: "synthetic" | "modulator-header", element: HTMLElement}

export interface TrackFactory {
    create(manager: TracksManager,
           lifecycle: Lifecycle,
           audioUnitBoxAdapter: AudioUnitBoxAdapter,
           trackBoxAdapter: TrackBoxAdapter,
           unitHead: DefaultObservableValue<boolean>): HTMLElement
    createModulator(manager: TracksManager,
                    lifecycle: Lifecycle,
                    modulator: ModulatorBoxAdapter,
                    trackBoxAdapter: TrackBoxAdapter): HTMLElement
}

export class TracksManager implements Terminable {
    readonly groupClipSelection: GroupClipSelection
    readonly hoveredAudioRegion: MutableObservableOption<AudioRegionBoxAdapter>
    readonly fadeReveal: AudioFadeReveal
    readonly #service: StudioService
    readonly #project: Project
    readonly #scrollContainer: Element
    readonly #scrollModel: ScrollModel
    readonly #factory: TrackFactory

    readonly #terminator: Terminator
    readonly #audioUnits: SortedSet<UUID.Bytes, AudioUnitEntry>
    readonly #modulators: SortedSet<UUID.Bytes, {
        uuid: UUID.Bytes, adapter: ModulatorBoxAdapter, lifecycle: Terminable
    }>
    readonly #modulatorLanes: HTMLElement
    readonly #modulatorsHeader: HTMLElement
    readonly #modulatorsCollapsed: DefaultObservableValue<boolean>
    readonly #tracks: SortedSet<UUID.Bytes, TrackContext>
    readonly #groupRails: GroupRails
    readonly #maxClipsIndex: DefaultObservableValue<int>

    #initializing = true
    #layoutQueued = false
    #terminated = false

    #currentClipModifier: Option<ClipModifier> = Option.None
    #currentRegionModifier: Option<RegionModifier> = Option.None
    #visibleTracks: Option<ReadonlyArray<TrackContext>> = Option.None
    #layout: Option<TrackListLayout<RowContent>> = Option.None

    constructor(service: StudioService,
                scrollContainer: Element,
                scrollModel: ScrollModel,
                factory: TrackFactory) {
        this.#service = service
        this.#project = service.project
        this.#scrollContainer = scrollContainer
        this.#scrollModel = scrollModel
        this.#factory = factory

        this.#terminator = new Terminator()
        this.hoveredAudioRegion = this.#terminator.own(new MutableObservableOption<AudioRegionBoxAdapter>())
        this.fadeReveal = this.#terminator.own(new AudioFadeReveal(this.hoveredAudioRegion))
        this.groupClipSelection = this.#terminator.own(new GroupClipSelection(service.project))
        this.#audioUnits = UUID.newSet(({uuid}) => uuid)
        this.#modulators = UUID.newSet(({uuid}) => uuid)
        this.#modulatorLanes = ModulatorLanes()
        this.#modulatorsCollapsed = this.#terminator.own(new DefaultObservableValue<boolean>(false))
        this.#modulatorsHeader = ModulatorsLane({
            lifecycle: this.#terminator, service, collapsed: this.#modulatorsCollapsed
        })
        this.#terminator.own(this.#modulatorsCollapsed.subscribe(() => this.#invalidateOrder()))
        this.#tracks = UUID.newSet(({trackBoxAdapter: {uuid}}) => uuid)
        this.#groupRails = this.#terminator.own(new GroupRails(service.project, scrollContainer, false, unit => {
            this.#audioUnits.opt(unit.address.uuid).ifSome(({unitTracks}) => {
                this.#scrollModel.position += unitTracks.getBoundingClientRect().top - scrollContainer.getBoundingClientRect().top
            })
        }))
        this.#maxClipsIndex = this.#terminator.own(new DefaultObservableValue(8))
        this.#terminator.own(this.#subscribe())
        this.#initializing = false
        this.#invalidateOrder()
    }

    startClipModifier(option: Option<ClipModifier>): Option<Dragging.Process> {
        return option.map(modifier => {
            assert(this.#currentClipModifier.isEmpty(), "ClipModifier already in use.")
            this.service.regionModifierInProgress = true
            const lifeTime = this.#terminator.spawn()
            lifeTime.own({terminate: () => this.#currentClipModifier = Option.None})
            this.#currentClipModifier = option
            return {
                update: (event: Dragging.Event): void => modifier.update(event),
                approve: (): void => modifier.approve(),
                cancel: (): void => modifier.cancel(),
                finally: (): void => {
                    this.service.regionModifierInProgress = false
                    lifeTime.terminate()
                }
            }
        })
    }

    startRegionModifier(option: Option<RegionModifier>): Option<Dragging.Process> {
        if (this.#currentRegionModifier.nonEmpty()) {
            console.warn(`${this.#currentRegionModifier.unwrap().toString()} is running. Ignore new modifier.`)
            return Option.None
        }
        const print = () => option.unwrapOrNull()?.toString() ?? "unknown"
        console.debug(`start(${print()})`)
        return option.map(modifier => {
            this.service.regionModifierInProgress = true
            const lifeTime = this.#terminator.spawn()
            lifeTime.own({terminate: () => this.#currentRegionModifier = Option.None})
            this.#currentRegionModifier = option
            return {
                update: (event: Dragging.Event): void => modifier.update(event),
                approve: (): void => {
                    console.debug(`approve(${print()})`)
                    modifier.approve()
                },
                cancel: (): void => {
                    console.debug(`cancel(${print()})`)
                    modifier.cancel()
                },
                finally: (): void => {
                    console.debug(`finally(${print()})`)
                    this.service.regionModifierInProgress = false
                    lifeTime.terminate()
                }
            }
        })
    }

    get currentClipModifier(): Option<ClipModifier> {return this.#currentClipModifier}
    get currentRegionModifier(): Option<RegionModifier> {return this.#currentRegionModifier}
    get maxClipsIndex(): DefaultObservableValue<number> {return this.#maxClipsIndex}
    get service(): StudioService {return this.#service}

    localToIndex(position: number): int {
        return position > this.tracksLocalBottom()
            ? this.tracks().length
            : Math.max(0, BinarySearch
                .rightMostMapped(this.tracks(), position, NumberComparator, track => track.position))
    }

    globalToIndex(position: number): int {
        return this.localToIndex(position - this.#trackGlobalTop())
    }

    indexToGlobal(index: int): number {
        if (index < 0) {return 0}
        const tracks = this.tracks()
        // A unit shown by only its synthetic lane contributes no TrackContext: there is no track to place,
        // so the empty band's bottom is the answer (a clip-area marquee here selects nothing, never throws).
        if (tracks.length === 0) {return this.tracksLocalBottom()}
        const offset = this.tracksLocalBottom()
        return asDefined(tracks.at(Math.min(index, tracks.length - 1))).position + offset
    }

    get scrollableContainer(): Element {return this.#scrollContainer}
    get scrollModel(): ScrollModel {return this.#scrollModel}

    unitLaneAt(clientY: number): Option<AudioUnitBox> {
        return Option.wrap(this.#audioUnits.values().find(({synthetic}) => synthetic.mapOr(lane => {
            const {top, bottom} = lane.getBoundingClientRect()
            return clientY >= top && clientY < bottom
        }, false))).map(({adapter}) => adapter.box)
    }

    unitTracks(uuid: UUID.Bytes): Option<HTMLElement> {return this.#audioUnits.opt(uuid).map(({unitTracks}) => unitTracks)}

    getByIndex(index: number): Option<TrackContext> {return Option.wrap(this.tracks()[index])}

    tracks(): ReadonlyArray<TrackContext> {
        if (this.#visibleTracks.isEmpty()) {
            this.#visibleTracks = Option.wrap(this.#flatLayout().rows.flatMap(row => row.content.kind === "track" ? [row.content.track] : []))
        }
        return this.#visibleTracks.unwrap()
    }

    numTracks(): int {return this.tracks().length}

    timeTracks(selection: TimeSelection): ReadonlyArray<TrackBoxAdapter> {
        const visible = new Set<TrackContext>(this.tracks())
        const {spanKeys, isCoveredUnit} = this.#covered(selection)
        return this.#tracks.values().filter(track => spanKeys.hasKey(track.trackBoxAdapter.uuid)
            || (!visible.has(track) && track.audioUnitBoxAdapter.mapOr(isCoveredUnit, false)))
            .map(({trackBoxAdapter}) => trackBoxAdapter)
    }

    timeUnits(selection: TimeSelection): ReadonlyArray<AudioUnitBoxAdapter> {
        const {isCoveredUnit} = this.#covered(selection)
        return this.#audioUnits.values().map(({adapter}) => adapter).filter(isCoveredUnit)
    }

    #covered({rows}: TimeSelection): Readonly<{
        spanKeys: SortedSet<UUID.Bytes, UUID.Bytes>, isCoveredUnit: Predicate<AudioUnitBoxAdapter>
    }> {
        const timeRows = this.timeRows()
        const first = timeRows.findIndex(({key}) => rows.hasKey(key))
        const last = timeRows.findLastIndex(({key}) => rows.hasKey(key))
        const span = first === -1 ? Arrays.empty<TimeSelection.Row>() : timeRows.slice(first, last + 1)
        const spanKeys = UUID.newSet<UUID.Bytes>(uuid => uuid)
        span.forEach(({key}) => spanKeys.add(key))
        const coveredUnits = UUID.newSet<UUID.Bytes>(uuid => uuid)
        span.forEach(({key}) => this.#tracks.opt(key).match({
            none: () => coveredUnits.add(key),
            some: track => track.audioUnitBoxAdapter.ifSome(({uuid}) => coveredUnits.add(uuid))
        }))
        const {rows: unitRows} = this.#service.project.audioUnitLayout.snapshot
        const isCoveredUnit = (unit: AudioUnitBoxAdapter): boolean => coveredUnits.hasKey(unit.uuid)
            || (unitRows.find(row => row.unit === unit.box)?.ancestors
                .some(ancestor => coveredUnits.hasKey(ancestor.address.uuid)) ?? false)
        return {spanKeys, isCoveredUnit}
    }

    timeRows(): ReadonlyArray<TimeSelection.Row> {
        return this.#flatLayout().rows.flatMap(({content}): ReadonlyArray<TimeSelection.Row> => {
            if (content.kind === "track") {return [{key: content.track.trackBoxAdapter.uuid, element: content.track.element}]}
            if (content.kind === "modulator-header") {return Arrays.empty()}
            const owner = this.#audioUnits.values().find(entry => entry.synthetic.contains(content.element))
            return isDefined(owner) ? [{key: owner.uuid, element: content.element}] : Arrays.empty()
        })
    }

    terminate(): void {
        this.#terminated = true
        this.#audioUnits.clear()
        this.#modulators.clear()
        this.#layout = Option.None
        this.#visibleTracks = Option.None
        this.#terminator.terminate()
    }

    #subscribe(): Terminable {
        const project = this.#project
        const {rootBoxAdapter} = project
        return Terminable.many(
            project.audioUnitLayout.value.subscribe(() => this.#invalidateOrder()),
            this.#service.timeline.revealAudioUnit.subscribe(uuid => requestAnimationFrame(() => this.#reveal(uuid))),
            project.audioUnitSelection.subscribe({
                onSelected: () => this.#refreshSelectionRows(),
                onDeselected: () => this.#refreshSelectionRows()
            }),
            project.userEditingManager.audioUnit.catchupAndSubscribe(() => this.#refreshSelectionRows()),
            rootBoxAdapter.audioUnits.catchupAndSubscribe({
                onAdd: (audioUnitBoxAdapter: AudioUnitBoxAdapter) => {
                    const audioUnitLifecycle = this.#terminator.spawn()
                    const unitTracks: HTMLElement = AudioUnitTracks({
                        lifecycle: audioUnitLifecycle,
                        project,
                        adapter: audioUnitBoxAdapter
                    })
                    this.#scrollContainer.appendChild(unitTracks)
                    const entry: AudioUnitEntry = {
                        uuid: audioUnitBoxAdapter.uuid, adapter: audioUnitBoxAdapter,
                        unitTracks, lifecycle: audioUnitLifecycle, synthetic: Option.None
                    }
                    this.#audioUnits.add(entry)
                    audioUnitBoxAdapter.midiEffects.ifSome(chain => this.#watchDeviceChain(audioUnitLifecycle, chain))
                    audioUnitBoxAdapter.audioEffects.ifSome(chain => this.#watchDeviceChain(audioUnitLifecycle, chain))
                    this.#watchLayers(audioUnitLifecycle, audioUnitBoxAdapter.input.adapter())
                    // Collapsing/expanding this unit's automation re-sorts (its value lanes leave/rejoin the set).
                    audioUnitLifecycle.own(this.#service.project.userEditingManager.viewStates
                        .automationCollapsed(audioUnitBoxAdapter.box).subscribe(() => this.#invalidateOrder()))
                    // A unit WITHOUT notes/audio tracks shows one synthetic unit lane (the former
                    // TrackType.Undefined placeholder, now render-only), swapped as content tracks come and go.
                    // The output unit is the exception: it only shows the lane once it HAS automation (a value
                    // track), or when the studio preference forces it (a bare output stays hidden for beginners).
                    const syntheticLifecycle = audioUnitLifecycle.own(new Terminator())
                    const updateSynthetic = () => {
                        const hasContent = audioUnitBoxAdapter.tracks.values()
                            .some(track => track.type === TrackType.Notes || track.type === TrackType.Audio)
                        const wants = !hasContent && (!audioUnitBoxAdapter.isOutput
                            || audioUnitBoxAdapter.tracks.values().length > 0
                            || StudioPreferences.settings.visibility["show-output-track"])
                        const mounted = entry.synthetic.nonEmpty()
                        if (wants && !mounted) {
                            const laneElement = UnitLane({
                                lifecycle: syntheticLifecycle,
                                service: this.#service,
                                trackManager: this,
                                audioUnitBoxAdapter
                            })
                            entry.synthetic = Option.wrap(laneElement)
                            syntheticLifecycle.own({terminate: () => {
                                laneElement.remove()
                                entry.synthetic = Option.None
                            }})
                            this.#scrollContainer.appendChild(laneElement)
                            this.#invalidateOrder()
                        } else if (!wants && mounted) {
                            syntheticLifecycle.terminate()
                            this.#invalidateOrder()
                        }
                    }
                    audioUnitLifecycle.ownAll(
                        {
                            terminate: () => {
                                this.#tracks.values()
                                    .filter(scope => scope.audioUnitBoxAdapter.contains(audioUnitBoxAdapter))
                                    .forEach(scope => this.#tracks.removeByKey(scope.trackBoxAdapter.uuid).lifecycle.terminate())
                                unitTracks.remove()
                                this.#invalidateOrder()
                            }
                        },
                        audioUnitBoxAdapter.tracks.catchupAndSubscribe({
                            onAdd: (trackBoxAdapter: TrackBoxAdapter) => {
                                const trackLifecycle = audioUnitLifecycle.spawn()
                                const unitHead = trackLifecycle.own(new DefaultObservableValue<boolean>(false))
                                const element = this.#factory.create(this, trackLifecycle, audioUnitBoxAdapter, trackBoxAdapter, unitHead)
                                this.#scrollContainer.appendChild(element)
                                const track = new TrackContext({
                                    container: this.#scrollContainer,
                                    owner: {type: "audio-unit", adapter: audioUnitBoxAdapter},
                                    trackBoxAdapter,
                                    element,
                                    lifecycle: trackLifecycle,
                                    unitHead
                                })
                                this.#tracks.add(track)
                                trackLifecycle.own({terminate: () => element.remove()})
                                trackLifecycle.own(trackBoxAdapter.catchupAndSubscribePath(option => {
                                    track.path = option
                                    this.#invalidateOrder()
                                }))
                                this.#invalidateOrder()
                                updateSynthetic()
                            },
                            onRemove: ({uuid}) => {
                                this.#tracks.removeByKey(uuid).lifecycle.terminate()
                                this.#invalidateOrder()
                                updateSynthetic()
                            },
                            onReorder: () => this.#invalidateOrder()
                        }),
                        // The output unit's lane visibility follows the force-output-track preference.
                        StudioPreferences.catchupAndSubscribe(() => updateSynthetic(), "visibility", "show-output-track")
                    )
                    this.#invalidateOrder()
                    updateSynthetic()
                },
                onRemove: (audioUnitBoxAdapter) => {
                    this.#audioUnits.removeByKey(audioUnitBoxAdapter.uuid).lifecycle.terminate()
                    this.#invalidateOrder()
                },
                onReorder: () => this.#invalidateOrder()
            }),
            // A modulator's own automation: its lanes follow every audio unit, so the two collections never
            // interleave and a drop can never land between them.
            rootBoxAdapter.modulators.catchupAndSubscribe({
                onAdd: (modulator: ModulatorBoxAdapter) => {
                    const modulatorLifecycle = this.#terminator.spawn()
                    modulatorLifecycle.ownAll(
                        {
                            terminate: () => {
                                this.#tracks.values()
                                    .filter(scope => scope.owner.adapter === modulator)
                                    .forEach(scope =>
                                        this.#tracks.removeByKey(scope.trackBoxAdapter.uuid).lifecycle.terminate())
                                this.#invalidateOrder()
                            }
                        },
                        modulator.tracks.catchupAndSubscribe({
                            onAdd: (trackBoxAdapter: TrackBoxAdapter) => {
                                const trackLifecycle = modulatorLifecycle.spawn()
                                const element =
                                    this.#factory.createModulator(this, trackLifecycle, modulator, trackBoxAdapter)
                                this.#scrollContainer.appendChild(element)
                                const track = new TrackContext({
                                    container: this.#scrollContainer,
                                    owner: {type: "modulator", adapter: modulator},
                                    trackBoxAdapter,
                                    element,
                                    lifecycle: trackLifecycle,
                                    unitHead: trackLifecycle.own(new DefaultObservableValue<boolean>(false))
                                })
                                this.#tracks.add(track)
                                trackLifecycle.own({terminate: () => element.remove()})
                                trackLifecycle.own(trackBoxAdapter.catchupAndSubscribePath(option => {
                                    track.path = option
                                    this.#invalidateOrder()
                                }))
                                this.#invalidateOrder()
                            },
                            onRemove: ({uuid}) => {
                                this.#tracks.removeByKey(uuid).lifecycle.terminate()
                                this.#invalidateOrder()
                            },
                            onReorder: () => this.#invalidateOrder()
                        })
                    )
                    this.#modulators.add({uuid: modulator.uuid, adapter: modulator, lifecycle: modulatorLifecycle})
                    this.#invalidateOrder()
                },
                onRemove: (modulator: ModulatorBoxAdapter) => {
                    this.#modulators.removeByKey(modulator.uuid).lifecycle.terminate()
                    this.#invalidateOrder()
                },
                onReorder: () => {
                    this.#invalidateOrder()
                }
            })
        )
    }

    // Any device add / remove / re-index anywhere in a unit's chains changes automation-track grouping, so the
    // timeline order must re-sort. Recurses into composite cells (their chains re-sort too).
    #watchDeviceChain<ADAPTER extends IndexedBoxAdapter, POINTER extends Pointers>(
        lifecycle: Terminator, collection: IndexedBoxAdapterCollection<ADAPTER, POINTER>): void {
        const watchers = UUID.newSet<{uuid: UUID.Bytes, lifecycle: Terminator}>(({uuid}) => uuid)
        lifecycle.own(collection.catchupAndSubscribe({
            onAdd: (adapter: ADAPTER) => {
                const deviceLifecycle = lifecycle.spawn()
                watchers.add({uuid: adapter.uuid, lifecycle: deviceLifecycle})
                if (adapter instanceof AudioCompositeAdapter) {
                    this.#watchDeviceChain(deviceLifecycle, adapter.entries)
                } else if (adapter instanceof AudioEffectCompositeCellBoxAdapter || FxBundler.isBundler(adapter)) {
                    adapter.audioEffects.ifSome(chain => this.#watchDeviceChain(deviceLifecycle, chain))
                    adapter.midiEffects.ifSome(chain => this.#watchDeviceChain(deviceLifecycle, chain))
                } else if (adapter instanceof InstrumentCompositeCellBoxAdapter) {
                    adapter.midiEffects.ifSome(chain => this.#watchDeviceChain(deviceLifecycle, chain))
                    adapter.audioEffects.ifSome(chain => this.#watchDeviceChain(deviceLifecycle, chain))
                    this.#watchLayers(deviceLifecycle, adapter.input.adapter())
                }
                this.#invalidateOrder()
            },
            onRemove: ({uuid}: ADAPTER) => {
                watchers.removeByKey(uuid).lifecycle.terminate()
                this.#invalidateOrder()
            },
            onReorder: () => this.#invalidateOrder()
        }))
    }

    // a composite is the host's instrument, not a chain member, so its layers are followed separately
    #watchLayers(lifecycle: Terminator, instrument: ObservableOption<AudioUnitInputAdapter>): void {
        const instrumentLifecycle = lifecycle.own(new Terminator())
        lifecycle.own(instrument.catchupAndSubscribe(option => {
            instrumentLifecycle.terminate()
            option.ifSome(adapter => {
                if (adapter instanceof InstrumentCompositeBoxAdapter || adapter instanceof PlayfieldDeviceBoxAdapter) {
                    this.#watchDeviceChain(instrumentLifecycle, adapter.cells)
                }
            })
            this.#invalidateOrder()
        }))
    }

    #reveal(uuid: UUID.Bytes): void {
        if (this.#terminated) {return}
        this.#audioUnits.opt(uuid).ifSome(({unitTracks}) => {
            const view = this.#scrollContainer.getBoundingClientRect()
            const {top, bottom} = unitTracks.getBoundingClientRect()
            if (top < view.top) {
                this.#scrollModel.position += top - view.top
            } else if (bottom > view.bottom) {
                this.#scrollModel.position += Math.min(bottom - view.bottom, top - view.top)
            }
        })
    }

    #invalidateOrder(): void {
        this.#layout = Option.None
        this.#visibleTracks = Option.None
        if (this.#initializing || this.#terminated || this.#layoutQueued) {return}
        const {boxGraph} = this.#service.project
        if (boxGraph.inTransaction()) {
            this.#layoutQueued = true
            boxGraph.subscribeEndTransaction(() => {
                this.#layoutQueued = false
                if (!this.#terminated) {this.#refreshOrder()}
            })
        } else {
            this.#refreshOrder()
        }
    }

    #flatLayout(): TrackListLayout<RowContent> {
        if (this.#layout.isEmpty()) {this.#layout = Option.wrap(this.#computeLayout())}
        return this.#layout.unwrap()
    }

    #computeLayout(): TrackListLayout<RowContent> {
        const sorted = this.#toSortedTrackScopes()
        const channels = new Map<AudioUnitBox, TrackListLayout.Channel<RowContent>>()
        const byUnit = new Map<AudioUnitBox, TrackListLayout.Lane<RowContent>[]>()
        const {viewStates} = this.#service.project.userEditingManager
        sorted.forEach(track => {
            if (track.owner.type !== "audio-unit") {return}
            const unit = track.owner.adapter.box
            const lanes = byUnit.get(unit) ?? []
            if (!byUnit.has(unit)) {byUnit.set(unit, lanes)}
            lanes.push({content: {kind: "track", track}, automation: track.trackBoxAdapter.type === TrackType.Value})
        })
        this.#audioUnits.values().forEach(entry => {
            const lanes: Array<TrackListLayout.Lane<RowContent>> = entry.synthetic.mapOr(element =>
                [{content: {kind: "synthetic", element}, automation: false}], [])
            lanes.push(...byUnit.get(entry.adapter.box) ?? [])
            channels.set(entry.adapter.box, {unit: entry.adapter.box,
                automationCollapsed: viewStates.automationCollapsed(entry.adapter.box).getValue(), lanes})
        })
        const modulators = sorted.filter(track => track.owner.type === "modulator")
        const tail: ReadonlyArray<RowContent> = modulators.length > 0
            ? [{kind: "modulator-header", element: this.#modulatorsHeader},
                ...this.#modulatorsCollapsed.getValue() ? [] : modulators.map(track => ({kind: "track" as const, track}))]
            : Arrays.empty()
        return new TrackListLayout(this.#service.project.audioUnitLayout.snapshot, channels, tail)
    }

    #element(content: RowContent): HTMLElement {return content.kind === "track" ? content.track.element : content.element}

    #refreshSelectionRows(): void {
        const {project} = this.#service
        this.#flatLayout().rows.forEach(row => {
            const element = this.#element(row.content)
            element.classList.toggle("selected", isDefined(row.unit) && project.audioUnitSelection.isSelected(row.unit))
            element.classList.toggle("editing", isDefined(row.unit) && TrackGrouping.isTrackEdited(project, row.unit))
        })
    }

    #refreshOrder(): void {
        this.#layout = Option.None
        this.#visibleTracks = Option.None
        const layout = this.#flatLayout()
        const visible = new Set<Element>(layout.rows.map(row => this.#element(row.content)))
        this.#tracks.values().forEach(track => {
            const wasHidden = track.element.classList.contains("collapsed-away")
            const hidden = !visible.has(track.element)
            track.element.classList.toggle("collapsed-away", hidden)
            if (wasHidden && !hidden) {
                track.trackBoxAdapter.regions.dispatchChange()
                track.trackBoxAdapter.clips.dispatchChange()
            }
        })
        this.#audioUnits.values().forEach(entry => entry.synthetic.ifSome(element =>
            element.classList.toggle("collapsed-away", !visible.has(element))))
        this.#modulatorsHeader.classList.toggle("collapsed-away", !visible.has(this.#modulatorsHeader))
        const unitSpans = new Map(layout.units.map(unit => [unit.unit, unit]))
        this.#audioUnits.values().forEach(({adapter, unitTracks}) => {
            const span = unitSpans.get(adapter.box)
            unitTracks.classList.toggle("folder-hidden", !isDefined(span))
            if (!isDefined(span)) {return}
            unitTracks.style.setProperty("--folder-offset", `${span.indent}px`)
            unitTracks.style.gridRow = `${span.start + 1} / ${span.end + 1}`
        })
        layout.rows.forEach(row => {
            const element = this.#element(row.content)
            element.style.gridRow = String(row.index + 1)
            element.style.setProperty("--folder-offset", `${row.indent}px`)
            element.style.setProperty("--color", isDefined(row.unit)
                ? ColorCodes.forAudioType(this.#service.project.boxAdapters.adapterFor(row.unit, AudioUnitBoxAdapter).type).toString()
                : "var(--color-blue)")
            element.classList.toggle("modulator", !isDefined(row.unit))
            if (element.parentElement !== this.#scrollContainer) {this.#scrollContainer.appendChild(element)}
        })
        const current = Array.from(this.#scrollContainer.children).filter(element => visible.has(element))
        if (layout.rows.some((row, index) => this.#element(row.content) !== current[index])) {
            layout.rows.forEach(row => this.#scrollContainer.appendChild(this.#element(row.content)))
        }
        const modulatorHead = layout.rows.find(row => row.content.kind === "modulator-header")
        if (isDefined(modulatorHead)) {
            if (this.#modulatorLanes.parentElement !== this.#scrollContainer) {this.#scrollContainer.prepend(this.#modulatorLanes)}
            this.#modulatorLanes.style.gridRow = `${modulatorHead.index + 1} / ${layout.rows.length + 1}`
        } else {this.#modulatorLanes.remove()}
        const extra = this.#scrollContainer.querySelector<HTMLElement>(":scope > .extra")
        if (isNotNull(extra)) {extra.style.gridRow = String(layout.rows.length + 1)}
        this.#groupRails.update(layout.boundaries)
        this.#tracks.values().forEach(({trackBoxAdapter}) => trackBoxAdapter.listIndex = -1)
        this.tracks().forEach(({trackBoxAdapter}, index) => trackBoxAdapter.listIndex = index)
        this.#refreshSelectionRows()
        this.#refreshHeaderDedup()
    }

    // Header dedup + tree guides: a device GROUP is a run of lanes sharing unit, type and device name. The
    // first lane shows the device name, every lane always shows its own label, and the guide runs from the
    // device name down to the group's last label ("group-end"). The unit icon shows once per unit-run.
    // A device GROUP: lanes sharing unit, track type and device name (consecutive in display order).
    #sameGroup(a: TrackContext, b: TrackContext): boolean {
        return a.owner.adapter === b.owner.adapter
            && a.trackBoxAdapter.type === b.trackBoxAdapter.type
            && a.path.nonEmpty() && b.path.nonEmpty()
            && a.path.unwrap()[0] === b.path.unwrap()[0]
    }

    // The display-ordered members of the device group containing `uuid` (empty when unknown).
    groupMembers(uuid: UUID.Bytes): ReadonlyArray<TrackContext> {
        const tracks = this.tracks()
        const center = tracks.findIndex(context => UUID.equals(context.trackBoxAdapter.uuid, uuid))
        if (center === -1) {return Arrays.empty()}
        let first = center
        while (first > 0 && this.#sameGroup(tracks[first - 1], tracks[center])) {first--}
        let last = center
        while (last < tracks.length - 1 && this.#sameGroup(tracks[last + 1], tracks[center])) {last++}
        return tracks.slice(first, last + 1)
    }

    #refreshHeaderDedup(): void {
        const tracks = this.tracks()
        const sameGroup = (a: TrackContext, b: TrackContext): boolean => this.#sameGroup(a, b)
        // A unit shown by its synthetic lane already carries the icon there, so every real lane below it
        // repeats the unit and must hide it, the first one included.
        const showsUnitLane = (context: TrackContext): boolean => context.audioUnitBoxAdapter
            .flatMap(adapter => this.#audioUnits.opt(adapter.uuid)).mapOr(entry => entry.synthetic.nonEmpty(), false)
        tracks.forEach((context, index) => {
            // Head duties (channel controls, unit drag) live on the unit's FIRST DISPLAYED lane — always a
            // content track (they sort first); a unit without one delegates to its synthetic lane instead.
            const firstOfUnit = index === 0 || tracks[index - 1].owner.adapter !== context.owner.adapter
            const hasContent = context.audioUnitBoxAdapter.mapOr(unit => unit.tracks.values()
                .some(track => track.type === TrackType.Notes || track.type === TrackType.Audio), false)
            context.unitHead.setValue(firstOfUnit && hasContent)
            const previous = index > 0 ? Option.wrap(tracks[index - 1]) : Option.None
            const next = index < tracks.length - 1 ? Option.wrap(tracks[index + 1]) : Option.None
            // A content lane's icon shows the UNIT, so it repeats on every further lane of the same unit. A value
            // lane carries the automation glyph instead, which repeats only within the unit's run of value lanes.
            // The modulators form ONE unit-like group, so its lanes share a unit run across modulators; a
            // single modulator is a device inside it, which the device-name dedup below still separates.
            const sameUnit = (scope: TrackContext): boolean =>
                scope.owner.type === "modulator" && context.owner.type === "modulator"
                || scope.owner.adapter === context.owner.adapter
            context.element.classList.toggle("repeat-icon",
                context.trackBoxAdapter.type === TrackType.Value
                    ? previous.mapOr(scope => sameUnit(scope)
                        && scope.trackBoxAdapter.type === TrackType.Value, false)
                    : showsUnitLane(context) || previous.mapOr(sameUnit, false))
            context.element.classList.toggle("repeat-device", previous.mapOr(scope => sameGroup(scope, context), false))
            context.element.classList.toggle("group-end", next.mapOr(scope => !sameGroup(context, scope), true))
            context.element.classList.toggle("no-guide",
                context.path.mapOr(path => path[1].trim().length === 0, true)
                || !previous.mapOr(scope => sameGroup(scope, context), false)
                && !next.mapOr(scope => sameGroup(scope, context), false))
        })
    }

    #toSortedTrackScopes(): ReadonlyArray<TrackContext> {
        const order = new Map(this.#service.project.audioUnitLayout.snapshot.rows.map(row => [row.unit, row.order]))
        return this.#tracks.values()
            .toSorted((a: TrackContext, b: TrackContext) => {
                // Modulator lanes sit after every audio unit, so the two collections never interleave.
                if (a.owner.type !== b.owner.type) {return a.owner.type === "modulator" ? 1 : -1}
                const unitDiff = IndexComparator(
                    a.owner.type === "audio-unit" ? (order.get(a.owner.adapter.box) ?? -1) : a.owner.adapter.indexField.getValue(),
                    b.owner.type === "audio-unit" ? (order.get(b.owner.adapter.box) ?? -1) : b.owner.adapter.indexField.getValue())
                if (unitDiff !== 0) {return unitDiff}
                if (a.owner.type === "modulator") {
                    return IndexComparator(a.trackBoxAdapter.indexField.getValue(),
                        b.trackBoxAdapter.indexField.getValue())
                }
                const boxAdapters = this.#project.boxAdapters
                const orderDiff = TrackOrder.compare(
                    TrackOrder.keyOf(boxAdapters, a.trackBoxAdapter), TrackOrder.keyOf(boxAdapters, b.trackBoxAdapter))
                if (orderDiff !== 0) {return orderDiff}
                return IndexComparator(a.trackBoxAdapter.indexField.getValue(), b.trackBoxAdapter.indexField.getValue())
            })
    }

    #trackGlobalTop() {return this.#scrollContainer.getBoundingClientRect().top - this.#scrollContainer.scrollTop}
    tracksLocalBottom(): number {return this.#scrollContainer.scrollHeight - ExtraSpace}
}