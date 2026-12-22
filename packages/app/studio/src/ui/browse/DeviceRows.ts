import {Func, isDefined, Option} from "@opendaw/lib-std"
import {DeviceEntry} from "@/ui/browse/DeviceCatalog"

type Row = { readonly entry: DeviceEntry, readonly element: HTMLElement }

const isSameLook = (left: DeviceEntry, right: DeviceEntry): boolean => left.name === right.name && left.kind === right.kind
    && left.icon === right.icon && left.iconUrl.equals(right.iconUrl) && left.bundle.equals(right.bundle)

// keeps an element for each key, a newer entry takes over its row
export class DeviceRows {
    readonly #create: Func<DeviceEntry, HTMLElement>
    readonly #rows: Map<string, Row>

    constructor(create: Func<DeviceEntry, HTMLElement>) {
        this.#create = create
        this.#rows = new Map()
    }

    update(entry: DeviceEntry): HTMLElement {
        const existing = this.#rows.get(entry.key)
        const element = isDefined(existing) && isSameLook(existing.entry, entry) ? existing.element : this.#create(entry)
        this.#rows.set(entry.key, {entry, element})
        return element
    }

    elementOf(entry: DeviceEntry): HTMLElement {
        return this.#rows.get(entry.key)?.element ?? this.update(entry)
    }

    entryOf(key: string): Option<DeviceEntry> {return Option.wrap(this.#rows.get(key)?.entry)}

    forEach(procedure: (element: HTMLElement, key: string) => void): void {
        this.#rows.forEach(({element}, key) => procedure(element, key))
    }
}
