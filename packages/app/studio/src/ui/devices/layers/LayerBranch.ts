import css from "./LayerBranch.sass?inline"
import {Terminable, Terminator, UUID} from "@opendaw/lib-std"
import {Html} from "@opendaw/lib-dom"
import {DeviceBoxAdapter} from "@opendaw/studio-adapters"
import {StudioService} from "@/service/StudioService"
import {CompositeOverviewRows} from "@/ui/composite-overview/CompositeOverviewRows"
import {LayerUnfolding} from "@/ui/devices/layers/LayerUnfolding"

const className = Html.adoptStyleSheet(css, "LayerBranch")

export class LayerBranch implements Terminable {
    readonly element: HTMLElement

    readonly #terminator: Terminator
    readonly #composite: DeviceBoxAdapter

    constructor(service: StudioService,
                composite: DeviceBoxAdapter) {
        this.#composite = composite
        this.#terminator = new Terminator()
        this.element = document.createElement("div")
        this.element.classList.add(className)
        this.element.classList.toggle("instrument", composite.type === "instrument")
        this.element.toggleAttribute("data-layer-branch", true)
        this.#terminator.own({terminate: () => this.element.remove()})
        LayerUnfolding.cellsOf(composite).ifSome(cells =>
            this.#terminator.own(CompositeOverviewRows.install({service, composite, cells, container: this.element})))
    }

    get composite(): DeviceBoxAdapter {return this.#composite}
    get uuid(): UUID.Bytes {return this.#composite.uuid}

    terminate(): void {this.#terminator.terminate()}
}
