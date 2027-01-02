import css from "./InsertButton.sass?inline"
import {Exec, isDefined, Option, Provider, UUID} from "@opendaw/lib-std"
import {createElement, JsxValue} from "@opendaw/lib-jsx"
import {Html} from "@opendaw/lib-dom"
import {IconSymbol} from "@opendaw/studio-enums"
import {DeviceHost, EffectDeviceBoxAdapter} from "@opendaw/studio-adapters"
import {Icon} from "@/ui/components/Icon"
import {StudioService} from "@/service/StudioService"
import {DeviceDialog} from "@/ui/browse/DeviceDialog"
import {DeviceSlot} from "@/ui/browse/DeviceSlot"

const className = Html.adoptStyleSheet(css, "InsertButton")

export const InsertButton = ({onClick}: { onClick: Exec }): HTMLElement => (
    <div className={className} title="Add a device here" onclick={onClick}>
        <Icon symbol={IconSymbol.Add}/>
    </div>
)

type InsertSlot = { readonly element: HTMLElement, slot: Provider<DeviceSlot> }

export class InsertButtons {
    readonly #service: StudioService
    readonly #slots: Map<string, InsertSlot>

    constructor(service: StudioService) {
        this.#service = service
        this.#slots = new Map<string, InsertSlot>()
    }

    button(key: string, slot: Provider<DeviceSlot>): HTMLElement {
        const existing = this.#slots.get(key)
        if (isDefined(existing)) {
            existing.slot = slot
            return existing.element
        }
        const entry: InsertSlot = {
            element: InsertButton({onClick: () => DeviceDialog.open(this.#service, entry.slot())}),
            slot
        }
        this.#slots.set(key, entry)
        return entry.element
    }

    chain(host: DeviceHost, accepts: "audio" | "midi", adapters: ReadonlyArray<EffectDeviceBoxAdapter>,
          editor: (uuid: UUID.Bytes) => JsxValue): Array<JsxValue> {
        return [
            this.button(`${accepts}:lead`, () => ({type: "insert", host, accepts, index: 0})),
            ...adapters.flatMap(adapter => [
                editor(adapter.uuid),
                this.button(`${accepts}:${UUID.toString(adapter.uuid)}`,
                    () => ({type: "insert", host, accepts, index: adapter.indexField.getValue() + 1}))
            ])
        ]
    }

    element(key: string): Option<HTMLElement> {return Option.wrap(this.#slots.get(key)).map(({element}) => element)}
}
