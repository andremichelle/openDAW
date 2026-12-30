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

type Entry = Readonly<{ host: UUID.Bytes, composite: UUID.Bytes }>

export class LayerUnfolding {
    static cellsOf(device: DeviceBoxAdapter): Option<LayerUnfolding.Cells> {
        if (isInstanceOf(device, AudioCompositeAdapter)) {return Option.wrap(device.entries)}
        if (isInstanceOf(device, InstrumentCompositeBoxAdapter)) {return Option.wrap(device.cells)}
        if (isInstanceOf(device, PlayfieldDeviceBoxAdapter)) {return Option.wrap(device.cells)}
        return Option.None
    }

    readonly #entries: SortedSet<UUID.Bytes, Entry>
    readonly #changes: Notifier<void>
    readonly #reveals: Notifier<UUID.Bytes>
    readonly #placements: Notifier<LayerUnfolding.Placement>

    constructor() {
        this.#entries = UUID.newSet<Entry>(({host}) => host)
        this.#changes = new Notifier<void>()
        this.#reveals = new Notifier<UUID.Bytes>()
        this.#placements = new Notifier<LayerUnfolding.Placement>()
    }

    subscribe(observer: Observer<void>): Subscription {return this.#changes.subscribe(observer)}
    subscribeReveal(observer: Observer<UUID.Bytes>): Subscription {return this.#reveals.subscribe(observer)}
    subscribePlacement(observer: Observer<LayerUnfolding.Placement>): Subscription {return this.#placements.subscribe(observer)}

    isUnfolded(composite: DeviceBoxAdapter): boolean {
        return composite.box.isAttached() && this.#entries.opt(composite.deviceHost().uuid)
            .mapOr(entry => UUID.equals(entry.composite, composite.uuid), false)
    }

    toggle(composite: DeviceBoxAdapter): void {
        if (this.isUnfolded(composite)) {
            this.#entries.removeByKey(composite.deviceHost().uuid)
            this.#changes.notify()
        } else {
            this.#unfold(composite)
        }
    }

    follow(device: DeviceBoxAdapter): void {
        if (!device.box.isAttached() || LayerUnfolding.cellsOf(device).isEmpty()) {return}
        if (!this.#entries.hasKey(device.deviceHost().uuid) || this.isUnfolded(device)) {return}
        this.#unfold(device)
    }

    unfoldedOf(host: DeviceHost): Option<DeviceBoxAdapter> {
        return this.#entries.opt(host.uuid).flatMap(({composite}) => {
            const effects: ReadonlyArray<DeviceBoxAdapter> = host.audioEffects.mapOr(chain => chain.adapters(), [])
            const input = host.inputAdapter.unwrapOrNull()
            const devices = isDefined(input) && Devices.isInstrument(input) ? [input, ...effects] : effects
            return Option.wrap(devices.find(device => UUID.equals(device.uuid, composite)))
        })
    }

    enter(project: Project, cell: CompositeCell): void {
        if (this.isUnfolded(cell.compositeDevice())) {
            this.#reveals.notify(cell.uuid)
        } else {
            project.userEditingManager.audioUnit.edit(cell.box)
        }
    }

    notifyPlacement(placement: LayerUnfolding.Placement): void {this.#placements.notify(placement)}

    #unfold(composite: DeviceBoxAdapter): void {
        this.#entries.add({host: composite.deviceHost().uuid, composite: composite.uuid}, true)
        this.#changes.notify()
    }
}

export namespace LayerUnfolding {
    export type Cells = IndexedBoxAdapterCollection<IndexedBoxAdapter & CompositeCell, Pointers>
    // left: where the device was on screen before its layers were placed
    export type Placement = Readonly<{ device: Element, layers: Element, left: number }>
}
