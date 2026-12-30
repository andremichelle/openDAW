import css from "./LayerBranch.sass?inline"
import {Func, isInstanceOf, MutableObservableOption, Option, Terminable, Terminator, UUID} from "@opendaw/lib-std"
import {Html} from "@opendaw/lib-dom"
import {JsxValue} from "@opendaw/lib-jsx"
import {DeviceBoxAdapter, DeviceHost} from "@opendaw/studio-adapters"
import {StudioService} from "@/service/StudioService"
import {CompositeOverviewRows} from "@/ui/composite-overview/CompositeOverviewRows"
import {LayerUnfolding} from "@/ui/devices/layers/LayerUnfolding"
import {ChildReconciler} from "@/ui/devices/panel/ChildReconciler"

const className = Html.adoptStyleSheet(css, "LayerBranch")

export class LayerBranch implements Terminable {
    readonly element: HTMLElement

    readonly #terminator: Terminator
    readonly #rowsLifecycle: Terminator
    readonly #shown: MutableObservableOption<DeviceBoxAdapter>
    readonly #service: StudioService
    readonly #host: DeviceHost
    readonly #editorOf: Func<UUID.Bytes, Option<JsxValue>>

    constructor(service: StudioService,
                host: DeviceHost,
                editorOf: Func<UUID.Bytes, Option<JsxValue>>) {
        this.#service = service
        this.#host = host
        this.#editorOf = editorOf
        this.#terminator = new Terminator()
        this.#rowsLifecycle = this.#terminator.own(new Terminator())
        this.#shown = new MutableObservableOption<DeviceBoxAdapter>()
        this.element = document.createElement("div")
        this.element.classList.add(className)
        this.element.toggleAttribute("data-layer-branch", true)
        this.#terminator.own({terminate: () => this.element.remove()})
    }

    get isOpen(): boolean {return this.#shown.nonEmpty()}

    // the layers follow their split device in the chain, an instrument's layers come before the first effect
    mount(container: HTMLElement, devices: Array<JsxValue>): void {
        const next = this.#service.layerUnfolding.unfoldedOf(this.#host)
        const editor = next.flatMap(composite => this.#editorOf(composite.uuid))
        const device = editor.flatMap(value => isInstanceOf(value, Element) && value.isConnected
            ? Option.wrap(value) : Option.None)
        const left = device.mapOr(element => element.getBoundingClientRect().left, 0)
        const changed = next.unwrapOrNull() !== this.#shown.unwrapOrNull()
        if (changed) {this.#show(next)}
        ChildReconciler.reconcile(container, editor.match({
            none: () => devices,
            some: value => devices.toSpliced(devices.indexOf(value) + 1, 0, this.element)
        }))
        if (!changed) {return}
        device.ifSome(element =>
            this.#service.layerUnfolding.notifyPlacement({device: element, layers: this.element, left}))
    }

    terminate(): void {this.#terminator.terminate()}

    #show(next: Option<DeviceBoxAdapter>): void {
        this.#rowsLifecycle.terminate()
        Html.empty(this.element)
        this.#shown.wrapOption(next)
        next.ifSome(composite => LayerUnfolding.cellsOf(composite).ifSome(cells => {
            this.element.classList.toggle("instrument", composite.type === "instrument")
            this.#rowsLifecycle.own(CompositeOverviewRows.install({
                service: this.#service, composite, cells, container: this.element
            }))
        }))
    }
}
