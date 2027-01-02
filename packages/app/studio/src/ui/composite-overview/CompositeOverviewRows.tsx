import {Exec, isDefined, Terminable, Terminator, UUID} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import {deferNextFrame} from "@opendaw/lib-dom"
import {DeviceBoxAdapter} from "@opendaw/studio-adapters"
import {StudioService} from "@/service/StudioService"
import {ChildReconciler} from "@/ui/devices/panel/ChildReconciler"
import {LayerUnfolding} from "@/ui/devices/layers/LayerUnfolding"
import {CompositeOverviewRow} from "./CompositeOverviewRow"

type Construct = {
    service: StudioService
    composite: DeviceBoxAdapter
    cells: LayerUnfolding.Cells
    container: HTMLElement
    onUpdate?: Exec
}

type RowEntry = { uuid: UUID.Bytes, element: HTMLElement, lifecycle: Terminator }

export namespace CompositeOverviewRows {
    export const install = ({service, composite, cells, container, onUpdate}: Construct): Terminable => {
        const terminator = new Terminator()
        const rowEntries = UUID.newSet<RowEntry>(({uuid}) => uuid)
        const rebuild = terminator.own(deferNextFrame(() => {
            const current = composite.box.isAttached() ? cells.adapters() : []
            rowEntries.values()
                .filter(entry => !current.some(cell => UUID.equals(cell.uuid, entry.uuid)))
                .forEach(entry => rowEntries.removeByKey(entry.uuid).lifecycle.terminate())
            current.filter(cell => !rowEntries.hasKey(cell.uuid)).forEach(cell => {
                const lifecycle = new Terminator()
                const element: HTMLElement = <CompositeOverviewRow lifecycle={lifecycle} service={service} cell={cell}/>
                rowEntries.add({uuid: cell.uuid, element, lifecycle})
            })
            ChildReconciler.reconcile(container, current.map(cell => rowEntries.get(cell.uuid).element))
            if (isDefined(onUpdate)) {onUpdate()}
        }))
        terminator.ownAll(
            cells.subscribe({onAdd: rebuild.request, onRemove: rebuild.request, onReorder: rebuild.request}),
            {terminate: () => rowEntries.forEach(entry => entry.lifecycle.terminate())}
        )
        if (composite.box.isAttached()) {rebuild.immediate()}
        return terminator
    }
}
