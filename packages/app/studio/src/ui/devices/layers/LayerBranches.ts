import {Func, isDefined, isInstanceOf, Option, SortedSet, Terminable, UUID} from "@opendaw/lib-std"
import {JsxValue} from "@opendaw/lib-jsx"
import {DeviceHost} from "@opendaw/studio-adapters"
import {StudioService} from "@/service/StudioService"
import {LayerBranch} from "@/ui/devices/layers/LayerBranch"
import {ChildReconciler} from "@/ui/devices/panel/ChildReconciler"

// waveforms are painted a frame after their editors are in place
const FadeInMillis = 200

export class LayerBranches implements Terminable {
    readonly #service: StudioService
    readonly #host: DeviceHost
    readonly #editorOf: Func<UUID.Bytes, Option<JsxValue>>
    readonly #branches: SortedSet<UUID.Bytes, LayerBranch>

    constructor(service: StudioService,
                host: DeviceHost,
                editorOf: Func<UUID.Bytes, Option<JsxValue>>) {
        this.#service = service
        this.#host = host
        this.#editorOf = editorOf
        this.#branches = UUID.newSet<LayerBranch>(({uuid}) => uuid)
    }

    get isOpen(): boolean {return !this.#branches.isEmpty()}

    contains(element: Element): boolean {
        return this.#branches.values().some(branch => branch.element.contains(element))
    }

    // the layers follow their split device in the chain, an instrument's layers come before the first effect
    mount(container: HTMLElement, devices: Array<JsxValue>): void {
        const {layerUnfolding} = this.#service
        const unfolded = layerUnfolding.unfoldedOf(this.#host)
        // a device can come back with the same uuid and another adapter
        this.#branches.values()
            .filter(({composite}) => !unfolded.includes(composite))
            .forEach(({uuid}) => this.#branches.removeByKey(uuid).terminate())
        const added = unfolded.filter(({uuid}) => !this.#branches.hasKey(uuid))
        const placements = added.flatMap(composite => {
            const branch = new LayerBranch(this.#service, composite)
            this.#branches.add(branch)
            const device = this.#editorOf(composite.uuid).unwrapOrNull()
            return isInstanceOf(device, Element) && device.isConnected ? [{device, layers: branch.element}] : []
        })
        ChildReconciler.reconcile(container, unfolded.reduce((children: Array<JsxValue>, {uuid}) => {
            const index = this.#editorOf(uuid).mapOr(editor => children.indexOf(editor), -1)
            return children.toSpliced(index + 1, 0, this.#branches.get(uuid).element)
        }, devices))
        container.classList.toggle("branched", this.isOpen)
        const placement = placements.at(-1)
        if (isDefined(placement)) {
            placement.layers.animate([{opacity: 0}, {opacity: 1}], {duration: FadeInMillis, easing: "ease-out"})
            layerUnfolding.notifyPlacement(placement)
        }
    }

    terminate(): void {
        this.#branches.forEach(branch => branch.terminate())
        this.#branches.clear()
    }
}
