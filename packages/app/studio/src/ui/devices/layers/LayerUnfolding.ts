import {isInstanceOf, isDefined, Notifier, Observer, Option, SortedSet, Subscription, UUID} from "@opendaw/lib-std"
import {Pointers} from "@opendaw/studio-enums"
import {
    AudioCompositeAdapter,
    CompositeCell,
    DeviceBoxAdapter,
    DeviceHost,
    Devices,
    IndexedBoxAdapter,
    IndexedBoxAdapterCollection,
    InstrumentCompositeBoxAdapter,
    PlayfieldDeviceBoxAdapter
} from "@opendaw/studio-adapters"
import {Project} from "@opendaw/studio-core"

export class LayerUnfolding {
    static cellsOf(device: DeviceBoxAdapter): Option<LayerUnfolding.Cells> {
        if (isInstanceOf(device, AudioCompositeAdapter)) {return Option.wrap(device.entries)}
        if (isInstanceOf(device, InstrumentCompositeBoxAdapter)) {return Option.wrap(device.cells)}
        if (isInstanceOf(device, PlayfieldDeviceBoxAdapter)) {return Option.wrap(device.cells)}
        return Option.None
    }

    readonly #unfolded: SortedSet<UUID.Bytes, UUID.Bytes>
    readonly #changes: Notifier<void>
    readonly #reveals: Notifier<UUID.Bytes>
    readonly #placements: Notifier<LayerUnfolding.Placement>

    constructor() {
        this.#unfolded = UUID.newSet<UUID.Bytes>(uuid => uuid)
        this.#changes = new Notifier<void>()
        this.#reveals = new Notifier<UUID.Bytes>()
        this.#placements = new Notifier<LayerUnfolding.Placement>()
    }

    subscribe(observer: Observer<void>): Subscription {return this.#changes.subscribe(observer)}
    subscribeReveal(observer: Observer<UUID.Bytes>): Subscription {return this.#reveals.subscribe(observer)}
    subscribePlacement(observer: Observer<LayerUnfolding.Placement>): Subscription {return this.#placements.subscribe(observer)}

    isUnfolded(composite: DeviceBoxAdapter): boolean {return this.#unfolded.hasKey(composite.uuid)}

    toggle(composite: DeviceBoxAdapter): void {
        if (this.isUnfolded(composite)) {
            this.#unfolded.removeByKey(composite.uuid)
        } else {
            this.#unfolded.add(composite.uuid)
        }
        this.#changes.notify()
    }

    unfoldedOf(host: DeviceHost): ReadonlyArray<DeviceBoxAdapter> {
        const effects: ReadonlyArray<DeviceBoxAdapter> = host.audioEffects.mapOr(chain => chain.adapters(), [])
        const input = host.inputAdapter.unwrapOrNull()
        const devices = isDefined(input) && Devices.isInstrument(input) ? [input, ...effects] : effects
        return devices.filter(device => this.isUnfolded(device))
    }

    enter(project: Project, cell: CompositeCell): void {
        if (this.isUnfolded(cell.compositeDevice())) {
            this.#reveals.notify(cell.uuid)
        } else {
            project.userEditingManager.audioUnit.edit(cell.box)
        }
    }

    notifyPlacement(placement: LayerUnfolding.Placement): void {this.#placements.notify(placement)}
}

export namespace LayerUnfolding {
    export type Cells = IndexedBoxAdapterCollection<IndexedBoxAdapter & CompositeCell, Pointers>
    export type Placement = Readonly<{ device: Element, layers: Element }>
}
